// SVG Vectorizer Studio: convert raster images and PDFs into SVG, AI, EPS, PDF, and DXF vectors.
window.FOSS = window.FOSS || {};

(function () {
  var VECTOR_SAVE_TYPES = {
    SVG: { name: "SVG Vector (*.svg)", extensions: ["svg"] },
    AI: { name: "Adobe Illustrator (*.ai)", extensions: ["ai"] },
    EPS: { name: "Encapsulated PostScript (*.eps)", extensions: ["eps"] },
    PDF: { name: "Vector PDF (*.pdf)", extensions: ["pdf"] },
    DXF: { name: "AutoCAD DXF (*.dxf)", extensions: ["dxf"] }
  };

  var INPUT_EXTS = [
    "png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "ico",
    "avif", "heic", "heif", "psd", "dng", "cr2", "nef", "arw", "pdf"
  ];

  var queuedFiles = [];

  function stemOf(filePath) {
    var base = String(filePath || "").split(/[/\\]/).pop() || "vector";
    var dot = base.lastIndexOf(".");
    return dot > 0 ? base.substring(0, dot) : base;
  }

  function folderOf(filePath) {
    var str = String(filePath || "");
    var idx = Math.max(str.lastIndexOf("/"), str.lastIndexOf("\\"));
    return idx > 0 ? str.substring(0, idx) : "";
  }

  function themeColor(varName, fallback) {
    var computed = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    var hexPattern = new RegExp("^#[0-9a-fA-F]{6}$");
    if (hexPattern.test(computed)) return computed;
    return fallback;
  }

  function renderMain(panel) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "svg_converter-page");

    var currentFiles = queuedFiles.slice();
    var currentPreviewUrl = "";
    var currentSvg = "";
    var currentOutlineSvg = "";
    var currentWidth = 0;
    var currentHeight = 0;
    var suggestedPalettes = [];
    var customPalette = [
      themeColor("--page-paper-fg", ""),
      themeColor("--page-paper-bg", ""),
      themeColor("--danger", ""),
      themeColor("--accent", "")
    ].filter(Boolean);
    var showOutline = false;
    var viewMode = "split"; // "split" | "vector" | "original"
    var zoomMode = "fit"; // "fit" | "actual"
    var activeJob = null;

    var wipBanner = window.FOSS.dom.el("div", {
      className: "banner warning text-xs",
      "data-testid": "svg_converter-wip-banner"
    }, [
      window.FOSS.icons.el("alert", 16),
      window.FOSS.dom.el("span", {
        text: "Work in progress: The SVG vectorizer does not work very well yet and is still a feature in progress. Simple flat logos and high-contrast shapes work best."
      })
    ]);

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "svg_converter-status",
      text: "Add an image or PDF to vectorize offline."
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "svg_converter-error"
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

    // Top Action Controls
    var addBtn = window.FOSS.dom.el("button", {
      title: "Add Image(s)",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "svg_converter-add-btn",
      onClick: function () {
        clearError();
        window.FOSS.api("select_files", { file_types: INPUT_EXTS }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          loadInputPaths(res.paths);
        });
      }
    }, [window.FOSS.icons.el("upload", 14), window.FOSS.dom.el("span", { text: "Add Image(s)" })]);

    var clearBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "svg_converter-clear-btn",
      text: "Clear",
      onClick: function () {
        currentFiles = [];
        queuedFiles = [];
        currentPreviewUrl = "";
        currentSvg = "";
        currentOutlineSvg = "";
        refreshModeVisibility();
        renderStage();
        statusBar.textContent = "Cleared. Add an image or PDF to vectorize.";
      }
    });

    var viewSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-view-select",
      "aria-label": "Preview layout",
      onChange: function () {
        viewMode = viewSelect.value;
        renderPreviewPanes();
      }
    }, [
      window.FOSS.dom.el("option", { value: "split", text: "Side-by-Side" }),
      window.FOSS.dom.el("option", { value: "vector", text: "Vector Only" }),
      window.FOSS.dom.el("option", { value: "original", text: "Original Only" })
    ]);

    var fitBtn = window.FOSS.dom.el("button", {
      title: "Fit: On",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "svg_converter-fit-btn",
      text: "Fit: On",
      onClick: function () {
        zoomMode = zoomMode === "fit" ? "actual" : "fit";
        fitBtn.textContent = zoomMode === "fit" ? "Fit: On" : "100% Actual";
        renderPreviewPanes();
      }
    });

    var outlineBtn = window.FOSS.dom.el("button", {
      title: "Outline: Off",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "svg_converter-outline-btn",
      text: "Outline: Off",
      onClick: function () {
        showOutline = !showOutline;
        outlineBtn.textContent = showOutline ? "Outline: On" : "Outline: Off";
        outlineBtn.className = "btn btn-sm " + (showOutline ? "btn-secondary" : "btn-ghost");
        renderPreviewPanes();
      }
    });

    var formatSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-format-select",
      "aria-label": "Output vector format"
    }, [
      window.FOSS.dom.el("option", { value: "SVG", text: "SVG", selected: true }),
      window.FOSS.dom.el("option", { value: "AI", text: "AI (Illustrator)" }),
      window.FOSS.dom.el("option", { value: "EPS", text: "EPS" }),
      window.FOSS.dom.el("option", { value: "PDF", text: "PDF" }),
      window.FOSS.dom.el("option", { value: "DXF", text: "DXF (CAD)" })
    ]);

    var vectorizeBtn = window.FOSS.dom.el("button", {
      title: "Vectorize",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "svg_converter-vectorize-btn",
      text: "Vectorize",
      onClick: function () {
        runVectorize();
      }
    });

    var downloadBtn = window.FOSS.dom.el("button", {
      title: "Export Vector...",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "svg_converter-download-btn",
      text: "Export Vector...",
      disabled: true,
      onClick: function () {
        exportSingle();
      }
    });

    var copySvgBtn = window.FOSS.dom.el("button", {
      title: "Copy SVG",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "svg_converter-copy-btn",
      text: "Copy SVG",
      disabled: true,
      onClick: function () {
        if (!currentSvg) return;
        window.FOSS.api("copy_to_clipboard", { text: currentSvg }).then(function () {
          window.FOSS.toast.show("SVG markup copied", "success");
        });
      }
    });

    var autoCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: true,
      "data-testid": "svg_converter-auto-check",
      "aria-label": "Auto-calculate optimal vector settings",
      title: "Automatically detect image type, optimal colors, and edge sharpness"
    });

    var autoBadge = window.FOSS.dom.el("span", {
      className: "badge neutral text-xs",
      "data-testid": "svg_converter-auto-summary",
      text: "Auto"
    });

    var scheduleRevectorize = null;
    function onManualOptionChange() {
      autoCheck.checked = false;
      autoBadge.textContent = "Custom";
      if (scheduleRevectorize) scheduleRevectorize();
    }

    // SVGConverter.app Settings Controls
    var detailsSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-details-select",
      "aria-label": "Details",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "very_low", text: "Very Low" }),
      window.FOSS.dom.el("option", { value: "low", text: "Low" }),
      window.FOSS.dom.el("option", { value: "medium", text: "Medium" }),
      window.FOSS.dom.el("option", { value: "high", text: "High", selected: true })
    ]);

    var edgesSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-edges-select",
      "aria-label": "Edges",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "sharp", text: "Sharp", selected: true }),
      window.FOSS.dom.el("option", { value: "blurry", text: "Blurry" })
    ]);

    var smoothnessSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-smoothness-select",
      "aria-label": "Smoothness",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "medium", text: "Medium" }),
      window.FOSS.dom.el("option", { value: "high", text: "High", selected: true })
    ]);

    var curveSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-curve-select",
      "aria-label": "Curve Fitting",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "loose", text: "Loose" }),
      window.FOSS.dom.el("option", { value: "tight", text: "Tight", selected: true })
    ]);

    var layerTypeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-layer-select",
      "aria-label": "Layer Type",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "unstack", text: "Unstack", selected: true }),
      window.FOSS.dom.el("option", { value: "stack", text: "Stack" }),
      window.FOSS.dom.el("option", { value: "stroke", text: "Stroke" })
    ]);

    var colorModeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-colormode-select",
      "aria-label": "Color Mode",
      onChange: function () {
        updateColorUi();
        onManualOptionChange();
      }
    }, [
      window.FOSS.dom.el("option", { value: "color", text: "Full Color", selected: true }),
      window.FOSS.dom.el("option", { value: "grayscale", text: "Grayscale" }),
      window.FOSS.dom.el("option", { value: "bw", text: "Black & White" })
    ]);

    var paletteModeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-palette-select",
      "aria-label": "Palette Mode",
      onChange: function () {
        updateColorUi();
        onManualOptionChange();
      }
    }, [
      window.FOSS.dom.el("option", { value: "unlimited", text: "Unlimited", selected: true }),
      window.FOSS.dom.el("option", { value: "custom", text: "Custom" })
    ]);

    var colorCountSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-colorcount-select",
      "aria-label": "Number of Colors",
      onChange: onManualOptionChange
    }, [
      window.FOSS.dom.el("option", { value: "2", text: "2" }),
      window.FOSS.dom.el("option", { value: "4", text: "4" }),
      window.FOSS.dom.el("option", { value: "8", text: "8" }),
      window.FOSS.dom.el("option", { value: "16", text: "16", selected: true }),
      window.FOSS.dom.el("option", { value: "32", text: "32" }),
      window.FOSS.dom.el("option", { value: "64", text: "64" }),
      window.FOSS.dom.el("option", { value: "128", text: "128" }),
      window.FOSS.dom.el("option", { value: "256", text: "256" }),
      window.FOSS.dom.el("option", { value: "512", text: "Max (512)" })
    ]);

    var editPaletteBtn = window.FOSS.dom.el("button", {
      title: "Palette...",
      className: "btn btn-secondary btn-sm hidden",
      type: "button",
      "data-testid": "svg_converter-edit-palette-btn",
      text: "Palette...",
      onClick: function () {
        openPaletteModal();
      }
    });

    var bgTransparencyCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: true,
      "data-testid": "svg_converter-bg-transparent-check",
      "aria-label": "Transparent background",
      title: "Transparent background",
      id: "svg_converter-bg-trans"
    });
    var bgColorInput = window.FOSS.dom.el("input", {
      type: "color",
      value: themeColor("--page-paper-bg", ""),
      className: "qr-color-picker hidden",
      "data-testid": "svg_converter-bg-color-input",
      "aria-label": "Background color"
    });
    bgTransparencyCheck.addEventListener("change", function () {
      bgColorInput.classList.toggle("hidden", bgTransparencyCheck.checked);
    });

    var whiteLinesCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: false,
      "data-testid": "svg_converter-white-lines-check",
      "aria-label": "Trace white gap strokes between shapes",
      title: "White gap lines",
      id: "svg_converter-wl"
    });

    var invertCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: false,
      "data-testid": "svg_converter-invert-check",
      id: "svg_converter-inv"
    });
    var invertLabel = window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs hidden" }, [
      invertCheck,
      window.FOSS.dom.el("span", { text: "Invert" })
    ]);

    function updateColorUi() {
      var cm = colorModeSelect.value;
      var pm = paletteModeSelect.value;
      paletteModeSelect.classList.toggle("hidden", cm === "bw");
      colorCountSelect.classList.toggle("hidden", cm === "bw" || pm === "unlimited");
      editPaletteBtn.classList.toggle("hidden", cm !== "color" || pm !== "custom");
      invertLabel.classList.toggle("hidden", cm !== "bw");
    }
    updateColorUi();

    // Batch-only bar (shown strictly when > 1 file is queued)
    var batchOutDirInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Output folder...",
      "data-testid": "svg_converter-batch-outdir",
      "aria-label": "Batch output folder"
    });
    var batchBrowseBtn = window.FOSS.dom.el("button", {
      title: "Output Folder...",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "svg_converter-batch-browse",
      text: "Output Folder...",
      onClick: function () {
        window.FOSS.api("select_folder", {}).then(function (res) {
          if (res && !res.cancelled && (res.output_dir || res.path)) {
            batchOutDirInput.value = res.output_dir || res.path;
          }
        });
      }
    });
    var batchSchemeSelect = window.FOSS.dom.el("select", {
      className: "select select-sm svg-select-compact",
      "data-testid": "svg_converter-batch-scheme",
      "aria-label": "Naming scheme"
    }, [
      window.FOSS.dom.el("option", { value: "replace_ext", text: "Keep name + new ext", selected: true }),
      window.FOSS.dom.el("option", { value: "suffix", text: "Add suffix" }),
      window.FOSS.dom.el("option", { value: "prefix", text: "Add prefix" }),
      window.FOSS.dom.el("option", { value: "sequential", text: "Sequential (1, 2, 3...)" }),
      window.FOSS.dom.el("option", { value: "prefix_sequential", text: "Prefix + Sequential" })
    ]);
    var batchAffixInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm",
      placeholder: "Prefix or suffix...",
      "data-testid": "svg_converter-batch-affix",
      "aria-label": "Prefix or suffix"
    });

    var batchRow = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "svg_converter-batch-bar"
    }, [
      batchBrowseBtn,
      batchOutDirInput,
      batchSchemeSelect,
      batchAffixInput
    ]);

    var progressComp = window.FOSS.components.progress({
      testid: "svg_converter-progress",
      message: "",
      onCancel: function () {
        if (activeJob && activeJob.cancel) activeJob.cancel();
      }
    });
    progressComp.el.classList.add("hidden");

    function labeledCtrl(lbl, ctrl) {
      return window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: lbl + ":" }),
        ctrl
      ]);
    }

    var advancedDetails = window.FOSS.dom.el("details", {
      className: "more-options-disclosure",
      "data-testid": "svg_converter-advanced-disclosure"
    }, [
      window.FOSS.dom.el("summary", {
        className: "row gap-1 items-center",
        "data-testid": "svg_converter-advanced-toggle"
      }, [
        window.FOSS.icons.el("sliders", 13),
        window.FOSS.dom.el("span", { text: "Fine-tune Vector Settings" })
      ]),
      window.FOSS.dom.el("div", { className: "tool-setup-bar mt-1" }, [
        labeledCtrl("Details", detailsSelect),
        labeledCtrl("Edges", edgesSelect),
        labeledCtrl("Smoothness", smoothnessSelect),
        labeledCtrl("Curve", curveSelect),
        labeledCtrl("Layers", layerTypeSelect),
        labeledCtrl("Mode", colorModeSelect),
        paletteModeSelect,
        colorCountSelect,
        editPaletteBtn,
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
          bgTransparencyCheck,
          window.FOSS.dom.el("span", { text: "Transparent BG" })
        ]),
        bgColorInput,
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
          whiteLinesCheck,
          window.FOSS.dom.el("span", { text: "White Lines" })
        ]),
        invertLabel
      ])
    ]);

    autoCheck.addEventListener("change", function () {
      autoBadge.textContent = autoCheck.checked ? "Auto" : "Custom";
      if (currentFiles.length === 1) {
        runVectorize();
      }
    });

    var revectorTimer = null;
    scheduleRevectorize = function () {
      if (currentFiles.length !== 1) return;
      if (revectorTimer) clearTimeout(revectorTimer);
      revectorTimer = setTimeout(function () {
        revectorTimer = null;
        runVectorize();
      }, 200);
    };

    var setupCard = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "svg_converter-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        addBtn,
        clearBtn,
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs", title: "Automatically pick optimal colors, edges, and layering for each image" }, [
          autoCheck,
          window.FOSS.dom.el("span", { text: "Auto Settings" })
        ]),
        autoBadge,
        viewSelect,
        fitBtn,
        outlineBtn,
        labeledCtrl("Format", formatSelect),
        vectorizeBtn,
        downloadBtn,
        copySvgBtn
      ]),
      advancedDetails,
      batchRow,
      progressComp.el
    ]);

    var stageHost = window.FOSS.dom.el("div", {
      className: "tool-output-stage",
      "data-testid": "svg_converter-stage"
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "tool-stack-workbench" }, [
      wipBanner,
      statusBar,
      errorBanner,
      setupCard,
      stageHost
    ]));

    function currentOptions() {
      return {
        auto: autoCheck.checked,
        details: detailsSelect.value,
        edges: edgesSelect.value,
        smoothness: smoothnessSelect.value,
        curve_fitting: curveSelect.value,
        layer_type: layerTypeSelect.value,
        bg_transparency: bgTransparencyCheck.checked,
        bg_color: bgColorInput.value || themeColor("--page-paper-bg", ""),
        white_lines: whiteLinesCheck.checked,
        color_mode: colorModeSelect.value,
        palette_mode: paletteModeSelect.value,
        color_count: parseInt(colorCountSelect.value, 10) || 16,
        custom_palette: customPalette.slice(),
        invert: invertCheck.checked
      };
    }

    function openPaletteModal() {
      var body = window.FOSS.dom.el("div", { className: "stack-sm" });
      if (suggestedPalettes.length) {
        body.appendChild(window.FOSS.dom.el("div", { className: "text-xs font-semibold", text: "Suggested Palettes (Click to Apply)" }));
        suggestedPalettes.forEach(function (pal) {
          var swatches = pal.colors.slice(0, 12).map(function (hex) {
            var sp = window.FOSS.dom.el("span", { className: "svg-swatch-btn" });
            sp.style.setProperty("--swatch-bg", hex);
            return sp;
          });
          var applyPalBtn = window.FOSS.dom.el("button", {
            title: "Action",
            className: "btn btn-ghost btn-sm",
            type: "button",
            onClick: function () {
              customPalette = pal.colors.slice();
              colorCountSelect.value = String(Math.min(512, Math.max(2, customPalette.length)));
              renderModalBody();
            }
          }, [window.FOSS.dom.el("span", { text: pal.label })].concat(swatches));
          body.appendChild(applyPalBtn);
        });
      }

      var customListHost = window.FOSS.dom.el("div", { className: "svg-swatch-row" });
      var addColInput = window.FOSS.dom.el("input", { type: "color", value: themeColor("--success-text", ""), className: "qr-color-picker" });
      var addColBtn = window.FOSS.dom.el("button", {
        title: "Add Color",
        className: "btn btn-secondary btn-sm",
        type: "button",
        text: "Add Color",
        onClick: function () {
          customPalette.push(addColInput.value);
          renderModalBody();
        }
      });

      function renderModalBody() {
        customListHost.replaceChildren();
        customPalette.forEach(function (hex, idx) {
          var chip = window.FOSS.dom.el("button", {
            className: "svg-swatch-btn",
            type: "button",
            title: hex + " (click to remove)",
            onClick: function () {
              if (customPalette.length > 1) {
                customPalette.splice(idx, 1);
                renderModalBody();
              }
            }
          });
          chip.style.setProperty("--swatch-bg", hex);
          customListHost.appendChild(chip);
        });
      }

      renderModalBody();
      body.appendChild(window.FOSS.dom.el("div", { className: "text-xs font-semibold mt-2", text: "Custom Palette Swatches (Click swatch to remove)" }));
      body.appendChild(customListHost);
      body.appendChild(window.FOSS.dom.el("div", { className: "row gap-2 items-center mt-2" }, [addColInput, addColBtn]));

      window.FOSS.dialogs.custom({
        title: "Custom Color Palette",
        content: body,
        confirmText: "Use Palette"
      });
    }

    function refreshModeVisibility() {
      var isBatch = currentFiles.length > 1;
      batchRow.classList.toggle("hidden", !isBatch);
      viewSelect.classList.toggle("hidden", isBatch);
      fitBtn.classList.toggle("hidden", isBatch);
      outlineBtn.classList.toggle("hidden", isBatch);
      downloadBtn.textContent = isBatch ? "Vectorize Batch" : "Export Vector...";
      if (isBatch) {
        downloadBtn.disabled = false;
        copySvgBtn.disabled = true;
      } else {
        downloadBtn.disabled = !currentSvg;
        copySvgBtn.disabled = !currentSvg;
      }
      if (isBatch && !batchOutDirInput.value && currentFiles[0]) {
        var par = folderOf(currentFiles[0]);
        if (par) batchOutDirInput.value = par + "/vectors";
      }
    }

    function loadInputPaths(paths) {
      currentFiles = (paths || []).filter(Boolean);
      queuedFiles = currentFiles.slice();
      currentSvg = "";
      currentOutlineSvg = "";
      refreshModeVisibility();
      if (!currentFiles.length) {
        renderStage();
        return;
      }
      if (currentFiles.length === 1) {
        statusBar.textContent = "Analyzing " + currentFiles[0] + "...";
        window.FOSS.api("svg_converter_analyze", { file_path: currentFiles[0] }).then(function (res) {
          if (res.ok === false) {
            showError(res.error || "Failed to load image");
            return;
          }
          currentPreviewUrl = res.preview_data_url || "";
          currentWidth = res.width || 0;
          currentHeight = res.height || 0;
          suggestedPalettes = res.suggested_palettes || [];
          if (res.auto_options && autoCheck.checked) {
            var ao = res.auto_options;
            if (ao.details) detailsSelect.value = ao.details;
            if (ao.edges) edgesSelect.value = ao.edges;
            if (ao.smoothness) smoothnessSelect.value = ao.smoothness;
            if (ao.curve_fitting) curveSelect.value = ao.curve_fitting;
            if (ao.layer_type) layerTypeSelect.value = ao.layer_type;
            if (ao.color_mode) colorModeSelect.value = ao.color_mode;
            if (ao.palette_mode) paletteModeSelect.value = ao.palette_mode;
            if (typeof ao.bg_transparency === "boolean") bgTransparencyCheck.checked = ao.bg_transparency;
            if (typeof ao.white_lines === "boolean") whiteLinesCheck.checked = ao.white_lines;
            updateColorUi();
            autoBadge.textContent = "Auto: " + String(ao.color_mode || "color").toUpperCase() + " (" + String(ao.layer_type || "unstack") + ")";
          }
          statusBar.textContent = "Loaded " + currentFiles[0] + " (" + currentWidth + "x" + currentHeight + "). Vectorizing automatically...";
          renderStage();
          runVectorize();
        });
      } else {
        statusBar.textContent = currentFiles.length + " files queued for batch vectorization.";
        renderStage();
      }
    }

    function runVectorize() {
      if (!currentFiles.length) {
        showError("Add an image or PDF first.");
        return;
      }
      clearError();
      if (currentFiles.length > 1) {
        runBatch();
        return;
      }
      statusBar.textContent = "Vectorizing " + currentFiles[0] + "...";
      window.FOSS.api("svg_converter_vectorize", {
        file_path: currentFiles[0],
        options: currentOptions()
      }).then(function (res) {
        if (res.ok === false) {
          showError(res.error || "Vectorization failed");
          return;
        }
        currentSvg = res.svg || "";
        currentOutlineSvg = res.outline_svg || "";
        currentWidth = res.width || currentWidth;
        currentHeight = res.height || currentHeight;
        downloadBtn.disabled = !currentSvg;
        copySvgBtn.disabled = !currentSvg;
        statusBar.textContent = "[OK] Vectorized: " + (res.path_count || 0) + " paths, " + (res.color_count || 0) + " colors (" + Math.round((res.byte_size || 0) / 1024 * 10) / 10 + " KB SVG)";
        renderPreviewPanes();
      });
    }

    function exportSingle() {
      if (!currentFiles.length) return;
      if (currentFiles.length > 1) {
        runBatch();
        return;
      }
      var fmt = formatSelect.value || "SVG";
      var typeDef = VECTOR_SAVE_TYPES[fmt] || VECTOR_SAVE_TYPES.SVG;
      window.FOSS.api("select_save_path", {
        title: "Export Vector File",
        default_name: stemOf(currentFiles[0]),
        file_types: [typeDef]
      }).then(function (sRes) {
        if (!sRes || sRes.cancelled || !sRes.path) return;
        window.FOSS.api("svg_converter_export", {
          file_path: currentFiles[0],
          svg: currentSvg,
          output_path: sRes.path,
          format: fmt,
          width: currentWidth,
          height: currentHeight,
          options: currentOptions()
        }).then(function (eRes) {
          if (eRes.ok === false) {
            showError(eRes.error || "Export failed");
            return;
          }
          window.FOSS.toast.show("Exported " + fmt + ": " + eRes.output_path, "success");
          statusBar.textContent = "[OK] Exported: " + eRes.output_path;
        });
      });
    }

    function runBatch() {
      var outDir = batchOutDirInput.value.trim();
      if (!outDir) {
        showError("Choose an output folder for batch vectorization.");
        return;
      }
      var sch = batchSchemeSelect.value || "replace_ext";
      var affix = batchAffixInput.value || "";
      var naming = {
        scheme: sch,
        prefix: sch.indexOf("prefix") !== -1 ? affix : "",
        suffix: sch === "suffix" ? affix : ""
      };
      progressComp.el.classList.remove("hidden");
      progressComp.update(5, "Starting batch vectorization...");
      window.FOSS.job("svg_converter_batch", {
        paths: currentFiles,
        output_dir: outDir,
        format: formatSelect.value || "SVG",
        options: currentOptions(),
        naming: naming
      }, {
        onStart: function (h) { activeJob = h; },
        onProgress: function (pct, msg) { progressComp.update(pct, msg); }
      }).then(function (res) {
        activeJob = null;
        progressComp.el.classList.add("hidden");
        if (res.ok === false) {
          showError(res.error || "Batch vectorization failed");
          return;
        }
        statusBar.textContent = "[OK] Vectorized " + (res.processed || 0) + " of " + (res.total || 0) + " file(s)";
        renderBatchResults(res.results || []);
      });
    }

    var origHost = null;
    var vecHost = null;

    function renderStage() {
      stageHost.replaceChildren();
      if (!currentFiles.length) {
        stageHost.appendChild(window.FOSS.dom.el("div", {
          className: "card card-compact grow items-center justify-center flex"
        }, [
          window.FOSS.components.emptyState({
            icon: "svg_converter",
            title: "Drop an image or PDF to vectorize",
            message: "Supports PNG, JPG, WEBP, BMP, TIFF, AVIF, PSD, RAW, and PDF. Adjust palette, detail, and edges above or click Add Image(s)."
          })
        ]));
        return;
      }
      if (currentFiles.length > 1) {
        renderBatchQueue();
        return;
      }
      var grid = window.FOSS.dom.el("div", {
        className: "svg-preview-grid" + (viewMode === "split" ? "" : " single-col"),
        "data-testid": "svg_converter-preview-grid"
      });
      origHost = window.FOSS.dom.el("div", { className: "svg-preview-pane", "data-testid": "svg_converter-original-pane" });
      vecHost = window.FOSS.dom.el("div", { className: "svg-preview-pane", "data-testid": "svg_converter-vector-pane" });
      grid.appendChild(origHost);
      grid.appendChild(vecHost);
      stageHost.appendChild(grid);
      renderPreviewPanes();
    }

    function renderPreviewPanes() {
      if (!origHost || !vecHost) return;
      var grid = origHost.parentElement;
      if (grid) {
        grid.className = "svg-preview-grid" + (viewMode === "split" ? "" : " single-col");
      }
      origHost.classList.toggle("hidden", viewMode === "vector");
      vecHost.classList.toggle("hidden", viewMode === "original");

      var stageCls = "svg-canvas-stage checkerboard-bg" + (zoomMode === "actual" ? " zoom-actual" : "");

      origHost.replaceChildren();
      origHost.appendChild(window.FOSS.dom.el("div", { className: "svg-preview-head" }, [
        window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: "Original Raster" }),
        window.FOSS.dom.el("span", { className: "text-xs font-mono text-muted", text: currentWidth ? currentWidth + "x" + currentHeight : "" })
      ]));
      var oStage = window.FOSS.dom.el("div", { className: stageCls });
      if (currentPreviewUrl) {
        oStage.appendChild(window.FOSS.dom.el("img", { src: currentPreviewUrl, alt: "Original raster preview" }));
      }
      origHost.appendChild(oStage);

      vecHost.replaceChildren();
      vecHost.appendChild(window.FOSS.dom.el("div", { className: "svg-preview-head" }, [
        window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: showOutline ? "Vector Outline Preview" : "Vector SVG Preview" }),
        window.FOSS.dom.el("span", { className: "text-xs font-mono text-muted", text: formatSelect.value || "SVG" })
      ]));
      var vStage = window.FOSS.dom.el("div", { className: stageCls, "data-testid": "svg_converter-vector-preview" });
      var activeSvg = showOutline ? (currentOutlineSvg || currentSvg) : currentSvg;
      if (activeSvg) {
        var parsedDoc = new DOMParser().parseFromString(String(activeSvg), "image/svg+xml");
        if (parsedDoc && parsedDoc.documentElement && parsedDoc.documentElement.tagName.toLowerCase() === "svg") {
          vStage.replaceChildren(document.importNode(parsedDoc.documentElement, true));
        }
      } else {
        vStage.appendChild(window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Click Vectorize to trace vector paths." }));
      }
      vecHost.appendChild(vStage);
    }

    function renderBatchQueue() {
      stageHost.replaceChildren();
      var trs = currentFiles.map(function (fp, i) {
        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", { className: "text-xs font-mono", text: String(i + 1) }),
          window.FOSS.dom.el("td", { className: "text-xs font-mono", text: fp }),
          window.FOSS.dom.el("td", { className: "text-xs text-muted", text: "Queued" })
        ]);
      });
      stageHost.appendChild(window.FOSS.dom.el("div", { className: "card card-compact table-wrap tool-output-scroll", "data-testid": "svg_converter-batch-table" }, [
        window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "#" }),
              window.FOSS.dom.el("th", { text: "Source File" }),
              window.FOSS.dom.el("th", { text: "Status" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ])
      ]));
    }

    function renderBatchResults(results) {
      stageHost.replaceChildren();
      var trs = results.map(function (r) {
        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", { className: "text-xs font-mono", text: r.input_path }),
          window.FOSS.dom.el("td", { className: "text-xs font-mono", text: r.output_path || "-" }),
          window.FOSS.dom.el("td", { className: "text-xs", text: r.status === "done" ? ("Done (" + r.paths + " paths)") : (r.error || "Error") })
        ]);
      });
      stageHost.appendChild(window.FOSS.dom.el("div", { className: "card card-compact table-wrap tool-output-scroll", "data-testid": "svg_converter-batch-table" }, [
        window.FOSS.dom.el("table", { className: "table" }, [
          window.FOSS.dom.el("thead", {}, [
            window.FOSS.dom.el("tr", {}, [
              window.FOSS.dom.el("th", { text: "Input" }),
              window.FOSS.dom.el("th", { text: "Output" }),
              window.FOSS.dom.el("th", { text: "Result" })
            ])
          ]),
          window.FOSS.dom.el("tbody", {}, trs)
        ])
      ]));
    }

    refreshModeVisibility();
    if (currentFiles.length) {
      loadInputPaths(currentFiles);
    } else {
      renderStage();
    }
  }

  window.FOSS.router.register({
    id: "svg_converter",
    title: "SVG Vectorizer",
    navName: "SVG Vectorizer",
    category: "Visuals",
    icon: "svg_converter",
    workbench: true,
    onFiles: function (paths) {
      if (!paths || !paths.length) return;
      queuedFiles = paths.slice();
      window.FOSS.router.open("svg_converter", "main");
    },
    tabs: [
      { id: "main", label: "Vectorize", render: renderMain }
    ]
  });
})();
