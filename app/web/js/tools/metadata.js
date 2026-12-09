// Metadata Tools workspace: inspect, edit, strip, GPS extraction, XMP/XML sidecar pairing, and batch cleanup.
window.FOSS = window.FOSS || {};

(function () {
  var globalSelectedPaths = [];

  var TYPE_LABELS = {
    jpg: "JPEG Image", jpeg: "JPEG Image", png: "PNG Image", webp: "WebP Image", gif: "GIF Image",
    bmp: "Bitmap Image", tif: "TIFF Image", tiff: "TIFF Image", pdf: "PDF Document",
    xmp: "Adobe XMP Sidecar", xml: "XML Metadata Sidecar", json: "JSON Metadata Sidecar",
    dng: "Digital Negative RAW", cr2: "Canon RAW", cr3: "Canon RAW", nef: "Nikon RAW",
    arw: "Sony RAW", orf: "Olympus RAW", rw2: "Panasonic RAW", raf: "Fujifilm RAW",
    docx: "Microsoft Word Document", docm: "Microsoft Word Macro Document",
    xlsx: "Microsoft Excel Workbook", xlsm: "Microsoft Excel Macro Workbook",
    pptx: "Microsoft PowerPoint Presentation", pptm: "Microsoft PowerPoint Macro Presentation",
    odt: "OpenDocument Text", ods: "OpenDocument Spreadsheet", odp: "OpenDocument Presentation",
    mp3: "MP3 Audio", wav: "WAV Audio", flac: "FLAC Audio", m4a: "M4A Audio", ogg: "Ogg Audio",
    mp4: "MP4 Video", mov: "QuickTime Video", mkv: "Matroska Video", webm: "WebM Video"
  };

  function matchedFileTypes(filePath) {
    var base = String(filePath || "").split(/[/\\]/).pop();
    var dot = base.lastIndexOf(".");
    var ext = dot !== -1 ? base.substring(dot + 1).toLowerCase() : "";
    if (!ext) return [];
    var label = TYPE_LABELS[ext] || (ext.toUpperCase() + " File");
    return [{ name: label + " (*." + ext + ")", extensions: [ext] }];
  }

  function stemOf(filePath) {
    var base = String(filePath || "").split(/[/\\]/).pop() || "file";
    var dot = base.lastIndexOf(".");
    return dot > 0 ? base.substring(0, dot) : base;
  }

  function savePathFor(filePath, title, defaultBaseName) {
    return window.FOSS.api("select_save_path", {
      title: title,
      default_name: defaultBaseName,
      file_types: matchedFileTypes(filePath)
    }).then(function (res) {
      if (!res || res.cancelled) return "";
      return res.path || (res.paths && res.paths[0]) || "";
    });
  }

  function renderInspectTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "metadata-inspect-page");

    var currentPrimaryPath = "";
    var currentSidecarPath = "";
    var currentPairingMode = "none";
    var pendingBrowsePromise = null;
    var embeddedMeta = {};
    var sidecarMeta = {};
    var embeddedDeletions = {};
    var sidecarDeletions = {};
    var currentGps = null;
    var filterQuery = "";
    var sourceFilter = "all";

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "metadata-status",
      text: "Ready"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "metadata-error"
    }, [
      window.FOSS.icons.el("alert", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function showError(msg) {
      var span = errorBanner.querySelector(".banner-msg");
      if (span) span.textContent = msg;
      errorBanner.classList.remove("hidden");
      statusBar.textContent = "Error: " + msg;
    }

    function clearError() {
      errorBanner.classList.add("hidden");
    }

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "metadata-result-host"
    });

    function showResult(path, titleText) {
      resultHost.replaceChildren();
      var card = window.FOSS.components.resultCard({
        testid: "metadata-result",
        title: titleText,
        outputPath: path
      });
      resultHost.appendChild(card);
      resultHost.classList.remove("hidden");
    }

    var pathDisplay = window.FOSS.dom.el("div", {
      className: "font-mono text-xs text-muted grow metadata-ellipsis",
      "data-testid": "metadata-file-display",
      "data-truncate-ok": "true",
      title: "No file selected",
      text: "No file selected"
    });

    var sidecarDisplay = window.FOSS.dom.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "metadata-sidecar-badge",
      text: "No sidecar paired"
    });

    var chooseBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "metadata-choose-file",
      "aria-label": "Choose file or file and sidecar",
      title: "Select 1 file (auto-pairs XMP/XML in same folder) or 2 files (image + XMP/XML)",
      type: "button",
      onClick: function () {
        browseAction();
      }
    }, [
      window.FOSS.icons.el("folder", 16),
      window.FOSS.dom.el("span", { text: "Choose File(s)" })
    ]);

    var pairSidecarBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "metadata-pair-sidecar-btn",
      type: "button",
      title: "Pair an existing .xmp or .xml sidecar file",
      onClick: function () {
        clearError();
        window.FOSS.api("select_file", { file_types: ["xmp", "xml", "json", "mie", "exif"] }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          var sc = res.paths[0];
          if (currentPrimaryPath) {
            loadFiles([currentPrimaryPath, sc]);
          } else {
            loadFiles([sc]);
          }
        });
      }
    }, [
      window.FOSS.icons.el("link", 14),
      window.FOSS.dom.el("span", { text: "Pair Sidecar" })
    ]);

    var createSidecarBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm hidden",
      "data-testid": "metadata-create-sidecar-btn",
      type: "button",
      title: "Create a new Adobe XMP sidecar next to this file",
      onClick: function () {
        if (!currentPrimaryPath) return;
        clearError();
        window.FOSS.api("metadata_create_sidecar", {
          primary_path: currentPrimaryPath,
          updates: { "xmp:CreatorTool": "FOSSEverything" }
        }).then(function (res) {
          if (res && res.ok === false) {
            showError(res.error || "Could not create XMP sidecar");
            return;
          }
          var createdPath = (res && (res.sidecar_path || res.output_path)) || "";
          if (createdPath) {
            loadFiles([currentPrimaryPath, createdPath]);
          }
        });
      }
    }, [
      window.FOSS.icons.el("plus", 14),
      window.FOSS.dom.el("span", { text: "Create XMP" })
    ]);

    var unpairBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm hidden",
      "data-testid": "metadata-unpair-btn",
      type: "button",
      title: "Unpair sidecar from view",
      onClick: function () {
        currentSidecarPath = "";
        sidecarMeta = {};
        sidecarDeletions = {};
        currentPairingMode = currentPrimaryPath ? "single" : "none";
        updatePairBadges();
        renderInspectTable();
      }
    }, [window.FOSS.icons.el("close", 14), window.FOSS.dom.el("span", { text: "Unpair" })]);

    var privacyBadge = window.FOSS.dom.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "metadata-privacy-badge",
      text: "No file inspected"
    });

    var gpsBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden row items-center justify-between gap-2",
      "data-testid": "metadata-gps-warning"
    }, [
      window.FOSS.dom.el("div", { className: "row gap-2 items-center text-xs" }, [
        window.FOSS.icons.el("alert", 16),
        window.FOSS.dom.el("span", { className: "font-semibold", text: "GPS Coordinates Found:" }),
        window.FOSS.dom.el("span", { className: "font-mono", id: "metadata-gps-coords", text: "" })
      ])
    ]);

    var openMapBtn = window.FOSS.dom.el("button", {
      title: "Open in Map",
      className: "btn btn-secondary btn-sm",
      "data-testid": "metadata-open-map-btn",
      type: "button",
      onClick: function () {
        if (currentGps && currentGps.maps_url) {
          window.open(currentGps.maps_url, "_blank");
        }
      }
    }, [
      window.FOSS.icons.el("link", 14),
      window.FOSS.dom.el("span", { text: "Open in Map" })
    ]);
    gpsBanner.appendChild(openMapBtn);

    var warningBanner = window.FOSS.dom.el("div", {
      className: "banner info",
      "data-testid": "metadata-warning-banner"
    }, [
      window.FOSS.icons.el("info", 16),
      window.FOSS.dom.el("span", {
        className: "banner-msg text-xs",
        text: "Metadata removal strips headers and sidecar tags, without altering visible page content. Select 1 file to auto-pair same-folder XMP/XML, or select 2 files together."
      })
    ]);

    var backupSwitch = window.FOSS.components.switch({
      testid: "metadata-backup-toggle",
      label: "Backup original",
      checked: !!window.FOSS.toolDefaults.get("metadata", "create_backup", false)
    });

    var stripSidecarSwitch = window.FOSS.components.switch({
      testid: "metadata-strip-sidecar-toggle",
      label: "Also strip paired sidecar",
      checked: true
    });
    stripSidecarSwitch.el.classList.add("hidden");

    var saveTargetSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "metadata-save-target",
      "aria-label": "Save target"
    }, [
      window.FOSS.dom.el("option", { value: "both", text: "Save: Embedded + Sidecar" }),
      window.FOSS.dom.el("option", { value: "embedded", text: "Save: Embedded Only" }),
      window.FOSS.dom.el("option", { value: "sidecar", text: "Save: Sidecar Only" })
    ]);

    var saveBtn = window.FOSS.dom.el("button", {
      title: "Save Changes",
      className: "btn btn-secondary btn-sm",
      "data-testid": "metadata-save-btn",
      type: "button",
      onClick: function () {
        saveEditsAction();
      }
    }, [
      window.FOSS.icons.el("save", 14),
      window.FOSS.dom.el("span", { text: "Save Changes" })
    ]);

    var stripBtn = window.FOSS.dom.el("button", {
      title: "Save Clean Copy (Strip All)...",
      className: "btn btn-primary btn-sm",
      "data-testid": "metadata-strip-btn",
      type: "button",
      onClick: function () {
        stripAction();
      }
    }, [
      window.FOSS.icons.el("trash", 14),
      window.FOSS.dom.el("span", { text: "Save Clean Copy (Strip All)..." })
    ]);

    // Top Setup Panel
    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "metadata-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        chooseBtn,
        pairSidecarBtn,
        createSidecarBtn,
        unpairBtn,
        pathDisplay,
        sidecarDisplay,
        privacyBadge
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        backupSwitch.el,
        stripSidecarSwitch.el,
        saveTargetSelect,
        saveBtn,
        stripBtn
      ]),
      gpsBanner,
      warningBanner
    ]);

    // Bottom Output Stage: Filterable Editable Metadata Table
    var tableFilterInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm text-xs grow",
      "data-testid": "metadata-table-filter",
      placeholder: "Filter metadata tags or values...",
      "aria-label": "Filter metadata tags"
    });
    tableFilterInput.addEventListener("input", function () {
      filterQuery = tableFilterInput.value.trim().toLowerCase();
      renderInspectTable();
    });

    var sourceFilterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "metadata-source-filter",
      "aria-label": "Filter by metadata source",
      onChange: function () {
        sourceFilter = sourceFilterSelect.value;
        renderInspectTable();
      }
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Sources" }),
      window.FOSS.dom.el("option", { value: "embedded", text: "Embedded Only" }),
      window.FOSS.dom.el("option", { value: "sidecar", text: "Sidecar (XMP/XML)" })
    ]);

    var addTargetSelect = window.FOSS.dom.el("select", {
      className: "select select-sm metadata-select-compact",
      "data-testid": "metadata-add-target",
      "aria-label": "New tag destination"
    }, [
      window.FOSS.dom.el("option", { value: "embedded", text: "Add to Embedded" }),
      window.FOSS.dom.el("option", { value: "sidecar", text: "Add to Sidecar" })
    ]);

    var addTagBtn = window.FOSS.dom.el("button", {
      title: "Add Tag",
      className: "btn btn-secondary btn-sm",
      "data-testid": "metadata-add-tag-btn",
      type: "button",
      onClick: function () {
        if (!currentPrimaryPath && !currentSidecarPath) {
          showError("Choose a file first before adding metadata tags.");
          return;
        }
        var target = addTargetSelect.value;
        if (target === "sidecar" && !currentSidecarPath) {
          target = "embedded";
        }
        if (target === "embedded" && !currentPrimaryPath && currentSidecarPath) {
          target = "sidecar";
        }
        window.FOSS.dialogs.prompt("Enter new metadata tag name (e.g. Artist, title, dc:creator, xmp:Rating):").then(function (key) {
          if (!key || !key.trim()) return;
          var cleanKey = key.trim();
          if (target === "sidecar") {
            sidecarMeta[cleanKey] = "";
            delete sidecarDeletions[cleanKey];
          } else {
            embeddedMeta[cleanKey] = "";
            delete embeddedDeletions[cleanKey];
          }
          renderInspectTable();
        });
      }
    }, [window.FOSS.icons.el("plus", 14), window.FOSS.dom.el("span", { text: "Add Tag" })]);

    var inspectTableHost = window.FOSS.dom.el("div", {
      className: "table-wrap scroll-y scroll-x",
      "data-testid": "metadata-table"
    }, [
      window.FOSS.dom.el("div", { className: "text-xs text-muted p-3", text: "Select a file (or image + XMP/XML sidecar) above to inspect and edit tags." })
    ]);

    var outputCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-3 grow metadata-box-bound"
    }, [
      window.FOSS.dom.el("div", { className: "row gap-2 items-center justify-between flex-wrap" }, [
        window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: "Metadata Fields (Embedded & Sidecar)" }),
        window.FOSS.dom.el("div", { className: "row gap-2 items-center flex-wrap grow" }, [
          tableFilterInput,
          sourceFilterSelect,
          addTargetSelect,
          addTagBtn
        ])
      ]),
      inspectTableHost
    ]);

    var workbench = window.FOSS.dom.el("div", {
      className: "tool-stack-workbench"
    }, [
      statusBar,
      errorBanner,
      resultHost,
      setupCard,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [outputCard])
    ]);

    panel.appendChild(workbench);
    panel._loadFile = function (p) { loadFiles([p]); };
    panel._loadFiles = loadFiles;

    function updatePairBadges() {
      if (currentPrimaryPath && currentSidecarPath) {
        pathDisplay.textContent = currentPrimaryPath;
        pathDisplay.title = currentPrimaryPath;
        var scBase = currentSidecarPath.split(/[/\\]/).pop();
        sidecarDisplay.className = "badge badge-success text-xs";
        sidecarDisplay.textContent = (currentPairingMode === "auto" ? "Auto-paired: " : "Paired: ") + scBase;
        sidecarDisplay.title = currentSidecarPath;
        createSidecarBtn.classList.add("hidden");
        unpairBtn.classList.remove("hidden");
        stripSidecarSwitch.el.classList.remove("hidden");
      } else if (currentSidecarPath) {
        pathDisplay.textContent = currentSidecarPath;
        pathDisplay.title = currentSidecarPath;
        sidecarDisplay.className = "badge badge-info text-xs";
        sidecarDisplay.textContent = "Sidecar XMP/XML";
        createSidecarBtn.classList.add("hidden");
        unpairBtn.classList.add("hidden");
        stripSidecarSwitch.el.classList.add("hidden");
      } else if (currentPrimaryPath) {
        pathDisplay.textContent = currentPrimaryPath;
        pathDisplay.title = currentPrimaryPath;
        sidecarDisplay.className = "badge badge-neutral text-xs";
        sidecarDisplay.textContent = "No sidecar paired";
        createSidecarBtn.classList.remove("hidden");
        unpairBtn.classList.add("hidden");
        stripSidecarSwitch.el.classList.add("hidden");
      } else {
        pathDisplay.textContent = "No file selected";
        pathDisplay.title = "No file selected";
        sidecarDisplay.className = "badge badge-neutral text-xs";
        sidecarDisplay.textContent = "No sidecar paired";
        createSidecarBtn.classList.add("hidden");
        unpairBtn.classList.add("hidden");
        stripSidecarSwitch.el.classList.add("hidden");
      }
    }

    function browseAction() {
      clearError();
      pendingBrowsePromise = window.FOSS.api("select_files", {}).then(function (res) {
        pendingBrowsePromise = null;
        if (!res || res.cancelled || !res.paths || !res.paths.length) return;
        loadFiles(res.paths.slice(0, 2));
      });
      return pendingBrowsePromise;
    }

    function loadFiles(paths) {
      var clean = (paths || []).filter(Boolean);
      if (!clean.length) return;
      globalSelectedPaths = clean.slice(0, 2);
      currentPrimaryPath = clean[0];
      statusBar.textContent = "Inspecting metadata...";
      clearError();
      resultHost.classList.add("hidden");

      window.FOSS.api("metadata_inspect_pair", { file_paths: globalSelectedPaths }).then(function (res) {
        if (res.ok === false) {
          showError(res.error || "Inspect failed");
          return;
        }
        currentPrimaryPath = res.primary_path || "";
        currentSidecarPath = res.sidecar_path || "";
        currentPairingMode = res.pairing_mode || "single";
        embeddedMeta = Object.assign({}, res.embedded_metadata || {});
        sidecarMeta = Object.assign({}, res.sidecar_metadata || {});
        embeddedDeletions = {};
        sidecarDeletions = {};

        updatePairBadges();
        renderInspectTable();
        updateGpsAndPrivacy(res.gps, Object.assign({}, embeddedMeta, sidecarMeta));
        var label = currentPrimaryPath || currentSidecarPath;
        statusBar.textContent = "[OK] Inspected: " + label + (currentPrimaryPath && currentSidecarPath ? " + " + currentSidecarPath.split(/[/\\]/).pop() : "");
      }).catch(function (err) {
        showError("Inspect failed: " + (err && err.message ? err.message : String(err)));
      });
    }

    function allEntries() {
      var list = [];
      Object.keys(embeddedMeta).forEach(function (k) {
        list.push({
          key: k,
          value: embeddedMeta[k],
          source: "embedded",
          readonly: k === "File format" || k === "Dimensions" || k === "Color mode" || k.indexOf("Image info: ") === 0
        });
      });
      Object.keys(sidecarMeta).forEach(function (k) {
        list.push({
          key: k,
          value: sidecarMeta[k],
          source: "sidecar",
          readonly: false
        });
      });
      return list;
    }

    function renderInspectTable() {
      inspectTableHost.replaceChildren();
      var entries = allEntries();
      if (sourceFilter !== "all") {
        entries = entries.filter(function (item) { return item.source === sourceFilter; });
      }
      if (filterQuery) {
        entries = entries.filter(function (item) {
          return item.key.toLowerCase().indexOf(filterQuery) !== -1 || String(item.value).toLowerCase().indexOf(filterQuery) !== -1;
        });
      }

      if (!entries.length) {
        inspectTableHost.replaceChildren(window.FOSS.dom.el("div", {
          className: "text-xs text-muted p-3",
          text: "No matching metadata tags found."
        }));
        return;
      }

      var rows = entries.map(function (item) {
        var key = item.key;
        var sourceMap = item.source === "sidecar" ? sidecarMeta : embeddedMeta;
        var deletionMap = item.source === "sidecar" ? sidecarDeletions : embeddedDeletions;

        var valInput = window.FOSS.dom.el("input", {
          type: "text",
          className: "input input-sm text-xs font-mono w-full",
          value: String(item.value),
          disabled: item.readonly,
          "aria-label": "Value for " + key,
          onInput: function () {
            sourceMap[key] = valInput.value;
            delete deletionMap[key];
          }
        });

        var copyBtn = window.FOSS.dom.el("button", {
          className: "btn btn-ghost btn-sm",
          type: "button",
          title: "Copy Value",
          "aria-label": "Copy tag value",
          onClick: function () {
            window.FOSS.api("copy_to_clipboard", { text: String(sourceMap[key] || "") }).then(function () {
              if (window.FOSS.toast) window.FOSS.toast.show("Copied value", "info");
            });
          }
        }, [window.FOSS.icons.el("copy", 12)]);

        var deleteBtn = window.FOSS.dom.el("button", {
          className: "btn btn-ghost btn-sm text-danger",
          type: "button",
          title: "Delete Tag",
          disabled: item.readonly,
          "aria-label": "Delete tag " + key,
          onClick: function () {
            delete sourceMap[key];
            deletionMap[key] = true;
            renderInspectTable();
          }
        }, [window.FOSS.icons.el("trash", 12)]);

        var sourceBadge = window.FOSS.dom.el("span", {
          className: "badge text-xs " + (item.source === "sidecar" ? "badge-info" : "badge-neutral"),
          text: item.source === "sidecar" ? "Sidecar" : "Embedded"
        });

        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", {
            className: "font-mono text-xs font-semibold",
            "data-truncate-ok": "true",
            title: String(key),
            text: String(key)
          }),
          window.FOSS.dom.el("td", {}, [sourceBadge]),
          window.FOSS.dom.el("td", { className: "text-xs font-mono metadata-cell-compact" }, [valInput]),
          window.FOSS.dom.el("td", { className: "metadata-cell-actions" }, [
            window.FOSS.dom.el("div", { className: "row gap-1 justify-end flex-nowrap" }, [copyBtn, deleteBtn])
          ])
        ]);
      });

      var tbl = window.FOSS.dom.el("table", { className: "table" }, [
        window.FOSS.dom.el("thead", {}, [
          window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("th", { className: "metadata-th-tag", text: "Tag Name" }),
            window.FOSS.dom.el("th", { className: "metadata-th-source", text: "Source" }),
            window.FOSS.dom.el("th", { text: "Value" }),
            window.FOSS.dom.el("th", { className: "metadata-th-action", text: "" })
          ])
        ]),
        window.FOSS.dom.el("tbody", {}, rows)
      ]);
      inspectTableHost.appendChild(tbl);
    }

    function updateGpsAndPrivacy(gps, combinedMeta) {
      currentGps = gps;
      var coordsEl = document.getElementById("metadata-gps-coords");
      if (gps && gps.has_gps) {
        if (coordsEl) coordsEl.textContent = gps.lat + ", " + gps.lon + " (" + gps.formatted + ")";
        gpsBanner.classList.remove("hidden");
        privacyBadge.className = "badge badge-danger text-xs";
        privacyBadge.textContent = "GPS Location Tags Found";
      } else {
        gpsBanner.classList.add("hidden");
        var tagCount = Object.keys(combinedMeta || {}).length;
        if (tagCount === 0) {
          privacyBadge.className = "badge badge-success text-xs";
          privacyBadge.textContent = "Clean (Zero Tags)";
        } else {
          privacyBadge.className = "badge badge-neutral text-xs";
          privacyBadge.textContent = tagCount + " Metadata Tags Found";
        }
      }
    }

    function saveEditsAction() {
      if (!currentPrimaryPath && !currentSidecarPath) {
        statusBar.textContent = "Ready";
        return;
      }
      clearError();
      var targetMode = saveTargetSelect.value;
      var wantEmbedded = !!currentPrimaryPath && (targetMode === "embedded" || targetMode === "both");
      var wantSidecar = !!currentSidecarPath && (targetMode === "sidecar" || targetMode === "both");
      if (!wantEmbedded && !wantSidecar) {
        if (currentSidecarPath) wantSidecar = true;
        else wantEmbedded = true;
      }

      var primaryPrompt = wantEmbedded
        ? savePathFor(currentPrimaryPath, "Save Edited File", stemOf(currentPrimaryPath) + "_edited")
        : Promise.resolve("");

      primaryPrompt.then(function (destPrimary) {
        if (wantEmbedded && !destPrimary) {
          statusBar.textContent = "Save cancelled";
          return;
        }
        var payload = {
          primary_path: currentPrimaryPath,
          sidecar_path: currentSidecarPath,
          embedded_updates: wantEmbedded ? Object.assign({}, embeddedMeta) : {},
          embedded_deletions: wantEmbedded ? Object.keys(embeddedDeletions) : [],
          sidecar_updates: wantSidecar ? Object.assign({}, sidecarMeta) : null,
          sidecar_deletions: wantSidecar ? Object.keys(sidecarDeletions) : [],
          primary_output_path: destPrimary || "",
          sidecar_output_path: wantSidecar ? currentSidecarPath : ""
        };
        statusBar.textContent = "Saving metadata edits...";
        return window.FOSS.api("metadata_save_pair", payload).then(function (res) {
          if (res.ok === false) {
            showError(res.error || "Save edits failed");
            return;
          }
          var out = res.output_path || res.primary_output_path || res.sidecar_output_path;
          showResult(out, "Saved Edited Metadata");
          statusBar.textContent = "[OK] Saved edits to: " + out;
          embeddedDeletions = {};
          sidecarDeletions = {};
        });
      }).catch(function (err) {
        showError("Save edits failed: " + (err && err.message ? err.message : String(err)));
      });
    }

    function stripAction() {
      if (pendingBrowsePromise) {
        pendingBrowsePromise.then(function () { stripAction(); });
        return;
      }
      var targetFile = currentPrimaryPath || currentSidecarPath || (globalSelectedPaths && globalSelectedPaths[0]) || "";
      if (!targetFile) {
        showError("Please choose a file to strip metadata from.");
        return;
      }
      clearError();

      savePathFor(targetFile, "Save Clean Copy (Metadata Stripped)", stemOf(targetFile) + "_clean").then(function (destPath) {
        if (!destPath) {
          statusBar.textContent = "Save cancelled";
          return;
        }
        statusBar.textContent = "Stripping all metadata...";
        return window.FOSS.api("metadata_strip_any", {
          file_path: targetFile,
          output_path: destPath,
          backup: backupSwitch.isChecked(),
          sidecar_path: currentPrimaryPath ? currentSidecarPath : "",
          strip_sidecar: Boolean(currentPrimaryPath && currentSidecarPath && stripSidecarSwitch.isChecked())
        }).then(function (res) {
          if (res.ok === false) {
            showError(res.error || "Stripping metadata failed");
            return;
          }
          showResult(res.output_path, "Clean Copy Saved (All Metadata Stripped)");
          var backupNote = res.backup_path ? " Backup: " + res.backup_path : "";
          var scNote = res.sidecar_output_path ? " Sidecar: " + res.sidecar_output_path : "";
          statusBar.textContent = "[OK] Clean copy written: " + res.output_path + "." + backupNote + scNote;
          return window.FOSS.api("metadata_inspect_pair", { file_paths: [res.output_path] }).then(function (after) {
            embeddedMeta = (after && after.embedded_metadata) || {};
            sidecarMeta = (after && after.sidecar_metadata) || {};
            if (!Object.keys(embeddedMeta).length && !Object.keys(sidecarMeta).length) {
              embeddedMeta = { "Status": "Sanitized (no metadata fields remain)" };
            }
            renderInspectTable();
          });
        });
      }).catch(function (err) {
        showError("Stripping failed: " + (err && err.message ? err.message : String(err)));
      });
    }

    if (globalSelectedPaths.length) {
      loadFiles(globalSelectedPaths);
    }
  }

  // TAB 2: Batch Folder Scrub (Top Setup + Bottom Full-Width Table)
  function renderBatchTab(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "metadata-batch-page");

    var selectedFolder = "";

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "metadata-batch-status",
      text: "Select a folder to batch strip metadata"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "metadata-batch-error"
    }, [
      window.FOSS.icons.el("alert", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function showError(msg) {
      var span = errorBanner.querySelector(".banner-msg");
      if (span) span.textContent = msg;
      errorBanner.classList.remove("hidden");
    }

    function clearError() {
      errorBanner.classList.add("hidden");
    }

    var folderDisplay = window.FOSS.dom.el("div", {
      className: "font-mono text-xs text-muted grow metadata-ellipsis",
      "data-testid": "metadata-batch-folder-display",
      "data-truncate-ok": "true",
      title: "No folder selected",
      text: "No folder selected"
    });

    var folderBtn = window.FOSS.dom.el("button", {
      title: "Choose Folder",
      className: "btn btn-primary btn-sm",
      "data-testid": "metadata-batch-folder-btn",
      type: "button",
      onClick: function () {
        clearError();
        window.FOSS.api("select_folder", {}).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          var path = res.paths[0];
          selectedFolder = path;
          folderDisplay.textContent = path;
          folderDisplay.title = path;
          statusBar.textContent = "Selected folder: " + path;
        });
      }
    }, [
      window.FOSS.icons.el("folder", 16),
      window.FOSS.dom.el("span", { text: "Choose Folder" })
    ]);

    var defaultBatchRecursive = !!window.FOSS.toolDefaults.get("metadata", "batch_recursive", true);
    var recursiveCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      "data-testid": "metadata-batch-recursive",
      checked: defaultBatchRecursive,
      id: "metadata-batch-rec-check"
    });

    var scanBtn = window.FOSS.dom.el("button", {
      title: "Scan Folder (Dry Run)",
      className: "btn btn-secondary btn-sm",
      "data-testid": "metadata-batch-scan-btn",
      type: "button",
      onClick: function () {
        runBatch(true);
      }
    }, [
      window.FOSS.icons.el("search", 14),
      window.FOSS.dom.el("span", { text: "Scan Folder (Dry Run)" })
    ]);

    var scrubBtn = window.FOSS.dom.el("button", {
      title: "Scrub Metadata",
      className: "btn btn-primary btn-sm",
      "data-testid": "metadata-batch-scrub-btn",
      type: "button",
      onClick: function () {
        runBatch(false);
      }
    }, [
      window.FOSS.icons.el("trash", 14),
      window.FOSS.dom.el("span", { text: "Scrub Metadata" })
    ]);

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        folderBtn,
        folderDisplay,
        window.FOSS.dom.el("label", { className: "row gap-2 items-center text-xs" }, [
          recursiveCheck,
          window.FOSS.dom.el("span", { text: "Include Subfolders" })
        ]),
        scanBtn,
        scrubBtn
      ])
    ]);

    var tableHost = window.FOSS.dom.el("div", {
      className: "table-wrap grow metadata-min-h-12",
      "data-testid": "metadata-batch-table"
    }, [
      window.FOSS.dom.el("div", { className: "text-xs text-muted p-3", text: "No scan or scrub results yet." })
    ]);

    var stageCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2 grow metadata-box-bound tool-output-scroll"
    }, [
      window.FOSS.dom.el("div", { className: "font-semibold text-sm", text: "Batch Scan & Scrub Results" }),
      tableHost
    ]);

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      statusBar,
      errorBanner,
      setupCard,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [stageCard])
    ]));

    function runBatch(preview) {
      if (!selectedFolder) {
        showError("Please choose a folder to batch scrub.");
        return;
      }
      clearError();
      statusBar.textContent = (preview ? "Scanning folder: " : "Scrubbing folder: ") + selectedFolder + "...";
      window.FOSS.api("metadata_batch_cleanup", {
        input_dir: selectedFolder,
        recursive: recursiveCheck.checked,
        preview: preview
      }).then(function (res) {
        if (res.ok === false) {
          showError(res.error || "Batch operation failed");
          return;
        }
        var results = res.results || {};
        var fileList = results.files || [];
        statusBar.textContent = "[OK] Processed " + (results.processed || 0) + ", skipped " + (results.skipped || 0) + ", errors " + (results.errors || 0);

        tableHost.replaceChildren();
        if (!fileList.length) {
          tableHost.appendChild(window.FOSS.dom.el("div", {
            className: "text-xs text-muted p-3",
            text: "No files processed in selected folder."
          }));
          return;
        }

        var rows = fileList.map(function (f) {
          var fPath = typeof f === "string" ? f : f.path;
          var fCount = typeof f === "object" ? f.metadata_fields : "-";
          return window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("td", {
              className: "font-mono text-xs",
              "data-truncate-ok": "true",
              title: fPath,
              text: fPath
            }),
            window.FOSS.dom.el("td", { className: "text-xs font-mono", text: String(fCount) }),
            window.FOSS.dom.el("td", { className: "text-xs font-semibold text-success", text: preview ? "Detected" : "Cleaned" })
          ]);
        });

        var tbl = window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "File" }),
              window.FOSS.dom.el("th", { className: "metadata-th-fields", text: "Metadata Fields" }),
              window.FOSS.dom.el("th", { className: "metadata-th-status", text: "Status" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, rows)
        ]);
        tableHost.appendChild(tbl);
      }).catch(function (err) {
        showError("Batch failed: " + (err && err.message ? err.message : String(err)));
      });
    }
  }

  window.FOSS.router.register({
    id: "metadata",
    title: "Metadata Tools",
    navName: "Metadata",
    category: "Utilities",
    icon: "metadata",
    workbench: true,
    defaults: [
      { key: "create_backup", label: "Create backup of original file when stripping", type: "toggle", default: false },
      { key: "batch_recursive", label: "Include subfolders by default in batch scrub", type: "toggle", default: true }
    ],
    onFiles: function (paths) {
      if (!paths || !paths.length) return;
      globalSelectedPaths = paths.slice(0, 2);
      window.FOSS.router.open("metadata", "inspect");
      var inspectPanel = document.querySelector("[data-testid='metadata-inspect-page']");
      if (inspectPanel && inspectPanel._loadFiles) {
        inspectPanel._loadFiles(globalSelectedPaths);
      }
    },
    tabs: [
      { id: "inspect", label: "Inspect, Edit & Strip", aliases: ["main", "strip"], render: renderInspectTab },
      { id: "batch", label: "Batch Folder Scrub", render: renderBatchTab }
    ]
  });
})();
