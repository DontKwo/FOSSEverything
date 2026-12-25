// Main application bootstrapper and testing harness hooks.
window.FOSS = window.FOSS || {};

(function () {
  function boot() {
    window.FOSS.theme.init();
    window.FOSS.shortcuts.init();
    window.FOSS.dropzone.init();
    window.FOSS.tooltips.init();
    if (window.FOSS.resizer) window.FOSS.resizer.init();

    // Prevent mousewheel scrolling from accidentally altering focused number inputs.
    document.addEventListener("wheel", function () {
      var active = document.activeElement;
      if (active && active.tagName === "INPUT" && active.type === "number") {
        active.blur();
      }
    }, { passive: true });

    // Check collapsed sidebar and minimized topbar settings
    var initAppEl = document.querySelector(".app");
    if (initAppEl) {
      if (window.FOSS.store.get("sidebar_collapsed", false)) {
        initAppEl.classList.add("sidebar-rail");
      }
      if (window.FOSS.store.get("topbar_minimized", false)) {
        initAppEl.classList.add("topbar-minimized");
      }
    }

    // Initial route: render configured startup workspace immediately on DOM ready
    var launchPaths = Array.isArray(window.__FOSS_LAUNCH_PATHS__) ? window.__FOSS_LAUNCH_PATHS__.filter(Boolean) : [];
    var initialView = window.FOSS.store.get("startup_view", "home") || "home";
    window.FOSS.router.open(initialView);
    if (launchPaths.length > 0) {
      openPaths(launchPaths);
    }

    // Asynchronously synchronize settings from Python backend
    window.FOSS.store.loadAll().then(function () {
      window.FOSS.theme.init();
      var rootEl = document.querySelector(".app");
      if (rootEl) {
        rootEl.classList.toggle("sidebar-rail", Boolean(window.FOSS.store.get("sidebar_collapsed", false)));
        rootEl.classList.toggle("topbar-minimized", Boolean(window.FOSS.store.get("topbar_minimized", false)));
      }
      var loadedStartup = window.FOSS.store.get("startup_view", "home") || "home";
      if (loadedStartup !== "home" && window.FOSS.router.getActiveView() === "home") {
        window.FOSS.router.open(loadedStartup);
      }
      window.FOSS.ready = true;
      if (Boolean(window.FOSS.store.get("auto_check_updates", false))) {
        window.FOSS.api("updates_check", { confirm: true }, { silent: true }).then(function (upd) {
          if (upd && upd.ok && upd.update_available && upd.latest_version && window.FOSS.toast) {
            window.FOSS.toast.show("Update v" + upd.latest_version + " is available in Settings > Updates.", "info");
          }
        });
      }
    }).catch(function () {
      window.FOSS.ready = true;
    });
  }

  function listStates() {
    var states = [
      { view: "home", state: "default" },
      { view: "home", state: "empty-search" },
      { view: "palette", state: "open" },
      { view: "settings", state: "appearance" },
      { view: "settings", state: "home" },
      { view: "settings", state: "models" },
      { view: "settings", state: "keybindings" },
      { view: "settings", state: "shell" },
      { view: "settings", state: "privacy" },
      { view: "settings", state: "updates" },
      { view: "settings", state: "about" },
      { view: "modal", state: "confirm" },
      { view: "toast", state: "stack" },
      { view: "sidebar", state: "rail" }
    ];

    var tools = window.FOSS.router.getRegisteredTools();
    tools.forEach(function (t) {
      var tabs = t.tabs || [];
      if (tabs.length === 0) {
        states.push({ view: t.id, state: "default" });
      } else {
        tabs.forEach(function (tb) {
          states.push({ view: t.id, state: tb.id });
        });
      }
    });

    return states;
  }

  function openState(view, state) {
    if (view === "home") {
      window.FOSS.router.open("home");
      if (state === "empty-search") {
        var input = document.querySelector(".home-search-input");
        if (input) {
          input.value = "xyznonexistentquery";
          input.dispatchEvent(new Event("input"));
        }
      }
    } else if (view === "palette") {
      window.FOSS.palette.open();
    } else if (view === "settings") {
      window.FOSS.router.open("settings", state);
    } else if (view === "modal") {
      window.FOSS.confirm({
        title: "Test Confirmation",
        message: "Verifying modal dialog presentation.",
        persistent: true
      });
    } else if (view === "toast") {
      window.FOSS.toast.show("Sample info toast notification", "info");
      window.FOSS.toast.show("Sample success message", "success");
      window.FOSS.toast.show("Sample error message", "error");
    } else if (view === "sidebar" && state === "rail") {
      var appEl = document.querySelector(".app");
      if (appEl) appEl.classList.add("sidebar-rail");
    } else {
      window.FOSS.router.open(view, state);
    }
  }

  function selfTest(expectedApiNames) {
    var findings = typeof window.__audit === "function" ? window.__audit() : [];
    var missingApi = [];

    var requiredApis = [
      "ping", "get_apps", "get_tooltips", "get_setting", "set_setting",
      "get_settings_all", "reset_settings", "reset_settings_defaults",
      "select_file", "select_files", "select_folder", "select_save_path",
      "read_text_file", "write_text_file", "open_path", "open_folder",
      "copy_to_clipboard", "toggle_fullscreen", "route_file", "get_recents",
      "clear_recents", "get_version", "job_start", "job_poll", "job_cancel",
      "metadata_inspect", "updates_check", "updates_install"
    ];

    var combinedApis = [];
    var seen = {};
    requiredApis.concat(Array.isArray(expectedApiNames) ? expectedApiNames : []).forEach(function (name) {
      if (typeof name === "string" && name && !seen[name]) {
        seen[name] = true;
        combinedApis.push(name);
      }
    });

    if (window.pywebview && window.pywebview.api) {
      combinedApis.forEach(function (name) {
        if (typeof window.pywebview.api[name] !== "function") {
          missingApi.push(name);
        }
      });
    }

    return {
      ready: Boolean(window.FOSS.ready),
      findings: findings,
      missing_api: missingApi,
      checked_api_count: combinedApis.length
    };
  }

  function openPaths(paths, mode) {
    if (paths && paths.length > 0) {
      if (mode === "ocr") {
        window.FOSS.router.open("ocr").then(function () {
          var tool = window.FOSS.router.getTool ? window.FOSS.router.getTool("ocr") : null;
          if (tool && tool.onFiles) {
            tool.onFiles(paths, window.FOSS.router.createContext("ocr"));
          }
        });
      } else {
        window.FOSS.router.routeFiles(paths);
      }
    }
  }

  window.FOSS.ready = false;
  window.FOSS.listStates = listStates;
  window.FOSS.openState = openState;
  window.FOSS.selfTest = selfTest;
  window.FOSS.openPaths = openPaths;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
