#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use std::time::Instant;

use adt_tauri_host::{acquire_single_instance, attach_parent_console_if_needed, HostCliOptions};
use foss_core::{dispatch_core_method, CoreError};
use serde_json::{json, Value};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct WorkerHandle {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

#[derive(Default)]
struct LazyWorkerState {
    inner: Mutex<Option<WorkerHandle>>,
}

fn find_worker_command() -> (String, Vec<String>) {
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = if cfg!(windows) {
                dir.join("foss-worker").join("foss-worker.exe")
            } else {
                dir.join("foss-worker").join("foss-worker")
            };
            if bundled.is_file() {
                return (bundled.to_string_lossy().into_owned(), vec!["--worker".to_string()]);
            }
            let sibling_exe = if cfg!(windows) {
                dir.join("foss-worker.exe")
            } else {
                dir.join("foss-worker")
            };
            if sibling_exe.is_file() {
                return (sibling_exe.to_string_lossy().into_owned(), vec!["--worker".to_string()]);
            }
        }
    }

    // Development fallback: repo .venv python -> main.py --worker
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut search = Some(cwd.as_path());
    while let Some(dir) = search {
        let main_py = dir.join("main.py");
        if main_py.is_file() {
            let venv_py = if cfg!(windows) {
                dir.join(".venv").join("Scripts").join("python.exe")
            } else {
                dir.join(".venv").join("bin").join("python")
            };
            let py = if venv_py.is_file() {
                venv_py.to_string_lossy().into_owned()
            } else {
                "python".to_string()
            };
            return (py, vec![main_py.to_string_lossy().into_owned(), "--worker".to_string()]);
        }
        search = dir.parent();
    }
    ("python".to_string(), vec!["main.py".to_string(), "--worker".to_string()])
}

impl LazyWorkerState {
    fn invoke(&self, method: &str, params: &Value) -> Value {
        let Ok(mut guard) = self.inner.lock() else {
            return json!({ "ok": false, "code": "WorkerLock", "error": "Worker mutex poisoned" });
        };

        if guard.is_none() {
            let (prog, args) = find_worker_command();
            let mut cmd = Command::new(&prog);
            cmd.args(&args)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            match cmd.spawn() {
                Ok(mut child) => {
                    let stdin = child.stdin.take();
                    let stdout = child.stdout.take();
                    match (stdin, stdout) {
                        (Some(si), Some(so)) => {
                            *guard = Some(WorkerHandle {
                                child,
                                stdin: si,
                                stdout: BufReader::new(so),
                                next_id: 1,
                            });
                        }
                        _ => {
                            let _ = child.kill();
                            return json!({ "ok": false, "code": "WorkerIo", "error": "Worker stdio unavailable" });
                        }
                    }
                }
                Err(e) => {
                    return json!({
                        "ok": false,
                        "code": "WorkerSpawnError",
                        "error": format!("Could not launch lazy desktop worker ({prog}): {e}")
                    });
                }
            }
        }

        let Some(handle) = guard.as_mut() else {
            return json!({ "ok": false, "code": "WorkerMissing", "error": "Worker unavailable" });
        };
        let req_id = handle.next_id;
        handle.next_id += 1;
        let line = json!({ "id": req_id, "method": method, "params": params }).to_string();
        if writeln!(handle.stdin, "{line}").is_err() || handle.stdin.flush().is_err() {
            let _ = handle.child.kill();
            *guard = None;
            return json!({ "ok": false, "code": "WorkerWriteError", "error": "Desktop worker pipe closed" });
        }
        let mut resp_line = String::new();
        match handle.stdout.read_line(&mut resp_line) {
            Ok(n) if n > 0 => serde_json::from_str(&resp_line).unwrap_or_else(|e| {
                json!({ "ok": false, "code": "WorkerDecodeError", "error": e.to_string() })
            }),
            _ => {
                let _ = handle.child.kill();
                *guard = None;
                json!({ "ok": false, "code": "WorkerReadError", "error": "Desktop worker exited unexpectedly" })
            }
        }
    }
}

impl Drop for LazyWorkerState {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mut handle) = guard.take() {
                let _ = handle.child.kill();
            }
        }
    }
}

