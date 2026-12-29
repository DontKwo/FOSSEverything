// Data Broker Remover: local-first opt-out & deletion requests powered by gary23w/f-ck_data_brokers.
window.FOSS = window.FOSS || {};

(function () {
  var cachedSummary = null;
  var selectedRequestRef = "";
  var burnerAcknowledged = false;

  var US_STATE_CODES = {
    "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA",
    "colorado": "CO", "connecticut": "CT", "delaware": "DE", "district of columbia": "DC",
    "florida": "FL", "georgia": "GA", "hawaii": "HI", "idaho": "ID", "illinois": "IL",
    "indiana": "IN", "iowa": "IA", "kansas": "KS", "kentucky": "KY", "louisiana": "LA",
    "maine": "ME", "maryland": "MD", "massachusetts": "MA", "michigan": "MI", "minnesota": "MN",
    "mississippi": "MS", "missouri": "MO", "montana": "MT", "nebraska": "NE", "nevada": "NV",
    "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
    "north carolina": "NC", "north dakota": "ND", "ohio": "OH", "oklahoma": "OK",
    "oregon": "OR", "pennsylvania": "PA", "rhode island": "RI", "south carolina": "SC",
    "south dakota": "SD", "tennessee": "TN", "texas": "TX", "utah": "UT", "vermont": "VT",
    "virginia": "VA", "washington": "WA", "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY"
  };
  var CA_PROV_CODES = {
    "alberta": "AB", "british columbia": "BC", "manitoba": "MB", "new brunswick": "NB",
    "newfoundland and labrador": "NL", "nova scotia": "NS", "northwest territories": "NT",
    "nunavut": "NU", "ontario": "ON", "prince edward island": "PE", "quebec": "QC",
    "saskatchewan": "SK", "yukon": "YT"
  };
  var STATE_TO_PLACE = {
    "CA": "california", "CO": "colorado", "CT": "connecticut", "DE": "delaware", "FL": "florida",
    "IN": "indiana", "IA": "iowa", "KY": "kentucky", "MD": "maryland", "MN": "minnesota",
    "MT": "montana", "NE": "nebraska", "NH": "new_hampshire", "NJ": "new_jersey", "OR": "oregon",
    "RI": "rhode_island", "TN": "tennessee", "TX": "texas", "UT": "utah", "VA": "virginia"
  };
  var COUNTRY_ALIASES = {
    "united states": "US", "united states of america": "US", "usa": "US", "u.s.": "US", "u.s.a.": "US",
    "canada": "CA", "united kingdom": "GB", "uk": "GB", "great britain": "GB",
    "australia": "AU", "germany": "DE", "france": "FR", "switzerland": "CH",
    "brazil": "BR", "mexico": "MX", "japan": "JP", "india": "IN", "south africa": "ZA"
  };

  function normalizeCountryCode(raw) {
    var clean = String(raw || "").trim();
    if (!clean) return "";
    var low = clean.toLowerCase();
    if (COUNTRY_ALIASES[low]) return COUNTRY_ALIASES[low];
    return clean.length <= 3 ? clean.toUpperCase() : clean;
  }

  function normalizeRegionCode(raw, countryCode) {
    var clean = String(raw || "").trim();
    if (!clean) return "";
    var low = clean.toLowerCase();
    if (CA_PROV_CODES[low]) return CA_PROV_CODES[low];
    if (US_STATE_CODES[low]) return US_STATE_CODES[low];
    var cc = normalizeCountryCode(countryCode || "US");
    if ((cc === "US" || cc === "CA" || !cc) && clean.length === 2 && /^[a-z]{2}$/i.test(clean)) {
      return clean.toUpperCase();
    }
    return clean;
  }

  function formatSinglePhone(raw) {
    var clean = String(raw || "").trim();
    if (!clean) return { ok: true, value: "" };
    if (/[a-zA-Z]/.test(clean)) {
      return { ok: false, error: "Phone numbers cannot contain letters (" + clean + "). Use digits with country code and hyphens (10-digit US/CA or +country code)." };
    }
    var digits = clean.replace(/\D/g, "");
    if (clean.charAt(0) === "+") {
      if (digits.length === 11 && digits.charAt(0) === "1") {
        return { ok: true, value: "+1-" + digits.slice(1, 4) + "-" + digits.slice(4, 7) + "-" + digits.slice(7) };
      }
      if (digits.length >= 7 && digits.length <= 15) {
        return { ok: true, value: "+" + digits };
      }
      return { ok: false, error: "Phone '" + clean + "' must have 7-15 digits with country code and hyphens." };
    }
    if (digits.length === 10) {
      return { ok: true, value: "+1-" + digits.slice(0, 3) + "-" + digits.slice(3, 6) + "-" + digits.slice(6) };
    }
    if (digits.length === 11 && digits.charAt(0) === "1") {
      return { ok: true, value: "+1-" + digits.slice(1, 4) + "-" + digits.slice(4, 7) + "-" + digits.slice(7) };
    }
    return { ok: false, error: "Phone '" + clean + "' needs 10 digits or a +country code with hyphens." };
  }

  function formatPhoneList(raw) {
    var parts = String(raw || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var parsed = formatSinglePhone(parts[i]);
      if (!parsed.ok) return parsed;
      out.push(parsed.value);
    }
    return { ok: true, values: out, text: out.join(", ") };
  }

  function formatDobIso(raw) {
    var clean = String(raw || "").trim();
    if (!clean) return { ok: true, value: "" };
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return { ok: true, value: clean };
    var mSlash = clean.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
    if (mSlash) {
      return { ok: true, value: mSlash[1] + "-" + ("0" + mSlash[2]).slice(-2) + "-" + ("0" + mSlash[3]).slice(-2) };
    }
    var mUs = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (mUs && parseInt(mUs[1], 10) <= 12 && parseInt(mUs[2], 10) <= 31) {
      return { ok: true, value: mUs[3] + "-" + ("0" + mUs[1]).slice(-2) + "-" + ("0" + mUs[2]).slice(-2) };
    }
    return { ok: false, error: "Date of birth must use YYYY-MM-DD (e.g. 1990-05-14)." };
  }

  function validateAliasesList(raw) {
    var parts = String(raw || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].split(/\s+/).length < 2) {
        return { ok: false, error: "Former name/alias '" + parts[i] + "' must be a full name (First + Last), not a single nickname." };
      }
    }
    return { ok: true, values: parts };
  }

  function syncTooltip(el) {
    if (!el || !el._dbTooltipDesc) return;
    var currentText = el.tagName === "SELECT"
      ? (el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : el.value)
      : (el.value || "");
    var pieces = [];
    if (String(currentText).trim()) {
      pieces.push("Current value: " + String(currentText).trim());
    }
    pieces.push(el._dbTooltipDesc);
    if (el._dbTooltipFmt) {
      pieces.push("Format: " + el._dbTooltipFmt);
    }
    var targetAttr = el.hasAttribute("data-foss-title") ? "data-foss-title" : "title";
    el.setAttribute(targetAttr, pieces.join(" | "));
  }

  function attachLiveTooltip(el, desc, formatSpec) {
    if (!el) return el;
    el._dbTooltipDesc = desc || "";
    el._dbTooltipFmt = formatSpec || "";
    syncTooltip(el);
    if (!el._dbTooltipBound) {
      el._dbTooltipBound = true;
      el.addEventListener("input", function () { syncTooltip(el); });
      el.addEventListener("change", function () { syncTooltip(el); });
      el.addEventListener("blur", function () { syncTooltip(el); });
    }
    return el;
  }

  function appendTextWithLinks(parentEl, rawText) {
    var text = String(rawText || "");
    var urlRe = /https?:\/\/[^\s<>"')\]]+/gi;
    var lastIdx = 0;
    var match;
    while ((match = urlRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        parentEl.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      }
      var cleanUrl = match[0].replace(/[.,;:!?]+$/, "");
      var trailing = match[0].slice(cleanUrl.length);
      var anchor = window.FOSS.dom.el("a", {
        href: cleanUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "db-inline-link",
        text: cleanUrl,
        onClick: function (ev) {
          var targetHref = cleanUrl;
          if (window.FOSS && window.FOSS.runtime && window.FOSS.runtime.desktop) {
            ev.preventDefault();
            window.FOSS.api("open_url", { url: targetHref });
          }
        }
      });
      parentEl.appendChild(anchor);
      if (trailing) parentEl.appendChild(document.createTextNode(trailing));
      lastIdx = match.index + match[0].length;
    }
    if (lastIdx < text.length) {
      parentEl.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    return parentEl;
  }

  function buildLiveDisclosurePreviewText(payload) {
    var p = payload || {};
    var stdLines = [];
    var smartLines = [];
    var incNames = (p.names || []).filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); });
    if (incNames.length) stdLines.push("Name(s) searched: " + incNames.join("; "));
    var incEmails = (p.emails || []).filter(function (x) { return x && x.role !== "reply_only" && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); });
    if (incEmails.length) stdLines.push("Email(s) to remove: " + incEmails.join("; "));
    var incPhones = (p.phones || []).filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); });
    if (incPhones.length) stdLines.push("Phone(s) to erase (DO NOT CALL OR TEXT): " + incPhones.join("; "));
    var incLocs = (p.locations || []).filter(function (x) { return x && x.include !== false && (x.city || x.region || x.country); }).map(function (x) { return [x.city, x.region, x.country].filter(Boolean).join(", "); });
    if (incLocs.length) stdLines.push("Location(s): " + incLocs.join(" | "));
    var incStreets = (p.street_addresses || []).filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); });
    var sMode = p.street_mode || "smart";
    if (incStreets.length && sMode !== "never") {
      if (sMode === "always") {
        stdLines.push("Street Address(es): " + incStreets.join(" | "));
      } else {
        smartLines.push("Street Address(es): " + incStreets.join(" | "));
      }
    }
    var dMode = p.dob_mode || "smart";
    if (p.date_of_birth && dMode !== "never") {
      if (dMode === "always") {
        stdLines.push("Date of birth: " + String(p.date_of_birth).trim());
      } else {
        smartLines.push("Date of birth: " + String(p.date_of_birth).trim());
      }
    }
    var out = [];
    if (stdLines.length) {
      out.push("Standard requests (sent to all matching brokers):\n" + stdLines.join("\n"));
    }
    if (smartLines.length) {
      out.push("Smart verification ONLY (withheld from mass emails; sent only when a form or broker requires it):\n" + smartLines.join("\n"));
    }
    if (p.email) {
      out.push(p.reply_only ? ("Burner reply-to ONLY (never searched): " + p.email) : ("Reply email: " + p.email));
    }
    return out.length ? out.join("\n\n") : "Fill in your Name, Burner Email, and details above to preview exactly what brokers receive.";
  }

  var FALLBACK_JURISDICTIONS = [
    { key: "california", label: "California (CCPA / CPRA & Delete Act)", deadline_days: 45 },
    { key: "colorado", label: "Colorado (CPA)", deadline_days: 45 },
    { key: "connecticut", label: "Connecticut (CTDPA)", deadline_days: 45 },
    { key: "delaware", label: "Delaware (DPDPA)", deadline_days: 45 },
    { key: "florida", label: "Florida (FDBR)", deadline_days: 45 },
    { key: "indiana", label: "Indiana (ICDPA)", deadline_days: 45 },
    { key: "iowa", label: "Iowa (ICDPA)", deadline_days: 90 },
    { key: "kentucky", label: "Kentucky (KCDPA)", deadline_days: 45 },
    { key: "maryland", label: "Maryland (MODPA)", deadline_days: 45 },
    { key: "minnesota", label: "Minnesota (MCDPA)", deadline_days: 45 },
    { key: "montana", label: "Montana (MTCDPA)", deadline_days: 45 },
    { key: "nebraska", label: "Nebraska (NDPA)", deadline_days: 45 },
    { key: "new_hampshire", label: "New Hampshire (NHPA)", deadline_days: 45 },
    { key: "new_jersey", label: "New Jersey (NJDPA)", deadline_days: 45 },
    { key: "oregon", label: "Oregon (OCPA & Data Broker Registry)", deadline_days: 45 },
    { key: "rhode_island", label: "Rhode Island (RIDTPPA)", deadline_days: 45 },
    { key: "tennessee", label: "Tennessee (TIPA)", deadline_days: 45 },
    { key: "texas", label: "Texas (TDPSA & Data Broker Registry)", deadline_days: 45 },
    { key: "utah", label: "Utah (UCPA)", deadline_days: 45 },
    { key: "virginia", label: "Virginia (VCDPA)", deadline_days: 45 },
    { key: "us_other", label: "Other US state (no state comprehensive privacy law)", deadline_days: 30 },
    { key: "quebec", label: "Quebec", deadline_days: 30 },
    { key: "canada_other", label: "Canada, outside Quebec", deadline_days: 30 },
    { key: "eu", label: "European Union, Norway, Iceland or Liechtenstein", deadline_days: 30 },
    { key: "uk", label: "United Kingdom", deadline_days: 30 },
    { key: "australia", label: "Australia", deadline_days: 30 },
    { key: "other", label: "Anywhere else", deadline_days: 30 }
  ];

  function fetchSummary() {
    return window.FOSS.api("data_brokers_summary", {}, { silent: true }).then(function (res) {
      if (res && res.ok !== false) {
        cachedSummary = res;
      }
      return cachedSummary || {};
    });
  }

  function renderProfileTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-profile-page");
    var placeDirty = false;
    var syncingSwitches = false;
    var previewTextareaEl = null;

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-status",
      text: "Local automated data removal with email-only replies via your burner inbox. Not legal advice; broker compliance and deletion results are not guaranteed."
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "data_brokers-error"
    }, [
      window.FOSS.icons.el("alert", 16),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function showError(msg) {
      var s = errorBanner.querySelector(".banner-msg");
      if (s) s.textContent = msg;
      errorBanner.classList.remove("hidden");
    }

    function clearError() {
      errorBanner.classList.add("hidden");
    }

    var fieldValidationMsg = window.FOSS.dom.el("div", {
      className: "db-field-err hidden",
      "data-testid": "data_brokers-field-error",
      text: ""
    });

    function setInlineError(inputEl, msg) {
      if (inputEl) inputEl.classList.toggle("db-input-invalid", Boolean(msg));
      if (msg) {
        fieldValidationMsg.textContent = msg;
        fieldValidationMsg.classList.remove("hidden");
      } else {
        fieldValidationMsg.textContent = "";
        fieldValidationMsg.classList.add("hidden");
      }
    }

    // Core burner inbox & residence law
    var emailInput = attachLiveTooltip(window.FOSS.dom.el("input", {
      type: "email",
      className: "input input-sm",
      placeholder: "burner@domain.com",
      "data-testid": "data_brokers-email-input",
      "aria-label": "Dedicated burner email address"
    }), "Dedicated burner inbox used strictly for replies.", "Valid email");

    var placeSelect = attachLiveTooltip(window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "data_brokers-place-select",
      "aria-label": "Your State or Country Privacy Law"
    }), "Select your legal residence to apply its privacy statute and deadline.", "Jurisdiction");
    FALLBACK_JURISDICTIONS.forEach(function (j) {
      placeSelect.appendChild(window.FOSS.dom.el("option", { value: j.key, text: j.label }));
    });
    placeSelect.value = "us_other";

    // Unified repeatable data models (identical controls for current & past entries)
    var nameRows = [{ value: "", kind: "legal", include: true }];
    var emailRows = [{ value: "", include: true }];
    var locationRows = [{ city: "", region: "", country: "", include: true }];
    var phoneRows = [{ value: "", include: true }];
    var streetRows = [{ value: "", include: true }];

    var nameListHost = window.FOSS.dom.el("div", { className: "db-list-stack", "data-testid": "data_brokers-name-list" });
    var emailListHost = window.FOSS.dom.el("div", { className: "db-list-stack", "data-testid": "data_brokers-email-list" });
    var locationListHost = window.FOSS.dom.el("div", { className: "db-list-stack", "data-testid": "data_brokers-location-list" });
    var phoneListHost = window.FOSS.dom.el("div", { className: "db-list-stack", "data-testid": "data_brokers-phone-list" });
    var streetListHost = window.FOSS.dom.el("div", { className: "db-list-stack", "data-testid": "data_brokers-street-list" });

    var replyOnlySwitch = window.FOSS.components.switch({
      testid: "data_brokers-reply-only",
      label: "Keep burner email reply-only",
      checked: true,
      onChange: function () { updateLiveDisclosureBox(); }
    });
    attachLiveTooltip(replyOnlySwitch.el, "Never lists your burner inbox as an identifier to search.", "Recommended ON");

    var includePhoneChk = window.FOSS.components.switch({
      testid: "data_brokers-include-phone",
      label: "Erase phones (forbid calls/texts)",
      checked: true,
      onChange: function () {
        var nextState = includePhoneChk.isChecked();
        phoneRows.forEach(function (pr) { pr.include = nextState; });
        updateLiveDisclosureBox();
      }
    });
    attachLiveTooltip(includePhoneChk.el, "On by default: sends entered numbers for removal while strictly forbidding calls or SMS.", "Recommended ON");

    var streetModeSelect = attachLiveTooltip(window.FOSS.dom.el("select", {
      className: "select select-sm db-mode-select",
      "data-testid": "data_brokers-street-mode",
      "aria-label": "Street address sharing rule"
    }, [
      window.FOSS.dom.el("option", { value: "smart", text: "Addresses: Smart (Only if needed)" }),
      window.FOSS.dom.el("option", { value: "always", text: "Addresses: Always share" }),
      window.FOSS.dom.el("option", { value: "never", text: "Addresses: Never share" })
    ]), "Smart keeps home addresses hidden from random marketing brokers and shares them only with property/people-search forms or replies that need them.", "Smart default");
    streetModeSelect.value = "smart";
    streetModeSelect.addEventListener("change", function () { updateLiveDisclosureBox(); });

    var dobInput = attachLiveTooltip(window.FOSS.dom.el("input", {
      type: "date",
      className: "input input-sm",
      "data-testid": "data_brokers-dob-input",
      "aria-label": "Date of birth"
    }), "Birth date matches age-disambiguated listings when needed.", "YYYY-MM-DD");

    var dobModeSelect = attachLiveTooltip(window.FOSS.dom.el("select", {
      className: "select select-sm db-mode-select",
      "data-testid": "data_brokers-dob-mode",
      "aria-label": "Date of birth sharing rule"
    }, [
      window.FOSS.dom.el("option", { value: "smart", text: "Birthdate: Smart (Only if needed)" }),
      window.FOSS.dom.el("option", { value: "always", text: "Birthdate: Always share" }),
      window.FOSS.dom.el("option", { value: "never", text: "Birthdate: Never share" })
    ]), "Smart keeps your birthdate out of generic bulk emails and provides it only to background/credit/DROP forms or verification replies that require it.", "Smart default");
    dobModeSelect.value = "smart";
    dobModeSelect.addEventListener("change", function () { updateLiveDisclosureBox(); });

    var businessSwitch = window.FOSS.components.switch({
      testid: "data_brokers-business-toggle",
      label: "Include workplace / B2B directories (ZoomInfo, Apollo, Lusha)",
      checked: true,
      onChange: function (checked) {
        if (syncingSwitches) return;
        window.FOSS.api("data_brokers_set_business", { enabled: checked }).then(function () {
          refreshView(true);
        });
      }
    });
    attachLiveTooltip(businessSwitch.el, "Removes your job title, work email, and company phone from B2B sales and recruiter databases. Turn off only if you want cold sales/recruiter outreach.", "Default ON");

    function updateLiveDisclosureBox() {
      if (previewTextareaEl) {
        previewTextareaEl.value = buildLiveDisclosurePreviewText(buildProfilePayload());
      }
    }

    function createRemoveRowBtn(titleTxt, messageTxt, btnTitle, labelText, testId, onConfirm) {
      var attrs = {
        title: btnTitle,
        type: "button",
        className: "btn btn-ghost btn-sm",
        text: labelText || "Remove",
        onClick: function () {
          window.FOSS.dialogs.confirm(messageTxt, titleTxt).then(function (okDel) {
            if (!okDel) return;
            onConfirm();
            updateLiveDisclosureBox();
          });
        }
      };
      if (testId) attrs["data-testid"] = testId;
      return attachLiveTooltip(window.FOSS.dom.el("button", attrs), btnTitle, "Action");
    }

    function renderNameRows() {
      nameListHost.replaceChildren();
      if (!nameRows.length) nameRows.push({ value: "", kind: "legal", include: true });
      nameRows.forEach(function (row, idx) {
        var inp = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: row.value || "",
          placeholder: idx === 0 ? "First Last" : "Former or alias name",
          "data-testid": idx === 0 ? "data_brokers-name-input" : ("data_brokers-name-input-" + idx),
          "aria-label": idx === 0 ? "Full legal name" : ("Former or alias name " + (idx + 1))
        }), idx === 0 ? "Full legal name sent to locate your records." : "Full former name, maiden name, or alias (2+ words).", "First Last");
        inp.addEventListener("input", function () {
          row.value = inp.value;
          setInlineError(inp, "");
          updateLiveDisclosureBox();
        });
        inp.addEventListener("blur", function () {
          var clean = String(inp.value || "").trim();
          if (idx > 0 && clean && clean.split(/\s+/).length < 2) {
            setInlineError(inp, "Alias '" + clean + "' must be a full First Last name, not one word.");
          } else {
            setInlineError(inp, "");
          }
        });
        var children = [inp];
        if (idx > 0) {
          children.push(createRemoveRowBtn("Remove Name", "Remove this name entry?", "Remove this name entry", "Remove", "", function () {
            nameRows.splice(idx, 1);
            renderNameRows();
          }));
        }
        nameListHost.appendChild(window.FOSS.dom.el("div", { className: "db-street-row" }, children));
      });
    }

    function renderEmailRows() {
      emailListHost.replaceChildren();
      if (!emailRows.length) emailRows.push({ value: "", include: true });
      emailRows.forEach(function (row, idx) {
        var inp = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "email",
          className: "input input-sm",
          value: row.value || "",
          placeholder: idx === 0 ? "you@example.com" : "old.email@example.com",
          "data-testid": idx === 0 ? "data_brokers-email2-input" : ("data_brokers-email2-input-" + idx),
          "aria-label": idx === 0 ? "Real email address to remove" : ("Additional email to remove " + (idx + 1))
        }), "Personal or old email address you want brokers to erase.", "Valid email");
        inp.addEventListener("input", function () {
          row.value = inp.value;
          setInlineError(inp, "");
          updateLiveDisclosureBox();
        });
        inp.addEventListener("blur", function () {
          var v = String(inp.value || "").trim();
          if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) {
            setInlineError(inp, "Enter a valid email address (example: name@domain.com).");
          } else {
            setInlineError(inp, "");
          }
        });
        var children = [inp];
        if (idx > 0) {
          children.push(createRemoveRowBtn("Remove Email", "Remove this email entry?", "Remove this email address entry", "Remove", "", function () {
            emailRows.splice(idx, 1);
            renderEmailRows();
          }));
        }
        emailListHost.appendChild(window.FOSS.dom.el("div", { className: "db-street-row" }, children));
      });
    }

    function renderLocationRows() {
      locationListHost.replaceChildren();
      if (!locationRows.length) locationRows.push({ city: "", region: "", country: "", include: true });
      locationRows.forEach(function (row, idx) {
        var cityIn = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: row.city || "",
          placeholder: "City",
          "data-testid": idx === 0 ? "data_brokers-city-input" : ("data_brokers-city-input-" + idx),
          "aria-label": idx === 0 ? "City" : ("Past or additional city " + (idx + 1))
        }), "Current or past city.", "City name");
        var regIn = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: row.region || "",
          placeholder: "State (TX)",
          "data-testid": idx === 0 ? "data_brokers-region-input" : ("data_brokers-region-input-" + idx),
          "aria-label": idx === 0 ? "Region" : ("Past or additional state " + (idx + 1))
        }), "2-letter US state or Canadian province code.", "2-letter code");
        var cntryIn = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: row.country || "",
          placeholder: "Country (US)",
          "data-testid": idx === 0 ? "data_brokers-country-input" : ("data_brokers-country-input-" + idx),
          "aria-label": idx === 0 ? "Country" : ("Past or additional country " + (idx + 1))
        }), "2-letter ISO country code.", "2-letter code");

        cityIn.addEventListener("input", function () {
          row.city = cityIn.value;
          updateLiveDisclosureBox();
        });
        regIn.addEventListener("input", function () {
          row.region = regIn.value;
          setInlineError(regIn, "");
          updateLiveDisclosureBox();
        });
        regIn.addEventListener("blur", function () {
          var normR = normalizeRegionCode(regIn.value, cntryIn.value || "US");
          row.region = normR;
          if (normR !== regIn.value) {
            regIn.value = normR;
            syncTooltip(regIn);
          }
          var cc = normalizeCountryCode(cntryIn.value || "US");
          if ((!cc || cc === "US" || cc === "CA") && normR && !/^[A-Z]{2}$/.test(normR)) {
            setInlineError(regIn, "Use 2-letter US/CA abbreviation (e.g. TX, CA, ON) instead of '" + normR + "'.");
          } else {
            setInlineError(regIn, "");
          }
          if (idx === 0 && (!cc || cc === "US") && STATE_TO_PLACE[normR] && !placeDirty) {
            placeSelect.value = STATE_TO_PLACE[normR];
            syncTooltip(placeSelect);
            renderLawDetails(cachedSummary || {}, placeSelect.value);
          }
          updateLiveDisclosureBox();
        });
        cntryIn.addEventListener("input", function () {
          row.country = cntryIn.value;
          setInlineError(cntryIn, "");
          updateLiveDisclosureBox();
        });
        cntryIn.addEventListener("blur", function () {
          var normC = normalizeCountryCode(cntryIn.value);
          row.country = normC;
          if (normC !== cntryIn.value) {
            cntryIn.value = normC;
            syncTooltip(cntryIn);
          }
          updateLiveDisclosureBox();
        });

        var rowChildren = [cityIn, regIn, cntryIn];
        rowChildren.push(createRemoveRowBtn(
          idx > 0 ? "Remove Location" : "Clear Location",
          idx > 0 ? "Remove this location row?" : "Clear this location row?",
          idx > 0 ? "Remove this location entry" : "Clear this location row",
          idx > 0 ? "Remove" : "Clear",
          "",
          function () {
            if (idx > 0) {
              locationRows.splice(idx, 1);
            } else {
              locationRows[0] = { city: "", region: "", country: "", include: true };
            }
            renderLocationRows();
          }
        ));
        locationListHost.appendChild(window.FOSS.dom.el("div", { className: "db-loc-row" }, rowChildren));
      });
    }

    function renderPhoneRows() {
      phoneListHost.replaceChildren();
      if (!phoneRows.length) phoneRows.push({ value: "", include: includePhoneChk.isChecked() });
      phoneRows.forEach(function (row, idx) {
        var phIn = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "tel",
          className: "input input-sm",
          value: row.value || "",
          placeholder: "10-digit or +code",
          "data-testid": idx === 0 ? "data_brokers-phones-input" : ("data_brokers-phones-input-" + idx),
          "aria-label": idx === 0 ? "Phone numbers to erase" : ("Additional phone number " + (idx + 1))
        }), "10-digit or +country number to delete. Letters forbid calls or SMS.", "10 digits or +code");
        phIn.addEventListener("input", function () {
          row.value = phIn.value;
          setInlineError(phIn, "");
          updateLiveDisclosureBox();
        });
        phIn.addEventListener("blur", function () {
          var parsed = formatSinglePhone(phIn.value);
          if (!parsed.ok) {
            setInlineError(phIn, parsed.error);
            return;
          }
          setInlineError(phIn, "");
          row.value = parsed.value;
          if (parsed.value !== phIn.value) {
            phIn.value = parsed.value;
            syncTooltip(phIn);
          }
          if (parsed.value && !includePhoneChk.isChecked()) {
            includePhoneChk.setChecked(true);
            phoneRows.forEach(function (pr) { pr.include = true; });
          }
          updateLiveDisclosureBox();
        });
        var rowChildren = [phIn];
        if (idx > 0) {
          rowChildren.push(createRemoveRowBtn("Remove Phone", "Remove this phone entry?", "Remove this phone number entry", "Remove", "", function () {
            phoneRows.splice(idx, 1);
            renderPhoneRows();
          }));
        }
        phoneListHost.appendChild(window.FOSS.dom.el("div", { className: "db-street-row" }, rowChildren));
      });
    }

    function renderStreetRows() {
      streetListHost.replaceChildren();
      if (!streetRows.length) {
        streetRows.push({ value: "", include: streetModeSelect.value !== "never" });
      }
      streetRows.forEach(function (row, idx) {
        var addrIn = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: row.value || "",
          placeholder: "123 Main St, City, ST ZIP",
          "data-testid": idx === 0 ? "data_brokers-street-input" : ("data_brokers-street-input-" + idx),
          "aria-label": idx === 0 ? "Street Address to Search" : ("Additional Street Address " + (idx + 1))
        }), "Current or past full street address for home-listing removal.", "Street, City, ST ZIP");
        var rowChk = attachLiveTooltip(window.FOSS.dom.el("input", {
          type: "checkbox",
          checked: Boolean(row.include),
          "data-testid": "data_brokers-street-include-" + idx,
          "aria-label": "Include street address " + (idx + 1)
        }), "Allow Smart/Always sharing for this street address.", "Checkbox");
        addrIn.addEventListener("input", function () {
          row.value = addrIn.value;
          if (addrIn.value.trim() && !row._userToggled) {
            row.include = true;
            rowChk.checked = true;
            if (streetModeSelect.value === "never") streetModeSelect.value = "smart";
          }
          updateLiveDisclosureBox();
        });
        rowChk.addEventListener("change", function () {
          row._userToggled = true;
          row.include = rowChk.checked;
          if (rowChk.checked && streetModeSelect.value === "never") {
            streetModeSelect.value = "smart";
          }
          updateLiveDisclosureBox();
        });
        var remBtn = createRemoveRowBtn(
          "Remove Street Address",
          "Remove this street address entry?",
          "Confirm and remove or clear this street address row",
          streetRows.length > 1 ? "Remove" : "Clear",
          "data_brokers-street-remove-" + idx,
          function () {
            if (streetRows.length > 1) {
              streetRows.splice(idx, 1);
            } else {
              streetRows[0] = { value: "", include: false };
            }
            renderStreetRows();
          }
        );
        streetListHost.appendChild(window.FOSS.dom.el("div", { className: "db-street-row" }, [
          addrIn,
          window.FOSS.dom.el("label", { className: "row gap-1 text-xs cursor-pointer" }, [
            rowChk,
            document.createTextNode("Include")
          ]),
          remBtn
        ]));
      });
    }

    var addNameBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Add a former or alias full name",
      type: "button",
      className: "btn btn-ghost btn-sm",
      "data-testid": "data_brokers-add-name-btn",
      text: "+ Add Name",
      onClick: function () {
        nameRows.push({ value: "", kind: "former", include: true });
        renderNameRows();
      }
    }), "Add maiden, married, or former full names.", "Button");

    var addEmailBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Add another personal email to delete",
      type: "button",
      className: "btn btn-ghost btn-sm",
      "data-testid": "data_brokers-add-email-btn",
      text: "+ Add Email",
      onClick: function () {
        emailRows.push({ value: "", include: true });
        renderEmailRows();
      }
    }), "Add extra real or legacy email addresses to purge.", "Button");

    var addLocationBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Add a past or additional city, state, and country",
      type: "button",
      className: "btn btn-ghost btn-sm",
      "data-testid": "data_brokers-add-location-btn",
      text: "+ Add Location",
      onClick: function () {
        locationRows.push({ city: "", region: "", country: "", include: true });
        renderLocationRows();
      }
    }), "Add past cities, states, and countries using the same fields.", "Button");

    var addPhoneBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Add another phone number to remove",
      type: "button",
      className: "btn btn-ghost btn-sm",
      "data-testid": "data_brokers-add-phone-btn",
      text: "+ Add Phone",
      onClick: function () {
        phoneRows.push({ value: "", include: includePhoneChk.isChecked() });
        renderPhoneRows();
      }
    }), "Add another current or former phone number.", "Button");

    var addStreetBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Add another current or former street address to erase",
      type: "button",
      className: "btn btn-ghost btn-sm",
      "data-testid": "data_brokers-add-street-btn",
      text: "+ Add Address",
      onClick: function () {
        streetRows.push({ value: "", include: true });
        if (streetModeSelect.value === "never") streetModeSelect.value = "smart";
        renderStreetRows();
      }
    }), "Add another current or past street address.", "Button");

    renderNameRows();
    renderEmailRows();
    renderLocationRows();
    renderPhoneRows();
    renderStreetRows();

    emailInput.addEventListener("input", updateLiveDisclosureBox);
    dobInput.addEventListener("change", function () {
      if (dobInput.value && dobModeSelect.value === "never") {
        dobModeSelect.value = "smart";
      }
      updateLiveDisclosureBox();
    });

    function ensureBurnerConfirmedOrPrompt(summaryData) {
      var addr = String(emailInput.value || "").trim();
      if (!addr || addr.indexOf("@") === -1) {
        showError("Create and enter a dedicated Burner Email first before saving or sending.");
        return Promise.resolve(false);
      }
      var ms = (summaryData && summaryData.mail_settings) || {};
      var alreadyVerified = Boolean((summaryData && summaryData.wizard_completed) || burnerAcknowledged);
      if (alreadyVerified && replyOnlySwitch.isChecked()) {
        return Promise.resolve(true);
      }
      var ackChk = window.FOSS.dom.el("input", { type: "checkbox", checked: false });
      var connectNowBtn = window.FOSS.dom.el("button", {
        type: "button",
        className: "btn btn-primary btn-sm",
        title: "Open guided Gmail, Yahoo, or iCloud burner mailbox setup",
        text: "Connect & Test Burner Email Setup...",
        onClick: function () {
          if (window.FOSS.dialogs && window.FOSS.dialogs.closeAll) window.FOSS.dialogs.closeAll();
          openSetupWizardDialog(cachedSummary || {});
        }
      });
      var modalBody = window.FOSS.dom.el("div", { className: "stack-sm" }, [
        window.FOSS.dom.el("div", { className: "banner warning text-xs", text: "Make sure '" + addr + "' is a dedicated BURNER email, NOT your personal or work inbox." }),
        window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "You are about to email up to 600+ data brokers. Always use a separate free email made only for removals so brokers never learn your real inbox or spam you. Letters also instruct every broker NEVER to call or text you - reply ONLY to this burner address." }),
        window.FOSS.dom.el("div", { className: "row gap-2" }, [connectNowBtn]),
        window.FOSS.dom.el("label", { className: "row gap-2 text-xs items-center cursor-pointer" }, [
          ackChk,
          window.FOSS.dom.el("span", { text: "I confirm '" + addr + "' is a dedicated burner email used ONLY for broker replies." })
        ])
      ]);
      return window.FOSS.dialogs.custom({
        title: "Burner Email Required",
        content: modalBody,
        confirmText: "Confirm Burner Email",
        testid: "data_brokers-burner-modal"
      }).then(function (okPressed) {
        if (!okPressed || !ackChk.checked) {
          if (okPressed && !ackChk.checked) {
            window.FOSS.toast.show("Check the box confirming this is a dedicated burner email, or connect one in Setup.", "error");
          }
          return false;
        }
        burnerAcknowledged = true;
        replyOnlySwitch.setChecked(true);
        return true;
      });
    }

    function buildProfilePayload() {
      var namesList = [];
      nameRows.forEach(function (nr, idx) {
        var nv = String(nr.value || "").trim();
        if (nv || idx === 0) {
          namesList.push({ value: nv, kind: idx === 0 ? "legal" : "former", include: true });
        }
      });
      var isBurner = replyOnlySwitch.isChecked();
      var emailsList = [{
        value: emailInput.value,
        role: isBurner ? "reply_only" : "search",
        include: !isBurner
      }];
      emailRows.forEach(function (er) {
        var ev = String(er.value || "").trim();
        if (ev) emailsList.push({ value: ev, role: "search", include: true });
      });
      var locsList = [];
      locationRows.forEach(function (lr, idx) {
        var lc = String(lr.city || "").trim();
        var lCountry = normalizeCountryCode(lr.country || (idx > 0 && locationRows[0] ? locationRows[0].country : ""));
        var lRegion = normalizeRegionCode(lr.region || "", lCountry || "US");
        if (lc || lRegion || lCountry || idx === 0) {
          locsList.push({ city: lc, region: lRegion, country: lCountry, kind: idx === 0 ? "current" : "past", include: true });
        }
      });
      var phonesList = [];
      var phoneOn = includePhoneChk.isChecked();
      phoneRows.forEach(function (pr) {
        var parsed = formatSinglePhone(pr.value);
        var pv = parsed.ok ? parsed.value : String(pr.value || "").trim();
        if (pv) phonesList.push({ value: pv, include: phoneOn });
      });
      var streetPayload = [];
      var sMode = streetModeSelect.value || "smart";
      var masterStreetInc = sMode !== "never";
      streetRows.forEach(function (sr) {
        var sv = String(sr.value || "").trim();
        if (sv) {
          streetPayload.push({ value: sv, include: Boolean(sr.include && masterStreetInc) });
        }
      });
      var primaryStreet = streetPayload.length ? streetPayload[0].value : "";
      var primaryLoc = locsList[0] || { city: "", region: "", country: "" };
      var primaryEmail2 = emailRows[0] ? String(emailRows[0].value || "").trim() : "";
      var dobRes = formatDobIso(dobInput.value);
      var dMode = dobModeSelect.value || "smart";
      return {
        name: namesList[0] ? namesList[0].value : "",
        email: emailInput.value,
        email2: primaryEmail2,
        city: primaryLoc.city,
        region: primaryLoc.region,
        country: primaryLoc.country,
        place: placeSelect.value || "us_other",
        reply_only: isBurner,
        names: namesList,
        emails: emailsList,
        locations: locsList,
        phones: phonesList,
        street_addresses: streetPayload,
        street_address: primaryStreet,
        street_mode: sMode,
        include_street_address: sMode === "always" ? true : (sMode === "never" ? false : undefined),
        date_of_birth: dobRes.ok ? dobRes.value : dobInput.value,
        dob_mode: dMode,
        include_date_of_birth: dMode === "always" ? true : (dMode === "never" ? false : undefined)
      };
    }

    function validateInputsBeforeSave() {
      for (var ni = 1; ni < nameRows.length; ni++) {
        var nVal = String(nameRows[ni].value || "").trim();
        if (nVal && nVal.split(/\s+/).length < 2) {
          return "Former name '" + nVal + "' must be a full First Last name, not a single nickname.";
        }
      }
      for (var li = 0; li < locationRows.length; li++) {
        var lRow = locationRows[li];
        var lCountry = normalizeCountryCode(lRow.country || "US");
        var lRegion = normalizeRegionCode(lRow.region || "", lCountry);
        if ((lCountry === "US" || lCountry === "CA" || !lCountry) && lRegion && !/^[A-Z]{2}$/.test(lRegion)) {
          return "Use the 2-letter US state or Canadian province abbreviation (e.g. TX, CA, ON) instead of '" + lRegion + "'.";
        }
      }
      for (var pi = 0; pi < phoneRows.length; pi++) {
        var pRes = formatSinglePhone(phoneRows[pi].value);
        if (!pRes.ok) return pRes.error;
      }
      var dobCheck = formatDobIso(dobInput.value);
      if (!dobCheck.ok) return dobCheck.error;
      return "";
    }

    var saveBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Save Profile & Apply Law",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-save-profile-btn",
      text: "Save Profile & Apply Law",
      onClick: function () {
        clearError();
        var fmtErr = validateInputsBeforeSave();
        if (fmtErr) {
          showError(fmtErr);
          return;
        }
        ensureBurnerConfirmedOrPrompt(cachedSummary || {}).then(function (confirmedBurner) {
          if (!confirmedBurner) return;
          window.FOSS.api("data_brokers_save_profile", buildProfilePayload()).then(function (res) {
            if (res.ok === false) {
              showError(res.error || "Failed to save profile");
              return;
            }
            placeDirty = false;
            window.FOSS.toast.show("Profile & privacy law saved locally", "success");
            refreshView();
          });
        });
      }
    }), "Validate formats, lock burner privacy, and apply your jurisdiction statute.", "Button");

    var maxDefaultsBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Apply recommended defaults for utmost privacy and maximum removal coverage",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-max-defaults-btn",
      text: "Max Privacy Defaults",
      onClick: function () {
        replyOnlySwitch.setChecked(true);
        includePhoneChk.setChecked(true);
        phoneRows.forEach(function (r) { r.include = true; });
        streetModeSelect.value = "smart";
        streetRows.forEach(function (r) { if (String(r.value || "").trim()) r.include = true; });
        renderStreetRows();
        dobModeSelect.value = "smart";
        businessSwitch.setChecked(true);
        window.FOSS.api("data_brokers_set_business", { enabled: true }).then(function () {
          return window.FOSS.api("data_brokers_save_mail_settings", { again_days: 180, delay_seconds: 1 });
        }).then(function () {
          updateLiveDisclosureBox();
          window.FOSS.toast.show("Applied max protection defaults (smart address/DOB, erase phones ON, B2B ON, 180d cycle)", "success");
          refreshView(true);
        });
      }
    }), "Sets highest privacy & removal defaults (burner reply-only, B2B enabled, no phone calls/texts, 180d re-check).", "Preset");

    var wizardBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
      title: "Connect & Test Burner Email (Gmail / Yahoo / iCloud)",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-rerun-setup-btn",
      text: "Connect Burner Email...",
      onClick: function () {
        openSetupWizardDialog(cachedSummary || {});
      }
    }), "Configure Gmail, Yahoo, or iCloud SMTP/IMAP ports and test login safely without sending.", "Dialog");

    function openSetupWizardDialog(summaryData) {
      var ms = (summaryData && summaryData.mail_settings) || {};
      var smtpHostIn = window.FOSS.dom.el("input", { type: "text", className: "input input-sm", value: ms.smtp_host || "", placeholder: "Auto-detected for Gmail/Yahoo/iCloud" });
      var smtpPortIn = window.FOSS.dom.el("input", { type: "number", className: "input input-sm", value: String(ms.smtp_port || 587) });
      var smtpTlsSel = window.FOSS.dom.el("select", { className: "select select-sm", "aria-label": "SMTP TLS mode" }, [
        window.FOSS.dom.el("option", { value: "starttls", text: "STARTTLS (Port 587)" }),
        window.FOSS.dom.el("option", { value: "ssl", text: "SSL/TLS (Port 465)" })
      ]);
      smtpTlsSel.value = ms.smtp_tls === "ssl" ? "ssl" : "starttls";

      var imapHostIn = window.FOSS.dom.el("input", { type: "text", className: "input input-sm", value: ms.imap_host || "", placeholder: "Auto-detected for Gmail/Yahoo/iCloud" });
      var imapPortIn = window.FOSS.dom.el("input", { type: "number", className: "input input-sm", value: String(ms.imap_port || 993) });
      var imapTlsSel = window.FOSS.dom.el("select", { className: "select select-sm", "aria-label": "IMAP TLS mode" }, [
        window.FOSS.dom.el("option", { value: "ssl", text: "SSL/TLS (Port 993)" }),
        window.FOSS.dom.el("option", { value: "starttls", text: "STARTTLS (Port 143)" })
      ]);
      imapTlsSel.value = ms.imap_tls === "starttls" ? "starttls" : "ssl";

      var pwIn = window.FOSS.dom.el("input", { type: "password", className: "input input-sm", placeholder: "App password (not your regular password)" });
      var remSw = window.FOSS.components.switch({ testid: "data_brokers-remember-pw-sw", label: "Remember password in OS keyring only (off by default)", checked: Boolean(ms.remember_password) });
      var testStatus = window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Test logs in over SMTP + IMAP and disconnects without sending anything." });
      var testBtn = window.FOSS.dom.el("button", {
        title: "Test SMTP & IMAP Connection",
        className: "btn btn-secondary btn-sm",
        type: "button",
        text: "Test Connection (No Send)",
        onClick: function () {
          testStatus.textContent = "Testing SMTP and IMAP login...";
          window.FOSS.api("data_brokers_test_connection", {
            email: emailInput.value,
            password: pwIn.value,
            smtp_host: smtpHostIn.value,
            smtp_port: parseInt(smtpPortIn.value, 10) || 587,
            smtp_tls: smtpTlsSel.value,
            imap_host: imapHostIn.value,
            imap_port: parseInt(imapPortIn.value, 10) || 993,
            imap_tls: imapTlsSel.value
          }, { silent: true }).then(function (r) {
            if (!r || r.ok === false) {
              testStatus.textContent = (r && r.error) || "Connection failed.";
              return;
            }
            testStatus.textContent = "Connected cleanly (SMTP " + r.smtp.port + " " + r.smtp.tls + ", IMAP " + r.imap.port + " " + r.imap.tls + ").";
          });
        }
      });

      var body = window.FOSS.dom.el("div", { className: "stack-sm" }, [
        window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Data flow: requests go only from your device to chosen brokers via your mailbox. Outlook.com, Hotmail, and Live are NOT supported for SMTP or IMAP; use a Gmail/Yahoo/iCloud burner mailbox or the browser Send Page." }),
        window.FOSS.dom.el("div", { className: "tool-setup-grid" }, [
          window.FOSS.components.field("SMTP Host", smtpHostIn),
          window.FOSS.components.field("SMTP Port", smtpPortIn),
          window.FOSS.components.field("SMTP Security", smtpTlsSel),
          window.FOSS.components.field("IMAP Host", imapHostIn),
          window.FOSS.components.field("IMAP Port", imapPortIn),
          window.FOSS.components.field("IMAP Security", imapTlsSel),
          window.FOSS.components.field("App Password", pwIn)
        ]),
        remSw.el,
        window.FOSS.dom.el("p", { className: "text-xs text-muted", text: (summaryData && summaryData.keyring_warning) || "Off by default. Passwords are never saved to state.json." }),
        testBtn,
        testStatus
      ]);

      window.FOSS.dialogs.custom({
        title: "Connect Burner Email (Gmail / Yahoo / iCloud)",
        content: body,
        confirmText: "Save Mail Settings"
      }).then(function (okSave) {
        if (!okSave) return;
        window.FOSS.api("data_brokers_save_mail_settings", {
          smtp_host: smtpHostIn.value,
          smtp_port: parseInt(smtpPortIn.value, 10) || 587,
          smtp_tls: smtpTlsSel.value,
          imap_host: imapHostIn.value,
          imap_port: parseInt(imapPortIn.value, 10) || 993,
          imap_tls: imapTlsSel.value,
          wizard_completed: true,
          remember_password: remSw.isChecked(),
          password: remSw.isChecked() ? pwIn.value : ""
        }).then(function () {
          burnerAcknowledged = true;
          replyOnlySwitch.setChecked(true);
          window.FOSS.toast.show("Burner mailbox settings saved", "success");
          refreshView(true);
        });
      });
    }

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel flex-col gap-3",
      "data-testid": "data_brokers-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "db-section" }, [
        window.FOSS.dom.el("div", { className: "db-section-head" }, [
          window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: "Burner Inbox & Privacy Law" }),
          window.FOSS.dom.el("span", { className: "badge badge-info text-xs", text: "Email-Only Replies" })
        ]),
        window.FOSS.dom.el("div", { className: "db-form-grid" }, [
          window.FOSS.components.field("Burner Email (Replies Only)", emailInput),
          window.FOSS.components.field("Residence Law", placeSelect)
        ])
      ]),
      window.FOSS.dom.el("div", { className: "db-section" }, [
        window.FOSS.dom.el("div", { className: "db-form-grid" }, [
          window.FOSS.dom.el("div", { className: "flex-col gap-1" }, [
            window.FOSS.dom.el("div", { className: "db-section-head" }, [
              window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: "Full Names (Current & Former)" }),
              addNameBtn
            ]),
            nameListHost
          ]),
          window.FOSS.dom.el("div", { className: "flex-col gap-1" }, [
            window.FOSS.dom.el("div", { className: "db-section-head" }, [
              window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: "Personal Emails to Remove" }),
              addEmailBtn
            ]),
            emailListHost
          ])
        ])
      ]),
      window.FOSS.dom.el("div", { className: "db-section" }, [
        window.FOSS.dom.el("div", { className: "db-section-head" }, [
          window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: "Locations & Street Addresses (Current & Past)" }),
          window.FOSS.dom.el("div", { className: "row gap-1" }, [addLocationBtn, addStreetBtn])
        ]),
        locationListHost,
        streetListHost
      ]),
      window.FOSS.dom.el("div", { className: "db-section" }, [
        window.FOSS.dom.el("div", { className: "db-form-grid" }, [
          window.FOSS.dom.el("div", { className: "flex-col gap-1" }, [
            window.FOSS.dom.el("div", { className: "db-section-head" }, [
              window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: "Phone Numbers (Calls & Texts Blocked)" }),
              addPhoneBtn
            ]),
            phoneListHost
          ]),
          window.FOSS.components.field("Date of Birth (Smart Verification)", dobInput)
        ]),
        window.FOSS.dom.el("div", { className: "db-form-grid mt-1" }, [
          window.FOSS.components.field("Street Address Sharing", streetModeSelect),
          window.FOSS.components.field("Birthdate Sharing", dobModeSelect)
        ]),
        fieldValidationMsg,
        window.FOSS.dom.el("div", { className: "db-toggles-grid" }, [
          replyOnlySwitch.el,
          includePhoneChk.el,
          businessSwitch.el
        ]),
        window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
          maxDefaultsBtn,
          wizardBtn,
          saveBtn
        ])
      ])
    ]);

    var lawHost = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-3",
      "data-testid": "data_brokers-law-summary"
    });

    var scorecardRow = window.FOSS.dom.el("div", {
      className: "row gap-2 flex-wrap",
      "data-testid": "data_brokers-scorecard-strip"
    });
    var coverageTrackFill = window.FOSS.dom.el("div", {
      className: "db-progress-fill"
    });
    var coverageTrack = window.FOSS.dom.el("div", {
      className: "db-progress-track",
      role: "progressbar",
      "aria-valuemin": "0",
      "aria-valuemax": "100",
      "aria-valuenow": "0"
    }, [coverageTrackFill]);
    var autopilotStatusEl = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-autopilot-status",
      text: "Enter your details below and press Remove My Data to handle email and form opt-outs."
    });

    function openHelpGuideModal() {
      var helpHost = window.FOSS.dom.el("div");
      renderHelpTab(helpHost);
      window.FOSS.dialogs.custom({
        title: "Privacy Help & Network Transparency",
        content: helpHost,
        confirmText: "Close"
      });
    }

    function openSequentialFormsRunner() {
      var idx = 0;
      var modalHost = window.FOSS.dom.el("div", { className: "stack-sm" });
      window.FOSS.api("data_brokers_forms_queue", {}, { silent: true }).then(function (qRes) {
        var queue = (qRes && qRes.forms) || [];
        var fields = (qRes && qRes.profile_fields) || [];
        if (!queue.length) {
          window.FOSS.toast.show("No web-form requests queued right now. Run Remove My Data first.", "info");
          return;
        }
        function renderStep() {
          modalHost.replaceChildren();
          if (idx >= queue.length) {
            modalHost.appendChild(window.FOSS.dom.el("div", { className: "banner success text-xs", text: "All " + queue.length + " queued web forms processed." }));
            return;
          }
          var item = queue[idx];
          var copyBar = window.FOSS.dom.el("div", { className: "row gap-1 flex-wrap" }, fields.map(function (fld) {
            return window.FOSS.dom.el("button", {
              type: "button",
              className: "btn btn-ghost btn-sm",
              text: "Copy " + fld.label,
              title: "Copy " + fld.label + " to clipboard",
              onClick: function () {
                window.FOSS.api("copy_to_clipboard", { text: fld.value }).then(function () {
                  window.FOSS.toast.show("Copied " + fld.label, "success");
                });
              }
            });
          }));
          var stepMsg = window.FOSS.dom.el("div", { className: "text-xs text-muted", text: item.form_check ? (item.form_check.meaning || "") : "Ready to inspect or pre-fill this form in your browser." });
          var smartFillBtn = window.FOSS.dom.el("button", {
            type: "button",
            className: "btn btn-primary btn-sm ui-pulse-confirm",
            text: "Inspect & Auto-Fill Form",
            title: "Analyze form fields and pre-fill opt-out details in browser",
            onClick: function () {
              stepMsg.textContent = "Checking form safety and fields...";
              window.FOSS.api("data_brokers_analyze_form", { ref: item.ref }).then(function (aRes) {
                if (aRes && aRes.auto_fill_ready) {
                  stepMsg.textContent = "100% field match & zero CAPTCHA. Opening pre-filled form...";
                  return window.FOSS.api("data_brokers_execute_assisted_form", { ref: item.ref, confirm_each: true, auto_submit: true });
                }
                stepMsg.textContent = "Opening live browser pre-fill for your review / CAPTCHA check...";
                return window.FOSS.api("data_brokers_open_form_prefill", { ref: item.ref, confirm_each: true });
              }).then(function (r) {
                if (!r) return;
                if (r.mode === "guided_prefill" || r.mode === "guided_copy_only" || r.ok === false) {
                  window.FOSS.api("open_url", { url: item.form_url });
                }
                stepMsg.textContent = (r && r.message) || "Opened form cleanly. Click Mark Submitted & Next once finished.";
                if (r && r.submitted) {
                  idx++;
                  renderStep();
                }
              });
            }
          });
          var markDoneBtn = window.FOSS.dom.el("button", {
            type: "button",
            className: "btn btn-secondary btn-sm",
            text: "Mark Submitted & Next",
            title: "Mark this broker web form as submitted and advance",
            onClick: function () {
              window.FOSS.api("data_brokers_mark_state", { ref: item.ref, state: "sent" }).then(function () {
                idx++;
                renderStep();
                refreshView(true);
              });
            }
          });
          var skipStepBtn = window.FOSS.dom.el("button", {
            type: "button",
            className: "btn btn-ghost btn-sm",
            text: "Skip For Now",
            title: "Skip this broker web form and advance",
            onClick: function () {
              idx++;
              renderStep();
            }
          });
          modalHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Form " + (idx + 1) + " of " + queue.length + ": " + item.broker_name }));
          modalHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs font-mono text-muted", text: item.form_url }));
          modalHost.appendChild(stepMsg);
          modalHost.appendChild(copyBar);
          modalHost.appendChild(window.FOSS.dom.el("div", { className: "row gap-2 flex-wrap mt-2" }, [smartFillBtn, markDoneBtn, skipStepBtn]));
        }
        renderStep();
        window.FOSS.dialogs.custom({
          title: "Guided Web-Form Auto-Filler",
          content: modalHost,
          confirmText: "Finish"
        });
      });
    }

    function saveProfileFromInputs() {
      var fmtErr = validateInputsBeforeSave();
      if (fmtErr) {
        return Promise.resolve({ ok: false, error: fmtErr });
      }
      return ensureBurnerConfirmedOrPrompt(cachedSummary || {}).then(function (confirmedBurner) {
        if (!confirmedBurner) {
          return { ok: false, error: "Please confirm or connect a dedicated Burner Email first." };
        }
        return window.FOSS.api("data_brokers_save_profile", buildProfilePayload());
      });
    }

    var startAutopilotBtn = window.FOSS.dom.el("button", {
      title: "Draft removal requests for all email brokers, queue web-form brokers, and optionally send via your burner email",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-autopilot-start-btn",
      text: "Remove My Data",
      onClick: function () {
        clearError();
        saveProfileFromInputs().then(function (saveRes) {
          if (saveRes && saveRes.ok === false) {
            showError(saveRes.error || "Please enter your Name, Burner Email, Real Email, and State first.");
            return;
          }
          var pwField = window.FOSS.dom.el("input", {
            type: "password",
            className: "input input-sm",
            placeholder: "Optional 16-char Gmail/Yahoo/iCloud App Password (leave empty to open Send Sheet in browser)"
          });
          var agreeChk = window.FOSS.dom.el("input", { type: "checkbox" });
          var agreeLabel = window.FOSS.dom.el("label", { className: "row gap-2 text-xs" }, [
            agreeChk,
            document.createTextNode("I confirm sending/drafting requests ONLY from my burner email (never by phone or text) containing only the details I selected.")
          ]);
          var body = window.FOSS.dom.el("div", { className: "stack-sm" }, [
            window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Creates deletion/opt-out letters for every email-capable broker, queues manual web-form brokers in Forms Queue, and sends email only if you enter your burner mailbox App Password." }),
            window.FOSS.components.field("Burner App Password (Optional)", pwField),
            agreeLabel
          ]);
          window.FOSS.dialogs.custom({
            title: "Confirm One-Click Data Removal",
            content: body,
            confirmText: "Draft & Start Removal"
          }).then(function (accepted) {
            if (!accepted) return;
            if (!agreeChk.checked) {
              window.FOSS.toast.show("Check the confirmation box before starting removal.", "error");
              return;
            }
            window.FOSS.api("data_brokers_run_autopilot", {
              password: pwField.value || "",
              check_replies: Boolean(pwField.value || (cachedSummary && cachedSummary.has_keyring_password)),
              send_emails: Boolean(pwField.value || (cachedSummary && cachedSummary.has_keyring_password))
            }).then(function (apRes) {
              if (apRes.ok === false) {
                showError(apRes.error || "Removal run failed");
                return;
              }
              autopilotStatusEl.textContent = "Done: " + (apRes.emails_sent || 0) + " sent, " + (apRes.email_drafts_created || 0) + " email draft(s) ready, " + (apRes.forms_pending_total || 0) + " web form(s) queued.";
              window.FOSS.toast.show("Removal run complete", "success");
              refreshView();
              if ((apRes.forms_pending_total || 0) > 0) {
                window.FOSS.dialogs.confirm((apRes.forms_pending_total || 0) + " web-form brokers require form submission. Launch the Guided Web-Form Auto-Filler now?", "Auto-Fill Web Forms").then(function (launchForms) {
                  if (launchForms) openSequentialFormsRunner();
                });
              }
            });
          });
        });
      }
    });

    var sweepAutopilotBtn = window.FOSS.dom.el("button", {
      title: "Draft follow-up reminders for brokers past their deadline and flag any 6-month re-checks",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-autopilot-sweep-btn",
      text: "Check Overdue & Follow-Ups",
      onClick: function () {
        clearError();
        window.FOSS.api("data_brokers_run_autopilot", {
          check_replies: false,
          send_emails: false
        }).then(function (apRes) {
          if (apRes.ok === false) {
            showError(apRes.error || "Follow-up check failed");
            return;
          }
          autopilotStatusEl.textContent = "Follow-up check done: " + (apRes.reminders_generated || 0) + " reminder(s), " + (apRes.complaints_ready || 0) + " complaint(s), " + (apRes.relisted_rechecks || 0) + " re-check(s) due.";
          refreshView();
        });
      }
    });

    var customSiteNameIn = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Found yourself on another site? Site name",
      "data-testid": "data_brokers-custom-name-input",
      "aria-label": "Custom site name"
    });
    var customSiteTargetIn = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Paste its opt-out URL (https://...) or privacy email",
      "data-testid": "data_brokers-custom-target-input",
      "aria-label": "Custom opt-out URL or email"
    });
    var addCustomBtn = window.FOSS.dom.el("button", {
      title: "Add a specific people-search URL or email directly to your removal queue",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-custom-add-btn",
      text: "Add Specific Site",
      onClick: function () {
        clearError();
        var cleanName = String(customSiteNameIn.value || "").trim();
        var cleanTarget = String(customSiteTargetIn.value || "").trim();
        if (!cleanName || !cleanTarget) {
          showError("Enter both site name and an https:// opt-out URL or privacy email.");
          return;
        }
        var isEmail = cleanTarget.indexOf("@") !== -1 && cleanTarget.indexOf("http") !== 0;
        window.FOSS.api("data_brokers_add_custom_request", {
          name: cleanName,
          url: isEmail ? "" : cleanTarget,
          email: isEmail ? cleanTarget : ""
        }).then(function (cRes) {
          if (cRes.ok === false) {
            showError(cRes.error || "Failed to add site");
            return;
          }
          customSiteNameIn.value = "";
          customSiteTargetIn.value = "";
          window.FOSS.toast.show("Added " + cleanName + " to " + (cRes.channel || "queue"), "success");
          refreshView(true);
        });
      }
    });

    var customSiteDetails = window.FOSS.dom.el("details", { className: "mt-1" }, [
      window.FOSS.dom.el("summary", { className: "text-xs text-muted cursor-pointer", text: "Add a specific people-search website manually (optional)" }),
      window.FOSS.dom.el("div", { className: "row gap-2 flex-wrap mt-2" }, [customSiteNameIn, customSiteTargetIn, addCustomBtn])
    ]);

    var formsRunnerBtn = window.FOSS.dom.el("button", {
      title: "Step through queued web forms with safe field auto-fill and CAPTCHA handoff",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-open-forms-runner-btn",
      text: "Auto-Fill Web Forms",
      onClick: openSequentialFormsRunner
    });

    var helpGuideBtn = window.FOSS.dom.el("button", {
      title: "Open privacy glossary and network action guide",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-help-modal-btn",
      text: "Help Guide",
      onClick: openHelpGuideModal
    });

    var autopilotCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2",
      "data-testid": "data_brokers-autopilot-card"
    }, [
      window.FOSS.dom.el("div", { className: "db-hero-top" }, [
        window.FOSS.dom.el("strong", { className: "text-sm", text: "Automated Data Removal" }),
        window.FOSS.dom.el("div", { className: "row gap-2 flex-wrap" }, [startAutopilotBtn, formsRunnerBtn, sweepAutopilotBtn, helpGuideBtn])
      ]),
      coverageTrack,
      scorecardRow,
      autopilotStatusEl,
      customSiteDetails
    ]);

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      errorBanner,
      autopilotCard,
      setupCard,
      lawHost
    ]));

    function renderLawDetails(summary, overridePlaceKey) {
      var prevLawAcc = lawHost.querySelector("[data-testid='data_brokers-law-accordion']");
      var prevDiscAcc = lawHost.querySelector("[data-testid='data_brokers-disclosure-accordion']");
      var prevCreditAcc = lawHost.querySelector("[data-testid='data_brokers-credit-steps-accordion']");
      var keepLawOpen = prevLawAcc ? Boolean(prevLawAcc.open) : true;
      var keepDiscOpen = prevDiscAcc ? Boolean(prevDiscAcc.open) : true;
      var keepCreditOpen = prevCreditAcc ? Boolean(prevCreditAcc.open) : false;
      lawHost.replaceChildren();
      var selectedKey = overridePlaceKey || placeSelect.value || summary.law_code || "us_other";
      var matchedJur = (summary.jurisdictions || []).find(function (j) { return j.key === selectedKey; });
      if (!matchedJur) {
        matchedJur = FALLBACK_JURISDICTIONS.find(function (j) { return j.key === selectedKey; });
      }
      var effLawName = (matchedJur && matchedJur.law_name) || summary.law_name || (matchedJur && matchedJur.label) || "";
      var effDeadline = (matchedJur && matchedJur.deadline_days) || summary.deadline_days || 30;
      var effLawText = (matchedJur && matchedJur.law_text) || summary.law_text || "";
      var meta = matchedJur || summary.law_metadata || {};

      var counts = summary.counts || {};
      var kpiRow = window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "Known Brokers: " + (summary.brokers_total || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "With Email: " + (summary.brokers_with_email || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "Form Only: " + (summary.brokers_form_only || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-info text-xs", text: "Drafts Waiting: " + (counts.draft || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-success text-xs", text: "Confirmed Deleted: " + ((counts.done || 0) + (counts.no_record || 0)) })
      ]);
      lawHost.appendChild(kpiRow);

      lawHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Applicable Law: " + effLawName + " (" + effDeadline + " day legal response limit)" }));
      if (meta.deletion_statute) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Deletion right: " + meta.deletion_statute }));
      }
      if (meta.opt_out_statute) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Opt-out right: " + meta.opt_out_statute }));
      }
      if (meta.who_may_exercise) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Who is covered: " + meta.who_may_exercise }));
      }
      if (meta.regulator_name || meta.regulator) {
        var regName = meta.regulator_name || meta.regulator || "";
        var compRoute = meta.complaint_route || meta.regulator_how || "";
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Complaint agency: " + regName + (compRoute ? ". " + compRoute : "") }));
      }
      if (meta.official_registry && meta.official_registry.name) {
        var regBanner = window.FOSS.dom.el("div", { className: "banner info text-xs" });
        appendTextWithLinks(regBanner, "Official state registry: " + meta.official_registry.name + " (" + meta.official_registry.statute + "): " + meta.official_registry.url);
        lawHost.appendChild(regBanner);
      }
      if (meta.source_url) {
        var srcDiv = window.FOSS.dom.el("div", { className: "text-xs text-muted" });
        appendTextWithLinks(srcDiv, "Verified statute source (" + (meta.last_verified || "") + "): " + meta.source_url);
        lawHost.appendChild(srcDiv);
      }

      var citationPreviewBox = window.FOSS.dom.el("textarea", {
        className: "textarea text-xs font-mono",
        rows: 5,
        readOnly: true,
        "aria-label": "Exact statute citation text",
        "data-testid": "data_brokers-law-preview",
        value: effLawText || "(Select your state or country law above to view exact legal statute text.)"
      });
      var copyCitationBtn = attachLiveTooltip(window.FOSS.dom.el("button", {
        title: "Copy the exact statute text cited in your deletion letters",
        type: "button",
        className: "btn btn-ghost btn-sm",
        text: "Copy Legal Text",
        onClick: function () {
          if (navigator.clipboard && citationPreviewBox.value) {
            navigator.clipboard.writeText(citationPreviewBox.value).then(function () {
              window.FOSS.toast.show("Copied exact legal text", "success");
            });
          }
        }
      }), "Copy the full statute paragraph cited in your letters.", "Action");
      var citationDetails = window.FOSS.dom.el("details", { open: keepLawOpen, className: "db-accordion mt-1", "data-testid": "data_brokers-law-accordion" }, [
        window.FOSS.dom.el("summary", { className: "font-semibold text-xs" }, [
          window.FOSS.dom.el("span", { text: "Exact Legal Text Included in Every Request Letter" })
        ]),
        window.FOSS.dom.el("div", { className: "flex-col gap-2 mt-2" }, [
          citationPreviewBox,
          window.FOSS.dom.el("div", { className: "row gap-2" }, [copyCitationBtn])
        ])
      ]);
      lawHost.appendChild(citationDetails);

      var liveText = buildLiveDisclosurePreviewText(buildProfilePayload());
      var disc = summary.disclosure_preview || {};
      var effectiveDiscText = (disc.text && !placeDirty) ? (liveText || disc.text) : liveText;
      previewTextareaEl = window.FOSS.dom.el("textarea", {
        className: "textarea text-xs font-mono mt-2",
        rows: 5,
        readOnly: true,
        "data-testid": "data_brokers-disclosure-preview",
        "aria-label": "Live identifier disclosure preview",
        value: effectiveDiscText
      });
      lawHost.appendChild(window.FOSS.dom.el("details", { open: keepDiscOpen, className: "db-accordion mt-1", "data-testid": "data_brokers-disclosure-accordion" }, [
        window.FOSS.dom.el("summary", { className: "font-semibold text-xs" }, [
          window.FOSS.dom.el("span", { text: "Preview Exact Details Shared With Brokers (Live)" })
        ]),
        previewTextareaEl
      ]));

      var tips = (matchedJur && matchedJur.tips && matchedJur.tips.length) ? matchedJur.tips : (summary.regional_tips || []);
      if (tips.length) {
        var tipsGroup = window.FOSS.dom.el("details", { open: keepCreditOpen, className: "db-accordion mt-1", "data-testid": "data_brokers-credit-steps-accordion" }, [
          window.FOSS.dom.el("summary", { className: "font-semibold text-xs" }, [
            window.FOSS.dom.el("span", { text: "Free Official Opt-Out & Credit Freeze Steps (" + tips.length + ") - Click to Expand" })
          ])
        ]);
        tips.forEach(function (t) {
          var tipEl = window.FOSS.dom.el("div", { className: "banner info text-xs mt-1" });
          appendTextWithLinks(tipEl, t);
          tipsGroup.appendChild(tipEl);
        });
        lawHost.appendChild(tipsGroup);
      } else {
        var fallbackTipEl = window.FOSS.dom.el("div", { className: "banner info text-xs mt-1" });
        appendTextWithLinks(fallbackTipEl, "Freeze your credit free at Equifax (https://www.equifax.com/personal/credit-report-services/credit-freeze/), Experian (https://www.experian.com/freeze/center.html), and TransUnion (https://www.transunion.com/credit-freeze), and opt out of prescreened credit offers at https://www.optoutprescreen.com .");
        lawHost.appendChild(window.FOSS.dom.el("details", { open: keepCreditOpen, className: "db-accordion mt-1", "data-testid": "data_brokers-credit-steps-accordion" }, [
          window.FOSS.dom.el("summary", { className: "font-semibold text-xs" }, [
            window.FOSS.dom.el("span", { text: "Free Official Opt-Out & Credit Freeze Steps - Click to Expand" })
          ]),
          fallbackTipEl
        ]));
      }

      lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted mt-2" }, [
        window.FOSS.dom.el("span", {
          text: "Powered by gary23w/f-ck_data_brokers (MIT License). Data folder: " + (summary.home_dir || "~/.fosseverything/data_brokers") + ". Only your burner email is used for replies; brokers are instructed never to call or text."
        })
      ]));

      scorecardRow.replaceChildren();
      var sc = summary.scorecard || {};
      var funnel = sc.funnel || {};
      var pct = Math.max(0, Math.min(100, Number(sc.coverage_pct || 0)));
      coverageTrackFill.style.transform = "scaleX(" + (pct / 100) + ")";
      coverageTrack.setAttribute("aria-valuenow", String(pct));
      [
        ["Covered Brokers", String(sc.applicable_total || summary.brokers_total || 0), "badge"],
        ["Waiting on Broker", String(funnel.in_progress || 0) + " (" + String(pct) + "%)", "badge badge-accent"],
        ["Web Forms To Do", String((summary.counts && summary.counts.form) || 0), "badge"],
        ["Removed", String(funnel.removed_clean || 0), "badge"],
        ["Re-Check", "Every " + String(sc.again_days || 180) + " days", "badge"]
      ].forEach(function (pair) {
        scorecardRow.appendChild(window.FOSS.dom.el("span", {
          className: pair[2] + " text-xs",
          text: pair[0] + ": " + pair[1]
        }));
      });
    }

    placeSelect.addEventListener("change", function () {
      placeDirty = true;
      syncTooltip(placeSelect);
      renderLawDetails(cachedSummary || {}, placeSelect.value);
    });

    function refreshView(preservePlace) {
      fetchSummary().then(function (summary) {
        var jurisdictions = summary.jurisdictions || [];
        if (jurisdictions.length) {
          var prevVal = placeSelect.value;
          placeSelect.replaceChildren();
          jurisdictions.forEach(function (j) {
            placeSelect.appendChild(window.FOSS.dom.el("option", { value: j.key, text: j.label }));
          });
          if ((preservePlace || placeDirty) && prevVal) {
            placeSelect.value = prevVal;
          }
        }
        var p = summary.profile || {};
        syncingSwitches = true;
        try {
          if (!preservePlace) {
            if (p.email) emailInput.value = p.email;
            if (Array.isArray(p.names) && p.names.length) {
              nameRows = p.names.map(function (n, idx) {
                return { value: String(n.value || ""), kind: n.kind || (idx === 0 ? "legal" : "former"), include: n.include !== false };
              });
            } else if (p.name) {
              nameRows = [{ value: String(p.name), kind: "legal", include: true }];
            }
            renderNameRows();

            var loadedEmails = [];
            if (Array.isArray(p.emails)) {
              p.emails.forEach(function (e) {
                if (e && e.role !== "reply_only" && e.value) {
                  loadedEmails.push({ value: String(e.value), include: e.include !== false });
                }
              });
            }
            if (!loadedEmails.length && p.email2) {
              loadedEmails.push({ value: String(p.email2), include: true });
            }
            emailRows = loadedEmails.length ? loadedEmails : [{ value: "", include: true }];
            renderEmailRows();

            if (Array.isArray(p.locations) && p.locations.length) {
              locationRows = p.locations.map(function (l) {
                return { city: String(l.city || ""), region: String(l.region || ""), country: String(l.country || ""), include: l.include !== false };
              });
            } else if (p.city || p.region || p.country) {
              locationRows = [{ city: String(p.city || ""), region: String(p.region || ""), country: String(p.country || ""), include: true }];
            }
            renderLocationRows();

            if (Array.isArray(p.phones) && p.phones.length) {
              phoneRows = p.phones.map(function (ph) {
                return { value: String(ph.value || ""), include: ph.include !== false };
              });
              includePhoneChk.setChecked(phoneRows.some(function (ph) { return ph.include; }));
            } else {
              phoneRows = [{ value: "", include: true }];
              includePhoneChk.setChecked(true);
            }
            renderPhoneRows();

            if (Array.isArray(p.street_addresses) && p.street_addresses.length) {
              streetRows = p.street_addresses.map(function (sa) {
                return { value: String(sa.value || ""), include: sa.include !== false, _userToggled: true };
              });
            } else if (p.street_address) {
              streetRows = [{ value: String(p.street_address), include: p.include_street_address !== false, _userToggled: true }];
            }
            streetModeSelect.value = p.street_mode || (p.include_street_address === false ? "never" : (p.include_street_address === true ? "always" : "smart"));
            renderStreetRows();

            if (p.date_of_birth) dobInput.value = p.date_of_birth;
            dobModeSelect.value = p.dob_mode || (p.include_date_of_birth === false ? "never" : (p.include_date_of_birth === true ? "always" : "smart"));
            if (!placeDirty) {
              placeSelect.value = p.place || "us_other";
            }
            if (typeof p.reply_only === "boolean") {
              replyOnlySwitch.setChecked(Boolean(p.reply_only));
            }
            [emailInput, placeSelect, dobInput, streetModeSelect, dobModeSelect].forEach(syncTooltip);
          }
          businessSwitch.setChecked(summary.business_enabled !== false);
        } finally {
          syncingSwitches = false;
        }
        renderLawDetails(summary, (preservePlace || placeDirty) ? placeSelect.value : undefined);
      });
    }

    refreshView(false);
  }

  function renderBrokersTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-brokers-page");

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-brokers-status",
      text: "Loading broker directory..."
    });

    var searchInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Search data brokers by name...",
      "data-testid": "data_brokers-broker-search",
      "aria-label": "Search data brokers"
    });

    var kindSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-broker-kind",
      "aria-label": "Filter broker channel"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Channels" }),
      window.FOSS.dom.el("option", { value: "email", text: "Email Opt-Out" }),
      window.FOSS.dom.el("option", { value: "form", text: "Web Form Only" }),
      window.FOSS.dom.el("option", { value: "platform", text: "Platforms" }),
      window.FOSS.dom.el("option", { value: "b2b", text: "B2B Work Contact" }),
      window.FOSS.dom.el("option", { value: "skipped", text: "Skipped" })
    ]);

    var tierSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-broker-tier",
      "aria-label": "Filter importance tier"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Tiers" }),
      window.FOSS.dom.el("option", { value: "Major", text: "Major" }),
      window.FOSS.dom.el("option", { value: "Large", text: "Large" }),
      window.FOSS.dom.el("option", { value: "Standard", text: "Standard" })
    ]);

    var statusFilterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-broker-status-filter",
      "aria-label": "Filter request status"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Statuses" }),
      window.FOSS.dom.el("option", { value: "uncontacted", text: "Uncontacted" }),
      window.FOSS.dom.el("option", { value: "draft", text: "Draft" }),
      window.FOSS.dom.el("option", { value: "form", text: "Web Form Waiting" }),
      window.FOSS.dom.el("option", { value: "sent", text: "Sent & Waiting" }),
      window.FOSS.dom.el("option", { value: "acknowledged", text: "Acknowledged" }),
      window.FOSS.dom.el("option", { value: "answered", text: "Answered" }),
      window.FOSS.dom.el("option", { value: "done", text: "Deleted" }),
      window.FOSS.dom.el("option", { value: "no_record", text: "No Record" }),
      window.FOSS.dom.el("option", { value: "skipped", text: "Skipped" })
    ]);

    var sortSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-broker-sort",
      "aria-label": "Sort brokers by"
    }, [
      window.FOSS.dom.el("option", { value: "importance", text: "Sort: Importance" }),
      window.FOSS.dom.el("option", { value: "name", text: "Sort: Name" }),
      window.FOSS.dom.el("option", { value: "channel", text: "Sort: Channel" }),
      window.FOSS.dom.el("option", { value: "status", text: "Sort: Status" }),
      window.FOSS.dom.el("option", { value: "due_date", text: "Sort: Due Date" })
    ]);

    var applicableCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: true,
      "data-testid": "data_brokers-broker-applicable",
      "aria-label": "Jurisdiction applicable only"
    });
    var applicableLabel = window.FOSS.dom.el("label", {
      className: "row gap-1 text-xs",
      title: "Show only brokers applicable to your selected jurisdiction"
    }, [applicableCheck, document.createTextNode(" Applicable")]);

    var topNInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "1",
      max: "500",
      value: "25",
      className: "input input-sm",
      "data-testid": "data_brokers-top-n-input",
      "aria-label": "Top N most important"
    });
    topNInput.addEventListener("wheel", function () { topNInput.blur(); });
    var topNActive = 0;

    var topNBtn = window.FOSS.dom.el("button", {
      title: "Select the Top N highest-importance brokers",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-top-n-btn",
      text: "Top N Important",
      onClick: function () {
        topNActive = topNActive > 0 ? 0 : (parseInt(topNInput.value, 10) || 25);
        sortSelect.value = "importance";
        topNBtn.textContent = topNActive > 0 ? ("Showing Top " + topNActive) : "Top N Important";
        loadBrokers();
      }
    });

    var selectedKeys = {};
    var bulkDraftBtn = window.FOSS.dom.el("button", {
      title: "Draft requests for checked brokers",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-bulk-draft-btn",
      text: "Bulk Draft",
      onClick: function () { runBulk("draft"); }
    });
    var bulkSkipBtn = window.FOSS.dom.el("button", {
      title: "Skip checked brokers",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-bulk-skip-btn",
      text: "Bulk Skip",
      onClick: function () { runBulk("skip"); }
    });
    var bulkUnskipBtn = window.FOSS.dom.el("button", {
      title: "Unskip checked brokers",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-bulk-unskip-btn",
      text: "Bulk Unskip",
      onClick: function () { runBulk("unskip"); }
    });

    var refreshRegBtn = window.FOSS.dom.el("button", {
      title: "Refresh Registries",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-refresh-registry-btn",
      text: "Refresh Registries (uses network)",
      onClick: function () {
        window.FOSS.dialogs.confirm("Fetch latest public data broker list from California CPPA registry?").then(function (okGo) {
          if (!okGo) return;
          statusBar.textContent = "Fetching public registries...";
          window.FOSS.api("data_brokers_refresh_registry", { confirm: true }).then(function (res) {
            if (res.ok === false) {
              window.FOSS.toast.show(res.error || "Refresh failed", "error");
              return;
            }
            updateSourcesLine(res.sources || {});
            window.FOSS.toast.show("Broker directory updated", "success");
            loadBrokers();
          });
        });
      }
    });

    var importSrcSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-import-source",
      "aria-label": "Registry CSV source"
    }, [
      window.FOSS.dom.el("option", { value: "or", text: "Oregon DFR CSV" }),
      window.FOSS.dom.el("option", { value: "tx", text: "Texas SOS CSV" }),
      window.FOSS.dom.el("option", { value: "ca", text: "California CPPA CSV" })
    ]);

    var importRegBtn = window.FOSS.dom.el("button", {
      title: "Import a downloaded California, Oregon, or Texas registry CSV file locally",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-import-registry-btn",
      text: "Import Registry File...",
      onClick: function () {
        window.FOSS.api("select_file", {
          title: "Select Registry CSV File",
          file_types: [{ name: "CSV Registry (*.csv)", extensions: ["csv"] }]
        }).then(function (fRes) {
          if (!fRes || fRes.cancelled || !fRes.path) return;
          window.FOSS.api("data_brokers_import_registry", {
            source_key: importSrcSelect.value,
            file_path: fRes.path
          }).then(function (iRes) {
            if (iRes.ok === false) {
              window.FOSS.toast.show(iRes.error || "Import failed", "error");
              return;
            }
            updateSourcesLine(iRes.sources || {});
            window.FOSS.toast.show("Imported " + (iRes.in_registry || 0) + " rows (" + (iRes.new || 0) + " new)", "success");
            loadBrokers();
          });
        });
      }
    });

    var sourcesBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-sources-bar",
      text: "Registry sources: loading counts and capture dates..."
    });

    function updateSourcesLine(sourcesMap) {
      var parts = Object.keys(sourcesMap || {}).map(function (k) {
        var s = sourcesMap[k] || {};
        return k.toUpperCase() + ": " + (s.brokers || 0) + " (" + (s.captured || "bundled") + ")";
      });
      sourcesBar.textContent = parts.length ? ("Registry sources: " + parts.join(" | ")) : "Registry sources: bundled";
    }
    fetchSummary().then(function (s) {
      if (s && s.registry_sources) updateSourcesLine(s.registry_sources);
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        searchInput,
        kindSelect,
        tierSelect,
        statusFilterSelect,
        sortSelect,
        applicableLabel,
        topNInput,
        topNBtn,
        bulkDraftBtn,
        bulkSkipBtn,
        bulkUnskipBtn,
        refreshRegBtn,
        importSrcSelect,
        importRegBtn
      ]),
      sourcesBar
    ]);

    var tableHost = window.FOSS.dom.el("div", {
      className: "card card-compact table-wrap tool-output-scroll",
      "data-testid": "data_brokers-brokers-table"
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      setupCard,
      tableHost
    ]));

    function runBulk(action) {
      var keys = Object.keys(selectedKeys).filter(function (k) { return selectedKeys[k]; });
      if (!keys.length) {
        window.FOSS.toast.show("Select one or more brokers with checkboxes first.", "info");
        return;
      }
      function execBulk(deleteDrafts) {
        window.FOSS.api("data_brokers_bulk_action", {
          broker_keys: keys,
          action: action,
          delete_unsent_drafts: Boolean(deleteDrafts)
        }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "Bulk action failed", "error");
            return;
          }
          window.FOSS.toast.show("Bulk " + action + ": " + (res.affected || 0) + " broker(s) updated", "success");
          selectedKeys = {};
          loadBrokers();
        });
      }
      if (action === "skip") {
        window.FOSS.dialogs.confirm("Delete already-written unsent drafts for the skipped broker(s)? Click Cancel to skip while keeping drafts.").then(function (yes) {
          execBulk(yes);
        });
        return;
      }
      execBulk(false);
    }

    function loadBrokers() {
      window.FOSS.api("data_brokers_list_brokers", {
        query: searchInput.value,
        kind: kindSelect.value,
        tier: tierSelect.value,
        status: statusFilterSelect.value,
        sort_by: sortSelect.value,
        only_applicable: applicableCheck.checked,
        top_n: topNActive,
        limit: 200
      }, { silent: true }).then(function (res) {
        if (res.ok === false) {
          tableHost.replaceChildren(window.FOSS.dom.el("div", {
            className: "text-xs text-danger p-3",
            text: res.error || "Error loading brokers"
          }));
          return;
        }
        var rowsData = res.brokers || [];
        statusBar.textContent = "Showing " + rowsData.length + " of " + (res.total || rowsData.length) + " matching brokers";
        tableHost.replaceChildren();
        if (!rowsData.length) {
          tableHost.appendChild(window.FOSS.dom.el("div", {
            className: "text-xs text-muted p-3",
            text: "No matching brokers found."
          }));
          return;
        }
        var selectAllChk = window.FOSS.dom.el("input", {
          type: "checkbox",
          title: "Select or clear all visible brokers",
          "aria-label": "Select all visible brokers"
        });
        selectAllChk.addEventListener("change", function () {
          rowsData.forEach(function (item) { selectedKeys[item.key] = selectAllChk.checked; });
          loadBrokers();
        });
        var trs = rowsData.map(function (b) {
          var channelText = b.email ? "Email" : (b.form_url ? "Web Form" : "Site");
          var statusText = b.skipped ? "Skipped" : (b.request_state || "Uncontacted");
          var tierTitle = (b.priority_reason || "") + (b.priority_source_url ? (" | Source: " + b.priority_source_url) : "") + (b.priority_last_verified ? (" (verified " + b.priority_last_verified + ")") : "");
          var rowChk = window.FOSS.dom.el("input", {
            type: "checkbox",
            checked: Boolean(selectedKeys[b.key]),
            "aria-label": "Select " + b.name
          });
          rowChk.addEventListener("change", function () {
            selectedKeys[b.key] = rowChk.checked;
          });
          var skipBtn = window.FOSS.dom.el("button", {
            title: b.skipped ? "Unskip" : "Skip",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: b.skipped ? "Unskip" : "Skip",
            onClick: function () {
              if (!b.skipped && (b.request_state === "draft" || b.effective_status === "form")) {
                window.FOSS.dialogs.confirm("Delete unsent draft for " + b.name + " too? Click Cancel to keep drafts while skipping.").then(function (yes) {
                  window.FOSS.api("data_brokers_toggle_skip", {
                    broker_key: b.key,
                    skip: true,
                    delete_unsent_drafts: yes
                  }).then(loadBrokers);
                });
                return;
              }
              window.FOSS.api("data_brokers_toggle_skip", { broker_key: b.key, skip: !b.skipped }).then(loadBrokers);
            }
          });
          var draftBtn = window.FOSS.dom.el("button", {
            title: "Draft",
            className: "btn btn-secondary btn-sm",
            type: "button",
            text: "Draft",
            onClick: function () {
              window.FOSS.api("data_brokers_generate_letters", {
                limit: 1,
                match: b.name,
                forms: !b.email && Boolean(b.form_url)
              }).then(function (gRes) {
                if (gRes.ok === false) {
                  window.FOSS.toast.show(gRes.error || "Save profile first", "error");
                  return;
                }
                window.FOSS.toast.show("Created " + (gRes.created || 0) + " draft(s) for " + b.name, "success");
                loadBrokers();
              });
            }
          });
          var openFormBtn = b.form_url ? window.FOSS.dom.el("button", {
            title: "Form",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: "Form",
            onClick: function () { window.FOSS.api("open_url", { url: b.form_url }); }
          }) : null;

          var actionBtns = [draftBtn, skipBtn];
          if (openFormBtn) actionBtns.push(openFormBtn);

          var nameCellChildren = [window.FOSS.dom.el("div", { className: "font-semibold text-xs", text: b.name })];
          if (Array.isArray(b.brands) && b.brands.length) {
            nameCellChildren.push(window.FOSS.dom.el("div", { className: "db-brands-note", text: "Covers: " + b.brands.join(", ") }));
          }
          return window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("td", {}, [rowChk]),
            window.FOSS.dom.el("td", {}, nameCellChildren),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("span", { className: "badge text-xs", title: tierTitle, text: b.priority || "Standard" })]),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("span", { className: "badge text-xs", title: b.email || b.form_url || "", text: channelText })]),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("span", { className: "badge text-xs", text: statusText })]),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("div", { className: "row gap-1" }, actionBtns)])
          ]);
        });
        var tbl = window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", {}, [selectAllChk]),
              window.FOSS.dom.el("th", { text: "Broker", title: "Company or platform holding records" }),
              window.FOSS.dom.el("th", { text: "Tier", title: "Evidence-backed importance tier and verified source" }),
              window.FOSS.dom.el("th", { text: "Channel", title: "Email or manual web form opt-out channel" }),
              window.FOSS.dom.el("th", { text: "Status", title: "Current request workflow status" }),
              window.FOSS.dom.el("th", { text: "Actions", title: "Draft, Skip/Unskip, or open Web Form" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ]);
        tableHost.appendChild(tbl);
      });
    }

    var searchTimer = null;
    searchInput.addEventListener("input", function () {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(loadBrokers, 150);
    });
    kindSelect.addEventListener("change", loadBrokers);
    tierSelect.addEventListener("change", loadBrokers);
    statusFilterSelect.addEventListener("change", loadBrokers);
    sortSelect.addEventListener("change", loadBrokers);
    applicableCheck.addEventListener("change", loadBrokers);
    loadBrokers();
  }

  function renderLettersTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-letters-page");

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-letters-status",
      text: "Draft legal deletion requests and send via your browser Send Page or SMTP."
    });

    var limitInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "1",
      step: "1",
      value: "25",
      className: "input input-sm",
      title: "Number of brokers to draft or send in this batch",
      "data-testid": "data_brokers-batch-limit",
      "aria-label": "Batch size"
    });
    limitInput.addEventListener("wheel", function () {
      limitInput.blur();
    });

    var allCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      title: "Select all remaining applicable brokers",
      "data-testid": "data_brokers-batch-all",
      "aria-label": "All applicable brokers"
    });
    allCheck.addEventListener("change", function () {
      limitInput.disabled = allCheck.checked;
    });
    var allLabel = window.FOSS.dom.el("label", {
      className: "row gap-1 text-xs",
      title: "Draft or send to every applicable broker"
    }, [allCheck, document.createTextNode(" All")]);

    var formsLaterBadge = window.FOSS.dom.el("span", {
      className: "badge text-xs",
      "data-testid": "data_brokers-forms-later-badge",
      text: "Forms to do later: 0"
    });

    var modeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-batch-mode",
      "aria-label": "Request type"
    }, [
      window.FOSS.dom.el("option", { value: "email", text: "Email Letters" }),
      window.FOSS.dom.el("option", { value: "form", text: "Web Form Sheets" })
    ]);

    var matchInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Optional name filter...",
      "data-testid": "data_brokers-batch-match",
      "aria-label": "Optional broker name filter"
    });

    var generateBtn = window.FOSS.dom.el("button", {
      title: "Generate Drafts",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-generate-btn",
      text: "Generate Drafts",
      onClick: function () {
        var useAll = Boolean(allCheck.checked);
        window.FOSS.api("data_brokers_generate_letters", {
          limit: useAll ? 100000 : (parseInt(limitInput.value, 10) || 25),
          all: useAll,
          match: matchInput.value,
          forms: modeSelect.value === "form"
        }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "Save your profile first", "error");
            return;
          }
          if (typeof res.forms_pending_total === "number") {
            formsLaterBadge.textContent = "Forms to do later: " + res.forms_pending_total;
          }
          window.FOSS.toast.show("Generated " + (res.created || 0) + " draft(s)", "success");
          loadDrafts();
        });
      }
    });

    var automateAllBtn = window.FOSS.dom.el("button", {
      title: "Draft all email-capable brokers and place web-form brokers in the Forms queue",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-automate-all-btn",
      text: "Send Everything Eligible",
      onClick: function () {
        window.FOSS.api("data_brokers_generate_letters", {
          limit: 100000,
          all: true,
          automate_everything: true,
          match: matchInput.value
        }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "Save your profile first", "error");
            return;
          }
          var pendingForms = res.forms_pending_total || 0;
          formsLaterBadge.textContent = "Forms to do later: " + pendingForms;
          window.FOSS.toast.show("Drafted " + (res.email_created || 0) + " email(s); " + pendingForms + " web form(s) queued for later", "success");
          loadDrafts();
          openSmtpDialog(true);
        });
      }
    });

    var sendPageBtn = window.FOSS.dom.el("button", {
      title: "Open Send Page (Browser)",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-open-send-page-btn",
      text: "Open Send Page (Browser)",
      onClick: function () {
        window.FOSS.api("data_brokers_build_send_page", { kind: modeSelect.value === "form" ? "forms" : "send" }).then(function (res) {
          if (res && res.path) {
            window.FOSS.api("open_path", { path: res.path });
          }
        });
      }
    });

    var outboxBtn = window.FOSS.dom.el("button", {
      title: "Open Outbox Folder",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-open-outbox-btn",
      text: "Open Outbox Folder",
      onClick: function () {
        fetchSummary().then(function (s) {
          if (s && s.outbox_dir) window.FOSS.api("open_path", { path: s.outbox_dir });
        });
      }
    });

    var smtpBtn = window.FOSS.dom.el("button", {
      title: "Send via SMTP...",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-smtp-btn",
      text: "Send via SMTP...",
      onClick: function () {
        openSmtpDialog();
      }
    });

    var progressBar = window.FOSS.dom.el("progress", {
      max: "100",
      value: "0",
      className: "hidden",
      "data-testid": "data_brokers-send-progress"
    });
    var progressLabel = window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "" });
    var pauseBtn = window.FOSS.dom.el("button", {
      title: "Pause or resume active SMTP sending",
      className: "btn btn-ghost btn-sm hidden",
      type: "button",
      "data-testid": "data_brokers-send-pause-btn",
      text: "Pause",
      onClick: function () {
        var nextAct = pauseBtn.textContent === "Pause" ? "pause" : "resume";
        window.FOSS.api("data_brokers_send_control", { action: nextAct }).then(function (st) {
          pauseBtn.textContent = st && st.paused ? "Resume" : "Pause";
        });
      }
    });
    var cancelSendBtn = window.FOSS.dom.el("button", {
      title: "Cancel remaining batch after current email completes",
      className: "btn btn-ghost btn-sm hidden",
      type: "button",
      "data-testid": "data_brokers-send-cancel-btn",
      text: "Cancel",
      onClick: function () {
        window.FOSS.api("data_brokers_send_control", { action: "cancel" }).then(function () {
          window.FOSS.toast.show("Stopping batch cleanly after current email...", "info");
        });
      }
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        limitInput,
        allLabel,
        modeSelect,
        matchInput,
        generateBtn,
        automateAllBtn,
        sendPageBtn,
        outboxBtn,
        smtpBtn,
        formsLaterBadge
      ]),
      window.FOSS.dom.el("div", { className: "row gap-2 items-center mt-1" }, [
        progressBar,
        progressLabel,
        pauseBtn,
        cancelSendBtn
      ])
    ]);

    var listHost = window.FOSS.dom.el("div", {
      className: "card card-compact table-wrap tool-output-scroll",
      "data-testid": "data_brokers-drafts-table"
    });

    var previewHost = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2",
      "data-testid": "data_brokers-letter-preview"
    }, [
      window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Select a generated draft above to preview or copy its legal text." })
    ]);

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      setupCard,
      listHost,
      previewHost
    ]));

    function renderPreview(req) {
      previewHost.replaceChildren();
      if (!req) {
        previewHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "No draft selected." }));
        return;
      }
      var copyBtn = window.FOSS.dom.el("button", {
        title: "Copy Letter Body",
        className: "btn btn-secondary btn-sm",
        type: "button",
        "data-testid": "data_brokers-copy-letter-btn",
        text: "Copy Letter Body",
        onClick: function () {
          window.FOSS.api("copy_to_clipboard", { text: req.body || "" }).then(function () {
            window.FOSS.toast.show("Letter copied to clipboard", "success");
          });
        }
      });
      var markSentBtn = window.FOSS.dom.el("button", {
        title: "Mark Sent",
        className: "btn btn-primary btn-sm",
        type: "button",
        "data-testid": "data_brokers-mark-sent-btn",
        text: "Mark Sent",
        onClick: function () {
          window.FOSS.api("data_brokers_mark_state", { ref: req.ref, state: "sent" }).then(loadDrafts);
        }
      });
      previewHost.appendChild(window.FOSS.dom.el("div", { className: "row-between flex-wrap" }, [
        window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: req.broker_name + " (" + req.ref + ")" }),
        window.FOSS.dom.el("div", { className: "row gap-2" }, [copyBtn, markSentBtn])
      ]));
      previewHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs font-mono text-muted", text: "To: " + (req.to || req.form_url || "") + " | Subject: " + (req.subject || "") }));
      previewHost.appendChild(window.FOSS.dom.el("textarea", {
        className: "textarea text-xs font-mono",
        rows: 7,
        readOnly: true,
        "aria-label": "Draft letter body",
        value: req.body || ""
      }));
    }

    function openSmtpDialog(forceAll) {
      var useAll = Boolean(forceAll || allCheck.checked);
      var reqLimit = useAll ? 100000 : (parseInt(limitInput.value, 10) || 25);
      var ms = (cachedSummary && cachedSummary.mail_settings) || {};
      window.FOSS.api("data_brokers_preview_batch", {
        limit: reqLimit,
        all: useAll
      }, { silent: true }).then(function (prev) {
        var previewInfo = prev && prev.ok !== false ? prev : {};
        var passInput = window.FOSS.dom.el("input", {
          type: "password",
          className: "input input-sm",
          placeholder: ms.remember_password ? "Using OS keyring unless entered here" : "Mailbox app password (never saved)"
        });
        var hostInput = window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          value: ms.smtp_host || "",
          placeholder: "Optional SMTP host (auto-detected for Gmail/Yahoo/iCloud)"
        });
        var portInput = window.FOSS.dom.el("input", {
          type: "number",
          className: "input input-sm",
          value: String(ms.smtp_port || 587)
        });
        var delayInput = window.FOSS.dom.el("input", {
          type: "number",
          step: "0.5",
          min: "0",
          max: "60",
          className: "input input-sm",
          value: String(typeof ms.delay_seconds === "number" ? ms.delay_seconds : 1)
        });
        var dailyInput = window.FOSS.dom.el("input", {
          type: "number",
          min: "0",
          max: "2000",
          className: "input input-sm",
          value: String(ms.daily_batch_limit || 0),
          placeholder: "0 = send all now; >0 splits daily and resumes later"
        });
        var tlsSelect = window.FOSS.dom.el("select", {
          className: "select select-sm",
          "aria-label": "SMTP TLS mode"
        }, [
          window.FOSS.dom.el("option", { value: "starttls", text: "STARTTLS (Port 587)" }),
          window.FOSS.dom.el("option", { value: "ssl", text: "SSL/TLS (Port 465)" })
        ]);
        tlsSelect.value = ms.smtp_tls === "ssl" ? "ssl" : "starttls";
        var disclosedLines = ((previewInfo.disclosed_identifiers && previewInfo.disclosed_identifiers.text) || "Save your profile first.");
        var box = window.FOSS.dom.el("div", { className: "stack-sm" }, [
          window.FOSS.dom.el("div", { className: "text-xs font-semibold", text: "Recipients to send now: " + (previewInfo.recipient_count || 0) + " (Forms to do later: " + (previewInfo.forms_pending_total || 0) + ")" }),
          window.FOSS.dom.el("div", { className: "text-xs", text: "From address: " + (previewInfo.from_address || "[not set]") }),
          window.FOSS.dom.el("div", { className: "text-xs text-muted", text: previewInfo.provider_limit_warning || "Watch provider daily limits." }),
          window.FOSS.dom.el("textarea", { className: "textarea text-xs font-mono", rows: 4, readOnly: true, "aria-label": "Disclosed identifiers preview", value: disclosedLines }),
          window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Passwords stay off state.json. Outlook.com/Hotmail/Live are unsupported for SMTP/IMAP." }),
          window.FOSS.components.field("App Password", passInput),
          window.FOSS.components.field("Custom SMTP Host (Optional)", hostInput),
          window.FOSS.components.field("SMTP Port", portInput),
          window.FOSS.components.field("SMTP TLS Mode", tlsSelect),
          window.FOSS.components.field("Delay Between Sends (sec)", delayInput),
          window.FOSS.components.field("Daily Batch Cap (0 = no daily split)", dailyInput)
        ]);
        window.FOSS.dialogs.custom({
          title: "Confirm Batch Send (" + (previewInfo.recipient_count || 0) + " recipient(s))",
          content: box,
          confirmText: "Send Batch"
        }).then(function (confirmed) {
          if (!confirmed) return;
          progressBar.classList.remove("hidden");
          progressBar.value = 5;
          pauseBtn.classList.remove("hidden");
          pauseBtn.textContent = "Pause";
          cancelSendBtn.classList.remove("hidden");
          progressLabel.textContent = "Sending...";
          var pollTimer = setInterval(function () {
            window.FOSS.api("data_brokers_send_control", { action: "status" }, { silent: true }).then(function (st) {
              if (st && st.total > 0) {
                progressBar.max = st.total;
                progressBar.value = st.sent || 0;
                progressLabel.textContent = (st.sent || 0) + " / " + st.total + (st.paused ? " (Paused)" : "");
              }
            });
          }, 800);
          window.FOSS.job("data_brokers_send_smtp", {
            limit: reqLimit,
            all: useAll,
            password: passInput.value,
            smtp_host: hostInput.value,
            smtp_port: parseInt(portInput.value, 10) || 587,
            smtp_tls: tlsSelect.value,
            delay_seconds: parseFloat(delayInput.value) || 2.0,
            daily_limit: parseInt(dailyInput.value, 10) || 0
          }).then(function (res) {
            clearInterval(pollTimer);
            progressBar.classList.add("hidden");
            pauseBtn.classList.add("hidden");
            cancelSendBtn.classList.add("hidden");
            progressLabel.textContent = "";
            if (res.ok === false) {
              window.FOSS.toast.show(res.error || "SMTP send failed", "error");
              return;
            }
            if (typeof res.forms_pending_total === "number") {
              formsLaterBadge.textContent = "Forms to do later: " + res.forms_pending_total;
            }
            var extra = res.daily_cap_reached ? " Daily cap reached; resume tomorrow." : "";
            window.FOSS.toast.show("Sent " + (res.count || 0) + " email(s)." + extra, "success");
            loadDrafts();
          });
        });
      });
    }

    function loadDrafts() {
      window.FOSS.api("data_brokers_list_requests", { status: "draft" }, { silent: true }).then(function (res) {
        var drafts = (res && res.requests) || [];
        statusBar.textContent = drafts.length + " unsent draft(s) ready";
        listHost.replaceChildren();
        if (!drafts.length) {
          listHost.appendChild(window.FOSS.dom.el("div", {
            className: "text-xs text-muted p-3",
            text: "No unsent drafts yet. Save your profile and click Generate Drafts above."
          }));
          renderPreview(null);
          return;
        }
        var activeReq = drafts.find(function (d) { return d.ref === selectedRequestRef; }) || drafts[0];
        selectedRequestRef = activeReq.ref;
        renderPreview(activeReq);

        var trs = drafts.map(function (d) {
          return window.FOSS.dom.el("tr", {
            onClick: function () {
              selectedRequestRef = d.ref;
              renderPreview(d);
            }
          }, [
            window.FOSS.dom.el("td", { className: "font-mono text-xs", text: d.ref }),
            window.FOSS.dom.el("td", { className: "font-semibold text-xs", text: d.broker_name }),
            window.FOSS.dom.el("td", { className: "text-xs font-mono", text: d.to || d.form_url || "" }),
            window.FOSS.dom.el("td", { className: "text-xs", text: d.via === "form" ? "Web Form" : "Email" })
          ]);
        });
        listHost.appendChild(window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "Ref" }),
              window.FOSS.dom.el("th", { text: "Broker" }),
              window.FOSS.dom.el("th", { text: "Destination" }),
              window.FOSS.dom.el("th", { text: "Channel" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ]));
      });
    }

    loadDrafts();
  }

  function renderTrackerTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-tracker-page");

    var ms = (cachedSummary && cachedSummary.mail_settings) || {};
    var selectedTrackerRefs = {};
    var trackerSortBy = "created";
    var trackerSortDir = "desc";

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-tracker-status",
      text: "Track sent requests, deadlines, replies, and overdue follow-ups."
    });

    var chipRow = window.FOSS.dom.el("div", {
      className: "row gap-1 flex-wrap",
      "data-testid": "data_brokers-tracker-chips"
    });

    var filterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-tracker-filter",
      "aria-label": "Filter request status"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Requests" }),
      window.FOSS.dom.el("option", { value: "draft", text: "Drafts" }),
      window.FOSS.dom.el("option", { value: "form", text: "Web Form Waiting" }),
      window.FOSS.dom.el("option", { value: "sent", text: "Sent / Waiting (incl. Acknowledged & Answered)" }),
      window.FOSS.dom.el("option", { value: "overdue", text: "Overdue" }),
      window.FOSS.dom.el("option", { value: "done", text: "Confirmed Deleted" }),
      window.FOSS.dom.el("option", { value: "no_record", text: "No Record Found" }),
      window.FOSS.dom.el("option", { value: "refused", text: "Refused" }),
      window.FOSS.dom.el("option", { value: "bounced", text: "Bounced" })
    ]);

    var searchInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Filter requests by broker or ref...",
      "data-testid": "data_brokers-tracker-search",
      "aria-label": "Filter requests"
    });

    var againDaysInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "1",
      max: "3650",
      value: String(ms.again_days || 180),
      className: "input input-sm",
      title: "Re-request cooldown in days after Confirmed Deleted or No Record",
      "data-testid": "data_brokers-again-days-input",
      "aria-label": "Re-request after N days"
    });
    againDaysInput.addEventListener("wheel", function () { againDaysInput.blur(); });

    var againDaysLabel = window.FOSS.dom.el("span", {
      className: "text-xs text-muted nowrap",
      text: "Re-check deleted brokers every (days):",
      title: "After a broker confirms deletion, wait this many days (default 180 = 6 months) before flagging it for a repeat check."
    });

    var saveAgainBtn = window.FOSS.dom.el("button", {
      title: "Save how many days until deleted brokers are checked again (default 180 days)",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-save-again-days-btn",
      text: "Save Re-Check Days",
      onClick: function () {
        window.FOSS.api("data_brokers_save_mail_settings", {
          again_days: parseInt(againDaysInput.value, 10) || 180
        }).then(function () {
          window.FOSS.toast.show("Saved re-check cycle (" + (parseInt(againDaysInput.value, 10) || 180) + " days)", "success");
        });
      }
    });

    var markSelectedSentBtn = window.FOSS.dom.el("button", {
      title: "Mark checked drafts as Sent",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-bulk-mark-sent-btn",
      text: "Mark Selected Sent",
      onClick: function () {
        var refs = Object.keys(selectedTrackerRefs).filter(function (k) { return selectedTrackerRefs[k]; });
        if (!refs.length) {
          window.FOSS.toast.show("Check one or more drafts first.", "info");
          return;
        }
        window.FOSS.api("data_brokers_bulk_mark_sent", { refs: refs }).then(function (r) {
          selectedTrackerRefs = {};
          window.FOSS.toast.show("Marked " + (r.marked || 0) + " request(s) Sent", "success");
          loadRequests();
        });
      }
    });

    var markAllSentBtn = window.FOSS.dom.el("button", {
      title: "Mark every unsent draft as Sent after confirmation",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-mark-all-sent-btn",
      text: "Mark All Drafts Sent",
      onClick: function () {
        window.FOSS.dialogs.confirm("Mark ALL unsent drafted requests as Sent and start their statutory clocks?").then(function (yes) {
          if (!yes) return;
          window.FOSS.api("data_brokers_bulk_mark_sent", { all_drafts: true }).then(function (r) {
            window.FOSS.toast.show("Marked " + (r.marked || 0) + " draft(s) Sent", "success");
            loadRequests();
          });
        });
      }
    });

    var chaseResultsHost = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2",
      "data-testid": "data_brokers-chase-results"
    });
    var repliesResultsHost = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2",
      "data-testid": "data_brokers-replies-results"
    });

    var chaseBtn = window.FOSS.dom.el("button", {
      title: "Chase Overdue",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-chase-btn",
      text: "Chase Overdue",
      onClick: function () {
        window.FOSS.api("data_brokers_generate_chases", { confirm: true }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "Chase failed", "error");
            return;
          }
          renderChaseResults(res.reminders || [], res.complaints || []);
          window.FOSS.toast.show("Reminders: " + (res.reminders_count || 0) + ", Complaints: " + (res.complaints_count || 0), "info");
          loadRequests();
        });
      }
    });

    var imapBtn = window.FOSS.dom.el("button", {
      title: "Check Mailbox Replies over read-only IMAP (INBOX, Spam/Junk, All Mail)",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-imap-btn",
      text: "Check Replies (IMAP)...",
      onClick: function () {
        var passInput = window.FOSS.dom.el("input", {
          type: "password",
          className: "input input-sm",
          placeholder: "Mailbox app password (never saved)"
        });
        var hostInput = window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm",
          placeholder: "Optional IMAP host"
        });
        var box = window.FOSS.dom.el("div", { className: "stack-sm" }, [
          window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Scans INBOX, Spam/Junk, and All Mail read-only without storing your password." }),
          window.FOSS.components.field("App Password", passInput),
          window.FOSS.components.field("Custom IMAP Host (Optional)", hostInput)
        ]);
        window.FOSS.dialogs.custom({
          title: "Check Mailbox Replies",
          content: box,
          confirmText: "Check Inbox"
        }).then(function (confirmed) {
          if (!confirmed) return;
          window.FOSS.job("data_brokers_check_replies", {
            password: passInput.value,
            imap_host: hostInput.value
          }).then(function (res) {
            if (res.ok === false) {
              window.FOSS.toast.show(res.error || "IMAP check failed", "error");
              return;
            }
            renderReplyResults(res.replies || []);
            window.FOSS.toast.show("Processed " + (res.count || 0) + " reply(s)", "success");
            loadRequests();
          });
        });
      }
    });

    var exportCsvBtn = window.FOSS.dom.el("button", {
      title: "Export Tracker Log CSV locally (no network)",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-export-csv-btn",
      text: "Export CSV...",
      onClick: function () {
        window.FOSS.api("select_save_path", {
          title: "Export Data Broker Log",
          default_name: "data_brokers_report",
          file_types: [{ name: "CSV Spreadsheet (*.csv)", extensions: ["csv"] }]
        }).then(function (sRes) {
          if (!sRes || sRes.cancelled || !sRes.path) return;
          window.FOSS.api("data_brokers_export_report", { output_path: sRes.path, format: "csv" }).then(function () {
            window.FOSS.toast.show("Report exported", "success");
          });
        });
      }
    });

    var exportHtmlBtn = window.FOSS.dom.el("button", {
      title: "Export self-contained printable HTML compliance report (open in browser to print PDF)",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-export-html-btn",
      text: "Export Report (HTML / PDF Print)...",
      onClick: function () {
        window.FOSS.api("select_save_path", {
          title: "Export Privacy Compliance Report",
          default_name: "data_brokers_compliance_report",
          file_types: [{ name: "HTML Compliance Report (*.html)", extensions: ["html"] }]
        }).then(function (sRes) {
          if (!sRes || sRes.cancelled || !sRes.path) return;
          window.FOSS.api("data_brokers_export_report", { output_path: sRes.path, format: "html" }).then(function (r) {
            window.FOSS.toast.show("Compliance report exported", "success");
            if (r && r.output_path) window.FOSS.api("open_path", { path: r.output_path });
          });
        });
      }
    });

    var exportBackupBtn = window.FOSS.dom.el("button", {
      title: "Export local JSON backup of state.json without passwords",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-export-backup-btn",
      text: "Export Backup...",
      onClick: function () {
        window.FOSS.api("select_save_path", {
          title: "Save Data Broker Backup JSON",
          default_name: "data_brokers_backup",
          file_types: [{ name: "JSON Backup (*.json)", extensions: ["json"] }]
        }).then(function (sRes) {
          if (!sRes || sRes.cancelled || !sRes.path) return;
          window.FOSS.api("data_brokers_export_backup", { output_path: sRes.path }).then(function () {
            window.FOSS.toast.show("Backup saved locally", "success");
          });
        });
      }
    });

    var importBackupBtn = window.FOSS.dom.el("button", {
      title: "Import a JSON backup file after confirmation",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-import-backup-btn",
      text: "Import Backup...",
      onClick: function () {
        window.FOSS.api("select_file", {
          title: "Select Data Broker Backup JSON",
          file_types: [{ name: "JSON Backup (*.json)", extensions: ["json"] }]
        }).then(function (fRes) {
          if (!fRes || fRes.cancelled || !fRes.path) return;
          window.FOSS.dialogs.confirm("Replace your current state.json with this backup file?").then(function (yes) {
            if (!yes) return;
            window.FOSS.api("data_brokers_import_backup", { file_path: fRes.path, confirm: true }).then(function (iRes) {
              if (iRes.ok === false) {
                window.FOSS.toast.show(iRes.error || "Import failed", "error");
                return;
              }
              window.FOSS.toast.show("Backup imported (" + (iRes.requests_total || 0) + " requests)", "success");
              loadRequests();
            });
          });
        });
      }
    });

    var deleteAllBtn = window.FOSS.dom.el("button", {
      title: "Delete state.json, state.bak, and outbox folder permanently",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "data_brokers-delete-all-btn",
      text: "Delete All My Data...",
      onClick: function () {
        window.FOSS.dialogs.confirm("Permanently delete state.json, state.bak, and the outbox folder? Export a backup first if needed.").then(function (yes) {
          if (!yes) return;
          window.FOSS.api("data_brokers_delete_all_data", { confirm: true }).then(function () {
            window.FOSS.toast.show("Deleted local state.json and outbox files", "success");
            loadRequests();
          });
        });
      }
    });

    var safetyNoticeCard = window.FOSS.dom.el("div", {
      className: "card card-compact text-xs text-muted",
      "data-testid": "data_brokers-safety-notice",
      text: "Data folder & permissions loading..."
    });
    fetchSummary().then(function (s) {
      var ds = (s && s.data_safety) || {};
      var files = (ds.personal_data_files || []).map(function (f) { return f.file + " (" + f.contains + ")"; }).join("; ");
      safetyNoticeCard.textContent = "Data folder: " + (ds.data_dir || "(local profile folder)") + ". Personal files: " + files + ". " + (ds.windows_warning || "");
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      chipRow,
      window.FOSS.dom.el("div", { className: "tool-setup-bar mt-1" }, [
        filterSelect,
        searchInput,
        againDaysLabel,
        againDaysInput,
        saveAgainBtn,
        markSelectedSentBtn,
        markAllSentBtn,
        chaseBtn,
        imapBtn,
        exportCsvBtn,
        exportHtmlBtn,
        exportBackupBtn,
        importBackupBtn,
        deleteAllBtn
      ]),
      safetyNoticeCard
    ]);

    var tableHost = window.FOSS.dom.el("div", {
      className: "card card-compact table-wrap tool-output-scroll",
      "data-testid": "data_brokers-tracker-table"
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      setupCard,
      tableHost,
      chaseResultsHost,
      repliesResultsHost
    ]));

    function renderChaseResults(reminders, complaints) {
      chaseResultsHost.replaceChildren();
      chaseResultsHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Chase Overdue Results (" + reminders.length + " reminder(s), " + complaints.length + " complaint(s))" }));
      reminders.forEach(function (rem) {
        var queueBtn = window.FOSS.dom.el("button", {
          title: "Queue reminder for sending",
          className: "btn btn-primary btn-sm",
          type: "button",
          text: "Queue to Send",
          onClick: function () {
            window.FOSS.api("data_brokers_queue_reminder", { ref: rem.ref }).then(function () {
              window.FOSS.toast.show("Queued reminder for " + rem.broker, "success");
            });
          }
        });
        chaseResultsHost.appendChild(window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-1" }, [
          window.FOSS.dom.el("div", { className: "row-between" }, [
            window.FOSS.dom.el("strong", { className: "text-xs", text: "Reminder: " + rem.broker + " (" + rem.ref + ")" }),
            queueBtn
          ]),
          window.FOSS.dom.el("div", { className: "text-xs font-mono text-muted", text: rem.subject || rem.form || "" }),
          window.FOSS.dom.el("textarea", { className: "textarea text-xs font-mono", rows: 3, readOnly: true, "aria-label": "Reminder preview", value: rem.body || "" })
        ]));
      });
      complaints.forEach(function (cmp) {
        chaseResultsHost.appendChild(window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-1" }, [
          window.FOSS.dom.el("strong", { className: "text-xs", text: "Complaint Ready: " + cmp.broker + " (" + cmp.ref + ") - " + cmp.regulator }),
          window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Reason: " + cmp.why }),
          window.FOSS.dom.el("div", { className: "text-xs", text: "How to file: " + cmp.how }),
          window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Include: " + cmp.include })
        ]));
      });
    }

    function renderReplyResults(repliesList) {
      repliesResultsHost.replaceChildren();
      repliesResultsHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Check Replies Results & Teach Classifier (" + repliesList.length + " item(s))" }));
      repliesList.forEach(function (rep) {
        var overrideSel = window.FOSS.dom.el("select", { className: "select select-sm", "aria-label": "Override reply meaning" }, [
          window.FOSS.dom.el("option", { value: "done", text: "Meaning: Deleted (done)" }),
          window.FOSS.dom.el("option", { value: "no_record", text: "Meaning: No Record Held" }),
          window.FOSS.dom.el("option", { value: "click_link", text: "Meaning: Click Link to Confirm" }),
          window.FOSS.dom.el("option", { value: "use_form", text: "Meaning: Must Use Web Form" }),
          window.FOSS.dom.el("option", { value: "wants_id", text: "Meaning: Demands Photo ID" }),
          window.FOSS.dom.el("option", { value: "wants_details", text: "Meaning: Wants Extra Details" }),
          window.FOSS.dom.el("option", { value: "refused", text: "Meaning: Refused" }),
          window.FOSS.dom.el("option", { value: "received", text: "Meaning: Automatic Receipt" }),
          window.FOSS.dom.el("option", { value: "bounced", text: "Meaning: Bounced / Dead Email" })
        ]);
        var applyBtn = window.FOSS.dom.el("button", {
          title: "Apply manual reply classification",
          className: "btn btn-secondary btn-sm",
          type: "button",
          text: "Apply Meaning",
          onClick: function () {
            window.FOSS.api("data_brokers_override_reply", { ref: rep.ref, kind: overrideSel.value }).then(function () {
              window.FOSS.toast.show("Updated reply classification for " + rep.broker, "success");
              loadRequests();
            });
          }
        });
        var tagText = rep.kind + (rep.highlight ? " [ACTION REQUIRED]" : "") + (rep.folder ? (" [" + rep.folder + "]") : "");
        repliesResultsHost.appendChild(window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-1" }, [
          window.FOSS.dom.el("div", { className: "row-between flex-wrap" }, [
            window.FOSS.dom.el("strong", { className: "text-xs", text: (rep.broker || rep.ref) + " (" + rep.ref + ") - " + tagText }),
            window.FOSS.dom.el("div", { className: "row gap-1" }, [overrideSel, applyBtn])
          ]),
          window.FOSS.dom.el("div", { className: "text-xs", text: rep.meaning || "" }),
          window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Next action: " + (rep.next_action || "") })
        ]));
      });

      var teachKind = window.FOSS.dom.el("select", { className: "select select-sm", "aria-label": "Reply rule classification" }, [
        window.FOSS.dom.el("option", { value: "done", text: "Teach: Deleted" }),
        window.FOSS.dom.el("option", { value: "no_record", text: "Teach: No Record" }),
        window.FOSS.dom.el("option", { value: "use_form", text: "Teach: Use Web Form" }),
        window.FOSS.dom.el("option", { value: "wants_id", text: "Teach: Demands ID" }),
        window.FOSS.dom.el("option", { value: "click_link", text: "Teach: Click Link" }),
        window.FOSS.dom.el("option", { value: "refused", text: "Teach: Refused" }),
        window.FOSS.dom.el("option", { value: "received", text: "Teach: Receipt Only" })
      ]);
      var teachPhrase = window.FOSS.dom.el("input", {
        type: "text",
        className: "input input-sm grow",
        placeholder: "Paste 2-12 words from reply (no emails/numbers/URLs)...",
        "aria-label": "Phrase to teach"
      });
      var teachBtn = window.FOSS.dom.el("button", {
        title: "Teach classifier this phrase",
        className: "btn btn-primary btn-sm",
        type: "button",
        text: "Teach Rule",
        onClick: function () {
          window.FOSS.api("data_brokers_teach_reply", { kind: teachKind.value, phrase: teachPhrase.value }).then(function (r) {
            if (r.ok === false) {
              window.FOSS.toast.show(r.error || "Could not teach rule", "error");
              return;
            }
            teachPhrase.value = "";
            window.FOSS.toast.show("Learned rule saved (" + (r.rules_you_taught || 0) + " total)", "success");
          });
        }
      });
      repliesResultsHost.appendChild(window.FOSS.dom.el("div", { className: "row gap-2 flex-wrap mt-1" }, [teachKind, teachPhrase, teachBtn]));
    }

    function setSort(field) {
      if (trackerSortBy === field) {
        trackerSortDir = trackerSortDir === "asc" ? "desc" : "asc";
      } else {
        trackerSortBy = field;
        trackerSortDir = "asc";
      }
      loadRequests();
    }

    function loadRequests() {
      window.FOSS.api("data_brokers_list_requests", {
        status: filterSelect.value,
        query: searchInput.value,
        sort_by: trackerSortBy,
        sort_dir: trackerSortDir
      }, { silent: true }).then(function (res) {
        var reqs = (res && res.requests) || [];
        var counts = (res && res.counts) || {};
        chipRow.replaceChildren();
        [
          ["all", "All (" + (counts.all || 0) + ")"],
          ["draft", "Drafts (" + (counts.draft || 0) + ")"],
          ["form", "Forms (" + (counts.form || 0) + ")"],
          ["sent", "Sent / Waiting (" + (counts.sent_waiting || 0) + ")"],
          ["overdue", "Overdue (" + (counts.overdue || 0) + ")"],
          ["done", "Deleted (" + (counts.done || 0) + ")"],
          ["no_record", "No Record (" + (counts.no_record || 0) + ")"],
          ["refused", "Refused (" + (counts.refused || 0) + ")"]
        ].forEach(function (pair) {
          chipRow.appendChild(window.FOSS.dom.el("button", {
            title: "Filter tracker to " + pair[1],
            type: "button",
            className: filterSelect.value === pair[0] ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm",
            text: pair[1],
            onClick: function () { filterSelect.value = pair[0]; loadRequests(); }
          }));
        });
        if (res && res.last_replies) {
          renderReplyResults(res.last_replies);
        } else {
          renderReplyResults([]);
        }

        statusBar.textContent = reqs.length + " request(s) matching filter";
        tableHost.replaceChildren();
        if (!reqs.length) {
          tableHost.appendChild(window.FOSS.dom.el("div", {
            className: "text-xs text-muted p-3",
            text: "No requests matching this filter yet."
          }));
          return;
        }
        var trs = reqs.map(function (r) {
          var chk = window.FOSS.dom.el("input", {
            type: "checkbox",
            checked: Boolean(selectedTrackerRefs[r.ref]),
            "aria-label": "Select request " + r.ref
          });
          chk.addEventListener("change", function () { selectedTrackerRefs[r.ref] = chk.checked; });
          var markDoneBtn = window.FOSS.dom.el("button", {
            title: "Confirm Deleted",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: "Confirm Deleted",
            onClick: function () {
              window.FOSS.api("data_brokers_mark_state", { ref: r.ref, state: "done" }).then(loadRequests);
            }
          });
          var markSentBtn = r.state === "draft" ? window.FOSS.dom.el("button", {
            title: "Mark Sent",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: "Mark Sent",
            onClick: function () {
              window.FOSS.api("data_brokers_mark_state", { ref: r.ref, state: "sent" }).then(loadRequests);
            }
          }) : null;
          var actions = [markDoneBtn];
          if (markSentBtn) actions.unshift(markSentBtn);

          return window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("td", {}, [chk]),
            window.FOSS.dom.el("td", { className: "font-mono text-xs", text: r.ref }),
            window.FOSS.dom.el("td", { className: "font-semibold text-xs", text: r.broker_name }),
            window.FOSS.dom.el("td", { className: "text-xs", text: r.state_label + (r.overdue ? " (OVERDUE)" : "") }),
            window.FOSS.dom.el("td", { className: "text-xs font-mono", text: r.sent_day || "-" }),
            window.FOSS.dom.el("td", { className: "text-xs font-mono", text: r.due_day || "-" }),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("div", { className: "row gap-1" }, actions)])
          ]);
        });
        tableHost.appendChild(window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "Sel", title: "Select row for bulk actions" }),
              window.FOSS.dom.el("th", {}, [window.FOSS.dom.el("button", { type: "button", className: "btn btn-ghost btn-sm", text: "Ref", title: "Sort by request reference", onClick: function () { setSort("ref"); } })]),
              window.FOSS.dom.el("th", {}, [window.FOSS.dom.el("button", { type: "button", className: "btn btn-ghost btn-sm", text: "Broker", title: "Sort by broker name", onClick: function () { setSort("broker_name"); } })]),
              window.FOSS.dom.el("th", {}, [window.FOSS.dom.el("button", { type: "button", className: "btn btn-ghost btn-sm", text: "Status", title: "Sort by request state", onClick: function () { setSort("state"); } })]),
              window.FOSS.dom.el("th", {}, [window.FOSS.dom.el("button", { type: "button", className: "btn btn-ghost btn-sm", text: "Sent", title: "Sort by date sent", onClick: function () { setSort("sent_at"); } })]),
              window.FOSS.dom.el("th", {}, [window.FOSS.dom.el("button", { type: "button", className: "btn btn-ghost btn-sm", text: "Due", title: "Sort by statutory deadline", onClick: function () { setSort("due_at"); } })]),
              window.FOSS.dom.el("th", { text: "Actions", title: "Mark Sent or Confirm Deleted manually" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ]));
      });
    }

    renderChaseResults([], []);
    filterSelect.addEventListener("change", loadRequests);
    searchInput.addEventListener("input", loadRequests);
    loadRequests();
  }

  function renderFormsTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-forms-page");

    var selectedRefs = {};
    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-forms-status",
      text: "Loading queued web-form requests..."
    });

    var copyStrip = window.FOSS.dom.el("div", {
      className: "card card-compact row gap-2 flex-wrap",
      "data-testid": "data_brokers-forms-copy-strip"
    });

    var bulkSubmitBtn = window.FOSS.dom.el("button", {
      title: "Mark checked web-form requests as submitted",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-forms-bulk-submit-btn",
      text: "Mark Selected Submitted",
      onClick: function () {
        var refs = Object.keys(selectedRefs).filter(function (k) { return selectedRefs[k]; });
        if (!refs.length) {
          window.FOSS.toast.show("Check one or more forms first.", "info");
          return;
        }
        window.FOSS.api("data_brokers_bulk_mark_sent", { refs: refs }).then(function (r) {
          selectedRefs = {};
          window.FOSS.toast.show("Marked " + (r.marked || 0) + " form(s) submitted", "success");
          loadForms();
        });
      }
    });

    var listHost = window.FOSS.dom.el("div", {
      className: "flex-col gap-2",
      "data-testid": "data_brokers-forms-list"
    });

    var whoGetsWhatBar = window.FOSS.dom.el("div", {
      className: "card card-compact text-xs",
      "data-testid": "data_brokers-forms-who-gets-what",
      text: "Who gets what: Only your checked search identifiers below are pasted into web forms; any reply-only burner email stays excluded."
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      whoGetsWhatBar,
      window.FOSS.dom.el("div", { className: "row-between flex-wrap" }, [
        window.FOSS.dom.el("strong", { className: "text-sm", text: "One-Click Copy Profile Fields" }),
        bulkSubmitBtn
      ]),
      copyStrip,
      listHost
    ]));

    function loadForms() {
      window.FOSS.api("data_brokers_forms_queue", {}, { silent: true }).then(function (res) {
        var forms = (res && res.forms) || [];
        var fields = (res && res.profile_fields) || [];
        statusBar.textContent = forms.length + " web-form request(s) ready to complete manually.";
        copyStrip.replaceChildren();
        fields.forEach(function (fld) {
          copyStrip.appendChild(window.FOSS.dom.el("button", {
            title: "Copy " + fld.label + ": " + fld.value,
            className: "btn btn-secondary btn-sm",
            type: "button",
            text: "Copy " + fld.label,
            onClick: function () {
              window.FOSS.api("copy_to_clipboard", { text: fld.value }).then(function () {
                window.FOSS.toast.show("Copied " + fld.label, "success");
              });
            }
          }));
        });
        copyStrip.classList.toggle("hidden", fields.length === 0);

        listHost.replaceChildren();
        if (!forms.length) {
          listHost.appendChild(window.FOSS.dom.el("div", {
            className: "card card-compact text-xs text-muted",
            text: "No web-form brokers queued yet. Use Generate Drafts (Web Form Sheets) or Send Everything Eligible."
          }));
          return;
        }
        forms.forEach(function (item) {
          var chk = window.FOSS.dom.el("input", {
            type: "checkbox",
            checked: Boolean(selectedRefs[item.ref]),
            "aria-label": "Select form " + item.broker_name
          });
          chk.addEventListener("change", function () { selectedRefs[item.ref] = chk.checked; });

          var openBtn = window.FOSS.dom.el("button", {
            title: "Open web form in browser",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: "Open URL",
            onClick: function () { window.FOSS.api("open_url", { url: item.form_url }); }
          });
          var liveFillBtn = window.FOSS.dom.el("button", {
            title: "Open this form in a visible browser window and pre-fill matching fields so you only solve any CAPTCHA and submit",
            className: "btn btn-primary btn-sm",
            type: "button",
            text: "Auto-Fill in Browser",
            onClick: function () {
              window.FOSS.dialogs.confirm("Pre-fill your matching search details on " + item.broker_name + " so you can review, solve any CAPTCHA yourself, and click Submit?", "Pre-Fill Web Form").then(function (okPre) {
                if (!okPre) return;
                window.FOSS.api("data_brokers_open_form_prefill", { ref: item.ref, confirm_each: true }).then(function (r) {
                  if (!r || r.ok === false || r.mode === "guided_copy_only") {
                    window.FOSS.api("open_url", { url: item.form_url });
                    window.FOSS.toast.show((r && r.message) || "Opened URL; use Copy buttons above.", "info");
                    return;
                  }
                  window.FOSS.toast.show(r.message || "Pre-filled in browser", "info");
                });
              });
            }
          });
          var copyTextBtn = window.FOSS.dom.el("button", {
            title: "Copy request text to paste into form",
            className: "btn btn-secondary btn-sm",
            type: "button",
            text: "Copy Request Text",
            onClick: function () {
              window.FOSS.api("copy_to_clipboard", { text: item.request_text || "" }).then(function () {
                window.FOSS.toast.show("Request text copied", "success");
              });
            }
          });
          var checkFormBtn = window.FOSS.dom.el("button", {
            title: "Fetch and inspect what fields this form requests (uses network)",
            className: "btn btn-secondary btn-sm",
            type: "button",
            text: "See what this form asks for (uses network)",
            onClick: function () {
              window.FOSS.api("data_brokers_check_form", { ref: item.ref }).then(function (cRes) {
                if (cRes.ok === false) {
                  window.FOSS.toast.show(cRes.error || "Could not check form", "error");
                  return;
                }
                window.FOSS.toast.show(cRes.meaning || "Form checked", "info");
                loadForms();
              });
            }
          });
          var analyzeBtn = window.FOSS.dom.el("button", {
            title: "Inspect this form page once (uses network) to check CAPTCHAs and 100% deterministic field matching",
            className: "btn btn-secondary btn-sm",
            type: "button",
            text: "Analyze Safety (100% Gate)",
            onClick: function () {
              window.FOSS.api("data_brokers_analyze_form", { ref: item.ref }).then(function (aRes) {
                if (aRes.ok === false) {
                  window.FOSS.toast.show(aRes.error || "Analysis failed", "error");
                  return;
                }
                if (aRes.auto_fill_ready) {
                  var pairs = (aRes.field_mappings || []).filter(function (m) { return m.mapped; });
                  var agreeChk = window.FOSS.dom.el("input", { type: "checkbox" });
                  var subChk = window.FOSS.dom.el("input", { type: "checkbox" });
                  var modalBody = window.FOSS.dom.el("div", { className: "stack-sm" }, [
                    window.FOSS.dom.el("div", { className: "text-xs", text: "100% deterministic match, zero CAPTCHA detected. Exact values to fill for " + item.broker_name + ":" }),
                    window.FOSS.dom.el("div", { className: "card card-compact text-xs font-mono" }, pairs.map(function (p) {
                      return window.FOSS.dom.el("div", { text: p.label + " -> " + p.mapped_value });
                    })),
                    window.FOSS.dom.el("label", { className: "row gap-2 text-xs" }, [agreeChk, document.createTextNode("I approve filling ONLY these fields on this specific form.")]),
                    window.FOSS.dom.el("label", { className: "row gap-2 text-xs" }, [subChk, document.createTextNode("Also click Submit if zero CAPTCHA appears at runtime.")])
                  ]);
                  window.FOSS.dialogs.custom({
                    title: "Per-Form Verified Pre-Fill Consent",
                    content: modalBody,
                    confirmText: "Approve & Pre-Fill"
                  }).then(function (okFill) {
                    if (!okFill || !agreeChk.checked) return;
                    window.FOSS.api("data_brokers_execute_assisted_form", {
                      ref: item.ref,
                      confirm_each: true,
                      auto_submit: Boolean(subChk.checked)
                    }).then(function (exRes) {
                      window.FOSS.toast.show(exRes.message || "Assisted session finished", exRes.submitted ? "success" : "info");
                      loadForms();
                    });
                  });
                } else {
                  window.FOSS.toast.show((aRes.blocking_reasons && aRes.blocking_reasons[0]) || "Manual assisted mode required", "info");
                  loadForms();
                }
              });
            }
          });
          var idWallBtn = window.FOSS.dom.el("button", {
            title: "Escalate if this form demands a photo ID or government ID",
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: "Form Demands ID",
            onClick: function () {
              window.FOSS.api("data_brokers_form_demands_id", { ref: item.ref }).then(function (idRes) {
                if (idRes.ok === false) {
                  window.FOSS.toast.show(idRes.error || "Failed", "error");
                  return;
                }
                window.FOSS.toast.show(idRes.meaning || "Recorded ID wall", "info");
                loadForms();
              });
            }
          });
          var card = window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-1" }, [
            window.FOSS.dom.el("div", { className: "row-between flex-wrap" }, [
              window.FOSS.dom.el("div", { className: "row gap-2 items-center" }, [
                chk,
                window.FOSS.dom.el("strong", { className: "text-xs", text: item.broker_name + " (" + item.ref + ")" })
              ]),
              window.FOSS.dom.el("div", { className: "row gap-1 flex-wrap" }, [liveFillBtn, openBtn, copyTextBtn, checkFormBtn, analyzeBtn, idWallBtn])
            ]),
            window.FOSS.dom.el("div", { className: "text-xs font-mono text-muted", text: item.form_url }),
            item.form_check ? window.FOSS.dom.el("div", { className: "text-xs", text: "Form inspection: " + (item.form_check.meaning || "") }) : null
          ].filter(Boolean));
          listHost.appendChild(card);
        });
      });
    }

    loadForms();
  }

  function renderHelpTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "data_brokers-help-page");
    var glossaryItems = [
      ["Burner / Reply-only mailbox", "A dedicated inbox used solely for broker replies. Never listed in broker search details, and brokers are told never to call or text you."],
      ["Check Overdue & Follow-Ups", "Checks sent requests, drafts follow-up reminders past deadline, and flags brokers ready for a regulator complaint or 6-month re-check."],
      ["Re-check after N days (180 default)", "Brokers sometimes re-add your data later. After 180 days (6 months), cleared brokers become eligible for a fresh check."],
      ["Workplace / B2B directories", "Brokers selling business contact directories (ZoomInfo, Apollo, Lusha, SignalHire). Enabled by default for complete removal coverage; turn off only if you want cold sales outreach."],
      ["State / Country Privacy Law", "Sets your cited statute, legal response deadline (30, 45, or 90 days), and regulator complaint route."],
      ["App password", "Provider security password for SMTP sending and read-only IMAP checking (Gmail, Yahoo, iCloud)."],
      ["SMTP & IMAP", "SMTP sends outgoing mail (port 587 STARTTLS or 465 SSL). IMAP scans replies read-only (port 993 SSL)."],
      ["Registry", "Public California CPPA, Oregon DFR, Texas SOS, and Vermont SOS broker lists."],
      ["Skip / Draft / Mark Sent", "Skip excludes a broker; Draft saves locally without sending; Mark Sent starts the deadline clock."],
      ["Chase Overdue / Confirm Deleted", "Chase Overdue drafts reminders or complaints past deadline; Confirm Deleted marks complete."],
      ["Statuses", "Draft, Web Form Waiting, Sent & Waiting, Acknowledged, Answered, ID Wall, Refused Twice, Bounced, No Record, Deleted."]
    ];
    var card = window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-2" }, [
      window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Help Glossary & Network Action Matrix" }),
      window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Local only: Save Profile, Generate Drafts, Chase Overdue, Mark Sent, Confirm Deleted, Export CSV, and Build Send/Forms HTML." }),
      window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Uses network only when clicked: Test Connection (SMTP/IMAP login only), Send via SMTP (sends drafted letters), Check Replies IMAP (read-only inbox fetch), Refresh Registries (downloads public CPPA CSV)." })
    ]);
    glossaryItems.forEach(function (pair) {
      card.appendChild(window.FOSS.dom.el("div", { className: "text-xs" }, [
        window.FOSS.dom.el("strong", { text: pair[0] + ": " }),
        window.FOSS.dom.el("span", { className: "text-muted", text: pair[1] })
      ]));
    });
    panel.appendChild(card);
  }

  function renderBrokersAndFormsTab(panel) {
    panel.replaceChildren();
    var formsSectionHost = window.FOSS.dom.el("div");
    var formsAccordion = window.FOSS.dom.el("details", {
      open: true,
      className: "db-accordion mb-3",
      "data-testid": "data_brokers-forms-accordion"
    }, [
      window.FOSS.dom.el("summary", { className: "font-semibold text-sm" }, [
        window.FOSS.dom.el("span", { text: "Pending Web Forms Action Queue (One-Click Copy & Inspect)" })
      ]),
      window.FOSS.dom.el("div", { className: "mt-2" }, [formsSectionHost])
    ]);
    var brokersSectionHost = window.FOSS.dom.el("div");
    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      formsAccordion,
      brokersSectionHost
    ]));
    renderFormsTab(formsSectionHost);
    renderBrokersTab(brokersSectionHost);
  }

  function renderActivityAndHelpTab(panel) {
    panel.replaceChildren();
    var lettersHost = window.FOSS.dom.el("div");
    var trackerHost = window.FOSS.dom.el("div");
    var trackerAccordion = window.FOSS.dom.el("details", {
      open: true,
      className: "db-accordion",
      "data-testid": "data_brokers-tracker-accordion"
    }, [
      window.FOSS.dom.el("summary", { className: "font-semibold text-sm" }, [
        window.FOSS.dom.el("span", { text: "Live Request Timeline, Overdue Escalations, Reply Scanner & Compliance Export" })
      ]),
      window.FOSS.dom.el("div", { className: "mt-2" }, [trackerHost])
    ]);
    var manualAccordion = window.FOSS.dom.el("details", {
      open: true,
      className: "db-accordion mt-2",
      "data-testid": "data_brokers-manual-batch-accordion"
    }, [
      window.FOSS.dom.el("summary", { className: "font-semibold text-sm" }, [
        window.FOSS.dom.el("span", { text: "Manual Queue & Letter Preview (Remove My Data handles this automatically)" })
      ]),
      window.FOSS.dom.el("div", { className: "mt-2" }, [lettersHost])
    ]);
    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      trackerAccordion,
      manualAccordion
    ]));
    renderTrackerTab(trackerHost);
    renderLettersTab(lettersHost);
  }

  window.FOSS.router.register({
    id: "data_brokers",
    title: "Data Broker Remover",
    navName: "Data Brokers",
    category: "Security & Network",
    icon: "data_brokers",
    workbench: true,
    tabs: [
      { id: "profile", label: "Auto-Remove", aliases: ["main"], render: renderProfileTab },
      { id: "brokers", label: "Brokers & Forms", aliases: ["forms"], render: renderBrokersAndFormsTab },
      { id: "letters", label: "Activity", aliases: ["tracker", "help"], render: renderActivityAndHelpTab }
    ]
  });
})();
