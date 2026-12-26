// File Format Converter: unified single/batch queue with top setup, naming schemes, and full-width output.
window.FOSS = window.FOSS || {};

(function () {
  var formatBytes = window.FOSS.dom.formatBytes;

  var pendingPaths = [];

  var IMAGE_FAMILIES = ["image"];
  var DOCUMENT_FAMILIES = ["office", "document", "ebook", "note"];

  function pickDefaultTarget(family, targets) {
    if (!targets || !targets.length) return "";
    var fam = String(family || "").toLowerCase();
    var wanted = "";
    if (IMAGE_FAMILIES.indexOf(fam) >= 0) {
      wanted = window.FOSS.toolDefaults.get("converter", "image_format", "png");
    } else if (DOCUMENT_FAMILIES.indexOf(fam) >= 0) {
      wanted = window.FOSS.toolDefaults.get("converter", "document_format", "pdf");
    }
    var hit = targets.filter(function (t) { return t.toLowerCase() === String(wanted).toLowerCase(); });
    return hit.length ? hit[0] : targets[0];
  }

  function extForTarget(target) {
    var lower = String(target || "").toLowerCase();
    if (lower.indexOf("pdf") === 0) return "pdf";
    if (lower === "jpeg") return "jpg";
    return lower.split(" ")[0].replace(/[^a-z0-9]/g, "");
  }

  function sanitizeFilterLabel(label) {
    return String(label || "File").replace(/[^A-Za-z0-9_ ]+/g, " ").replace(/\s+/g, " ").trim() || "File";
  }

  function buildFileTypes(selected, targets) {
    var seen = {};
    var ordered = [selected].concat(targets || []);
    var types = [];
    ordered.forEach(function (t) {
      if (!t) return;
      var ext = extForTarget(t);
      if (!ext || seen[ext]) return;
      seen[ext] = true;
      var cleanLabel = sanitizeFilterLabel(t);
      types.push({ name: cleanLabel + " (*." + ext + ")", extensions: ext === "jpg" ? ["jpg", "jpeg"] : [ext] });
    });
    return types;
  }

  function targetFromPath(path, current, targets) {
    var ext = (path.split(".").pop() || "").toLowerCase();
    var matches = (targets || []).filter(function (t) {
      var tExt = extForTarget(t);
      return tExt === ext || (tExt === "jpg" && ext === "jpeg") || (tExt === "tiff" && ext === "tif");
    });
    if (!matches.length || matches.indexOf(current) >= 0) return current;
    return matches[0];
  }

  function renderUnified(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "converter-page");

    var queueItems = [];
    var availableTargetsList = [];
    var isProcessing = false;

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "converter-status",
      text: "Ready"
    });

    var sourceDisplay = window.FOSS.dom.el("span", {
      className: "font-mono text-xs text-muted",
      "data-testid": "converter-source-display",
      "data-truncate-ok": "true",
      title: "No file selected",
      text: "No file selected"
    });

    var familyBadge = window.FOSS.dom.el("span", {
      className: "badge badge-neutral",
      "data-testid": "converter-family-badge",
      text: "Auto-detect"
    });

    var queueStatusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "converter-queue-status",
      text: "Queue idle: 0 items"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "converter-error-banner"
    }, [
      window.FOSS.icons.el("alert", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    var batchErrorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "converter-batch-error"
    }, [
      window.FOSS.icons.el("alert", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function showError(msg) {
      var span = errorBanner.querySelector(".banner-msg");
      if (span) span.textContent = msg;
      errorBanner.classList.remove("hidden");
      var bSpan = batchErrorBanner.querySelector(".banner-msg");
      if (bSpan) bSpan.textContent = msg;
      batchErrorBanner.classList.remove("hidden");
      statusBar.textContent = "Error: " + msg;
      queueStatusBar.textContent = "Error: " + msg;
    }

    function clearError() {
      errorBanner.classList.add("hidden");
      batchErrorBanner.classList.add("hidden");
    }

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "converter-result"
    });

    function showResult(path, titleText) {
      resultHost.replaceChildren();
      resultHost.appendChild(window.FOSS.components.resultCard({
        testid: "converter-result-card",
        title: titleText || "Conversion Complete",
        outputPath: path
      }));
      resultHost.classList.remove("hidden");
    }

    // Top Setup Controls
    var addFilesBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "converter-choose-file",
      type: "button",
      onClick: function () {
        clearError();
        window.FOSS.api("select_files", { title: "Select Files to Convert" }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          addPathsToQueue(res.paths);
        });
      }
    }, [window.FOSS.icons.el("file-plus", 14), window.FOSS.dom.el("span", { text: "Add Files..." })]);

    var defaultRecursive = !!window.FOSS.toolDefaults.get("converter", "batch_recursive", true);
    var defaultPreserveTree = !!window.FOSS.toolDefaults.get("converter", "preserve_tree", true);

    var recursiveCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: defaultRecursive,
      "data-testid": "converter-recursive-chk",
      "aria-label": "Include subfolders recursively",
      id: "conv-recursive-chk"
    });
    var preserveTreeCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: defaultPreserveTree,
      "data-testid": "converter-preserve-tree-chk",
      "aria-label": "Preserve folder structure",
      id: "conv-preserve-chk"
    });

    var familyFilterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "converter-family-filter",
      "aria-label": "Folder scan filter"
    }, [
      window.FOSS.dom.el("option", { value: "all", text: "All Files" }),
      window.FOSS.dom.el("option", { value: "image", text: "Images Only" }),
      window.FOSS.dom.el("option", { value: "document", text: "Documents Only" }),
      window.FOSS.dom.el("option", { value: "media", text: "Audio & Video" }),
      window.FOSS.dom.el("option", { value: "data", text: "Data Files" }),
      window.FOSS.dom.el("option", { value: "playlist", text: "Playlists" }),
      window.FOSS.dom.el("option", { value: "model3d", text: "3D Models" })
    ]);

    var addPlaylistLinkBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "converter-import-playlist-btn",
      type: "button",
      title: "Import a Spotify URL, YouTube playlist URL, or pasted tracklist lines to convert between M3U8, PLS, XSPF, CSV, JSON, and TXT",
      onClick: function () {
        clearError();
        var srcInput = window.FOSS.dom.el("textarea", {
          className: "textarea text-xs font-mono",
          rows: 4,
          "data-testid": "converter-playlist-source-input",
          placeholder: "Paste Spotify/YouTube playlist URL or 'Artist - Song' lines..."
        });
        var body = window.FOSS.dom.el("div", { className: "stack-sm" }, [
          window.FOSS.dom.el("p", {
            className: "text-xs text-muted",
            text: "Paste a YouTube/Spotify playlist link (subject to provider rate limits) or raw track lines. Queues directly in Converter for M3U8, PLS, XSPF, CSV, JSON, or TXT output."
          }),
          window.FOSS.components.field("Playlist Link or Tracklist", srcInput)
        ]);
        window.FOSS.dialogs.custom({
          title: "Import Playlist Link / Tracklist",
          content: body,
          confirmText: "Add to Queue"
        }).then(function (okGo) {
          if (!okGo) return;
          var raw = String(srcInput.value || "").trim();
          if (!raw) return;
          statusBar.textContent = "Importing playlist...";
          window.FOSS.api("converter_import_playlist", { source: raw }).then(function (res) {
            if (!res || res.ok === false || !res.item) {
              showError((res && res.error) || "Failed to import playlist.");
              return;
            }
            var it = res.item;
            it.target_format = it.default_target || "CSV";
            it.status = "Pending";
            queueItems.push(it);
            populateTopTargetSelect();
            syncSummaryUi();
            renderQueueTable();
            statusBar.textContent = "Queued playlist with " + (res.count || 0) + " track(s).";
            queueStatusBar.textContent = "Queue ready: " + queueItems.length + " item(s)";
          });
        });
      }
    }, [window.FOSS.icons.el("music", 14), window.FOSS.dom.el("span", { text: "Playlist Link..." })]);

    var addFolderBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "converter-folder-add-btn",
      type: "button",
      onClick: function () {
        clearError();
        window.FOSS.api("select_folder", { title: "Select Folder to Add" }).then(function (res) {
          if (!res || res.cancelled || (!res.output_dir && !res.path)) return;
          var folderPath = res.output_dir || res.path;
          addPathsToQueue([folderPath]);
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Add Folder..." })]);

    var targetSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "converter-target-select",
      "aria-label": "Target Format",
      onChange: function () {
        var fmt = targetSelect.value;
        queueItems.forEach(function (item) {
          if (item.targets && item.targets.indexOf(fmt) >= 0) {
            item.target_format = fmt;
          }
        });
        updateContextualOptions();
        refreshNamingPreview();
        renderQueueTable();
      }
    });

    var qualityInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact",
      "data-testid": "converter-quality",
      value: String(window.FOSS.toolDefaults.get("converter", "quality", 90)),
      min: "10",
      max: "100",
      step: "5",
      "aria-label": "Quality %"
    });

    var dpiInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact",
      "data-testid": "converter-pdf-dpi",
      value: "150",
      min: "72",
      max: "600",
      "aria-label": "Render DPI"
    });

    var qualityGroup = window.FOSS.dom.el("div", { className: "row gap-1 items-center hidden" }, [
      window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Quality:" }),
      qualityInput
    ]);
    var dpiGroup = window.FOSS.dom.el("div", { className: "row gap-1 items-center hidden" }, [
      window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "DPI:" }),
      dpiInput
    ]);

    function updateContextualOptions() {
      var formats = queueItems.length
        ? queueItems.map(function (it) { return String(it.target_format || "").toUpperCase(); })
        : [String(targetSelect.value || "").toUpperCase()];
      var needQ = formats.some(function (f) { return ["JPEG", "JPG", "WEBP"].indexOf(f) >= 0; });
      var needDpi = formats.some(function (f) { return f.indexOf("PDF") >= 0 || f === "DOCX" || f === "PNG" || f === "JPEG"; });
      qualityGroup.classList.toggle("hidden", !needQ);
      dpiGroup.classList.toggle("hidden", !needDpi);
    }

    var namingControls = window.FOSS.outputNaming.createControls({
      testidPrefix: "converter",
      samplePath: "photo.png",
      sampleExt: "jpg",
      onChange: function () {
        renderQueueTable();
      }
    });

    function refreshNamingPreview() {
      var sample = queueItems.length ? queueItems[0].path : "photo.png";
      var fmt = (queueItems.length ? queueItems[0].target_format : targetSelect.value) || "jpg";
      namingControls.updatePreview(sample, extForTarget(fmt), Math.max(1, queueItems.length));
    }

    var outDirInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      "data-testid": "converter-batch-outdir",
      "aria-label": "Batch output folder",
      title: "Batch output folder",
      "data-truncate-ok": "true",
      placeholder: "Auto (converted/ next to first file) or browse..."
    });

    var browseOutBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "converter-batch-browse-outdir",
      type: "button",
      text: "Output Folder...",
      onClick: function () {
        window.FOSS.api("select_folder", { title: "Select Output Folder" }).then(function (res) {
          if (res && !res.cancelled && (res.output_dir || res.path)) {
            outDirInput.value = res.output_dir || res.path;
          }
        });
      }
    });

    var batchOutRow = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "converter-outdir-row"
    }, [
      browseOutBtn,
      outDirInput,
      window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
        recursiveCheck,
        window.FOSS.dom.el("span", { text: "Recursive" })
      ]),
      window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
        preserveTreeCheck,
        window.FOSS.dom.el("span", { text: "Preserve folders" })
      ])
    ]);

    var convertBtnLabel = window.FOSS.dom.el("span", { text: "Convert" });
    var convertBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-primary btn-sm",
      "data-testid": "converter-convert-btn",
      type: "button",
      onClick: function () {
        runConversion();
      }
    }, [window.FOSS.icons.el("refresh", 14), convertBtnLabel]);

    var clearBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-ghost btn-sm",
      "data-testid": "converter-clear-btn",
      type: "button",
      text: "Clear",
      onClick: function () {
        if (isProcessing) return;
        queueItems = [];
        availableTargetsList = [];
        targetSelect.replaceChildren();
        resultHost.classList.add("hidden");
        clearError();
        syncSummaryUi();
        renderQueueTable();
        statusBar.textContent = "Ready";
        queueStatusBar.textContent = "Queue idle: 0 items";
      }
    });

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "converter-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        addFilesBtn,
        addFolderBtn,
        addPlaylistLinkBtn,
        familyFilterSelect,
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Target:" }),
          targetSelect
        ]),
        qualityGroup,
        dpiGroup,
        convertBtn,
        clearBtn
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        namingControls.el
      ]),
      batchOutRow,
      window.FOSS.dom.el("div", { className: "tool-status-strip" }, [
        familyBadge,
        sourceDisplay,
        queueStatusBar,
        statusBar
      ])
    ]);

    var tableHost = window.FOSS.dom.el("div", {
      className: "tool-output-scroll",
      "data-testid": "converter-queue-table"
    });

    function syncSummaryUi() {
      var n = queueItems.length;
      batchOutRow.classList.toggle("hidden", n <= 1);
      if (n === 0) {
        sourceDisplay.textContent = "No file selected";
        sourceDisplay.setAttribute("title", "No file selected");
        familyBadge.textContent = "Auto-detect";
        convertBtnLabel.textContent = "Convert";
      } else if (n === 1) {
        var one = queueItems[0];
        sourceDisplay.textContent = one.name;
        sourceDisplay.setAttribute("title", one.path);
        familyBadge.textContent = one.family || "File";
        convertBtnLabel.textContent = "Convert File";
      } else {
        sourceDisplay.textContent = n + " files selected";
        sourceDisplay.setAttribute("title", n + " files queued");
        familyBadge.textContent = "Batch (" + n + ")";
        convertBtnLabel.textContent = "Convert All (" + n + ")";
      }
      refreshNamingPreview();
      updateContextualOptions();
    }

    function populateTopTargetSelect() {
      var union = [];
      var seen = {};
      queueItems.forEach(function (it) {
        (it.targets || []).forEach(function (t) {
          if (!seen[t]) {
            seen[t] = true;
            union.push(t);
          }
        });
      });
      availableTargetsList = union;
      targetSelect.replaceChildren();
      union.forEach(function (t) {
        targetSelect.appendChild(window.FOSS.dom.el("option", { value: t, text: t }));
      });
      if (queueItems.length && queueItems[0].target_format) {
        targetSelect.value = queueItems[0].target_format;
      }
    }

    function renderQueueTable() {
      tableHost.replaceChildren();
      if (!queueItems.length) {
        tableHost.appendChild(window.FOSS.components.emptyState({
          icon: "converter",
          title: "Add 1 or 1000+ files to convert",
          message: "Use Add Files or drop files anywhere here. Single files ask where to save; multiple files convert into an output folder using your selected naming scheme."
        }));
        return;
      }

      var table = window.FOSS.dom.el("table", { className: "data-table" });
      var thead = window.FOSS.dom.el("thead", {}, [
        window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("th", { text: "Source File" }),
          window.FOSS.dom.el("th", { text: "Family" }),
          window.FOSS.dom.el("th", { text: "Size" }),
          window.FOSS.dom.el("th", { text: "Target" }),
          window.FOSS.dom.el("th", { text: "Output Name" }),
          window.FOSS.dom.el("th", { text: "Status" }),
          window.FOSS.dom.el("th", { text: "" })
        ])
      ]);
      table.appendChild(thead);

      var tbody = window.FOSS.dom.el("tbody");
      var namingCfg = namingControls.getConfig();
      queueItems.forEach(function (item, idx) {
        var rowSelect = window.FOSS.dom.el("select", {
          className: "select select-sm",
          "aria-label": "Target format for " + item.name,
          disabled: isProcessing,
          onChange: function () {
            item.target_format = rowSelect.value;
            updateContextualOptions();
            renderQueueTable();
          }
        }, (item.targets || []).map(function (t) {
          return window.FOSS.dom.el("option", { value: t, text: t, selected: t === item.target_format });
        }));

        var rowNaming = Object.assign({}, namingCfg, { index: idx, total: queueItems.length });
        var previewName = window.FOSS.outputNaming.buildFilename(
          item.path,
          extForTarget(item.target_format),
          rowNaming
        );

        var stBadgeCls = "badge-neutral";
        if (item.status === "Done") stBadgeCls = "badge-success";
        else if (item.status === "Error") stBadgeCls = "badge-danger";
        else if (item.status === "Running") stBadgeCls = "badge-info";

        var tr = window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", {
            className: "font-mono text-xs",
            title: item.path,
            text: (item.rel_dir ? item.rel_dir + "/" : "") + item.name
          }),
          window.FOSS.dom.el("td", { text: item.family }),
          window.FOSS.dom.el("td", { className: "font-mono text-xs", text: formatBytes(item.size_bytes) }),
          window.FOSS.dom.el("td", {}, [rowSelect]),
          window.FOSS.dom.el("td", { className: "font-mono text-xs text-muted", text: previewName }),
          window.FOSS.dom.el("td", {}, [
            window.FOSS.dom.el("span", { className: "badge " + stBadgeCls, text: item.status || "Pending" })
          ]),
          window.FOSS.dom.el("td", {}, [
            window.FOSS.dom.el("button", {
              title: "Remove",
              className: "btn btn-ghost btn-sm",
              type: "button",
              text: "Remove",
              disabled: isProcessing,
              onClick: function () {
                queueItems.splice(idx, 1);
                populateTopTargetSelect();
                syncSummaryUi();
                renderQueueTable();
                queueStatusBar.textContent = "Queue ready: " + queueItems.length + " item(s)";
              }
            })
          ])
        ]);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tableHost.appendChild(table);
    }

    function addPathsToQueue(paths) {
      if (!paths || !paths.length || isProcessing) return;
      clearError();
      statusBar.textContent = "Scanning files...";
      queueStatusBar.textContent = "Scanning " + paths.length + " path(s)...";
      window.FOSS.api("converter_scan_inputs", {
        paths: paths,
        recursive: recursiveCheck.checked,
        family_filter: familyFilterSelect.value
      }).then(function (res) {
        var added = (res && res.items) || [];
        var newCount = 0;
        added.forEach(function (it) {
          var exists = queueItems.some(function (q) { return q.path === it.path; });
          if (!exists) {
            it.target_format = pickDefaultTarget(it.family, it.targets || []) || it.default_target || "PNG";
            it.status = "Pending";
            queueItems.push(it);
            newCount += 1;
          }
        });
        populateTopTargetSelect();
        syncSummaryUi();
        renderQueueTable();
        if (queueItems.length === 1) {
          statusBar.textContent = "Ready (" + (queueItems[0].targets || []).length + " compatible formats)";
        } else {
          statusBar.textContent = "Ready";
        }
        queueStatusBar.textContent = "Queue ready: " + queueItems.length + " item(s) (added " + newCount + ")";
      }).catch(function (err) {
        showError((err && err.message) || String(err));
      });
    }

    function runConversion() {
      if (!queueItems.length) {
        showError("Please select a file to convert.");
        return;
      }
      if (isProcessing) return;
      clearError();

      var dpi = parseInt(dpiInput.value, 10) || 150;
      var quality = parseInt(qualityInput.value, 10) || 90;
      var namingCfg = namingControls.getConfig();

      // Single file mode: prompt Save As directly (no output folder required)
      if (queueItems.length === 1) {
        var item = queueItems[0];
        var tgt = item.target_format || targetSelect.value;
        var suggested = window.FOSS.outputNaming.buildFilename(
          item.path,
          extForTarget(tgt),
          Object.assign({}, namingCfg, { index: 0 })
        );
        window.FOSS.api("select_save_path", {
          title: "Save Converted File",
          default_name: suggested,
          file_types: buildFileTypes(tgt, item.targets || availableTargetsList)
        }).then(function (res) {
          var outPath = (res && res.path) || "";
          if (!outPath) {
            statusBar.textContent = "Save cancelled";
            return null;
          }
          isProcessing = true;
          item.status = "Running";
          renderQueueTable();
          statusBar.textContent = "Converting file...";
          return window.FOSS.api("converter_convert_file", {
            file_path: item.path,
            output_path: outPath,
            target_format: targetFromPath(outPath, tgt, item.targets || availableTargetsList),
            dpi: dpi,
            quality: quality
          }).then(function (convRes) {
            isProcessing = false;
            if (convRes && convRes.output_path) {
              item.status = "Done";
              statusBar.textContent = "Conversion complete: " + convRes.output_path;
              queueStatusBar.textContent = "Converted 1 file";
              showResult(convRes.output_path, "Conversion Complete");
            } else {
              item.status = "Error";
              showError("Conversion produced no output file.");
            }
            renderQueueTable();
          });
        }).catch(function (err) {
          isProcessing = false;
          queueItems[0].status = "Error";
          renderQueueTable();
          showError((err && err.message) || String(err));
        });
        return;
      }

      // Multi-file mode: convert batch into output folder with naming scheme
      isProcessing = true;
      queueItems.forEach(function (it) { it.status = "Running"; });
      renderQueueTable();
      statusBar.textContent = "Converting " + queueItems.length + " files...";
      queueStatusBar.textContent = "Processing batch (" + queueItems.length + " items)...";

      var payloadItems = queueItems.map(function (it) {
        return { path: it.path, rel_dir: it.rel_dir || "", target_format: it.target_format };
      });

      window.FOSS.api("converter_batch_convert", {
        items: payloadItems,
        output_dir: outDirInput.value.trim(),
        preserve_tree: preserveTreeCheck.checked,
        naming: namingCfg,
        dpi: dpi,
        quality: quality
      }).then(function (res) {
        isProcessing = false;
        var resList = (res && res.results) || [];
        resList.forEach(function (r, idx) {
          if (queueItems[idx]) {
            queueItems[idx].status = r.ok ? "Done" : "Error";
          }
        });
        renderQueueTable();
        var summary = (res && res.summary) || ("Converted " + queueItems.length + " file(s)");
        statusBar.textContent = "Batch complete: " + summary;
        queueStatusBar.textContent = "Batch complete: " + summary;
        if (resList.length && resList[0].output_path) {
          showResult(resList[0].output_path, "Batch Complete (" + summary + ")");
        }
        window.FOSS.toast.show(summary, (res && res.failed) ? "warning" : "success");
      }).catch(function (err) {
        isProcessing = false;
        queueItems.forEach(function (it) { it.status = "Error"; });
        renderQueueTable();
        showError((err && err.message) || String(err));
      });
    }

    var stage = window.FOSS.dom.el("div", { className: "tool-output-stage" }, [
      tableHost
    ]);

    var workbench = window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupCard,
      errorBanner,
      resultHost,
      stage
    ]);

    panel.appendChild(workbench);
    window.FOSS.dropzone.attach(panel, function (paths) {
      addPathsToQueue(paths);
    });

    renderQueueTable();
    syncSummaryUi();

    if (pendingPaths.length) {
      var pathsToAdd = pendingPaths;
      pendingPaths = [];
      addPathsToQueue(pathsToAdd);
    }
  }

  window.FOSS.router.register({
    id: "converter",
    title: "File Format Converter",
    navName: "Converter",
    category: "Utilities",
    icon: "converter",
    workbench: true,
    defaults: [
      { key: "image_format", label: "Default image target format", type: "select", options: ["png", "jpeg", "webp", "bmp", "tiff"], default: "png" },
      { key: "document_format", label: "Default document target format", type: "select", options: ["pdf", "txt", "md", "html", "csv"], default: "pdf" },
      { key: "quality", label: "Default quality", type: "number", min: 10, max: 100, step: 5, default: 90, hint: "Applies to JPEG and WebP output." },
      { key: "batch_recursive", label: "Scan subfolders recursively in batch converter", type: "toggle", default: true },
      { key: "preserve_tree", label: "Preserve folder structure when converting batch", type: "toggle", default: true }
    ],
    tabs: [
      { id: "single", label: "Converter", aliases: ["main", "batch", "queue"], render: renderUnified }
    ],
    onFiles: function (paths) {
      if (!paths || !paths.length) return;
      pendingPaths = paths.slice();
      window.FOSS.router.open("converter", "single");
    }
  });
})();
