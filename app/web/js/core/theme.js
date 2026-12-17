// Theme and UI scale management.
window.FOSS = window.FOSS || {};

(function () {
  var MIN_UI_SCALE = 0.50;
  var MAX_UI_SCALE = 2.50;
  var STEP_UI_SCALE = 0.05;
  var saveScaleTimer = null;
  var hudTimer = null;
  var hudEl = null;

  function detectSystemTheme() {
    try {
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
        return "light";
      }
    } catch (e) {
      return "dark";
    }
    return "dark";
  }

  function resolveInitialTheme() {
    var saved = window.FOSS.store.get("theme", null);
    if (typeof saved === "string" && saved.trim()) {
      return saved;
    }
    return detectSystemTheme();
  }

  function init() {
    var theme = resolveInitialTheme();
    var scale = window.FOSS.store.get("ui_scale", 1.0);
    setTheme(theme, false);
    setScale(scale, false);

    var customColors = window.FOSS.store.get("custom_colors", {});
    if (customColors && typeof customColors === "object") {
      applyCustomColors(customColors, false);
    }
  }

  function setTheme(themeName, persist) {
    document.documentElement.setAttribute("data-theme", themeName);
    if (persist !== false) {
      window.FOSS.store.set("theme", themeName);
    }
  }

  function applyScale(scaleVal) {
    var parsed = parseFloat(scaleVal);
    if (isNaN(parsed)) parsed = 1.0;
    var rounded = Math.round(parsed * 20) / 20;
    var clamped = Math.max(MIN_UI_SCALE, Math.min(MAX_UI_SCALE, rounded));
    document.documentElement.style.setProperty("--ui-scale", String(clamped));
    return clamped;
  }

  function setScale(scaleVal, persist) {
    var clamped = applyScale(scaleVal);
    if (persist !== false) {
      window.FOSS.store.set("ui_scale", clamped);
    }
    updateSettingsUi(clamped);
    return clamped;
  }

  function stepScale(deltaSteps) {
    var current = parseFloat(document.documentElement.style.getPropertyValue("--ui-scale"));
    if (isNaN(current) || current <= 0) current = 1.0;
    var next = Math.round((current + deltaSteps * STEP_UI_SCALE) * 20) / 20;
    var clamped = applyScale(next);

    if (saveScaleTimer) clearTimeout(saveScaleTimer);
    saveScaleTimer = setTimeout(function () {
      window.FOSS.store.set("ui_scale", clamped);
    }, 180);

    updateSettingsUi(clamped);
    showZoomHud(clamped);
    return clamped;
  }

  function updateSettingsUi(val) {
    var slider = document.getElementById("settings-scale-slider");
    if (slider) slider.value = String(val);
    var label = document.getElementById("settings-scale-value");
    if (label) label.textContent = Math.round(val * 100) + "%";
  }

  function showZoomHud(val) {
    if (!hudEl) {
      hudEl = document.createElement("div");
      hudEl.id = "zoom-hud";
      hudEl.setAttribute("data-decorative", "true");
      hudEl.className = "zoom-hud";
      document.body.appendChild(hudEl);
    }
    hudEl.textContent = "Zoom: " + Math.round(val * 100) + "%";
    hudEl.classList.add("visible");

    if (hudTimer) clearTimeout(hudTimer);
    hudTimer = setTimeout(function () {
      if (hudEl) hudEl.classList.remove("visible");
    }, 900);
  }

  function applyCustomColors(colorsMap, persist) {
    if (!colorsMap) return;
    for (var k in colorsMap) {
      if (Object.prototype.hasOwnProperty.call(colorsMap, k)) {
        document.documentElement.style.setProperty(k, colorsMap[k]);
      }
    }
    if (persist !== false) {
      window.FOSS.store.set("custom_colors", colorsMap);
    }
  }

  function tokenColor(name) {
    return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  window.FOSS.theme = {
    init: init,
    setTheme: setTheme,
    detectSystemTheme: detectSystemTheme,
    resolveInitialTheme: resolveInitialTheme,
    setScale: setScale,
    applyScale: applyScale,
    stepScale: stepScale,
    applyCustomColors: applyCustomColors,
    tokenColor: tokenColor,
    MIN_SCALE: MIN_UI_SCALE,
    MAX_SCALE: MAX_UI_SCALE,
    STEP_SCALE: STEP_UI_SCALE,
    FALLBACK_CARD: { start: "#1e293b", end: "#0f172a", text: "#94a3b8" },
    COLORS: { white: "#ffffff", black: "#000000", selection: "#3b82f6" },
    MARKDOWN_PREVIEW: {
      dark: { bg: "#13171a", fg: "#f0f2f5", border: "#363d44", codeBg: "#1c2127", link: "#bf5700" },
      light: { bg: "#ffffff", fg: "#1f2328", border: "#d0d7de", codeBg: "#f6f8fa", link: "#0969da" },
      muted: "#888",
      alert: { note: "#0969da", tip: "#1a7f37", important: "#8250df", warning: "#9a6700", caution: "#cf222e" }
    }
  };

  // Immediate theme application to prevent unstyled flash
  try {
    var immediateTheme = resolveInitialTheme();
    document.documentElement.setAttribute("data-theme", immediateTheme);
  } catch (e) {
    document.documentElement.setAttribute("data-theme", detectSystemTheme());
  }
})();