#[tauri::command]
fn foss_api(
    method: String,
    params_json: String,
    worker: tauri::State<'_, LazyWorkerState>,
) -> String {
    let params: Value = match serde_json::from_str(&params_json) {
        Ok(v) => v,
        Err(e) => {
            return json!({ "ok": false, "code": "InvalidJson", "error": e.to_string() }).to_string();
        }
    };
    if method == "ping" {
        if let Ok(val) = dispatch_core_method(&method, &params) {
            return val.to_string();
        }
    }
    worker.invoke(&method, &params).to_string()
}

fn run_self_test() -> i32 {
    let t0 = Instant::now();
    let ping = dispatch_core_method("ping", &json!({}));
    let units = dispatch_core_method("units_convert", &json!({ "value": 1000, "from_unit": "m", "to_unit": "km" }));
    let ok = ping.as_ref().is_ok_and(|v| v["ok"] == true)
        && units.as_ref().is_ok_and(|v| v["formatted"] == "1");
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    println!(
        "{}",
        json!({
            "ok": ok,
            "engine": "foss-core + tauri-v2",
            "startup_ms": (elapsed_ms * 10.0).round() / 10.0
        })
    );
    if ok { 0 } else { 1 }
}

fn forward_to_worker_cli(args: &[String]) -> Option<i32> {
    const WORKER_FLAGS: &[&str] = &[
        "--configure",
        "--verify-api",
        "--register-shell",
        "--install-desktop",
        "--unregister-shell",
        "--uninstall-desktop",
        "--pdf-merge",
        "--pdf-compress",
        "--pdf-split",
        "--convert",
        "--metadata-strip",
    ];
    if !args.iter().any(|a| WORKER_FLAGS.iter().any(|f| a == f || a.starts_with(&format!("{f}=")))) {
        return None;
    }
    let mut opts = HostCliOptions::default();
    opts.show_help = true;
    attach_parent_console_if_needed(&opts);
    let (prog, mut worker_args) = find_worker_command();
    // Replace trailing `--worker` with caller's CLI flags so `main.py` executes CLI branch directly.
    if worker_args.last().is_some_and(|a| a == "--worker") {
        worker_args.pop();
    }
    worker_args.extend(args.iter().cloned());
    let mut cmd = Command::new(&prog);
    cmd.args(&worker_args);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    match cmd.status() {
        Ok(status) => Some(status.code().unwrap_or(1)),
        Err(err) => {
            eprintln!("Worker CLI launch failed ({prog}): {err}");
            Some(1)
        }
    }
}

fn main() {
    let raw_args: Vec<String> = env::args().skip(1).collect();
    if let Some(code) = forward_to_worker_cli(&raw_args) {
        std::process::exit(code);
    }
    if raw_args.iter().any(|a| a == "--help" || a == "-h") {
        let mut opts = HostCliOptions::default();
        opts.show_help = true;
        attach_parent_console_if_needed(&opts);
        println!("FOSSEverything Desktop (Tauri v2 + foss-core + lazy Python worker)\nUsage: FOSSEverything [--self-test] [--version] [--help]");
        return;
    }
    if raw_args.iter().any(|a| a == "--version" || a == "-V") {
        let mut opts = HostCliOptions::default();
        opts.show_version = true;
        attach_parent_console_if_needed(&opts);
        println!("FOSSEverything {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if raw_args.iter().any(|a| a == "--self-test" || a == "--selftest") {
        let mut opts = HostCliOptions::default();
        opts.self_test = true;
        attach_parent_console_if_needed(&opts);
        std::process::exit(run_self_test());
    }

    let _instance = match acquire_single_instance("fosseverything-desktop") {
        Ok(guard) => guard,
        Err(err) => {
            eprintln!("{err}");
            std::process::exit(1);
        }
    };

    let launch_paths: Vec<String> = raw_args
        .iter()
        .filter(|arg| !arg.starts_with('-'))
        .cloned()
        .collect();
    let launch_json = serde_json::to_string(&launch_paths).unwrap_or_else(|_| "[]".to_string());

    tauri::Builder::default()
        .manage(LazyWorkerState::default())
        .invoke_handler(tauri::generate_handler![foss_api])
        .setup(move |app| {
            let init_script = format!("window.__FOSS_LAUNCH_PATHS__ = {launch_json};");
            let win = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("FOSSEverything")
            .inner_size(1200.0, 780.0)
            .min_inner_size(760.0, 540.0)
            .initialization_script(&init_script)
            .build()?;
            let _ = win.set_focus();
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            eprintln!("Tauri desktop runtime failed: {e}");
            std::process::exit(1);
        });
}
