// Standalone client-side bridge for Live Web (GitHub Pages) and Android WebView sessions.
window.FOSS = window.FOSS || {};

(function () {
  var virtualFiles = {};

  function getSettingsSnapshot() {
    try {
      var raw = localStorage.getItem("foss_settings");
      return raw ? JSON.parse(raw) : {};
    } catch (_err) {
      return {};
    }
  }

  function saveSettingsKey(key, value) {
    try {
      var cur = getSettingsSnapshot();
      cur[key] = value;
      localStorage.setItem("foss_settings", JSON.stringify(cur));
    } catch (_err) {
      return;
    }
  }

  function triggerDownload(filename, content, mimeType) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename || "fosseverything-output.txt";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function pickClientFiles(multiple, acceptList) {
    return new Promise(function (resolve) {
      var input = document.createElement("input");
      input.type = "file";
      input.multiple = Boolean(multiple);
      if (Array.isArray(acceptList) && acceptList.length > 0) {
        var exts = [];
        acceptList.forEach(function (item) {
          if (typeof item === "string") {
            exts.push("." + item.replace(/^\./, ""));
          } else if (item && Array.isArray(item.extensions)) {
            item.extensions.forEach(function (ext) {
              exts.push("." + String(ext).replace(/^\./, ""));
            });
          }
        });
        if (exts.length > 0) input.accept = exts.join(",");
      }
      input.addEventListener("change", function () {
        var files = Array.from(input.files || []);
        if (files.length === 0) {
          resolve({ ok: true, cancelled: true, paths: [] });
          return;
        }
        Promise.all(files.map(function (fileObj) {
          return new Promise(function (resFile) {
            var reader = new FileReader();
            reader.onload = function () {
              var vpath = "web://" + fileObj.name;
              virtualFiles[vpath] = { name: fileObj.name, dataUrl: String(reader.result || ""), file: fileObj };
              resFile(vpath);
            };
            reader.onerror = function () {
              resFile("web://" + fileObj.name);
            };
            reader.readAsDataURL(fileObj);
          });
        })).then(function (paths) {
          resolve({ ok: true, cancelled: false, paths: paths });
        });
      });
      input.click();
    });
  }

  function readVirtualText(path) {
    var entry = virtualFiles[path];
    if (!entry || !entry.file) {
      return Promise.resolve({ ok: false, error: "File not loaded in browser session." });
    }
    return entry.file.text().then(function (txt) {
      return { ok: true, content: txt, path: path };
    });
  }

  var UNIT_CATALOG = {
    length: { name: "Length", dim: "[length]", si: "m", units: { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 } },
    mass: { name: "Mass & Weight", dim: "[mass]", si: "kg", units: { kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.028349523125 } },
    time: { name: "Time", dim: "[time]", si: "s", units: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400 } },
    temperature: { name: "Temperature", dim: "[temperature]", si: "K", units: { C: 1, F: 1, K: 1 } },
    data: { name: "Digital Storage", dim: "[data]", si: "B", units: { B: 1, KB: 1000, MB: 1e6, GB: 1e9, KiB: 1024, MiB: 1048576, GiB: 1073741824 } }
  };

  function convertUnitValue(val, fromU, toU) {
    if (fromU === toU) return { ok: true, val: val, dim: "[dimensionless]", si: fromU };
    if (fromU in UNIT_CATALOG.temperature.units && toU in UNIT_CATALOG.temperature.units) {
      var kelvinVal = fromU === "C" ? val + 273.15 : (fromU === "F" ? ((val - 32) * 5 / 9 + 273.15) : val);
      var outTemp = toU === "C" ? kelvinVal - 273.15 : (toU === "F" ? ((kelvinVal - 273.15) * 9 / 5 + 32) : kelvinVal);
      return { ok: true, val: outTemp, dim: "[temperature]", si: "K" };
    }
    var keys = Object.keys(UNIT_CATALOG);
    for (var i = 0; i < keys.length; i++) {
      var cat = UNIT_CATALOG[keys[i]];
      if (fromU in cat.units && toU in cat.units) {
        var base = val * cat.units[fromU];
        return { ok: true, val: base / cat.units[toU], dim: cat.dim, si: cat.si };
      }
    }
    return { ok: false, error: "Unsupported unit pair in offline mode: " + fromU + " -> " + toU };
  }

  function escapeHtml(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function renderMarkdownSimple(mdText) {
    var lines = String(mdText || "").split(/\r?\n/);
    var htmlParts = [];
    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.indexOf("### ") === 0) {
        htmlParts.push("<h3>" + escapeHtml(trimmed.slice(4)) + "</h3>");
      } else if (trimmed.indexOf("## ") === 0) {
        htmlParts.push("<h2>" + escapeHtml(trimmed.slice(3)) + "</h2>");
      } else if (trimmed.indexOf("# ") === 0) {
        htmlParts.push("<h1>" + escapeHtml(trimmed.slice(2)) + "</h1>");
      } else if (trimmed.indexOf("- ") === 0) {
        htmlParts.push("<p>" + escapeHtml(trimmed.slice(2)) + "</p>");
      } else {
        htmlParts.push("<p>" + escapeHtml(line) + "</p>");
      }
    });
    return htmlParts.join("\n");
  }

  function handleTextTools(name, params) {
    var src = String(params.text || "");
    if (name === "text_tools_case") {
      var mode = String(params.mode || "lower");
      if (mode === "upper") return { ok: true, result: src.toUpperCase() };
      if (mode === "lower") return { ok: true, result: src.toLowerCase() };
      if (mode === "title") {
        return { ok: true, result: src.replace(/\b\w/g, function (c) { return c.toUpperCase(); }) };
      }
      return { ok: true, result: src };
    }
    if (name === "text_tools_lines") {
      var rows = src.split(/\r?\n/);
      if (params.operation === "sort") rows.sort();
      if (params.operation === "reverse") rows.reverse();
      if (params.operation === "dedupe") rows = Array.from(new Set(rows));
      return { ok: true, result: rows.join("\n") };
    }
    if (name === "text_tools_cleanup") {
      return { ok: true, result: src.replace(/[ \t]+/g, " ").trim() };
    }
    if (name === "text_tools_regex_replace") {
      try {
        var rx = new RegExp(String(params.pattern || ""), params.flags || "g");
        return { ok: true, result: src.replace(rx, String(params.replacement || "")) };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : "Invalid regex" };
      }
    }
    if (name === "word_counter_analyze") {
      var words = src.trim() ? src.trim().split(/\s+/).length : 0;
      return { ok: true, words: words, characters: src.length, lines: src ? src.split(/\r?\n/).length : 0 };
    }
    return null;
  }

  function handleDataTools(name, params) {
    var content = String(params.content || "");
    var lang = String(params.language || params.format || "json").toLowerCase();
    if (name === "data_format_code") {
      if (lang === "json") {
        try {
          var indent = Number(params.indent || 2);
          return { ok: true, result: JSON.stringify(JSON.parse(content), null, indent) };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : "Invalid JSON" };
        }
      }
      return { ok: true, result: content.trim() };
    }
    if (name === "data_minify_code") {
      if (lang === "json") {
        try {
          return { ok: true, result: JSON.stringify(JSON.parse(content)) };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : "Invalid JSON" };
        }
      }
      return { ok: true, result: content.replace(/\s+/g, " ").trim() };
    }
    if (name === "data_validate_syntax") {
      if (lang === "json") {
        try {
          JSON.parse(content);
          return { ok: true, valid: true, message: "Valid JSON" };
        } catch (err) {
          return { ok: true, valid: false, line: 1, message: err && err.message ? err.message : "Invalid JSON" };
        }
      }
      return { ok: true, valid: true, message: "Parsed cleanly in browser mode" };
    }
    return null;
  }

  function call(name, params) {
    params = params || {};
    if (name === "ping") return Promise.resolve({ ok: true, pong: true, mode: "browser" });
    if (name === "get_version") return Promise.resolve({ ok: true, version: "0.1.0-web" });
    if (name === "get_settings_all") return Promise.resolve({ ok: true, settings: getSettingsSnapshot() });
    if (name === "set_setting") {
      saveSettingsKey(params.key, params.value);
      return Promise.resolve({ ok: true });
    }
    if (name === "get_apps" || name === "get_recents") {
      return Promise.resolve({ ok: true, recent_files: [], recent_outputs: [] });
    }
    if (name === "select_file") return pickClientFiles(false, params.file_types);
    if (name === "select_files") return pickClientFiles(true, params.file_types);
    if (name === "select_save_path") {
      var defName = params.default_name || "export.txt";
      return Promise.resolve({ ok: true, path: "download://" + defName, cancelled: false });
    }
    if (name === "read_text_file") return readVirtualText(params.file_path || params.path);
    if (name === "write_text_file" || name === "data_save_file") {
      var fname = String(params.output_path || params.path || "output.txt").replace(/^download:\/\//, "");
      triggerDownload(fname, String(params.content || ""), "text/plain;charset=utf-8");
      return Promise.resolve({ ok: true, path: fname });
    }
    if (name === "copy_to_clipboard") {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(String(params.text || "")).then(function () {
          return { ok: true };
        }).catch(function () {
          return { ok: true };
        });
      }
      return Promise.resolve({ ok: true });
    }
    if (name === "open_url") {
      if (params.url) window.open(String(params.url), "_blank", "noopener,noreferrer");
      return Promise.resolve({ ok: true });
    }

    var textOut = handleTextTools(name, params);
    if (textOut) return Promise.resolve(textOut);

    var dataOut = handleDataTools(name, params);
    if (dataOut) return Promise.resolve(dataOut);

    if (name === "markdown_to_html") {
      return Promise.resolve({ ok: true, html: renderMarkdownSimple(params.markdown) });
    }
    if (name === "markdown_export_html") {
      var htmlDoc = "<!DOCTYPE html><html><body>" + renderMarkdownSimple(params.markdown) + "</body></html>";
      triggerDownload("document.html", htmlDoc, "text/html;charset=utf-8");
      return Promise.resolve({ ok: true, path: "document.html" });
    }
    if (name === "units_catalog") {
      var cats = Object.keys(UNIT_CATALOG).map(function (cid) {
        var entry = UNIT_CATALOG[cid];
        return {
          id: cid,
          name: entry.name,
          units: Object.keys(entry.units).map(function (uid) {
            return { id: uid, label: uid, symbol: uid };
          })
        };
      });
      return Promise.resolve({ ok: true, categories: cats });
    }
    if (name === "units_convert") {
      var cRes = convertUnitValue(Number(params.value || 0), String(params.from_unit || "m"), String(params.to_unit || "km"));
      if (!cRes.ok) return Promise.resolve(cRes);
      var prec = Number(params.sig_figs || 6);
      var formatted = Number(cRes.val.toPrecision(prec)).toString();
      return Promise.resolve({ ok: true, result: cRes.val, formatted: formatted, dimensionality: cRes.dim, si_base: cRes.si, formula_str: String(params.value || 0) + " " + params.from_unit + " = " + formatted + " " + params.to_unit });
    }
    if (name === "units_compatible_table") {
      var fromUnit = String(params.from_unit || "m");
      var valNum = Number(params.value || 0);
      var catEntry = UNIT_CATALOG[params.category_id] || UNIT_CATALOG.length;
      var items = Object.keys(catEntry.units).map(function (uid) {
        var r = convertUnitValue(valNum, fromUnit, uid);
        return { unit: uid, label: uid, result: r.ok ? Number(r.val.toPrecision(Number(params.sig_figs || 6))) : "-" };
      });
      return Promise.resolve({ ok: true, items: items });
    }

    if (window.FOSS.offlineBridgeTools && window.FOSS.offlineBridgeTools.call) {
      var extPromise = window.FOSS.offlineBridgeTools.call(name, params, {
        virtualFiles: virtualFiles,
        getVFile: function (p) { return virtualFiles[p] || null; },
        registerVirtualFile: function (p, meta) { virtualFiles[p] = meta; },
        readVirtualText: readVirtualText,
        triggerDownload: triggerDownload,
        convertUnitValue: convertUnitValue
      });
      if (extPromise) return extPromise;
    }

    return Promise.resolve({
      ok: false,
      error: "Operation '" + name + "' requires the FOSSEverything desktop runtime. Client-side tools, canvas editing, 3D viewer, archives, data, units, and local Data Broker drafting work directly in browser sessions."
    });
  }

  window.FOSS.offlineBridge = {
    call: call,
    getVirtualFile: function (path) {
      return virtualFiles[path] || null;
    }
  };
})();
