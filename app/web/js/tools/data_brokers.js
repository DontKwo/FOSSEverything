// Data Broker Remover: local-first opt-out & deletion requests powered by gary23w/f-ck_data_brokers.
window.FOSS = window.FOSS || {};

(function () {
  var cachedSummary = null;
  var selectedRequestRef = "";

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

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-status",
      text: "Local-first privacy workflow. All details stay on this device."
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

    var nameInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Full legal name",
      "data-testid": "data_brokers-name-input",
      "aria-label": "Full legal name"
    });
    var emailInput = window.FOSS.dom.el("input", {
      type: "email",
      className: "input input-sm",
      placeholder: "you@example.com",
      "data-testid": "data_brokers-email-input",
      "aria-label": "Primary email address"
    });
    var email2Input = window.FOSS.dom.el("input", {
      type: "email",
      className: "input input-sm",
      placeholder: "Optional second email",
      "data-testid": "data_brokers-email2-input",
      "aria-label": "Secondary email address"
    });
    var cityInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "City or town (optional)",
      "data-testid": "data_brokers-city-input",
      "aria-label": "City"
    });
    var regionInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "State / Province (optional)",
      "data-testid": "data_brokers-region-input",
      "aria-label": "Region"
    });
    var countryInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Country (optional)",
      "data-testid": "data_brokers-country-input",
      "aria-label": "Country"
    });
    var placeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "data_brokers-place-select",
      "aria-label": "Jurisdiction"
    });

    var replyOnlySwitch = window.FOSS.components.switch({
      testid: "data_brokers-reply-only",
      label: "Primary email is a burner (request lookup only via second email)",
      checked: false
    });

    var businessSwitch = window.FOSS.components.switch({
      testid: "data_brokers-business-toggle",
      label: "Include B2B work-contact brokers",
      checked: false,
      onChange: function (checked) {
        window.FOSS.api("data_brokers_set_business", { enabled: checked }).then(function () {
          refreshView();
        });
      }
    });

    var streetInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Opt-in street address (kept excluded unless checked)",
      "data-testid": "data_brokers-street-input",
      "aria-label": "Street Address Opt-In"
    });
    var includeStreetChk = window.FOSS.components.switch({
      testid: "data_brokers-include-street",
      label: "Include street address in letters (trade-off: better matching vs more exposure)",
      checked: false
    });
    var dobInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Opt-in date of birth YYYY-MM-DD",
      "data-testid": "data_brokers-dob-input",
      "aria-label": "Date of birth opt-in"
    });
    var includeDobChk = window.FOSS.components.switch({
      testid: "data_brokers-include-dob",
      label: "Include DOB in letters (trade-off: better matching vs more exposure)",
      checked: false
    });
    var aliasesInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Comma-separated aliases / former names",
      "data-testid": "data_brokers-aliases-input",
      "aria-label": "Aliases and former names"
    });
    var extraSearchEmailsInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Additional search emails (comma-separated)",
      "data-testid": "data_brokers-extra-emails-input",
      "aria-label": "Additional searchable emails"
    });
    var pastLocationsInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Past cities/states (semicolon-separated, e.g. Austin, TX; Denver, CO)",
      "data-testid": "data_brokers-past-locations-input",
      "aria-label": "Past locations"
    });
    var phonesInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Optional phone numbers (comma-separated)",
      "data-testid": "data_brokers-phones-input",
      "aria-label": "Phone numbers opt-in"
    });
    var includePhoneChk = window.FOSS.components.switch({
      testid: "data_brokers-include-phone",
      label: "Include phone numbers in letters (opt-in)",
      checked: false
    });

    var saveBtn = window.FOSS.dom.el("button", {
      title: "Save Profile & Apply Law",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "data_brokers-save-profile-btn",
      text: "Save Profile & Apply Law",
      onClick: function () {
        clearError();
        var namesList = [{ value: nameInput.value, kind: "legal", include: true }];
        String(aliasesInput.value || "").split(",").forEach(function (a) {
          var clean = a.trim();
          if (clean) namesList.push({ value: clean, kind: "alias", include: true });
        });
        var emailsList = [{
          value: emailInput.value,
          role: replyOnlySwitch.isChecked() ? "reply_only" : "search",
          include: !replyOnlySwitch.isChecked()
        }];
        if (email2Input.value.trim()) {
          emailsList.push({ value: email2Input.value.trim(), role: "search", include: true });
        }
        String(extraSearchEmailsInput.value || "").split(",").forEach(function (em) {
          var clean = em.trim();
          if (clean) emailsList.push({ value: clean, role: "search", include: true });
        });
        var locsList = [{ city: cityInput.value, region: regionInput.value, country: countryInput.value, kind: "current", include: true }];
        String(pastLocationsInput.value || "").split(";").forEach(function (seg) {
          var parts = seg.split(",").map(function (s) { return s.trim(); });
          if (parts.some(Boolean)) {
            locsList.push({ city: parts[0] || "", region: parts[1] || "", country: parts[2] || "", kind: "past", include: true });
          }
        });
        var phonesList = [];
        String(phonesInput.value || "").split(",").forEach(function (ph) {
          var clean = ph.trim();
          if (clean) phonesList.push({ value: clean, include: includePhoneChk.isChecked() });
        });
        window.FOSS.api("data_brokers_save_profile", {
          name: nameInput.value,
          email: emailInput.value,
          email2: email2Input.value,
          city: cityInput.value,
          region: regionInput.value,
          country: countryInput.value,
          place: placeSelect.value || "us_other",
          reply_only: replyOnlySwitch.isChecked(),
          names: namesList,
          emails: emailsList,
          locations: locsList,
          phones: phonesList,
          street_address: streetInput.value,
          include_street_address: includeStreetChk.isChecked(),
          date_of_birth: dobInput.value,
          include_date_of_birth: includeDobChk.isChecked()
        }).then(function (res) {
          if (res.ok === false) {
            showError(res.error || "Failed to save profile");
            return;
          }
          window.FOSS.toast.show("Profile saved locally", "success");
          refreshView();
        });
      }
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "data_brokers-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "row-between flex-wrap" }, [
        window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: "Your Removal Profile (Stored Only On This PC)" }),
        window.FOSS.dom.el("span", { className: "badge badge-info text-xs", text: "Local-First / Optional Mail" })
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-grid" }, [
        window.FOSS.components.field("Full Legal Name", nameInput),
        window.FOSS.components.field("Aliases / Former Names", aliasesInput),
        window.FOSS.components.field("Primary Email (Replies / Burner)", emailInput),
        window.FOSS.components.field("Second Search Email (Optional)", email2Input),
        window.FOSS.components.field("Additional Search Emails", extraSearchEmailsInput),
        window.FOSS.components.field("Jurisdiction / Privacy Law", placeSelect),
        window.FOSS.components.field("City (Optional)", cityInput),
        window.FOSS.components.field("State / Region (Optional)", regionInput),
        window.FOSS.components.field("Country (Optional)", countryInput),
        window.FOSS.components.field("Past Locations (Semicolon-Separated)", pastLocationsInput),
        window.FOSS.components.field("Optional Phones (Opt-In)", phonesInput),
        window.FOSS.components.field("Optional Street Address (Opt-In)", streetInput),
        window.FOSS.components.field("Optional Date of Birth (Opt-In)", dobInput)
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        replyOnlySwitch.el,
        includePhoneChk.el,
        includeStreetChk.el,
        includeDobChk.el,
        businessSwitch.el,
        saveBtn
      ])
    ]);

    var lawHost = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-3 tool-output-scroll",
      "data-testid": "data_brokers-law-summary"
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      errorBanner,
      setupCard,
      lawHost
    ]));

    function renderLawDetails(summary) {
      lawHost.replaceChildren();
      var counts = summary.counts || {};
      var kpiRow = window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "Known Brokers: " + (summary.brokers_total || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "With Email: " + (summary.brokers_with_email || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-neutral text-xs", text: "Form Only: " + (summary.brokers_form_only || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-info text-xs", text: "Drafts Waiting: " + (counts.draft || 0) }),
        window.FOSS.dom.el("span", { className: "badge badge-success text-xs", text: "Confirmed Deleted: " + ((counts.done || 0) + (counts.no_record || 0)) })
      ]);
      lawHost.appendChild(kpiRow);

      var meta = summary.law_metadata || {};
      lawHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Applicable Law: " + (summary.law_name || "") + " (" + (summary.deadline_days || 30) + " day deadline)" }));
      if (meta.deletion_statute) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Deletion statute: " + meta.deletion_statute }));
      }
      if (meta.opt_out_statute) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Opt-out statute: " + meta.opt_out_statute }));
      }
      if (meta.who_may_exercise) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Who may exercise: " + meta.who_may_exercise }));
      }
      if (meta.regulator_name) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Regulator & complaint route: " + meta.regulator_name + ". " + (meta.complaint_route || "") }));
      }
      if (meta.official_registry && meta.official_registry.name) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "banner info text-xs", text: "Official registry: " + meta.official_registry.name + " (" + meta.official_registry.statute + "): " + meta.official_registry.url }));
      }
      if (meta.source_url) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted", text: "Verified source (" + (meta.last_verified || "") + "): " + meta.source_url }));
      }
      lawHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-xs mt-1", text: "Exact Citation Text Sent in Requests:" }));
      lawHost.appendChild(window.FOSS.dom.el("textarea", {
        className: "textarea text-xs font-mono",
        rows: 5,
        readOnly: true,
        "aria-label": "Exact statute citation text",
        "data-testid": "data_brokers-law-preview",
        value: summary.law_text || ""
      }));

      var disc = summary.disclosure_preview || {};
      if (disc.text) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-xs mt-1", text: "Live Letter Identifier Disclosure Preview:" }));
        lawHost.appendChild(window.FOSS.dom.el("textarea", {
          className: "textarea text-xs font-mono",
          rows: 5,
          readOnly: true,
          "aria-label": "Live identifier disclosure preview",
          value: disc.text
        }));
      }

      var tips = summary.regional_tips || [];
      if (tips.length) {
        lawHost.appendChild(window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Free Official Opt-Out Steps For Your Area" }));
        tips.forEach(function (t) {
          lawHost.appendChild(window.FOSS.dom.el("div", { className: "banner info text-xs", text: t }));
        });
      }

      lawHost.appendChild(window.FOSS.dom.el("div", { className: "text-xs text-muted mt-2" }, [
        window.FOSS.dom.el("span", {
          text: "Powered by gary23w/f-ck_data_brokers (MIT License). Data folder: " + (summary.home_dir || "~/.fosseverything/data_brokers") + ". You send the letters from your own mailbox and are responsible for them."
        })
      ]));
    }

    function refreshView() {
      fetchSummary().then(function (summary) {
        var jurisdictions = summary.jurisdictions || [];
        if (placeSelect.options.length === 0 && jurisdictions.length) {
          jurisdictions.forEach(function (j) {
            placeSelect.appendChild(window.FOSS.dom.el("option", { value: j.key, text: j.label }));
          });
        }
        var p = summary.profile || {};
        if (p.name) nameInput.value = p.name;
        if (p.email) emailInput.value = p.email;
        if (p.email2) email2Input.value = p.email2;
        if (p.city) cityInput.value = p.city;
        if (p.region) regionInput.value = p.region;
        if (p.country) countryInput.value = p.country;
        placeSelect.value = p.place || "us_other";
        replyOnlySwitch.setChecked(Boolean(p.reply_only));
        businessSwitch.setChecked(Boolean(summary.business_enabled));
        renderLawDetails(summary);
      });
    }

    refreshView();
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
      window.FOSS.dom.el("option", { value: "skipped", text: "Skipped" })
    ]);

    var refreshRegBtn = window.FOSS.dom.el("button", {
      title: "Refresh Registries",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "data_brokers-refresh-registry-btn",
      text: "Refresh Registries",
      onClick: function () {
        window.FOSS.dialogs.confirm("Fetch latest public data broker list from California CPPA registry?").then(function (okGo) {
          if (!okGo) return;
          statusBar.textContent = "Fetching public registries...";
          window.FOSS.api("data_brokers_refresh_registry", { confirm: true }).then(function (res) {
            if (res.ok === false) {
              window.FOSS.toast.show(res.error || "Refresh failed", "error");
              return;
            }
            window.FOSS.toast.show("Broker directory updated", "success");
            loadBrokers();
          });
        });
      }
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        searchInput,
        kindSelect,
        refreshRegBtn
      ])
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

    function loadBrokers() {
      window.FOSS.api("data_brokers_list_brokers", {
        query: searchInput.value,
        kind: kindSelect.value,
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
        var trs = rowsData.map(function (b) {
          var channelText = b.email || (b.form_url ? "Web Form" : "Website Only");
          var statusText = b.skipped ? "Skipped" : (b.request_state || "Not drafted");
          var skipBtn = window.FOSS.dom.el("button", {
            title: b.skipped,
            className: "btn btn-ghost btn-sm",
            type: "button",
            text: b.skipped ? "Unskip" : "Skip",
            onClick: function () {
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

          return window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("td", { className: "font-semibold text-xs", text: b.name }),
            window.FOSS.dom.el("td", { className: "font-mono text-xs", "data-truncate-ok": "true", title: channelText, text: channelText }),
            window.FOSS.dom.el("td", { className: "text-xs text-muted", text: b.source || "" }),
            window.FOSS.dom.el("td", { className: "text-xs", text: statusText }),
            window.FOSS.dom.el("td", {}, [window.FOSS.dom.el("div", { className: "row gap-1" }, actionBtns)])
          ]);
        });
        var tbl = window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "Broker" }),
              window.FOSS.dom.el("th", { text: "Contact / Channel" }),
              window.FOSS.dom.el("th", { text: "Registry Source" }),
              window.FOSS.dom.el("th", { text: "Status" }),
              window.FOSS.dom.el("th", { text: "Actions" })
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

    var limitSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-batch-limit",
      "aria-label": "Batch size"
    }, [
      window.FOSS.dom.el("option", { value: "10", text: "10 Brokers" }),
      window.FOSS.dom.el("option", { value: "25", text: "25 Brokers", selected: true }),
      window.FOSS.dom.el("option", { value: "50", text: "50 Brokers" }),
      window.FOSS.dom.el("option", { value: "100", text: "100 Brokers" })
    ]);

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
        window.FOSS.api("data_brokers_generate_letters", {
          limit: parseInt(limitSelect.value, 10) || 25,
          match: matchInput.value,
          forms: modeSelect.value === "form"
        }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "Save your profile first", "error");
            return;
          }
          window.FOSS.toast.show("Generated " + (res.created || 0) + " draft(s)", "success");
          loadDrafts();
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

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        limitSelect,
        modeSelect,
        matchInput,
        generateBtn,
        sendPageBtn,
        outboxBtn,
        smtpBtn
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

    function openSmtpDialog() {
      var passInput = window.FOSS.dom.el("input", {
        type: "password",
        className: "input input-sm",
        placeholder: "Mailbox app password (never saved)"
      });
      var hostInput = window.FOSS.dom.el("input", {
        type: "text",
        className: "input input-sm",
        placeholder: "Optional SMTP host (auto-detected for Gmail/Yahoo/iCloud)"
      });
      var box = window.FOSS.dom.el("div", { className: "stack-sm" }, [
        window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Your app password is used once in memory and never saved. Outlook/Hotmail requires using the browser Send Page instead." }),
        window.FOSS.components.field("App Password", passInput),
        window.FOSS.components.field("Custom SMTP Host (Optional)", hostInput)
      ]);
      window.FOSS.dialogs.custom({
        title: "Send Drafts via SMTP",
        body: box,
        confirmText: "Send Batch"
      }).then(function (confirmed) {
        if (!confirmed) return;
        window.FOSS.job("data_brokers_send_smtp", {
          limit: parseInt(limitSelect.value, 10) || 25,
          password: passInput.value,
          smtp_host: hostInput.value
        }).then(function (res) {
          if (res.ok === false) {
            window.FOSS.toast.show(res.error || "SMTP send failed", "error");
            return;
          }
          window.FOSS.toast.show("Sent " + (res.count || 0) + " email(s)", "success");
          loadDrafts();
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

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "data_brokers-tracker-status",
      text: "Track sent requests, deadlines, replies, and overdue follow-ups."
    });

    var filterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "data_brokers-tracker-filter",
      "aria-label": "Filter request status"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Requests" }),
      window.FOSS.dom.el("option", { value: "draft", text: "Drafts" }),
      window.FOSS.dom.el("option", { value: "sent", text: "Sent / Waiting" }),
      window.FOSS.dom.el("option", { value: "overdue", text: "Overdue" }),
      window.FOSS.dom.el("option", { value: "done", text: "Confirmed Deleted" }),
      window.FOSS.dom.el("option", { value: "no_record", text: "No Record Found" }),
      window.FOSS.dom.el("option", { value: "bounced", text: "Bounced" })
    ]);

    var searchInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Filter requests by broker or ref...",
      "data-testid": "data_brokers-tracker-search",
      "aria-label": "Filter requests"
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
          window.FOSS.toast.show("Reminders: " + (res.reminders_count || 0) + ", Complaints: " + (res.complaints_count || 0), "info");
          loadRequests();
        });
      }
    });

    var imapBtn = window.FOSS.dom.el("button", {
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
          window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Reads broker replies matching your sent requests without storing your password." }),
          window.FOSS.components.field("App Password", passInput),
          window.FOSS.components.field("Custom IMAP Host (Optional)", hostInput)
        ]);
        window.FOSS.dialogs.custom({
          title: "Check Mailbox Replies",
          body: box,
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
            window.FOSS.toast.show("Processed " + (res.count || 0) + " reply(s)", "success");
            loadRequests();
          });
        });
      }
    });

    var exportCsvBtn = window.FOSS.dom.el("button", {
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

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        filterSelect,
        searchInput,
        chaseBtn,
        imapBtn,
        exportCsvBtn
      ])
    ]);

    var tableHost = window.FOSS.dom.el("div", {
      className: "card card-compact table-wrap tool-output-scroll",
      "data-testid": "data_brokers-tracker-table"
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      setupCard,
      tableHost
    ]));

    function loadRequests() {
      window.FOSS.api("data_brokers_list_requests", {
        status: filterSelect.value,
        query: searchInput.value
      }, { silent: true }).then(function (res) {
        var reqs = (res && res.requests) || [];
        statusBar.textContent = reqs.length + " request(s) matching filter";
        tableHost.replaceChildren();
        if (!reqs.length) {
          tableHost.appendChild(window.FOSS.dom.el("div", {
            className: "text-xs text-muted p-3",
            text: "No requests recorded yet."
          }));
          return;
        }
        var trs = reqs.map(function (r) {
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
              window.FOSS.dom.el("th", { text: "Ref" }),
              window.FOSS.dom.el("th", { text: "Broker" }),
              window.FOSS.dom.el("th", { text: "Status" }),
              window.FOSS.dom.el("th", { text: "Sent" }),
              window.FOSS.dom.el("th", { text: "Due" }),
              window.FOSS.dom.el("th", { text: "Actions" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ]));
      });
    }

    filterSelect.addEventListener("change", loadRequests);
    searchInput.addEventListener("input", loadRequests);
    loadRequests();
  }

  window.FOSS.router.register({
    id: "data_brokers",
    title: "Data Broker Remover",
    navName: "Data Brokers",
    category: "Security & Network",
    icon: "data_brokers",
    workbench: true,
    tabs: [
      { id: "profile", label: "Profile & Law", aliases: ["main"], render: renderProfileTab },
      { id: "brokers", label: "Brokers Directory", render: renderBrokersTab },
      { id: "letters", label: "Letters & Send", render: renderLettersTab },
      { id: "tracker", label: "Tracker & Replies", render: renderTrackerTab }
    ]
  });
})();
