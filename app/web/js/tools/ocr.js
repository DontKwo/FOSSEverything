// OCR Studio: unified 1-to-N document & batch OCR, top setup controls, naming schemes, and searchable PDF output.
window.FOSS = window.FOSS || {};

(function () {
  var LANGUAGES = {
    eng: "English",
    spa: "Spanish",
    fra: "French",
    deu: "German",
    ita: "Italian",
    por: "Portuguese",
    chi_sim: "Chinese (Simplified)",
    chi_tra: "Chinese (Traditional)",
    jpn: "Japanese",
    kor: "Korean",
    rus: "Russian",
    ara: "Arabic",
    hin: "Hindi",
    nld: "Dutch",
    pol: "Polish",
    tur: "Turkish",
    ukr: "Ukrainian",
    vie: "Vietnamese"
  };
  var INPUT_TYPES = ["pdf", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp"];
  var pendingPaths = [];

  function ocrDefault(key, fallback) {
    return window.FOSS.toolDefaults.get("ocr", key, fallback);
  }

  function languageOptions(catalog, selected) {
    return Object.keys(catalog).map(function (code) {
      return window.FOSS.dom.el("option", {
        value: code,
        text: catalog[code] + " (" + code + ")",
        selected: code === selected
      });
    });
  }

  function fillLanguages(select, catalog) {
    var keep = select.value;
    select.replaceChildren();
    languageOptions(catalog, keep).forEach(function (opt) {
      select.appendChild(opt);
    });
    select.value = keep;
  }

  function languageDefaultOptions() {
    return Object.keys(LANGUAGES).map(function (code) {
      return { value: code, label: LANGUAGES[code] + " (" + code + ")" };
    });
  }

  function copyToClipboard(text) {
    window.FOSS.dom.copyText(text).catch(function () {
      window.FOSS.toast.show({ message: "Clipboard copy unavailable in this context.", type: "warning" });
    });
  }

  function renderUnifiedOcr(panel, ctx) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "ocr-page");

    var queue = [];
    var currentFile = "";
    var currentPage = 0;
    var totalPages = 1;
    var fileInspection = null;
    var previewZoom = 1.0;

    var statusBar = window.FOSS.dom.el("span", {
      className: "text-xs text-muted",
      "data-testid": "ocr-status",
      text: "Ready"
    });

    var sourceLabel = window.FOSS.dom.el("span", {
      className: "font-mono text-xs text-muted",
      "data-testid": "ocr-file-display",
      text: "No file selected"
    });

    var errorBanner = window.FOSS.dom.el("div", {
      className: "banner danger hidden",
      "data-testid": "ocr-error"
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

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "ocr-result-host"
    });

    var batchResultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "ocr-batch-result"
    });

    function showResult(path, titleText) {
      resultHost.replaceChildren();
      resultHost.appendChild(window.FOSS.components.resultCard({
        testid: "ocr-result-card",
        title: titleText || "OCR Completed",
        outputPath: path
      }));
      resultHost.classList.remove("hidden");
    }

    var searchableBanner = window.FOSS.dom.el("div", {
      className: "banner info hidden",
      "data-testid": "ocr-searchable-banner"
    }, [
      window.FOSS.icons.el("info", 18),
      window.FOSS.dom.el("span", { className: "banner-msg", text: "" })
    ]);

    function updateSearchableBanner(insp) {
      if (!insp || !insp.searchable_pages || insp.searchable_pages.length === 0) {
        searchableBanner.classList.add("hidden");
        return;
      }
      var msg;
      if (insp.is_fully_searchable) {
        msg = "All " + insp.page_count + " pages are already searchable and will be preserved automatically.";
      } else {
        msg = insp.searchable_pages.length + " of " + insp.page_count + " pages already contain searchable text and will be preserved automatically.";
      }
      searchableBanner.querySelector(".banner-msg").textContent = msg;
      searchableBanner.classList.remove("hidden");
    }

    // Shared OCR setup controls
    var langSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "ocr-language",
      "aria-label": "OCR Language"
    }, languageOptions(LANGUAGES, ocrDefault("language", "eng")));
    langSelect.value = ocrDefault("language", "eng");

    window.FOSS.api("ocr_languages", {}).then(function (res) {
      if (res && res.catalog) fillLanguages(langSelect, res.catalog);
      if (res && res.installed && res.installed.length === 0) {
        showError("Tesseract OCR is not installed on this system. Please install Tesseract to enable text recognition.");
      }
    });

    var dpiSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "ocr-dpi",
      "aria-label": "OCR DPI Resolution"
    }, [
      window.FOSS.dom.el("option", { value: "150", text: "150 DPI" }),
      window.FOSS.dom.el("option", { value: "200", text: "200 DPI" }),
      window.FOSS.dom.el("option", { value: "300", text: "300 DPI" })
    ]);
    dpiSelect.value = String(ocrDefault("dpi", "200"));

    var pageRangeInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm input-compact",
      placeholder: "Pages (e.g. 1-4)",
      "data-testid": "ocr-page-range",
      "aria-label": "Page selection ranges"
    });

    var forceOverwriteCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: !!ocrDefault("force_reocr", false),
      "data-testid": "ocr-force-reocr-check",
      "aria-label": "Force re-OCR on pages with existing searchable text"
    });

    var defaultRecursive = ocrDefault("batch_recursive", true) !== false;
    var recursiveCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: defaultRecursive,
      "data-testid": "ocr-batch-recursive",
      "aria-label": "Include subfolders"
    });

    var formatSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "ocr-output-format",
      "aria-label": "Output text format"
    }, [
      window.FOSS.dom.el("option", { value: "txt", text: "Plain Text (.txt)" }),
      window.FOSS.dom.el("option", { value: "md", text: "Markdown (.md)" })
    ]);
    formatSelect.value = ocrDefault("output_format", "txt");

    var batchFormatSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "ocr-batch-format",
      "aria-label": "Batch Output Format",
      onChange: function () {
        refreshNamingPreview();
        renderBatchTable();
      }
    }, [
      window.FOSS.dom.el("option", { value: "pdf", text: "Searchable PDF (.pdf)", selected: true }),
      window.FOSS.dom.el("option", { value: "txt", text: "Plain Text (.txt)" }),
      window.FOSS.dom.el("option", { value: "md", text: "Markdown (.md)" })
    ]);

    var namingControls = window.FOSS.outputNaming.createControls({
      testidPrefix: "ocr",
      defaultScheme: "suffix",
      defaultSuffix: "_ocr",
      samplePath: "scan.png",
      sampleExt: "pdf",
      onChange: function () {
        renderBatchTable();
      }
    });

    function refreshNamingPreview() {
      var sample = queue.length ? queue[0] : "scan.png";
      var ext = queue.length > 1 ? batchFormatSelect.value : "pdf";
      namingControls.updatePreview(sample, ext, Math.max(1, queue.length));
    }

    var outFolderInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input input-sm grow",
      placeholder: "Same folder as each source file",
      title: "Batch destination folder",
      "data-truncate-ok": "true",
      "data-testid": "ocr-batch-out-folder",
      "aria-label": "Batch destination folder"
    });

    var browseFolderBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-batch-browse-folder",
      onClick: function () {
        window.FOSS.api("select_folder", { title: "Select Destination Folder" }).then(function (res) {
          var p = (res && (res.path || res.folder_path || res.output_dir)) || "";
          if (p) outFolderInput.value = p;
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Output Folder..." })]);

    var addFilesBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "ocr-file-picker-browse",
      onClick: function () {
        clearError();
        window.FOSS.api("select_files", {
          title: "Select Image or PDF File(s)",
          file_types: INPUT_TYPES
        }).then(function (res) {
          if (!res || res.cancelled || !res.paths || !res.paths.length) return;
          addPaths(res.paths);
        });
      }
    }, [window.FOSS.icons.el("file-plus", 14), window.FOSS.dom.el("span", { text: "Add Files..." })]);

    var addFolderBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-batch-add-folder-btn",
      onClick: function () {
        clearError();
        window.FOSS.api("select_folder", { title: "Select Folder for OCR" }).then(function (res) {
          var folderP = (res && (res.path || res.folder_path || res.output_dir)) || "";
          if (!folderP) return;
          window.FOSS.api("ocr_scan_inputs", {
            paths: [folderP],
            recursive: recursiveCheck.checked
          }).then(function (scanRes) {
            if (scanRes && scanRes.paths && scanRes.paths.length > 0) {
              addPaths(scanRes.paths);
            } else {
              window.FOSS.toast.show("No supported OCR documents found.", "info");
            }
          });
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Add Folder..." })]);

    var extractBtn = window.FOSS.dom.el("button", {
      title: "Extract Text",
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "ocr-extract-btn",
      disabled: true,
      onClick: function () {
        runTextExtraction();
      }
    }, [window.FOSS.icons.el("file-text", 14), window.FOSS.dom.el("span", { text: "Extract Text" })]);

    var makePdfBtn = window.FOSS.dom.el("button", {
      title: "Save Searchable PDF...",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-make-pdf-btn",
      disabled: true,
      onClick: function () {
        runMakeSearchablePdf();
      }
    }, [window.FOSS.icons.el("pdf", 14), window.FOSS.dom.el("span", { text: "Save Searchable PDF..." })]);

    var runBatchBtn = window.FOSS.dom.el("button", {
      title: "Run Batch OCR",
      className: "btn btn-primary btn-sm hidden",
      type: "button",
      "data-testid": "ocr-run-batch-btn",
      onClick: function () {
        executeBatch();
      }
    }, [window.FOSS.icons.el("play", 14), window.FOSS.dom.el("span", { text: "Run Batch OCR" })]);

    var clearBtn = window.FOSS.dom.el("button", {
      title: "Clear",
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "ocr-batch-clear-btn",
      text: "Clear",
      onClick: function () {
        queue = [];
        currentFile = "";
        fileInspection = null;
        previewImg.classList.add("hidden");
        previewPlaceholder.classList.remove("hidden");
        searchableBanner.classList.add("hidden");
        resultHost.classList.add("hidden");
        batchResultHost.classList.add("hidden");
        clearError();
        syncUiMode();
      }
    });

    var progressBar = window.FOSS.components.progress({ testid: "ocr-progress" });
    progressBar.el.classList.add("hidden");

    var batchSetupRow = window.FOSS.dom.el("div", {
      className: "tool-setup-bar hidden",
      "data-testid": "ocr-batch-setup-row"
    }, [
      window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Batch Format:" }),
        batchFormatSelect
      ]),
      browseFolderBtn,
      outFolderInput,
      namingControls.el
    ]);

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "ocr-setup-panel"
    }, [
      window.FOSS.dom.el("div", { className: "tool-setup-bar" }, [
        addFilesBtn,
        addFolderBtn,
        window.FOSS.dom.el("label", { className: "row gap-1 text-xs text-muted" }, [
          recursiveCheck,
          window.FOSS.dom.el("span", { text: "Subfolders" })
        ]),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "Language:" }),
          langSelect
        ]),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted nowrap", text: "DPI:" }),
          dpiSelect
        ]),
        pageRangeInput,
        window.FOSS.dom.el("label", { className: "row gap-1 text-xs text-muted" }, [
          forceOverwriteCheck,
          window.FOSS.dom.el("span", { text: "Force re-OCR" })
        ]),
        extractBtn,
        makePdfBtn,
        runBatchBtn,
        clearBtn
      ]),
      batchSetupRow,
      progressBar.el,
      window.FOSS.dom.el("div", { className: "row gap-3 items-center flex-wrap" }, [
        sourceLabel,
        statusBar
      ])
    ]);

    // Single Document Peer Output (Preview + Extracted Text)
    var previewImg = window.FOSS.dom.el("img", {
      "data-testid": "ocr-preview-img",
      alt: "Open a document to see preview",
      className: "ocr-preview-img hidden"
    });
    var previewPlaceholder = window.FOSS.dom.el("div", {
      className: "ocr-preview-placeholder text-muted text-sm text-center",
      text: "Add an image or PDF above to preview and extract text"
    });
    var previewCanvas = window.FOSS.dom.el("div", {
      className: "ocr-preview-canvas",
      "data-testid": "ocr-preview-canvas"
    }, [
      window.FOSS.dom.el("div", { className: "ocr-preview-scroll" }, [previewImg, previewPlaceholder])
    ]);
    var zoomLevelLabel = window.FOSS.dom.el("span", {
      className: "text-xs font-mono",
      "data-testid": "ocr-zoom-level",
      text: "100%"
    });

    function applyZoom(delta, reset) {
      if (reset) previewZoom = 1.0;
      else previewZoom = Math.min(3.0, Math.max(0.4, Math.round((previewZoom + delta) * 10) / 10));
      previewImg.style.setProperty("width", Math.round(previewZoom * 100) + "%");
      zoomLevelLabel.textContent = Math.round(previewZoom * 100) + "%";
    }

    var pageIndicator = window.FOSS.dom.el("span", {
      className: "text-xs font-semibold",
      "data-testid": "ocr-page-indicator",
      text: "Page 1 of 1"
    });
    var pageTypeBadge = window.FOSS.dom.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "ocr-page-type-badge",
      text: "Scanned"
    });

    function updatePageBadge() {
      if (!fileInspection) {
        pageTypeBadge.textContent = "Scanned";
        pageTypeBadge.className = "badge badge-neutral text-xs";
        return;
      }
      var pNum = currentPage + 1;
      if (fileInspection.searchable_pages && fileInspection.searchable_pages.indexOf(pNum) !== -1) {
        pageTypeBadge.textContent = "Searchable";
        pageTypeBadge.className = "badge badge-success text-xs";
      } else if (fileInspection.hybrid_pages && fileInspection.hybrid_pages.indexOf(pNum) !== -1) {
        pageTypeBadge.textContent = "Hybrid";
        pageTypeBadge.className = "badge badge-warning text-xs";
      } else {
        pageTypeBadge.textContent = "Scanned";
        pageTypeBadge.className = "badge badge-neutral text-xs";
      }
    }

    var prevBtn = window.FOSS.dom.el("button", {
      title: "Previous",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-prev-btn",
      disabled: true,
      onClick: function () {
        if (currentPage > 0) {
          currentPage--;
          loadPagePreview();
        }
      }
    }, [window.FOSS.icons.el("arrow-left", 14), window.FOSS.dom.el("span", { text: "Previous" })]);

    var nextBtn = window.FOSS.dom.el("button", {
      title: "Next",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-next-btn",
      disabled: true,
      onClick: function () {
        if (currentPage < totalPages - 1) {
          currentPage++;
          loadPagePreview();
        }
      }
    }, [window.FOSS.dom.el("span", { text: "Next" }), window.FOSS.icons.el("arrow-right", 14)]);

    function loadPagePreview() {
      if (!currentFile) return;
      pageIndicator.textContent = "Page " + (currentPage + 1) + " of " + totalPages;
      prevBtn.disabled = currentPage <= 0;
      nextBtn.disabled = currentPage >= totalPages - 1;
      updatePageBadge();

      if (currentFile.toLowerCase().endsWith(".pdf")) {
        window.FOSS.api("pdf_render_page", { file_path: currentFile, page_number: currentPage }).then(function (res) {
          if (res && res.data_url) {
            previewImg.src = res.data_url;
            previewImg.classList.remove("hidden");
            previewPlaceholder.classList.add("hidden");
          }
        }).catch(function (err) {
          showError("Preview failed: " + (err.message || err));
        });
      } else {
        window.FOSS.api("ocr_preview_image", { file_path: currentFile }).then(function (res) {
          if (res && res.data_url) {
            previewImg.src = res.data_url;
            previewImg.classList.remove("hidden");
            previewPlaceholder.classList.add("hidden");
          }
        }).catch(function (err) {
          showError("Preview failed: " + (err.message || err));
        });
      }
    }

    var previewCard = window.FOSS.dom.el("div", { className: "card card-compact stack-sm ocr-preview-card" }, [
      window.FOSS.dom.el("div", { className: "row-between items-center" }, [
        window.FOSS.dom.el("h3", { className: "card-title text-base", text: "Document Preview" }),
        window.FOSS.dom.el("div", { className: "row gap-2 items-center" }, [
          window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
            window.FOSS.dom.el("button", {
              className: "btn btn-ghost btn-xs btn-icon",
              type: "button",
              title: "Zoom Out",
              "aria-label": "Zoom Out",
              "data-testid": "ocr-zoom-out",
              onClick: function () { applyZoom(-0.2, false); }
            }, [window.FOSS.icons.el("minus", 12)]),
            window.FOSS.dom.el("button", {
              className: "btn btn-ghost btn-xs",
              type: "button",
              title: "Reset Zoom",
              "aria-label": "Reset Zoom",
              "data-testid": "ocr-zoom-reset",
              onClick: function () { applyZoom(0, true); }
            }, [zoomLevelLabel]),
            window.FOSS.dom.el("button", {
              className: "btn btn-ghost btn-xs btn-icon",
              type: "button",
              title: "Zoom In",
              "aria-label": "Zoom In",
              "data-testid": "ocr-zoom-in",
              onClick: function () { applyZoom(0.2, false); }
            }, [window.FOSS.icons.el("plus", 12)])
          ]),
          pageTypeBadge
        ])
      ]),
      previewCanvas,
      window.FOSS.dom.el("div", { className: "row-between" }, [
        prevBtn,
        pageIndicator,
        nextBtn
      ])
    ]);

    var statsBadge = window.FOSS.dom.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "ocr-char-word-count",
      text: "0 characters / 0 words"
    });

    var textArea = window.FOSS.dom.el("textarea", {
      className: "code-editor ocr-text-area",
      "data-testid": "ocr-text-result",
      placeholder: "Extracted text appears here. Existing searchable text is preserved unless Force re-OCR is checked.",
      "aria-label": "Extracted OCR text",
      onInput: function () {
        updateTextStats();
      }
    });

    function updateTextStats() {
      var txt = textArea.value;
      var chars = txt.length;
      var words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
      statsBadge.textContent = chars + " characters / " + words + " words";
    }

    var copyBtn = window.FOSS.dom.el("button", {
      title: "Copy",
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-copy-btn",
      onClick: function () {
        copyToClipboard(textArea.value);
        window.FOSS.toast.show("Copied extracted text to clipboard", "success");
      }
    }, [window.FOSS.icons.el("clipboard", 14), window.FOSS.dom.el("span", { text: "Copy" })]);

    var saveTextBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "ocr-save-text-btn",
      onClick: function () {
        if (!textArea.value.trim()) {
          showError("No extracted text to save");
          return;
        }
        var suggested = currentFile
          ? window.FOSS.outputNaming.buildFilename(currentFile, formatSelect.value, namingControls.getConfig())
          : ("extracted_text." + formatSelect.value);
        var fileTypes = [
          { name: "Plain Text (*.txt)", extensions: ["txt"] },
          { name: "Markdown (*.md)", extensions: ["md"] },
          { name: "PDF Document (*.pdf)", extensions: ["pdf"] }
        ];
        if (formatSelect.value === "md") fileTypes.unshift(fileTypes.splice(1, 1)[0]);
        window.FOSS.api("select_save_path", {
          title: "Save Extracted Text",
          default_name: suggested,
          file_types: fileTypes
        }).then(function (dlg) {
          var chosenPath = (dlg && (dlg.path || dlg.file_path || dlg.output_path)) || "";
          if (!chosenPath) return;
          if (chosenPath.toLowerCase().endsWith(".pdf")) {
            runMakeSearchablePdf(chosenPath);
            return;
          }
          window.FOSS.api("write_text_file", { path: chosenPath, content: textArea.value }).then(function () {
            window.FOSS.toast.show("Saved text to " + chosenPath, "success");
          }).catch(function (err) {
            showError("Save failed: " + (err.message || err));
          });
        });
      }
    }, [window.FOSS.icons.el("save", 14), window.FOSS.dom.el("span", { text: "Save Text..." })]);

    var textCard = window.FOSS.dom.el("div", {
      className: "card card-compact stack-sm ocr-text-card"
    }, [
      window.FOSS.dom.el("div", { className: "row-between" }, [
        window.FOSS.dom.el("h3", { className: "card-title text-base", text: "Extracted Text" }),
        statsBadge
      ]),
      textArea,
      window.FOSS.dom.el("div", { className: "row-between mt-2" }, [
        window.FOSS.dom.el("div", { className: "row gap-2 items-center" }, [
          window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Format:" }),
          formatSelect
        ]),
        window.FOSS.dom.el("div", { className: "row gap-2" }, [copyBtn, saveTextBtn])
      ])
    ]);

    var singleSplitOutput = window.FOSS.dom.el("div", {
      className: "split even grow",
      "data-testid": "ocr-single-output"
    }, [previewCard, textCard]);

    // Multi-file Queue Output
    var batchTableHost = window.FOSS.dom.el("div", {
      className: "card card-compact table-wrap hidden",
      "data-testid": "ocr-batch-list"
    });

    function renderBatchTable() {
      batchTableHost.replaceChildren();
      if (queue.length <= 1) return;
      var namingCfg = namingControls.getConfig();
      var ext = batchFormatSelect.value || "pdf";
      var rows = queue.map(function (filePath, idx) {
        var parts = filePath.replace(/\\/g, "/").split("/");
        var fileName = parts[parts.length - 1];
        var parentDir = parts.slice(0, -1).join("/");
        var outName = window.FOSS.outputNaming.buildFilename(
          filePath,
          ext,
          Object.assign({}, namingCfg, { index: idx, total: queue.length })
        );
        return window.FOSS.dom.el("tr", {}, [
          window.FOSS.dom.el("td", { text: String(idx + 1) }),
          window.FOSS.dom.el("td", { className: "font-mono text-xs", text: fileName, title: fileName, "data-truncate-ok": "true" }),
          window.FOSS.dom.el("td", { className: "text-muted text-xs", text: parentDir, title: parentDir, "data-truncate-ok": "true" }),
          window.FOSS.dom.el("td", { className: "font-mono text-xs text-muted", text: outName, title: outName, "data-truncate-ok": "true" }),
          window.FOSS.dom.el("td", {}, [
            window.FOSS.dom.el("button", {
              className: "btn btn-ghost btn-xs",
              type: "button",
              "data-testid": "ocr-batch-remove-" + idx,
              "aria-label": "Remove " + fileName + " from queue",
              title: "Remove from queue",
              onClick: function () {
                queue.splice(idx, 1);
                syncUiMode();
              }
            }, [window.FOSS.icons.el("x", 14)])
          ])
        ]);
      });

      var tbl = window.FOSS.dom.el("table", { className: "data-table ocr-batch-table" }, [
        window.FOSS.dom.el("thead", {}, [
          window.FOSS.dom.el("tr", {}, [
            window.FOSS.dom.el("th", { text: "#" }),
            window.FOSS.dom.el("th", { text: "Source File" }),
            window.FOSS.dom.el("th", { text: "Folder" }),
            window.FOSS.dom.el("th", { text: "Output Name" }),
            window.FOSS.dom.el("th", { text: "" })
          ])
        ]),
        window.FOSS.dom.el("tbody", {}, rows)
      ]);
      batchTableHost.appendChild(window.FOSS.dom.el("div", { className: "table-wrap" }, [tbl]));
    }

    function syncUiMode() {
      var isBatch = queue.length > 1;
      batchSetupRow.classList.toggle("hidden", !isBatch);
      runBatchBtn.classList.toggle("hidden", !isBatch);
      extractBtn.classList.toggle("hidden", isBatch);
      makePdfBtn.classList.toggle("hidden", isBatch);
      singleSplitOutput.classList.toggle("hidden", isBatch);
      batchTableHost.classList.toggle("hidden", !isBatch);

      if (queue.length === 0) {
        sourceLabel.textContent = "No file selected";
        extractBtn.disabled = true;
        makePdfBtn.disabled = true;
        statusBar.textContent = "Ready";
      } else if (queue.length === 1) {
        currentFile = queue[0];
        sourceLabel.textContent = currentFile.split(/[/\\]/).pop();
        sourceLabel.setAttribute("title", currentFile);
        extractBtn.disabled = false;
        makePdfBtn.disabled = false;
        statusBar.textContent = "Loaded: " + currentFile;
        loadSingleFile(currentFile);
      } else {
        sourceLabel.textContent = queue.length + " files queued";
        statusBar.textContent = queue.length + " files ready for batch OCR";
        renderBatchTable();
      }
      refreshNamingPreview();
    }

    function loadSingleFile(filePath) {
      currentPage = 0;
      if (filePath.toLowerCase().endsWith(".pdf")) {
        window.FOSS.api("ocr_inspect_file", { file_path: filePath }).then(function (res) {
          if (res && res.page_count) {
            fileInspection = res;
            totalPages = res.page_count;
            updateSearchableBanner(res);
            loadPagePreview();
          }
        });
      } else {
        fileInspection = null;
        totalPages = 1;
        searchableBanner.classList.add("hidden");
        loadPagePreview();
      }
    }

    function addPaths(paths) {
      if (!paths || !paths.length) return;
      clearError();
      paths.forEach(function (p) {
        if (queue.indexOf(p) === -1) queue.push(p);
      });
      syncUiMode();
    }

    function runTextExtraction() {
      if (!currentFile) return;
      clearError();
      progressBar.el.classList.remove("hidden");
      progressBar.setIndeterminate(true);
      statusBar.textContent = "Extracting text with OCR...";
      window.FOSS.api("ocr_recognize_file", {
        file_path: currentFile,
        language: langSelect.value,
        dpi: parseInt(dpiSelect.value, 10),
        force_reocr: forceOverwriteCheck.checked,
        page_range: pageRangeInput.value.trim()
      }).then(function (res) {
        progressBar.el.classList.add("hidden");
        if (res && res.text !== undefined) {
          textArea.value = res.text;
          updateTextStats();
          statusBar.textContent = "Extraction complete (" + res.text.length + " chars)";
        } else {
          showError((res && res.error) || "OCR extraction failed");
        }
      }).catch(function (err) {
        progressBar.el.classList.add("hidden");
        showError(String(err));
      });
    }

    function startSearchablePdf(chosenPath) {
      progressBar.el.classList.remove("hidden");
      progressBar.setIndeterminate(true);
      statusBar.textContent = "Generating searchable PDF...";
      window.FOSS.api("ocr_create_searchable_pdf", {
        input_path: currentFile,
        output_path: chosenPath,
        language: langSelect.value,
        dpi: parseInt(dpiSelect.value, 10),
        force_reocr: forceOverwriteCheck.checked,
        page_range: pageRangeInput.value.trim()
      }).then(function (res) {
        progressBar.el.classList.add("hidden");
        if (res && res.output_path) {
          showResult(res.output_path, "Searchable PDF Created");
          statusBar.textContent = "Searchable PDF generated: " + res.output_path;
        } else {
          showError((res && res.error) || "Failed to create searchable PDF");
        }
      }).catch(function (err) {
        progressBar.el.classList.add("hidden");
        showError(String(err));
      });
    }

    function runMakeSearchablePdf(presetPath) {
      if (!currentFile) return;
      clearError();
      if (presetPath) {
        startSearchablePdf(presetPath);
        return;
      }
      var suggested = window.FOSS.outputNaming.buildFilename(currentFile, "pdf", namingControls.getConfig());
      window.FOSS.api("select_save_path", {
        title: "Save Searchable PDF",
        default_name: suggested,
        file_types: [{ name: "PDF Document (*.pdf)", extensions: ["pdf"] }]
      }).then(function (dlg) {
        var chosenPath = (dlg && (dlg.path || dlg.file_path || dlg.output_path)) || "";
        if (chosenPath) startSearchablePdf(chosenPath);
      });
    }

    function executeBatch() {
      if (queue.length === 0) {
        showError("Queue is empty. Add files or folders first.");
        return;
      }
      clearError();
      runBatchBtn.disabled = true;
      runBatchBtn.textContent = "Processing...";
      window.FOSS.api("ocr_batch", {
        paths: queue.slice(),
        recursive: recursiveCheck.checked,
        language: langSelect.value,
        dpi: parseInt(dpiSelect.value, 10),
        format: batchFormatSelect.value,
        force_reocr: forceOverwriteCheck.checked,
        output_dir: outFolderInput.value.trim() || undefined,
        naming: namingControls.getConfig()
      }).then(function (res) {
        runBatchBtn.disabled = false;
        runBatchBtn.replaceChildren(window.FOSS.icons.el("play", 14), " ", window.FOSS.dom.el("span", { text: "Run Batch OCR" }));
        if (res && res.results) {
          batchResultHost.replaceChildren();
          batchResultHost.appendChild(window.FOSS.components.resultCard({
            testid: "ocr-batch-result-card",
            title: "Batch OCR Completed",
            message: "Processed " + (res.count || res.results.length) + " files successfully."
          }));
          batchResultHost.classList.remove("hidden");
          if (res.results.length && res.results[0].output_path) {
            showResult(res.results[0].output_path, "Batch OCR Complete");
          }
        }
      }).catch(function (err) {
        runBatchBtn.disabled = false;
        runBatchBtn.replaceChildren(window.FOSS.icons.el("play", 14), " ", window.FOSS.dom.el("span", { text: "Run Batch OCR" }));
        showError(String(err));
      });
    }

    var stage = window.FOSS.dom.el("div", { className: "tool-output-stage" }, [
      singleSplitOutput,
      batchTableHost
    ]);

    var workbench = window.FOSS.dom.el("div", { className: "workbench-panel tool-stack-workbench" }, [
      setupPanel,
      searchableBanner,
      errorBanner,
      resultHost,
      batchResultHost,
      stage
    ]);

    panel.appendChild(workbench);
    window.FOSS.dropzone.attach(panel, addPaths);
    syncUiMode();

    ctx.state = ctx.state || {};
    ctx.state.loadFile = function (p) { queue = [p]; syncUiMode(); };
    ctx.state.addBatchPaths = addPaths;

    if (pendingPaths.length) {
      var queued = pendingPaths;
      pendingPaths = [];
      addPaths(queued);
    }
  }

  window.FOSS.router.register({
    id: "ocr",
    title: "OCR Studio",
    navName: "OCR",
    category: "Documents",
    icon: "ocr",
    workbench: true,
    defaults: [
      { key: "language", label: "Language", type: "select", options: languageDefaultOptions(), default: "eng" },
      {
        key: "dpi",
        label: "Resolution",
        type: "select",
        options: [
          { value: "150", label: "150 DPI" },
          { value: "200", label: "200 DPI" },
          { value: "300", label: "300 DPI" }
        ],
        default: "200"
      },
      {
        key: "output_format",
        label: "Output format",
        type: "select",
        options: [
          { value: "txt", label: "Plain Text (.txt)" },
          { value: "md", label: "Markdown (.md)" }
        ],
        default: "txt"
      },
      { key: "force_reocr", label: "Force re-OCR existing text", type: "toggle", default: false },
      { key: "batch_recursive", label: "Include subfolders when scanning folders in batch", type: "toggle", default: true }
    ],
    description: "Extract text from scans and images; create searchable PDFs completely offline.",
    tabs: [
      { id: "document", label: "OCR Studio", aliases: ["batch"], render: renderUnifiedOcr }
    ],
    onFiles: function (paths) {
      if (!paths || !paths.length) return;
      pendingPaths = paths.slice();
      window.FOSS.router.open("ocr", "document");
    }
  });
})();
