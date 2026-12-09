// Centralized File Compressor: top setup bar, naming schemes, and unified 1-to-N queue output.
window.FOSS = window.FOSS || {};

(function () {
  var formatBytes = window.FOSS.dom.formatBytes;

  var pendingPaths = [];

  function renderCompressor(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "compressor-page");

    var queueItems = [];
    var isCompressing = false;

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "compressor-status",
      text: "Ready"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "compressor-error-banner"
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

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "compressor-result"
    });

    function showResult(path, titleText) {
      resultHost.replaceChildren();
      resultHost.appendChild(window.FOSS.components.resultCard({
        testid: "compressor-result-card",
        title: titleText || "Compression Complete",
        outputPath: path
      }));
      resultHost.classList.remove("hidden");
    }

    var PROFILE_LABELS = {
      light: "Low (Fast)",
      balanced: "Medium (Balanced)",
      aggressive: "High (Maximum)"
    };

    var presetSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "compressor-preset-select",
      "aria-label": "Compression Profile",
      title: "Compression Profile",
      onChange: function () {
        updateRatioEstimate();
        refreshEstimates();
      }
    }, Object.keys(PROFILE_LABELS).map(function (key) {
      return window.FOSS.dom.el("option", { value: key, text: PROFILE_LABELS[key] });
    }));
    presetSelect.value = window.FOSS.toolDefaults.get("compressor", "profile", "balanced");

    var ratioEstimateReadout = window.FOSS.dom.el("span", {
      className: "text-xs font-mono text-muted",
      "data-testid": "compressor-ratio-estimate",
      text: ""
    });

    var estimateReadout = window.FOSS.dom.el("span", {
      className: "text-xs font-mono text-muted",
      "data-testid": "compressor-estimate-readout",
      text: "Estimated savings: add files to see an estimate"
    });

    function updateRatioEstimate() {
      ratioEstimateReadout.textContent = "Profile: " + (PROFILE_LABELS[presetSelect.value] || presetSelect.value);
    }

    function refreshEstimates() {
      var pending = queueItems.filter(function (it) { return it.status !== "Done"; });
      if (pending.length === 0) {
        estimateReadout.textContent = "Estimated savings: add files to see an estimate";
        return;
      }
      window.FOSS.api("compressor_estimate_savings", {
        items: pending.map(function (it) { return { path: it.path, category: it.category }; }),
        preset: presetSelect.value,
        lossy_png: pngQuantizeCheck.checked
      }).then(function (res) {
        if (!res || !res.results) return;
        var byPath = {};
        res.results.forEach(function (r) { byPath[r.path] = r; });
        pending.forEach(function (it) {
          var est = byPath[it.path];
          it.est_bytes = est ? est.estimated_bytes : 0;
          it.est_pct = est ? est.saved_pct : 0;
        });
        estimateReadout.textContent = "Estimated savings: " + formatBytes(res.total_saved_bytes) + " (" +
          res.total_saved_pct + "%) of " + formatBytes(res.total_original_bytes) + " before compressing";
        renderQueueTable();
      }).catch(function (err) {
        showError((err && err.message) || String(err));
      });
    }

    var defaultQuantize = !!window.FOSS.toolDefaults.get("compressor", "png_quantize", true);
    var pngQuantizeCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      className: "checkbox checkbox-sm",
      "data-testid": "compressor-png-quantize",
      "aria-label": "Quantize PNG Palette",
      title: "Quantize PNG Palette",
      checked: defaultQuantize,
      onChange: function () {
        refreshEstimates();
      }
    });

    var maxDimInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact font-mono text-xs",
      "data-testid": "compressor-max-dim",
      placeholder: "e.g. 1920",
      "aria-label": "Max Image Dimension",
      title: "Max Image Dimension"
    });

    var targetMbInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact font-mono text-xs",
      "data-testid": "compressor-target-mb",
      placeholder: "e.g. 25",
      "aria-label": "Target Video Size MB",
      title: "Target Video Size MB"
    });

    var pngColorsInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact font-mono text-xs",
      "data-testid": "compressor-png-colors",
      placeholder: "128",
      value: "128",
      min: "16",
      max: "256",
      "aria-label": "PNG Palette Colors"
    });

    var jpegQualityInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact font-mono text-xs",
      "data-testid": "compressor-jpeg-quality",
      placeholder: "75",
      value: "75",
      min: "10",
      max: "100",
      "aria-label": "JPEG / WebP Quality"
    });

    var audioBitrateInput = window.FOSS.dom.el("select", {
      className: "select select-sm text-xs font-mono",
      "data-testid": "compressor-audio-bitrate",
      "aria-label": "Audio Bitrate"
    }, [
      window.FOSS.dom.el("option", { value: "auto", text: "Default (Auto Profile)" }),
      window.FOSS.dom.el("option", { value: "96k", text: "96 kbps (Voice)" }),
      window.FOSS.dom.el("option", { value: "128k", text: "128 kbps (Standard)" }),
      window.FOSS.dom.el("option", { value: "192k", text: "192 kbps (High)" })
    ]);

    var advancedDetails = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "compressor-advanced-panel"
    }, [
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "PNG Colors:" }),
        pngColorsInput
      ]),
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Quality %:" }),
        jpegQualityInput
      ]),
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Audio:" }),
        audioBitrateInput
      ]),
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Max px:" }),
        maxDimInput
      ]),
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Target MB:" }),
        targetMbInput
      ])
    ]);

    var toggleAdvancedBtn = window.FOSS.dom.el("button", {
      title: "[+] Advanced",
      className: "btn btn-ghost btn-sm text-xs",
      "data-testid": "compressor-advanced-toggle",
      type: "button",
      text: "[+] Advanced",
      onClick: function () {
        var isHidden = advancedDetails.classList.contains("hidden");
        advancedDetails.classList.toggle("hidden", !isHidden);
        toggleAdvancedBtn.textContent = isHidden ? "[-] Advanced" : "[+] Advanced";
      }
    });

    var outputDirInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm font-mono text-xs grow",
      "data-testid": "compressor-out-dir",
      "aria-label": "Batch output folder",
      title: "Batch output folder",
      placeholder: "Default: next to source files"
    });

    var browseDirBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "compressor-browse-dir-btn",
      type: "button",
      onClick: function () {
        window.FOSS.api("select_folder", { title: "Select Output Folder" }).then(function (res) {
          if (res && (res.output_dir || res.path)) {
            outputDirInput.value = res.output_dir || res.path;
          }
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Output Folder..." })]);

    var namingControls = window.FOSS.outputNaming.createControls({
      testidPrefix: "compressor",
      defaultScheme: "suffix",
      defaultSuffix: "_compressed",
      samplePath: "photo.png",
      sampleExt: "png",
      onChange: function () {
        renderQueueTable();
      }
    });

    var batchOutRow = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "compressor-outdir-row"
    }, [
      browseDirBtn,
      outputDirInput
    ]);

    var addFilesBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "compressor-choose-file",
      type: "button",
      onClick: function () {
        clearError();
        window.FOSS.api("select_files", { title: "Select Files to Compress" }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          addPathsToQueue(res.paths);
        });
      }
    }, [window.FOSS.icons.el("file-plus", 14), window.FOSS.dom.el("span", { text: "Add Files..." })]);

    var addFolderBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "compressor-add-folder-btn",
      type: "button",
      onClick: function () {
        clearError();
        window.FOSS.api("select_folder", { title: "Select Folder to Compress" }).then(function (res) {
          if (!res || res.cancelled || (!res.output_dir && !res.path)) return;
          addPathsToQueue([res.output_dir || res.path]);
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Add Folder..." })]);

    var runBtnLabel = window.FOSS.dom.el("span", { text: "Compress Items" });
    var runBtn = window.FOSS.dom.el("button", {
      title: "Compressor Run Btn",
      className: "btn btn-primary btn-sm",
      "data-testid": "compressor-run-btn",
      type: "button",
      onClick: function () {
        executeCompression();
      }
    }, [window.FOSS.icons.el("download", 14), runBtnLabel]);

    var clearBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-ghost btn-sm",
      "data-testid": "compressor-clear-btn",
      type: "button",
      onClick: function () {
        queueItems = [];
        resultHost.classList.add("hidden");
        clearError();
        renderQueueTable();
        refreshEstimates();
        statusBar.textContent = "Ready";
      }
    }, [window.FOSS.icons.el("trash", 14), window.FOSS.dom.el("span", { text: "Clear" })]);

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "compressor-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        addFilesBtn,
        addFolderBtn,
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Profile:" }),
          presetSelect
        ]),
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs cursor-pointer" }, [
          pngQuantizeCheck,
          window.FOSS.dom.el("span", { text: "Quantize PNG" })
        ]),
        toggleAdvancedBtn,
        runBtn,
        clearBtn
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        namingControls.el
      ]),
      batchOutRow,
      advancedDetails,
      window.FOSS.dom.el("div", { className: "tool-status-strip" }, [
        ratioEstimateReadout,
        estimateReadout,
        statusBar
      ])
    ]);

    function addPathsToQueue(paths) {
      if (!paths || !paths.length) return;
      statusBar.textContent = "Scanning input files...";
      window.FOSS.api("compressor_scan_inputs", {
        paths: paths,
        recursive: true
      }).then(function (res) {
        if (!res || !res.items) return;
        res.items.forEach(function (it) {
          var exists = queueItems.some(function (q) { return q.path === it.path; });
          if (!exists) {
            queueItems.push({
              path: it.path,
              name: it.name,
              rel_dir: it.rel_dir || "",
              category: it.category || "General",
              output_ext: it.output_ext || "",
              est_bytes: 0,
              est_pct: 0,
              size_bytes: it.size_bytes || 0,
              compressed_bytes: 0,
              saved_bytes: 0,
              saved_pct: 0,
              status: "Queued",
              output_path: ""
            });
          }
        });
        renderQueueTable();
        refreshEstimates();
        statusBar.textContent = "Queue: " + queueItems.length + " item(s) ready";
      }).catch(function (err) {
        showError((err && err.message) || String(err));
      });
    }

    var tableHost = window.FOSS.dom.el("div", {
      className: "tool-output-scroll",
      "data-testid": "compressor-queue-table"
    });

    var savingsBanner = window.FOSS.dom.el("div", {
      className: "text-xs font-mono text-muted p-2 rounded bg-neutral hidden",
      "data-testid": "compressor-savings-banner",
      text: ""
    });

    function renderQueueTable() {
      tableHost.replaceChildren();
      batchOutRow.classList.toggle("hidden", queueItems.length <= 1);
      if (queueItems.length) {
        var first = queueItems[0];
        var ext = (first.output_ext || first.name.split(".").pop() || "bin").replace(/^\./, "");
        namingControls.updatePreview(first.path, ext, queueItems.length);
      } else {
        namingControls.updatePreview("photo.png", "png", 1);
      }

      if (queueItems.length === 0) {
        tableHost.appendChild(window.FOSS.components.emptyState({
          icon: "compressor",
          title: "Add 1 or 1000+ files to compress",
          message: "Use Add Files or Add Folder above. A single file saves directly; multiple files compress into your output folder with the selected naming scheme."
        }));
        runBtnLabel.textContent = "Compress Items";
        runBtn.disabled = true;
        savingsBanner.classList.add("hidden");
        return;
      }

      runBtnLabel.textContent = queueItems.length === 1 ? "Compress File" : ("Compress " + queueItems.length + " Items");
      runBtn.disabled = false;

      var namingCfg = namingControls.getConfig();
      var rows = queueItems.map(function (it, idx) {
        var savingsBadge;
        if (it.status === "Done") {
          if (it.saved_bytes > 0) {
            savingsBadge = window.FOSS.dom.el("span", {
              className: "badge badge-success text-xs font-mono compressor-ellipsis",
              "data-truncate-ok": "true",
              title: "-" + it.saved_pct + "% (" + formatBytes(it.saved_bytes) + ")",
              text: "-" + it.saved_pct + "%"
            });
          } else {
            savingsBadge = window.FOSS.dom.el("span", {
              className: "badge badge-neutral text-xs font-mono compressor-ellipsis",
              "data-truncate-ok": "true",
              title: "Optimal file size",
              text: "Optimal"
            });
          }
        } else if (it.status === "Failed") {
          savingsBadge = window.FOSS.dom.el("span", { className: "badge badge-danger text-xs", text: "Failed" });
        } else if (it.status === "Compressing...") {
          savingsBadge = window.FOSS.dom.el("span", { className: "badge badge-warning text-xs", text: "Working..." });
        } else {
          savingsBadge = window.FOSS.dom.el("span", {
            className: "badge badge-neutral text-xs font-mono",
            title: "Estimated savings before compressing",
            text: it.est_bytes > 0 ? "~-" + it.est_pct + "%" : "Queued"
          });
        }

        var itemExt = (it.output_ext || it.name.split(".").pop() || "bin").replace(/^\./, "");
        var outPreview = window.FOSS.outputNaming.buildFilename(
          it.path,
          itemExt,
          Object.assign({}, namingCfg, { index: idx, total: queueItems.length })
        );

        var removeBtn = window.FOSS.dom.el("button", {
          className: "btn btn-ghost btn-xs text-danger",
          "aria-label": "Remove from queue",
          title: "Remove from queue",
          type: "button",
          onClick: function () {
            queueItems.splice(idx, 1);
            renderQueueTable();
            refreshEstimates();
          }
        }, [window.FOSS.icons.el("x", 14)]);

        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", {
            className: "font-semibold text-sm",
            text: it.name,
            "data-truncate-ok": "true",
            title: it.path
          }),
          window.FOSS.dom.el("td", { className: "text-xs text-muted", text: it.category }),
          window.FOSS.dom.el("td", { className: "text-xs font-mono text-muted", text: formatBytes(it.size_bytes) }),
          window.FOSS.dom.el("td", {
            className: "text-xs font-mono",
            text: it.compressed_bytes > 0 ? formatBytes(it.compressed_bytes) : (it.est_bytes > 0 ? "~" + formatBytes(it.est_bytes) : "-")
          }),
          window.FOSS.dom.el("td", { className: "text-xs font-mono text-muted", text: outPreview }),
          window.FOSS.dom.el("td", {}, [savingsBadge]),
          window.FOSS.dom.el("td", {}, [removeBtn])
        ]);
      });

      var table = window.FOSS.dom.el("table", { className: "data-table" }, [
        window.FOSS.dom.el("thead", {}, [
          window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("th", { text: "File" }),
            window.FOSS.dom.el("th", { text: "Type" }),
            window.FOSS.dom.el("th", { text: "Orig" }),
            window.FOSS.dom.el("th", { text: "Comp" }),
            window.FOSS.dom.el("th", { text: "Output Name" }),
            window.FOSS.dom.el("th", { text: "Saved" }),
            window.FOSS.dom.el("th", { text: "" })
          ])
        ]),
        window.FOSS.dom.el("tbody", {}, rows)
      ]);

      tableHost.appendChild(table);
    }

    function executeCompression() {
      if (queueItems.length === 0 || isCompressing) return;
      isCompressing = true;
      clearError();
      statusBar.textContent = "Compressing items...";

      queueItems.forEach(function (it) { it.status = "Compressing..."; });
      renderQueueTable();

      var pset = presetSelect.value;
      var qPng = pngQuantizeCheck.checked;
      var maxDim = parseInt(maxDimInput.value, 10) || undefined;
      var targetMb = parseInt(targetMbInput.value, 10) || undefined;
      var pColors = parseInt(pngColorsInput.value, 10) || 128;
      var jQuality = parseInt(jpegQualityInput.value, 10) || undefined;
      var aBitrate = audioBitrateInput.value !== "auto" ? audioBitrateInput.value : undefined;
      var outDir = outputDirInput.value.trim();
      var namingCfg = namingControls.getConfig();

      function runBatchWithCustomPath(customPath) {
        window.FOSS.api("compressor_compress_items", {
          items: queueItems.map(function (it) {
            return {
              path: it.path,
              rel_dir: it.rel_dir || "",
              category: it.category,
              output_path: customPath || undefined
            };
          }),
          preset: pset,
          lossy_png: qPng,
          png_colors: pColors,
          quality: jQuality,
          audio_bitrate: aBitrate,
          max_dimension: maxDim,
          target_size_mb: targetMb,
          output_dir: outDir || undefined,
          naming: namingCfg
        }).then(function (res) {
          isCompressing = false;
          if (res && res.results) {
            res.results.forEach(function (r, i) {
              if (queueItems[i]) {
                queueItems[i].status = r.ok ? "Done" : "Failed";
                queueItems[i].compressed_bytes = r.compressed_bytes || 0;
                queueItems[i].saved_bytes = r.saved_bytes || 0;
                queueItems[i].saved_pct = r.saved_pct || 0;
                queueItems[i].output_path = r.output_path || "";
              }
            });
            statusBar.textContent = "Compression complete (" + (res.succeeded || 0) + " succeeded, " + (res.failed || 0) + " failed)";
            if (res.total_original_bytes > 0) {
              savingsBanner.textContent = "Total Reduced: " + formatBytes(res.total_original_bytes) + " -> " +
                formatBytes(res.total_compressed_bytes) + " (Saved " + formatBytes(res.total_saved_bytes) + " / " + res.total_saved_pct + "%)";
              savingsBanner.classList.remove("hidden");
            }
            if (res.results.length === 1 && res.results[0].output_path) {
              showResult(res.results[0].output_path, "Item Compressed Successfully");
            }
          } else {
            statusBar.textContent = "Compression complete";
          }
          renderQueueTable();
        }).catch(function (err) {
          isCompressing = false;
          showError((err && err.message) || String(err));
          statusBar.textContent = "Compression error";
        });
      }

      if (queueItems.length === 1) {
        var single = queueItems[0];
        var srcExt = single.name.lastIndexOf(".") !== -1 ? single.name.substring(single.name.lastIndexOf(".")) : "";
        var outExt = (single.output_ext || srcExt).replace(/^\./, "").toLowerCase();
        var suggestedName = window.FOSS.outputNaming.buildFilename(
          single.path,
          outExt || "bin",
          Object.assign({}, namingCfg, { index: 0 })
        );
        window.FOSS.api("select_save_path", {
          title: "Save Compressed File",
          default_name: suggestedName,
          file_types: outExt ? [{ name: outExt.toUpperCase() + " file (*." + outExt + ")", extensions: [outExt] }] : []
        }).then(function (res) {
          var chosen = (res && res.path) || "";
          if (!chosen) {
            isCompressing = false;
            single.status = "Queued";
            statusBar.textContent = "Save cancelled";
            renderQueueTable();
            return;
          }
          runBatchWithCustomPath(chosen);
        }).catch(function (err) {
          isCompressing = false;
          showError((err && err.message) || String(err));
        });
      } else {
        runBatchWithCustomPath("");
      }
    }

    var stage = window.FOSS.dom.el("div", { className: "tool-output-stage" }, [
      savingsBanner,
      tableHost
    ]);

    var workbench = window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupPanel,
      errorBanner,
      resultHost,
      stage
    ]);

    panel.appendChild(workbench);
    window.FOSS.dropzone.attach(panel, addPathsToQueue);

    updateRatioEstimate();
    renderQueueTable();

    if (pendingPaths.length) {
      var queuedPaths = pendingPaths;
      pendingPaths = [];
      addPathsToQueue(queuedPaths);
    }
  }

  window.FOSS.router.register({
    id: "compressor",
    title: "File Compressor",
    navName: "Compressor",
    category: "Utilities",
    icon: "compressor",
    workbench: true,
    defaults: [
      {
        key: "profile",
        label: "Default compression profile",
        type: "select",
        options: [
          { value: "light", label: "Low (Fast)" },
          { value: "balanced", label: "Medium (Balanced)" },
          { value: "aggressive", label: "High (Maximum)" }
        ],
        default: "balanced"
      },
      { key: "png_quantize", label: "Quantize PNG palette by default", type: "toggle", default: true }
    ],
    tabs: [
      { id: "main", label: "File Compressor", aliases: ["single"], render: renderCompressor }
    ],
    onFiles: function (paths) {
      if (!paths || !paths.length) return;
      pendingPaths = paths.slice();
      window.FOSS.router.open("compressor", "main");
    }
  });
})();
