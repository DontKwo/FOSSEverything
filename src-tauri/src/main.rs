#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use adt_tauri_host::{acquire_single_instance, attach_parent_console_if_needed, parse_host_args, HostCliOptions};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use foss_core::{dispatch_core_method, CoreError};
use rusqlite::Connection;
use serde_json::{json, Value};
use tauri::Manager;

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

fn new_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn network_db_conn() -> Result<&'static Mutex<Connection>, String> {
    static DB: OnceLock<Result<Mutex<Connection>, String>> = OnceLock::new();
    let res = DB.get_or_init(|| {
        let base = env::var_os("LOCALAPPDATA")
            .or_else(|| env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_else(env::temp_dir)
            .join("FOSSEverything");
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let conn = Connection::open(base.join("network_monitor.db")).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS destinations (
                ip TEXT PRIMARY KEY,
                domain TEXT DEFAULT '',
                known BOOLEAN DEFAULT 0,
                first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS connection_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                local_port INTEGER,
                remote_ip TEXT,
                remote_port INTEGER,
                process_name TEXT,
                status TEXT
            );",
        )
        .map_err(|e| e.to_string())?;
        Ok(Mutex::new(conn))
    });
    res.as_ref().map_err(Clone::clone)
}

fn list_os_connections() -> Value {
    let output = new_cmd("netstat").args(["-ano"]).output();
    let mut rows = Vec::new();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() >= 4 && (parts[0] == "TCP" || parts[0] == "UDP") {
                let local = parts[1];
                let foreign = parts[2];
                let state = if parts[0] == "TCP" && parts.len() >= 5 { parts[3] } else { "STATELESS" };
                let pid = parts.last().copied().unwrap_or("0");
                let (remote_ip, remote_port) = foreign.rsplit_once(':').unwrap_or((foreign, "0"));
                rows.push(json!({
                    "protocol": parts[0],
                    "local_addr": local,
                    "remote_ip": remote_ip,
                    "remote_port": remote_port.parse::<i64>().unwrap_or(0),
                    "status": state,
                    "pid": pid
                }));
            }
        }
    }
    if let Ok(lock) = network_db_conn() {
        if let Ok(conn) = lock.lock() {
            for row in rows.iter().take(40) {
                let ip = row["remote_ip"].as_str().unwrap_or("");
                let rport = row["remote_port"].as_i64().unwrap_or(0);
                let status = row["status"].as_str().unwrap_or("");
                let pid = row["pid"].as_str().unwrap_or("0");
                if !ip.is_empty() && ip != "*" && ip != "0.0.0.0" {
                    let _ = conn.execute(
                        "INSERT INTO destinations (ip, domain, known) VALUES (?1, '', 0) ON CONFLICT(ip) DO UPDATE SET last_seen = CURRENT_TIMESTAMP",
                        [ip],
                    );
                    let _ = conn.execute(
                        "INSERT INTO connection_log (local_port, remote_ip, remote_port, process_name, status) VALUES (0, ?1, ?2, ?3, ?4)",
                        rusqlite::params![ip, rport, format!("pid:{pid}"), status],
                    );
                }
            }
        }
    }
    json!({ "ok": true, "connections": rows, "count": rows.len() })
}

