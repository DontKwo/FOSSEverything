// Image Studio: AI Background Removal, Transformations, and Creative Media (top-setup + full-width output).
window.FOSS = window.FOSS || {};

(function () {
  var ALLOWED_EXTS = ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"];

  function renderBackground(panel) {
    panel.replaceChildren();
    var queuedFiles = [];
    var currentFile = "";
    var currentOriginalDataUrl = "";
    var currentCutoutDataUrl = "";
    var modelsCatalog = [];
    var modelsDir = "";

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "images-bg-status",
      text: "Ready"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "images-bg-error"
    }, [
      window.FOSS.icons.el("alert", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function showError(msg) {
      var s = errorBanner.querySelector(".banner-msg");
      if (s) s.textContent = msg;
      errorBanner.classList.remove("hidden");
      statusBar.textContent = "Error: " + msg;
    }

    function clearError() {
      errorBanner.classList.add("hidden");
    }

    var activeModelJob = null;
    var modelProgressComp = window.FOSS.components.progress({
      testid: "images-model-progress",
      message: "",
      onCancel: function () {
        if (activeModelJob && activeModelJob.cancel) {
          activeModelJob.cancel();
          statusBar.textContent = "Cancelling download...";
        }
      }
    });
    modelProgressComp.el.classList.add("hidden");

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "images-bg-result"
    });

    function showResult(path, titleText) {
      resultHost.replaceChildren();
      resultHost.appendChild(window.FOSS.components.resultCard({
        testid: "images-bg-result-card",
        title: titleText || "Background Removed",
        outputPath: path
      }));
      resultHost.classList.remove("hidden");
    }

    var modelSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "images-bg-model-select",
      "aria-label": "Background Removal Model",
      title: "Background Removal Model"
    });

    var modelBadge = window.FOSS.dom.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "images-bg-model-badge",
      text: "Checking..."
    });

    function updateModelBadge() {
      var current = modelsCatalog.find(function (m) { return m.id === modelSelect.value; });
      var isDownloaded = !!(current && current.downloaded);
      modelBadge.className = "badge text-xs " + (isDownloaded ? "badge-success" : "badge-warning");
      modelBadge.textContent = current ? (isDownloaded ? "Downloaded" : "Pending (" + current.download_size + ")") : "Unknown";
    }
    modelSelect.addEventListener("change", updateModelBadge);

    var modelListContainer = window.FOSS.dom.el("div", {
      className: "stack-sm scroll-y"
    });

    var modelManagerCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-2 hidden",
      "data-testid": "images-model-manager"
    }, [
      window.FOSS.dom.el("div", { className: "row items-center justify-between gap-2" }, [
        window.FOSS.dom.el("span", { className: "font-semibold text-xs", text: "AI Models Storage (~/.u2net)" }),
        window.FOSS.dom.el("button", {
          title: "Open Folder",
          className: "btn btn-sm btn-secondary",
          type: "button",
          "data-testid": "images-open-models-dir-btn",
          text: "Open Folder",
          onClick: function () {
            if (modelsDir) window.FOSS.api("open_path", { path: modelsDir });
          }
        })
      ]),
      modelListContainer
    ]);

    var toggleModelsBtn = window.FOSS.dom.el("button", {
      title: "Models Storage...",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "images-models-toggle-btn",
      text: "Models Storage...",
      onClick: function () {
        modelManagerCard.classList.toggle("hidden");
      }
    });

    function refreshModelsList() {
      window.FOSS.api("images_models_status", {}).then(function (res) {
        if (!res || !res.models) return;
        modelsCatalog = res.models;
        modelsDir = res.models_dir || "";

        var previousVal = modelSelect.value;
        modelSelect.replaceChildren();
        modelsCatalog.forEach(function (m) {
          var statusTag = m.downloaded ? "[Downloaded]" : "[Pending]";
          modelSelect.appendChild(window.FOSS.dom.el("option", {
            value: m.id,
            text: statusTag + " " + m.label + " - " + m.download_size
          }));
        });

        var preferred = window.FOSS.toolDefaults.get("images", "rembg_model", "u2net");
        var hasModel = function (id) { return modelsCatalog.some(function (m) { return m.id === id; }); };
        if (previousVal && hasModel(previousVal)) modelSelect.value = previousVal;
        else if (hasModel(preferred)) modelSelect.value = preferred;
        updateModelBadge();

        modelListContainer.replaceChildren();
        modelsCatalog.forEach(function (m) {
          var mId = m.id;
          var mLabel = m.label;
          var mSize = m.download_size;
          var isDownloaded = !!m.downloaded;

          var row = window.FOSS.dom.el("div", {
            className: "row items-center justify-between gap-2"
          });
          var labelCol = window.FOSS.dom.el("div", { className: "row gap-2 items-center" }, [
            window.FOSS.dom.el("span", { className: "font-semibold text-xs", text: mLabel }),
            window.FOSS.dom.el("span", { className: "text-muted text-xs", text: mSize })
          ]);
          var actionCol = window.FOSS.dom.el("div", { className: "row items-center gap-1" });
          if (isDownloaded) {
            actionCol.appendChild(window.FOSS.dom.el("span", { className: "badge badge-success text-xs", text: "Downloaded" }));
            actionCol.appendChild(window.FOSS.dom.el("button", {
              title: "Delete",
              className: "btn btn-sm btn-ghost",
              type: "button",
              "data-testid": "images-model-del-" + mId,
              text: "Delete",
              onClick: function () {
                statusBar.textContent = "Deleting model " + mId + "...";
                window.FOSS.api("images_delete_model", { model: mId }).then(function () {
                  statusBar.textContent = "Model " + mId + " deleted.";
                  refreshModelsList();
                }).catch(function (err) {
                  showError(err && err.message ? err.message : String(err));
                });
              }
            }));
          } else {
            actionCol.appendChild(window.FOSS.dom.el("span", { className: "badge badge-warning text-xs", text: "Pending" }));
            actionCol.appendChild(window.FOSS.dom.el("button", {
              title: "Download",
              className: "btn btn-sm btn-secondary",
              type: "button",
              "data-testid": "images-model-dl-" + mId,
              text: "Download",
              onClick: function () {
                modelProgressComp.el.classList.remove("hidden");
                modelProgressComp.update(2, "Downloading " + mLabel + "...");
                statusBar.textContent = "Downloading " + mLabel + "...";
                window.FOSS.job("images_download_model", { model: mId }, {
                  onStart: function (h) { activeModelJob = h; },
                  onProgress: function (pct, msg) {
                    modelProgressComp.update(pct, msg || ("Downloading " + mLabel + "..."));
                  }
                }).then(function (jRes) {
                  activeModelJob = null;
                  modelProgressComp.el.classList.add("hidden");
                  if (jRes && jRes.ok === false) {
                    showError(jRes.error || "Model download stopped.");
                  } else {
                    statusBar.textContent = "Downloaded " + mLabel + " successfully.";
                  }
                  refreshModelsList();
                }).catch(function (err) {
                  activeModelJob = null;
                  modelProgressComp.el.classList.add("hidden");
                  showError(err && err.message ? err.message : String(err));
                });
              }
            }));
          }
          row.appendChild(labelCol);
          row.appendChild(actionCol);
          modelListContainer.appendChild(row);
        });
      }).catch(function (err) {
        showError("Failed to query models: " + (err && err.message ? err.message : String(err)));
      });
    }
    refreshModelsList();

    // Backdrop & Naming Setup
    var defaultBackdrop = String(window.FOSS.toolDefaults.get("images", "backdrop", "transparent"));
    var backdropSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "images-backdrop-select",
      "aria-label": "Backdrop Type",
      onChange: function () {
        updateBackdropInputs();
        refreshNamingPreview();
      }
    }, [
      window.FOSS.dom.el("option", { value: "transparent", text: "Transparent (PNG)" }),
      window.FOSS.dom.el("option", { value: "solid", text: "Solid Color" }),
      window.FOSS.dom.el("option", { value: "blur", text: "Blurred Backdrop" })
    ]);
    backdropSelect.value = defaultBackdrop;

    var colorPicker = window.FOSS.dom.el("input", {
      type: "color",
      value: window.FOSS.dom.cssColorHex("--page-paper-bg"),
      className: "qr-color-picker",
      "data-testid": "images-backdrop-color",
      "aria-label": "Backdrop Color"
    });

    var blurSlider = window.FOSS.dom.el("input", {
      type: "range",
      min: "5",
      max: "50",
      value: "25",
      className: "input-compact",
      "data-testid": "images-backdrop-blur",
      "aria-label": "Backdrop Blur Radius"
    });

    var colorGroup = window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
      window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Color:" }),
      colorPicker
    ]);
    var blurGroup = window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
      window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Blur:" }),
      blurSlider
    ]);

    function updateBackdropInputs() {
      colorGroup.classList.toggle("hidden", backdropSelect.value !== "solid");
      blurGroup.classList.toggle("hidden", backdropSelect.value !== "blur");
    }
    updateBackdropInputs();

    var namingControls = window.FOSS.outputNaming.createControls({
      testidPrefix: "images-bg",
      defaultScheme: "suffix",
      defaultSuffix: "_cutout",
      samplePath: "photo.png",
      sampleExt: "png",
      onChange: function () {
        renderBatchQueueTable();
      }
    });

    function desiredOutputExt() {
      if (backdropSelect.value === "transparent") return "png";
      return String(window.FOSS.toolDefaults.get("images", "export_format", "png")).toLowerCase() || "png";
    }

    function refreshNamingPreview() {
      var sample = queuedFiles.length ? queuedFiles[0] : "photo.png";
      namingControls.updatePreview(sample, desiredOutputExt(), Math.max(1, queuedFiles.length));
    }

    var batchOutDirInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      "data-testid": "images-bg-outdir",
      placeholder: "Select batch output folder..."
    });
    var batchBrowseBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "images-bg-browse-outdir",
      text: "Output Folder...",
      onClick: function () {
        window.FOSS.api("select_folder", { title: "Select Output Folder" }).then(function (res) {
          var dir = (res && (res.output_dir || res.path)) || "";
          if (dir) batchOutDirInput.value = dir;
        });
      }
    });

    var batchOutRow = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "images-bg-batch-row"
    }, [batchBrowseBtn, batchOutDirInput]);

    function cutoutFileTypes() {
      var types = [{ name: "PNG Image (*.png)", extensions: ["png"] }];
      if (backdropSelect.value !== "transparent") {
        types.push({ name: "WebP Image (*.webp)", extensions: ["webp"] });
        types.push({ name: "JPEG Image (*.jpg)", extensions: ["jpg", "jpeg"] });
      }
      return types;
    }

    function promptCutoutPath() {
      var suggested = window.FOSS.outputNaming.buildFilename(
        currentFile || "cutout.png",
        desiredOutputExt(),
        namingControls.getConfig()
      );
      return window.FOSS.api("select_save_path", {
        title: "Save Cutout",
        default_name: suggested,
        file_types: cutoutFileTypes()
      }).then(function (res) {
        if (!res || res.cancelled) return "";
        return (res.path || (res.paths && res.paths[0]) || "").trim();
      });
    }

    // Universal Add Image(s) button
    var addFilesBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "images-bg-picker-browse",
      title: "Select one or more image files for background removal",
      onClick: function () {
        clearError();
        window.FOSS.api("select_files", {
          title: "Select Image(s) for Background Removal",
          file_types: ALLOWED_EXTS
        }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          addBgPaths(res.paths);
        });
      }
    }, [window.FOSS.icons.el("file-plus", 14), window.FOSS.dom.el("span", { text: "Add Image(s)..." })]);

    var removeBtn = window.FOSS.dom.el("button", {
      title: "Remove Background",
      className: "btn btn-primary btn-sm ui-pulse-confirm",
      type: "button",
      "data-testid": "images-remove-bg-btn",
      onClick: function () {
        runBgRemoval();
      }
    }, [window.FOSS.icons.el("scissors", 14), window.FOSS.dom.el("span", { text: "Remove Background" })]);

    var saveCutoutBtn = window.FOSS.dom.el("button", {
      title: "Save Cutout...",
      className: "btn btn-secondary btn-sm hidden",
      type: "button",
      "data-testid": "images-save-cutout-btn",
      text: "Save Cutout...",
      onClick: function () {
        if (!currentCutoutDataUrl || !currentFile) return showError("Generate a cutout first.");
        promptCutoutPath().then(function (outP) {
          if (!outP) return;
          window.FOSS.api("images_save_preview", {
            data_url: currentCutoutDataUrl,
            output_path: outP,
            quality: window.FOSS.toolDefaults.get("images", "jpeg_quality", 85)
          }).then(function () {
            showResult(outP, "Cutout Saved");
            statusBar.textContent = "Saved to " + outP;
          }).catch(function (err) {
            showError(err && err.message ? err.message : String(err));
          });
        });
      }
    });

    var clearBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "images-bg-clear-btn",
      text: "Clear",
      onClick: function () {
        queuedFiles = [];
        currentFile = "";
        currentOriginalDataUrl = "";
        currentCutoutDataUrl = "";
        resultHost.classList.add("hidden");
        clearError();
        syncBgUi();
      }
    });

    // Stage Preview + Batch Queue Table
    var stageWrapper = window.FOSS.dom.el("div", {
      className: "images-stage-wrapper checkerboard-bg",
      "data-testid": "images-stage-wrapper"
    });
    var previewCutout = window.FOSS.dom.el("img", {
      className: "images-preview-img hidden",
      "data-testid": "images-cutout-preview",
      alt: "Cutout Preview"
    });
    var previewOriginal = window.FOSS.dom.el("img", {
      className: "images-preview-img hidden",
      "data-testid": "images-original-preview",
      alt: "Original Preview"
    });
    var emptyPlaceholder = window.FOSS.dom.el("div", {
      className: "text-muted text-sm text-center",
      text: "Add 1 or more images above to preview cutouts or run batch background removal."
    });
    stageWrapper.appendChild(emptyPlaceholder);
    stageWrapper.appendChild(previewCutout);
    stageWrapper.appendChild(previewOriginal);

    var viewMode = "cutout";
    var viewModeToggle = window.FOSS.components.segmented({
      testid: "images-view-mode-toggle",
      items: [
        { id: "cutout", label: "Cutout" },
        { id: "original", label: "Original" },
        { id: "both", label: "Side-by-Side" }
      ],
      value: "cutout",
      onChange: function (val) {
        viewMode = val;
        updateStageView();
      }
    });

    var singlePreviewStage = window.FOSS.dom.el("div", { className: "flex-col gap-2 grow" }, [
      window.FOSS.dom.el("div", { className: "row items-center justify-between flex-wrap gap-2" }, [
        window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: "Interactive Preview" }),
        viewModeToggle
      ]),
      stageWrapper
    ]);

    var batchTableHost = window.FOSS.dom.el("div", {
      className: "tool-output-scroll hidden",
      "data-testid": "images-bg-batch-table"
    });

    function updateStageView() {
      if (!currentFile) {
        emptyPlaceholder.classList.remove("hidden");
        previewCutout.classList.add("hidden");
        previewOriginal.classList.add("hidden");
        return;
      }
      emptyPlaceholder.classList.add("hidden");
      if (viewMode === "original") {
        previewOriginal.classList.remove("hidden");
        previewCutout.classList.add("hidden");
      } else if (viewMode === "cutout") {
        previewOriginal.classList.add("hidden");
        if (currentCutoutDataUrl) {
          previewCutout.src = currentCutoutDataUrl;
          previewCutout.classList.remove("hidden");
        } else {
          previewOriginal.classList.remove("hidden");
        }
      } else {
        previewOriginal.classList.remove("hidden");
        if (currentCutoutDataUrl) {
          previewCutout.src = currentCutoutDataUrl;
          previewCutout.classList.remove("hidden");
        }
      }
    }

    function renderBatchQueueTable() {
      batchTableHost.replaceChildren();
      if (queuedFiles.length <= 1) return;
      var cfg = namingControls.getConfig();
      var ext = desiredOutputExt();
      var rows = queuedFiles.map(function (fp, idx) {
        var name = fp.split(/[/\\]/).pop() || fp;
        var outName = window.FOSS.outputNaming.buildFilename(
          fp,
          ext,
          Object.assign({}, cfg, { index: idx, total: queuedFiles.length })
        );
        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", { text: String(idx + 1) }),
          window.FOSS.dom.el("td", { className: "font-mono text-xs", text: name, title: fp }),
          window.FOSS.dom.el("td", { className: "font-mono text-xs text-muted", text: outName }),
          window.FOSS.dom.el("td", {}, [
            window.FOSS.dom.el("button", {
              title: "Action",
              className: "btn btn-ghost btn-xs",
              type: "button",
              onClick: function () {
                queuedFiles.splice(idx, 1);
                syncBgUi();
              }
            }, [window.FOSS.icons.el("x", 14)])
          ])
        ]);
      });
      batchTableHost.appendChild(window.FOSS.dom.el("table", { className: "data-table" }, [
        window.FOSS.dom.el("thead", {}, [
          window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("th", { text: "#" }),
            window.FOSS.dom.el("th", { text: "Image" }),
            window.FOSS.dom.el("th", { text: "Output Name" }),
            window.FOSS.dom.el("th", { text: "" })
          ])
        ]),
        window.FOSS.dom.el("tbody", {}, rows)
      ]));
    }

    function syncBgUi() {
      var isBatch = queuedFiles.length > 1;
      batchOutRow.classList.toggle("hidden", !isBatch);
      singlePreviewStage.classList.toggle("hidden", isBatch);
      batchTableHost.classList.toggle("hidden", !isBatch);

      if (queuedFiles.length === 0) {
        currentFile = "";
        statusBar.textContent = "Ready";
        updateStageView();
      } else if (queuedFiles.length === 1) {
        currentFile = queuedFiles[0];
        currentCutoutDataUrl = "";
        statusBar.textContent = "Selected: " + currentFile.split(/[/\\]/).pop();
        window.FOSS.api("images_load_data", { file_path: currentFile }).then(function (res) {
          if (res && res.data_url) {
            currentOriginalDataUrl = res.data_url;
            previewOriginal.src = currentOriginalDataUrl;
            updateStageView();
          }
        });
      } else {
        currentFile = queuedFiles[0];
        statusBar.textContent = queuedFiles.length + " images queued for batch background removal";
        renderBatchQueueTable();
      }
      refreshNamingPreview();
    }

    function addBgPaths(paths) {
      if (!paths || !paths.length) return;
      paths.forEach(function (p) {
        if (queuedFiles.indexOf(p) === -1) queuedFiles.push(p);
      });
      syncBgUi();
    }

    function runBgRemoval() {
      if (!queuedFiles.length) return showError("Select an image first.");
      clearError();
      var selectedInfo = modelsCatalog.find(function (m) { return m.id === modelSelect.value; });
      var confirmDownload = (selectedInfo && !selectedInfo.downloaded)
        ? window.FOSS.dialogs.confirm(
            "Model '" + modelSelect.value + "' (" + selectedInfo.download_size + ") is not downloaded yet and will be downloaded into ~/.u2net. Continue?"
          )
        : Promise.resolve(true);

      confirmDownload.then(function (confirmed) {
        if (!confirmed) return;
        if (queuedFiles.length === 1) {
          promptCutoutPath().then(function (chosenPath) {
            if (!chosenPath) return;
            statusBar.textContent = "Removing background with " + modelSelect.value + "...";
            removeBtn.disabled = true;
            window.FOSS.api("images_remove_background", {
              file_path: currentFile,
              model: modelSelect.value,
              backdrop: backdropSelect.value,
              color: colorPicker.value,
              blur_radius: parseInt(blurSlider.value, 10) || 25,
              quality: window.FOSS.toolDefaults.get("images", "jpeg_quality", 85),
              output_path: chosenPath
            }).then(function (res) {
              removeBtn.disabled = false;
              if (res && res.data_url) {
                currentCutoutDataUrl = res.data_url;
                viewMode = "cutout";
                viewModeToggle.setValue("cutout");
                updateStageView();
                statusBar.textContent = "Background removed and saved to " + chosenPath;
                saveCutoutBtn.classList.remove("hidden");
                showResult(chosenPath, "Cutout Saved Successfully");
                refreshModelsList();
              }
            }).catch(function (err) {
              removeBtn.disabled = false;
              showError(err && err.message ? err.message : String(err));
            });
          });
          return;
        }

        // Batch (>1 files)
        var resolveDir = batchOutDirInput.value.trim()
          ? Promise.resolve(batchOutDirInput.value.trim())
          : window.FOSS.api("select_folder", { title: "Select Output Folder" }).then(function (dRes) {
              return (dRes && (dRes.output_dir || dRes.path || (dRes.paths && dRes.paths[0]))) || "";
            });

        resolveDir.then(function (outD) {
          if (!outD) return;
          batchOutDirInput.value = outD;
          statusBar.textContent = "Processing " + queuedFiles.length + " files...";
          removeBtn.disabled = true;
          window.FOSS.api("images_batch_process", {
            file_paths: queuedFiles.slice(),
            output_dir: outD,
            remove_background: true,
            bg_model: modelSelect.value,
            backdrop: backdropSelect.value,
            color: colorPicker.value,
            blur_radius: parseInt(blurSlider.value, 10) || 25,
            quality: window.FOSS.toolDefaults.get("images", "jpeg_quality", 85),
            target_format: desiredOutputExt(),
            naming: namingControls.getConfig()
          }).then(function (bRes) {
            removeBtn.disabled = false;
            var cnt = (bRes && bRes.count) || queuedFiles.length;
            showResult(outD, "Batch Background Removal Complete (" + cnt + " files)");
            statusBar.textContent = "Batch processing complete (" + cnt + " files).";
            refreshModelsList();
          }).catch(function (err) {
            removeBtn.disabled = false;
            showError(err && err.message ? err.message : String(err));
          });
        });
      });
    }

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "images-bg-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        addFilesBtn,
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Model:" }),
          modelSelect,
          modelBadge
        ]),
        toggleModelsBtn,
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Backdrop:" }),
          backdropSelect
        ]),
        colorGroup,
        blurGroup,
        removeBtn,
        saveCutoutBtn,
        clearBtn
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        namingControls.el
      ]),
      batchOutRow,
      modelManagerCard,
      statusBar
    ]);

    var outputStage = window.FOSS.dom.el("div", { className: "tool-output-stage" }, [
      singlePreviewStage,
      batchTableHost
    ]);

    var workbench = window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupPanel,
      errorBanner,
      modelProgressComp.el,
      resultHost,
      outputStage
    ]);

    panel.appendChild(workbench);
    window.FOSS.dropzone.attach(panel, addBgPaths);
  }

  function renderTransform(panel) {
    panel.replaceChildren();
    var currentFile = "";
    var previewDataUrl = "";

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "images-tf-status",
      text: "Ready"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "images-tf-error"
    }, [
      window.FOSS.icons.el("alert", 18),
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

    var stageWrapper = window.FOSS.dom.el("div", {
      className: "images-stage-wrapper checkerboard-bg",
      "data-testid": "images-tf-stage-wrapper"
    });
    var previewImg = window.FOSS.dom.el("img", {
      className: "images-preview-img hidden",
      "data-testid": "images-tf-preview",
      alt: "Transform Preview"
    });
    var emptyPlaceholder = window.FOSS.dom.el("div", {
      className: "text-muted text-sm",
      text: "Open an image above to start transforming."
    });
    stageWrapper.appendChild(emptyPlaceholder);
    stageWrapper.appendChild(previewImg);

    var currentWidth = 0;
    var currentHeight = 0;

    function updatePreview(url, w, h) {
      if (url) {
        previewDataUrl = url;
        previewImg.src = url;
        previewImg.classList.remove("hidden");
        emptyPlaceholder.classList.add("hidden");
      }
      if (w && h) {
        currentWidth = w;
        currentHeight = h;
        widthInput.value = String(w);
        heightInput.value = String(h);
        statusBar.textContent = "Dimensions: " + w + " x " + h + " px";
      }
    }

    var widthInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "1",
      max: "16384",
      className: "input input-sm input-compact",
      "data-testid": "images-resize-width",
      placeholder: "Width px",
      title: "Target Width in Pixels",
      "aria-label": "Width"
    });
    var heightInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "1",
      max: "16384",
      className: "input input-sm input-compact",
      "data-testid": "images-resize-height",
      placeholder: "Height px",
      title: "Target Height in Pixels",
      "aria-label": "Height"
    });
    var lockAspectCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: true,
      "data-testid": "images-resize-lock-aspect",
      "aria-label": "Lock Aspect Ratio",
      title: "Maintain image aspect ratio when editing width or height"
    });
    var resampleSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "images-resize-resample",
      "aria-label": "Resample Filter",
      title: "Resampling quality filter"
    }, [
      window.FOSS.dom.el("option", { value: "lanczos", text: "Lanczos (Sharp)" }),
      window.FOSS.dom.el("option", { value: "bicubic", text: "Bicubic (Smooth)" }),
      window.FOSS.dom.el("option", { value: "bilinear", text: "Bilinear (Fast)" }),
      window.FOSS.dom.el("option", { value: "nearest", text: "Nearest (Pixel Art)" })
    ]);

    widthInput.addEventListener("input", function () {
      if (!lockAspectCheck.checked || !currentWidth || !currentHeight) return;
      var w = parseInt(widthInput.value, 10);
      if (w > 0) {
        heightInput.value = String(Math.max(1, Math.round(w * (currentHeight / currentWidth))));
      }
    });

    heightInput.addEventListener("input", function () {
      if (!lockAspectCheck.checked || !currentWidth || !currentHeight) return;
      var h = parseInt(heightInput.value, 10);
      if (h > 0) {
        widthInput.value = String(Math.max(1, Math.round(h * (currentWidth / currentHeight))));
      }
    });

    function loadTransformFile(val) {
      currentFile = val;
      clearError();
      statusBar.textContent = "Selected: " + (val ? val.split(/[/\\]/).pop() : "");
      window.FOSS.api("images_load_data", { file_path: currentFile }).then(function (res) {
        if (res && res.data_url) {
          updatePreview(res.data_url, res.width, res.height);
        }
      });
    }

    var chooseTfBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "images-tf-picker-browse",
      title: "Open a local image file to transform",
      text: "Open Image...",
      onClick: function () {
        window.FOSS.api("select_files", { title: "Select Image", file_types: ALLOWED_EXTS }).then(function (res) {
          if (res && !res.cancelled && res.paths && res.paths.length) loadTransformFile(res.paths[0]);
        });
      }
    });

    var brightSlider = window.FOSS.dom.el("input", {
      type: "range", min: "20", max: "200", value: "100", className: "input-compact", "aria-label": "Brightness"
    });
    var contrastSlider = window.FOSS.dom.el("input", {
      type: "range", min: "20", max: "200", value: "100", className: "input-compact", "aria-label": "Contrast"
    });
    var satSlider = window.FOSS.dom.el("input", {
      type: "range", min: "0", max: "200", value: "100", className: "input-compact", "aria-label": "Saturation"
    });
    function applyAdjustments() {
      if (!currentFile) return;
      window.FOSS.api("images_adjust", {
        file_path: currentFile,
        brightness: parseInt(brightSlider.value, 10),
        contrast: parseInt(contrastSlider.value, 10),
        saturation: parseInt(satSlider.value, 10)
      }).then(function (res) {
        if (res && res.data_url) updatePreview(res.data_url);
      });
    }
    brightSlider.addEventListener("change", applyAdjustments);
    contrastSlider.addEventListener("change", applyAdjustments);
    satSlider.addEventListener("change", applyAdjustments);

    var defaultFilter = String(window.FOSS.toolDefaults.get("images", "filter_preset", "Auto Enhance"));
    var filterSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "images-filter-select",
      "aria-label": "Filter Preset"
    }, [
      window.FOSS.dom.el("option", { value: "Auto Enhance", text: "Auto Enhance" }),
      window.FOSS.dom.el("option", { value: "Vivid", text: "Vivid" }),
      window.FOSS.dom.el("option", { value: "Warm Tone", text: "Warm Tone" }),
      window.FOSS.dom.el("option", { value: "Cool Tone", text: "Cool Tone" }),
      window.FOSS.dom.el("option", { value: "Grayscale", text: "Grayscale" })
    ]);
    filterSelect.value = defaultFilter;

    var SAVE_TYPES = {
      png: { name: "PNG Image (*.png)", extensions: ["png"] },
      webp: { name: "WebP Image (*.webp)", extensions: ["webp"] },
      jpeg: { name: "JPEG Image (*.jpg)", extensions: ["jpg", "jpeg"] }
    };
    var qualityInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact",
      min: "1",
      max: "100",
      value: String(window.FOSS.toolDefaults.get("images", "jpeg_quality", 85)),
      "data-testid": "images-tf-quality",
      "aria-label": "JPEG and WebP quality"
    });

    var saveCopyBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "images-tf-save",
      text: "Save Copy As...",
      onClick: function () {
        if (!currentFile || !previewDataUrl) return showError("Open an image first.");
        var preferred = String(window.FOSS.toolDefaults.get("images", "export_format", "webp"));
        var order = [preferred].concat(Object.keys(SAVE_TYPES).filter(function (k) { return k !== preferred; }));
        var stem = (currentFile.split(/[/\\]/).pop() || "transformed").replace(/\.[^/.]*$/, "");
        window.FOSS.api("select_save_path", {
          title: "Save Transformed Image",
          default_name: stem + "_transformed." + preferred,
          file_types: order.map(function (k) { return SAVE_TYPES[k]; })
        }).then(function (res) {
          if (!res || res.cancelled) return;
          var outP = (res && res.path) || (res && res.paths && res.paths.length > 0 ? res.paths[0] : "");
          if (!outP) return;
          window.FOSS.api("images_save_preview", {
            data_url: previewDataUrl,
            output_path: outP,
            quality: parseInt(qualityInput.value, 10) || 85
          }).then(function () {
            statusBar.textContent = "Saved to " + outP;
          }).catch(function (err) {
            showError(err && err.message ? err.message : String(err));
          });
        });
      }
    });

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "images-tf-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        chooseTfBtn,
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-rotate-ccw", title: "Rotate image 90 degrees counter-clockwise", text: "Rotate 90 CCW",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_rotate", { file_path: currentFile, degrees: 270 }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url, r.width, r.height); });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-rotate-cw", title: "Rotate image 90 degrees clockwise", text: "Rotate 90 CW",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_rotate", { file_path: currentFile, degrees: 90 }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url, r.width, r.height); });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-flip-h", title: "Flip image horizontally", text: "Flip H",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_flip", { file_path: currentFile, direction: "horizontal" }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url, r.width, r.height); });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-flip-v", title: "Flip image vertically", text: "Flip V",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_flip", { file_path: currentFile, direction: "vertical" }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url, r.width, r.height); });
          }
        }),
        widthInput,
        window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "x" }),
        heightInput,
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
          lockAspectCheck,
          window.FOSS.dom.el("span", { text: "Lock" })
        ]),
        resampleSelect,
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm",
          type: "button",
          "data-testid": "images-resize-btn",
          title: "Resize image to the specified exact pixel dimensions",
          text: "Resize px",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            var w = parseInt(widthInput.value, 10);
            var h = parseInt(heightInput.value, 10);
            if (!w || w < 1 || !h || h < 1) return showError("Enter valid pixel dimensions (at least 1 x 1 px).");
            clearError();
            window.FOSS.api("images_resize", {
              file_path: currentFile,
              width: w,
              height: h,
              keep_aspect: false,
              resample: resampleSelect.value
            }).then(function (r) {
              if (r && r.data_url) updatePreview(r.data_url, r.width, r.height);
            });
          }
        }),
        window.FOSS.dom.el("button", {
          title: "Circle Crop",
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-circle-crop", text: "Circle Crop",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_circle_crop", { file_path: currentFile }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url); });
          }
        })
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Bright:" }), brightSlider]),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Contrast:" }), contrastSlider]),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Sat:" }), satSlider]),
        window.FOSS.dom.el("button", {
          title: "Auto Enhance",
          className: "btn btn-secondary btn-sm", type: "button", "data-testid": "images-auto-enhance", text: "Auto Enhance",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_auto_enhance", { file_path: currentFile }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url); });
          }
        }),
        filterSelect,
        window.FOSS.dom.el("button", {
          title: "Apply Filter",
          className: "btn btn-secondary btn-sm", type: "button", text: "Apply Filter",
          onClick: function () {
            if (!currentFile) return showError("Open an image first.");
            window.FOSS.api("images_apply_filter", { file_path: currentFile, filter_name: filterSelect.value }).then(function (r) { if (r && r.data_url) updatePreview(r.data_url); });
          }
        }),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Quality:" }), qualityInput]),
        saveCopyBtn
      ]),
      statusBar
    ]);

    var workbench = window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupPanel,
      errorBanner,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [stageWrapper])
    ]);
    panel.appendChild(workbench);
  }

  function renderCreative(panel) {
    panel.replaceChildren();
    var currentFile = "";

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "images-cr-status",
      text: "Ready"
    });

    var asciiPre = window.FOSS.dom.el("pre", {
      className: "code-block scroll-y grow",
      "data-testid": "images-ascii-preview",
      text: "Open an image above and click Generate ASCII Art."
    });

    var defaultCharset = String(window.FOSS.toolDefaults.get("images", "ascii_charset", "standard"));
    var charsetSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "images-ascii-charset",
      "aria-label": "ASCII Character Set"
    }, [
      window.FOSS.dom.el("option", { value: "standard", text: "Standard" }),
      window.FOSS.dom.el("option", { value: "detailed", text: "Detailed" }),
      window.FOSS.dom.el("option", { value: "blocks", text: "Blocks" }),
      window.FOSS.dom.el("option", { value: "minimal", text: "Minimal" })
    ]);
    charsetSelect.value = defaultCharset;

    var widthInput = window.FOSS.dom.el("input", {
      type: "number",
      className: "input input-sm input-compact",
      value: "80",
      "aria-label": "ASCII Columns Width"
    });

    function loadCreativeFile(val) {
      currentFile = val;
      statusBar.textContent = "Selected: " + (val ? val.split(/[/\\]/).pop() : "");
    }

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "images-cr-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        window.FOSS.dom.el("button", {
          className: "btn btn-primary btn-sm",
          type: "button",
          "data-testid": "images-cr-picker-browse",
          title: "Select an image to convert to ASCII art",
          text: "Open Image...",
          onClick: function () {
            window.FOSS.api("select_files", { title: "Select Image for ASCII Art", file_types: ALLOWED_EXTS }).then(function (r) {
              if (r && !r.cancelled && r.paths && r.paths.length) loadCreativeFile(r.paths[0]);
            });
          }
        }),
        window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Preset:" }),
        charsetSelect,
        window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Width:" }),
        widthInput,
        window.FOSS.dom.el("button", {
          title: "Generate ASCII Art",
          className: "btn btn-primary btn-sm",
          type: "button",
          "data-testid": "images-ascii-gen-btn",
          text: "Generate ASCII Art",
          onClick: function () {
            if (!currentFile) return;
            statusBar.textContent = "Rendering ASCII art...";
            window.FOSS.api("images_to_ascii", {
              file_path: currentFile,
              columns: parseInt(widthInput.value, 10) || 80,
              charset: charsetSelect.value
            }).then(function (res) {
              if (res && res.ascii) {
                asciiPre.textContent = res.ascii;
                statusBar.textContent = "ASCII art rendered.";
              }
            });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm",
          type: "button",
          "data-testid": "images-ascii-save-btn",
          text: "Save .txt...",
          onClick: function () {
            if (!asciiPre.textContent) return;
            window.FOSS.api("select_save_path", {
              title: "Save ASCII Art",
              default_name: "ascii_art.txt",
              file_types: [{ name: "Text File (*.txt)", extensions: ["txt"] }]
            }).then(function (res) {
              var outP = (res && (res.path || (res.paths && res.paths[0]))) || "";
              if (!outP) return;
              window.FOSS.api("write_text_file", { path: outP, content: asciiPre.textContent }).then(function () {
                statusBar.textContent = "Saved to " + outP;
              });
            });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm",
          type: "button",
          "data-testid": "images-gif-extract-btn",
          text: "Extract GIF Frames...",
          onClick: function () {
            window.FOSS.api("select_files", { title: "Select Animated GIF", file_types: ["gif"] }).then(function (fRes) {
              if (!fRes || !fRes.paths || !fRes.paths.length) return;
              var gifP = fRes.paths[0];
              window.FOSS.api("select_folder", { title: "Select Destination Directory for Frames" }).then(function (dRes) {
                var outD = (dRes && (dRes.output_dir || dRes.path || (dRes.paths && dRes.paths[0]))) || "";
                if (!outD) return;
                statusBar.textContent = "Extracting frames...";
                window.FOSS.api("images_gif_ops", { action: "extract", file_path: gifP, output_dir: outD }).then(function (res) {
                  statusBar.textContent = "Extracted " + (res && res.count ? res.count : "all") + " frames to " + outD;
                });
              });
            });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm",
          type: "button",
          "data-testid": "images-gif-create-btn",
          text: "Create GIF from Images...",
          onClick: function () {
            window.FOSS.api("select_files", { title: "Select Ordered Frame Images", file_types: ["png", "jpg", "jpeg"] }).then(function (fRes) {
              if (!fRes || !fRes.paths || !fRes.paths.length) return;
              var framePaths = fRes.paths;
              window.FOSS.api("select_save_path", {
                title: "Save Animated GIF",
                default_name: "animation.gif",
                file_types: [{ name: "GIF Animation (*.gif)", extensions: ["gif"] }]
              }).then(function (sRes) {
                var outP = (sRes && (sRes.path || (sRes.paths && sRes.paths[0]))) || "";
                if (!outP) return;
                statusBar.textContent = "Assembling GIF...";
                window.FOSS.api("images_gif_ops", { action: "create", frame_paths: framePaths, output_path: outP, fps: 10 }).then(function () {
                  statusBar.textContent = "Created animated GIF at " + outP;
                });
              });
            });
          }
        })
      ]),
      statusBar
    ]);

    panel.appendChild(window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupPanel,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [asciiPre])
    ]));
  }

  window.FOSS.router.register({
    id: "images",
    title: "Image Studio",
    navName: "Images",
    category: "Visuals",
    icon: "images",
    workbench: true,
    defaults: [
      {
        key: "rembg_model",
        label: "Default background removal model",
        type: "select",
        options: ["u2net", "u2netp", "silueta", "isnet-general-use", "u2net_human_seg", "birefnet-general-lite", "bria-rmbg"],
        default: "u2net"
      },
      { key: "backdrop", label: "Default cutout backdrop", type: "select", options: [
        { value: "transparent", label: "Transparent (PNG)" },
        { value: "solid", label: "Solid Color" },
        { value: "blur", label: "Blurred Original Backdrop" }
      ], default: "transparent" },
      { key: "filter_preset", label: "Default filter preset", type: "select", options: [
        { value: "Auto Enhance", label: "Auto Enhance" },
        { value: "Vivid", label: "Vivid" },
        { value: "Warm Tone", label: "Warm Tone" },
        { value: "Cool Tone", label: "Cool Tone" },
        { value: "Grayscale", label: "Grayscale" }
      ], default: "Auto Enhance" },
      { key: "ascii_charset", label: "Default ASCII charset", type: "select", options: ["standard", "detailed", "blocks", "minimal"], default: "standard" },
      { key: "export_format", label: "Default export format", type: "select", options: ["png", "webp", "jpeg"], default: "webp" },
      { key: "jpeg_quality", label: "Default JPEG quality", type: "number", min: 1, max: 100, step: 1, default: 85 }
    ],
    tabs: [
      { id: "background", label: "Background", render: renderBackground },
      { id: "transform", label: "Transform", render: renderTransform },
      { id: "creative", label: "Creative", render: renderCreative }
    ]
  });
})();
