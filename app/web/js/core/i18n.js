// Centralized UI localization catalogue and lookup helper.
window.FOSS = window.FOSS || {};

(function () {
  var currentLocale = "en";
  var catalogs = {
    en: {
      "app.name": "FOSSEverything",
      "nav.home": "Home",
      "nav.settings": "Settings",
      "common.open": "Open",
      "common.save": "Save",
      "common.cancel": "Cancel",
      "common.close": "Close",
      "common.apply": "Apply",
      "common.reset": "Reset",
      "common.done": "Done",
      "common.processing": "Processing...",
      "settings.title": "Settings",
      "settings.theme": "Theme",
      "settings.scale": "Interface Scale",
      "pdf.protect.title": "Encrypt PDF with Password",
      "pdf.unlock.title": "Remove PDF Password",
      "pdf.sign.title": "Sign PDF with Certificate (PKCS#12 / PFX)",
      "pdf.sign.verify_title": "Verify PDF Signatures",
      "pdf.sign.button": "Sign PDF",
      "pdf.sign.verify_button": "Verify Signatures"
    }
  };

  function registerCatalog(locale, entries) {
    if (!locale || !entries || typeof entries !== "object") return;
    var existing = catalogs[locale] || {};
    for (var key in entries) {
      if (Object.prototype.hasOwnProperty.call(entries, key)) {
        existing[key] = String(entries[key]);
      }
    }
    catalogs[locale] = existing;
  }

  function setLocale(locale) {
    if (typeof locale === "string" && locale.trim()) {
      currentLocale = locale.trim();
    }
    return currentLocale;
  }

  function getLocale() {
    return currentLocale;
  }

  function t(key, fallbackOrParams, params) {
    var active = catalogs[currentLocale] || {};
    var base = catalogs.en || {};
    var fallback = typeof fallbackOrParams === "string" ? fallbackOrParams : "";
    var vars = typeof fallbackOrParams === "object" && fallbackOrParams !== null ? fallbackOrParams : params;
    var text = active[key] || base[key] || fallback || key;
    if (vars && typeof vars === "object") {
      for (var name in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, name)) {
          text = text.replace(new RegExp("\\{" + name + "\\}", "g"), String(vars[name]));
        }
      }
    }
    return text;
  }

  window.FOSS.i18n = {
    t: t,
    setLocale: setLocale,
    getLocale: getLocale,
    registerCatalog: registerCatalog,
    getCatalog: function (locale) {
      return Object.assign({}, catalogs[locale || currentLocale] || {});
    }
  };
  window.FOSS.t = t;
})();