fn handle_native_network_or_sherlock(method: &str, params: &Value) -> Option<Value> {
    match method {
        "network_get_connections" | "get_network_connections" => Some(list_os_connections()),
        "network_history" | "network_stats" | "network_apps" => {
            let Ok(lock) = network_db_conn() else {
                return Some(json!({ "ok": false, "error": "Database unavailable" }));
            };
            let Ok(conn) = lock.lock() else {
                return Some(json!({ "ok": false, "error": "Database lock failed" }));
            };
            let mut stmt = match conn.prepare(
                "SELECT timestamp, remote_ip, remote_port, process_name, status FROM connection_log ORDER BY id DESC LIMIT 100",
            ) {
                Ok(s) => s,
                Err(e) => return Some(json!({ "ok": false, "error": e.to_string() })),
            };
            let items: Vec<Value> = stmt
                .query_map([], |row| {
                    Ok(json!({
                        "timestamp": row.get::<_, String>(0)?,
                        "remote_ip": row.get::<_, String>(1)?,
                        "remote_port": row.get::<_, i64>(2)?,
                        "process_name": row.get::<_, String>(3)?,
                        "status": row.get::<_, String>(4)?
                    }))
                })
                .ok()
                .map(|rows| rows.filter_map(Result::ok).collect())
                .unwrap_or_default();
            Some(json!({ "ok": true, "history": items, "count": items.len() }))
        }
        "network_set_process_trust" | "network_manage_destinations" | "network_destination_status" => {
            let ip = params.get("ip").and_then(Value::as_str).unwrap_or("");
            let known = params.get("known").and_then(Value::as_bool).unwrap_or(true);
            if let Ok(lock) = network_db_conn() {
                if let Ok(conn) = lock.lock() {
                    let _ = conn.execute("UPDATE destinations SET known = ?1 WHERE ip = ?2", rusqlite::params![known, ip]);
                }
            }
            Some(json!({ "ok": true, "ip": ip, "known": known }))
        }
        "sherlock_search" => {
            let username = params.get("username").and_then(Value::as_str).unwrap_or("").trim();
            if username.is_empty() {
                return Some(json!({ "ok": false, "error": "Username is required" }));
            }
            let sites_res = dispatch_core_method("sherlock_get_sites", params).ok()?;
            let limit = params.get("limit").and_then(Value::as_u64).unwrap_or(24) as usize;
            let client = reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(4))
                .user_agent("FOSSEverything/2.0")
                .build()
                .ok()?;
            let mut found = Vec::new();
            let mut checked = 0usize;
            if let Some(arr) = sites_res.get("sites").and_then(Value::as_array) {
                for site in arr.iter().take(limit) {
                    let template = site["url"].as_str().unwrap_or("");
                    if !template.contains("{}") {
                        continue;
                    }
                    let target = template.replace("{}", username);
                    checked += 1;
                    let status = client.head(&target).send().map(|r| r.status().as_u16()).unwrap_or(0);
                    if (200..400).contains(&status) {
                        found.push(json!({ "site": site["name"], "url": target, "status": status }));
                    }
                }
            }
            Some(json!({ "ok": true, "username": username, "checked": checked, "found": found }))
        }
        "ocr_recognize_image" | "ocr_image" => {
            let b64 = params.get("bytes_b64").and_then(Value::as_str)?;
            let lang = params.get("language").and_then(Value::as_str).unwrap_or("eng");
            let raw = STANDARD.decode(b64.split(',').next_back().unwrap_or(b64).trim()).ok()?;
            let tmp_in = env::temp_dir().join(format!("foss_ocr_{}.png", std::process::id()));
            if fs::write(&tmp_in, &raw).is_err() {
                return Some(json!({ "ok": false, "error": "Failed to stage OCR image" }));
            }
            let out = new_cmd("tesseract")
                .arg(&tmp_in)
                .arg("stdout")
                .args(["-l", lang])
                .output();
            let _ = fs::remove_file(&tmp_in);
            match out {
                Ok(res) if res.status.success() => Some(json!({
                    "ok": true,
                    "text": String::from_utf8_lossy(&res.stdout).to_string(),
                    "engine": "tesseract-native"
                })),
                _ => None,
            }
        }
        _ => None,
    }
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
        }
    }
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut search = Some(cwd.as_path());
    while let Some(dir) = search {
        let worker_py = dir.join("app").join("worker.py");
        if worker_py.is_file() {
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
            return (py, vec![worker_py.to_string_lossy().into_owned()]);
        }
        search = dir.parent();
    }
    ("python".to_string(), vec!["app/worker.py".to_string()])
}

