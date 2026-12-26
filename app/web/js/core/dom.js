// DOM helper utilities and element creation functions.
window.FOSS = window.FOSS || {};

(function () {
  function el(tag, attrs, children) {
    var element = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          var v = attrs[k];
          if (k === "className") {
            element.className = v;
          } else if (k === "htmlFor") {
            element.setAttribute("for", String(v));
          } else if (k === "style") {
            if (typeof v === "string") {
              var styleRules = v.split(";");
              for (var ri = 0; ri < styleRules.length; ri++) {
                var rule = styleRules[ri].trim();
                if (!rule) continue;
                var colon = rule.indexOf(":");
                if (colon > 0) {
                  element.style.setProperty(rule.substring(0, colon).trim(), rule.substring(colon + 1).trim());
                }
              }
            } else if (typeof v === "object" && v !== null) {
              for (var sk in v) {
                if (Object.prototype.hasOwnProperty.call(v, sk)) {
                  var cssProp = sk.indexOf("-") >= 0 ? sk : sk.replace(/([A-Z])/g, "-$1").toLowerCase();
                  element.style.setProperty(cssProp, String(v[sk]));
                }
              }
            }
          } else if (k === "text") {
            element.textContent = v;
          } else if (k === "value") {
            element.value = v === null || v === undefined ? "" : String(v);
          } else if (k === "html") {
            element.replaceChildren();
            if (v) {
              var parsedHtml = new DOMParser().parseFromString(String(v), "text/html");
              while (parsedHtml.body.firstChild) {
                element.appendChild(document.importNode(parsedHtml.body.firstChild, true));
              }
            }
          } else if (k.indexOf("on") === 0 && typeof v === "function") {
            element.addEventListener(k.substring(2).toLowerCase(), v);
          } else if (v !== null && v !== undefined && v !== false) {
            element.setAttribute(k, v === true ? "" : v);
          }
        }
      }
    }
    if (children) {
      if (!Array.isArray(children)) children = [children];
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (!child) continue;
        if (typeof child === "string" || typeof child === "number") {
          element.appendChild(document.createTextNode(String(child)));
        } else if (child.nodeType) {
          element.appendChild(child);
        } else if (child.el && child.el.nodeType) {
          element.appendChild(child.el);
        }
      }
    }
    if (String(tag).toLowerCase() === "button" && !element.getAttribute("title")) {
      var fallbackTip = element.getAttribute("aria-label") || (element.textContent || "").trim() || element.getAttribute("data-testid") || "Action";
      if (fallbackTip) element.setAttribute("title", fallbackTip);
    }
    return element;
  }

  function svg(tag, attrs, parent) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag); // noqa: 26
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (parent) parent.appendChild(node);
    return node;
  }

  function append(parent, child) {
    if (!parent || !child) return;
    var pNode = parent.nodeType ? parent : (parent.el && parent.el.nodeType ? parent.el : null);
    var node = child.nodeType ? child : (child.el && child.el.nodeType ? child.el : null);
    if (pNode && node) pNode.appendChild(node);
  }

  function qs(selector, parent) {
    return (parent || document).querySelector(selector);
  }

  function qsa(selector, parent) {
    return Array.prototype.slice.call((parent || document).querySelectorAll(selector));
  }

  function on(target, event, handler) {
    if (target) {
      target.addEventListener(event, handler);
    }
  }

  // Prevent mouse wheel from inadvertently altering number inputs
  document.addEventListener("wheel", function (e) {
    if (e.target === document.activeElement && document.activeElement.type === "number" && !e.ctrlKey) {
      document.activeElement.blur();
    }
  }, { passive: true });

  function formatBytes(bytes) {
    var byteVal = Number(bytes) || 0;
    if (byteVal <= 0) return "0 B";
    var units = ["B", "KB", "MB", "GB"];
    var unitIdx = Math.min(Math.floor(Math.log(byteVal) / Math.log(1024)), units.length - 1);
    return (byteVal / Math.pow(1024, unitIdx)).toFixed(unitIdx === 0 ? 0 : 1) + " " + units[unitIdx];
  }

  function copyText(textValue) {
    var isMissing = textValue === null || textValue === undefined;
    var payload = String(isMissing ? "" : textValue);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(payload);
    }
    try {
      var tempArea = document.createElement("textarea");
      tempArea.value = payload;
      document.body.appendChild(tempArea);
      tempArea.select();
      document.execCommand("copy");
      document.body.removeChild(tempArea);
      return Promise.resolve();
    } catch (copyErr) {
      return Promise.reject(copyErr);
    }
  }

  function cssColorHex(varName) {
    var raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    var m = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(raw);
    if (!m) return raw;
    return "#" + [m[1], m[2], m[3]].map(function (n) {
      var h = Math.max(0, Math.min(255, parseInt(n, 10))).toString(16);
      return h.length === 1 ? "0" + h : h;
    }).join("");
  }

  window.FOSS.dom = {
    el: el,
    svg: svg,
    qs: qs,
    qsa: qsa,
    on: on,
    append: append,
    formatBytes: formatBytes,
    copyText: copyText,
    cssColorHex: cssColorHex
  };

  var NAMING_SCHEMES = [
    { value: "replace_ext", label: "Keep name + new ext (photo.ext)" },
    { value: "suffix", label: "Add suffix (photo_suffix.ext)" },
    { value: "prefix", label: "Add prefix (prefix_photo.ext)" },
    { value: "prefix_suffix", label: "Add prefix + suffix" },
    { value: "sequential", label: "Sequential numbers (1, 2, 3...)" },
    { value: "prefix_sequential", label: "Prefix + sequential (item_1, item_2...)" },
    { value: "stem_sequential", label: "Name + sequential (photo_1, photo_2...)" }
  ];

  function buildOutputFilename(sourcePath, targetExt, cfg) {
    var opts = cfg || {};
    var baseName = String(sourcePath || "output").split(/[/\\]/).pop() || "output";
    var dotIdx = baseName.lastIndexOf(".");
    var stem = (dotIdx > 0 ? baseName.substring(0, dotIdx) : baseName).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "output";
    var ext = String(targetExt || (dotIdx > 0 ? baseName.substring(dotIdx + 1) : "bin")).replace(/^\.+/, "").toLowerCase().replace(/[^a-z0-9._-]/g, "") || "bin";
    var cleanPrefix = String(opts.prefix || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    var cleanSuffix = String(opts.suffix || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    var startNum = parseInt(opts.start_index, 10) || 1;
    var seqNum = startNum + (parseInt(opts.index, 10) || 0);
    var pad = parseInt(opts.zero_pad, 10) || 0;
    var seqStr = String(seqNum);
    var totalCountVal = Math.max(1, parseInt(opts.total, 10) || 1);
    var autoPadLen = String(Math.max(1, startNum + totalCountVal - 1)).length;
    var targetWidth = pad < 0 ? autoPadLen : pad;
    if (targetWidth > 0) {
      while (seqStr.length < targetWidth) seqStr = "0" + seqStr;
    }
    var sch = String(opts.scheme || "replace_ext");
    var outBase = stem;
    if (sch === "suffix") {
      outBase = stem + (cleanSuffix || "_out");
    } else if (sch === "prefix") {
      outBase = cleanPrefix + stem;
    } else if (sch === "prefix_suffix") {
      outBase = cleanPrefix + stem + cleanSuffix;
    } else if (sch === "sequential") {
      outBase = seqStr;
    } else if (sch === "prefix_sequential") {
      outBase = (cleanPrefix || "item_") + seqStr;
    } else if (sch === "stem_sequential") {
      outBase = stem + "_" + seqStr;
    }
    outBase = outBase.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "output";
    return outBase + "." + ext;
  }

  function createNamingControls(opts) {
    var controlOpts = opts || {};
    var pfx = controlOpts.testidPrefix || "tool";
    var schemeSelect = el("select", {
      className: "select select-sm",
      "data-testid": pfx + "-naming-scheme",
      "aria-label": "Output naming scheme"
    }, NAMING_SCHEMES.map(function (s) {
      return el("option", { value: s.value, text: s.label, selected: s.value === (controlOpts.defaultScheme || "replace_ext") });
    }));

    var prefixInput = el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: controlOpts.defaultPrefix || "Prefix (e.g. item_)",
      value: controlOpts.defaultPrefix || "",
      "data-testid": pfx + "-naming-prefix",
      "aria-label": "Filename prefix"
    });

    var suffixInput = el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: controlOpts.defaultSuffix || "Suffix (e.g. _converted)",
      value: controlOpts.defaultSuffix || "",
      "data-testid": pfx + "-naming-suffix",
      "aria-label": "Filename suffix"
    });

    var padSelect = el("select", {
      className: "select select-sm",
      "data-testid": pfx + "-naming-pad",
      "aria-label": "Number padding"
    }, [
      el("option", { value: "0", text: "1, 2, 3" }),
      el("option", { value: "2", text: "01, 02, 03" }),
      el("option", { value: "3", text: "001, 002, 003" }),
      el("option", { value: "-1", text: "Auto pad" })
    ]);

    var previewBadge = el("span", {
      className: "text-xs text-muted font-mono",
      "data-testid": pfx + "-naming-preview",
      text: ""
    });

    function syncVisibility() {
      var s = schemeSelect.value;
      prefixInput.classList.toggle("hidden", ["prefix", "prefix_suffix", "prefix_sequential"].indexOf(s) < 0);
      suffixInput.classList.toggle("hidden", ["suffix", "prefix_suffix"].indexOf(s) < 0);
      padSelect.classList.toggle("hidden", ["sequential", "prefix_sequential", "stem_sequential"].indexOf(s) < 0);
    }

    function getConfig() {
      return {
        scheme: schemeSelect.value || "replace_ext",
        prefix: prefixInput.value || "",
        suffix: suffixInput.value || "",
        start_index: 1,
        zero_pad: parseInt(padSelect.value, 10) || 0
      };
    }

    var lastSample = controlOpts.samplePath || "photo.png";
    var lastExt = controlOpts.sampleExt || "jpg";
    var lastTotal = parseInt(controlOpts.total, 10) || 1;
    function updatePreview(samplePath, targetExt, totalCount) {
      if (samplePath) lastSample = samplePath;
      if (targetExt) lastExt = targetExt;
      if (typeof totalCount === "number" && totalCount > 0) lastTotal = totalCount;
      var cfg = getConfig();
      cfg.index = 0;
      cfg.total = lastTotal;
      previewBadge.textContent = "-> " + buildOutputFilename(lastSample, lastExt, cfg);
    }

    function notifyChange() {
      syncVisibility();
      updatePreview();
      if (typeof controlOpts.onChange === "function") controlOpts.onChange(getConfig());
    }

    schemeSelect.addEventListener("change", notifyChange);
    prefixInput.addEventListener("input", notifyChange);
    suffixInput.addEventListener("input", notifyChange);
    padSelect.addEventListener("change", notifyChange);
    syncVisibility();
    updatePreview();

    var rowEl = el("div", { className: "row gap-2 items-center flex-wrap" }, [
      el("span", { className: "text-xs text-muted nowrap", text: "Naming:" }),
      schemeSelect,
      prefixInput,
      suffixInput,
      padSelect,
      previewBadge
    ]);

    return {
      el: rowEl,
      schemeSelect: schemeSelect,
      prefixInput: prefixInput,
      suffixInput: suffixInput,
      padSelect: padSelect,
      getConfig: getConfig,
      updatePreview: updatePreview
    };
  }

  window.FOSS.outputNaming = {
    schemes: NAMING_SCHEMES,
    buildFilename: buildOutputFilename,
    createControls: createNamingControls
  };
})();