impl LazyWorkerState {
    fn invoke(&self, method: &str, params: &Value) -> Value {
        let Ok(mut guard) = self.inner.lock() else {
            return json!({ "ok": false, "code": "WorkerLock", "error": "Worker mutex poisoned" });
        };
        if guard.is_none() {
            let (prog, args) = find_worker_command();
            let mut cmd = new_cmd(&prog);
            cmd.args(&args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
            match cmd.spawn() {
                Ok(mut child) => {
                    if let (Some(si), Some(so)) = (child.stdin.take(), child.stdout.take()) {
                        *guard = Some(WorkerHandle { child, stdin: si, stdout: BufReader::new(so), next_id: 1 });
                    } else {
                        let _ = child.kill();
                        return json!({ "ok": false, "error": "Worker stdio pipe failure" });
                    }
                }
                Err(err) => {
                    return json!({ "ok": false, "error": format!("Optional worker unavailable ({prog}): {err}") });
                }
            }
        }
        let Some(handle) = guard.as_mut() else {
            return json!({ "ok": false, "error": "Worker missing" });
        };
        let req_id = handle.next_id;
        handle.next_id += 1;
        let payload = json!({ "id": req_id, "method": method, "params": params }).to_string() + "\n";
        if handle.stdin.write_all(payload.as_bytes()).is_err() || handle.stdin.flush().is_err() {
            *guard = None;
            return json!({ "ok": false, "error": "Failed to write to worker stdin" });
        }
        let mut line = String::new();
        match handle.stdout.read_line(&mut line) {
            Ok(0) | Err(_) => {
                *guard = None;
                json!({ "ok": false, "error": "Worker closed unexpectedly" })
            }
            Ok(_) => serde_json::from_str(&line).unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() })),
        }
    }

    fn shutdown(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mut handle) = guard.take() {
                let _ = handle.stdin.write_all(b"{\"method\":\"__shutdown__\"}\n");
                let _ = handle.stdin.flush();
                let _ = handle.child.kill();
            }
        }
    }
}

#[tauri::command]
fn foss_call(method: String, params: Value, worker: tauri::State<LazyWorkerState>) -> Value {
    match dispatch_core_method(&method, &params) {
        Ok(val) => val,
        Err(CoreError::DesktopRequired(_)) => {
            if let Some(native) = handle_native_network_or_sherlock(&method, &params) {
                return native;
            }
            worker.invoke(&method, &params)
        }
        Err(err) => json!({ "ok": false, "code": "CoreError", "error": err.to_string() }),
    }
}

fn run_self_test() -> i32 {
    let start = Instant::now();
    let probe = dispatch_core_method("encoding_base64_encode_text", &json!({ "text": "foss" }));
    let units_probe = dispatch_core_method("units_convert", &json!({ "value": 1.0, "from_unit": "km", "to_unit": "m" }));
    if probe.is_ok() && units_probe.is_ok() {
        let elapsed_ms = start.elapsed().as_millis();
        let report = json!({ "ok": true, "self_test": true, "engine": "foss-core-tauri", "elapsed_ms": elapsed_ms });
        let _ = writeln!(std::io::stdout(), "{report}");
        0
    } else {
        1
    }
}

fn handle_cli_flags(opts: &HostCliOptions) -> Option<i32> {
    if opts.show_help {
        let _ = writeln!(std::io::stdout(), "FOSSEverything Desktop v2.0.0 (--self-test | --version | --help)");
        return Some(0);
    }
    if opts.show_version {
        let _ = writeln!(std::io::stdout(), "FOSSEverything 2.0.0");
        return Some(0);
    }
    if opts.self_test {
        return Some(run_self_test());
    }
    None
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let opts = match parse_host_args(args) {
        Ok(parsed) => parsed,
        Err(err) => {
            let _ = writeln!(std::io::stderr(), "{err}");
            std::process::exit(2);
        }
    };
    attach_parent_console_if_needed(&opts);
    if let Some(code) = handle_cli_flags(&opts) {
        std::process::exit(code);
    }
    let _instance = match acquire_single_instance("org.dontkwo.fosseverything") {
        Ok(guard) => guard,
        Err(err) => {
            let _ = writeln!(std::io::stderr(), "{err}");
            std::process::exit(1);
        }
    };

    let worker_state = LazyWorkerState::default();
    let app = tauri::Builder::default()
        .manage(worker_state)
        .invoke_handler(tauri::generate_handler![foss_call])
        .build(tauri::generate_context!())
        .expect("Failed to build FOSSEverything Tauri shell");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<LazyWorkerState>() {
                state.shutdown();
            }
        }
    });
}
