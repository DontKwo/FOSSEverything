// Settings view with appearance, sidebar customizer, file associations, and privacy.
window.FOSS = window.FOSS || {};

(function () {
  var activeSection = "appearance";
  var activeRebindAction = null;
  var rebindKeyHandler = null;

  function clearContainer(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function render(container, targetSection) {
    if (targetSection) {
      activeSection = targetSection === "updates" ? "about" : targetSection;
    }
    container.replaceChildren();

    var page = window.FOSS.dom.el("div", { className: "page settings-page", "data-testid": "settings-view" });

    var header = window.FOSS.dom.el("div", { className: "page-head" }, [
      window.FOSS.dom.el("h1", { className: "title", text: "Settings" }),
      window.FOSS.dom.el("p", { className: "desc", text: "Configure themes, sidebar navigation, keybindings, shell integration, and privacy." })
    ]);
    page.appendChild(header);

    // Horizontal top tabs navigation above full-width settings body
    var sections = [
      { id: "appearance", label: "Appearance & Theme" },
      { id: "sidebar", label: "Sidebar & Apps" },
      { id: "defaults", label: "Per-App Defaults" },
      { id: "home", label: "Home & Workspaces" },
      { id: "models", label: "Optional Models & Tools" },
      { id: "keybindings", label: "Keybindings" },
      { id: "shell", label: "File Associations & Shell" },
      { id: "privacy", label: "Privacy & Data" },
      { id: "about", label: "Updates & About" }
    ];

    var contentPanel = window.FOSS.dom.el("div", { className: "card settings-content tool-output-stage", "data-testid": "settings-content-panel" });

    var navEl = window.FOSS.dom.el("div", { className: "tabs settings-nav", "data-testid": "settings-nav-tabs" });
    sections.forEach(function (sec) {
      var isAct = activeSection === sec.id;
      var btn = window.FOSS.dom.el("button", {
        title: sec.label,
        className: "tab" + (isAct ? " active" : ""),
        type: "button",
        text: sec.label,
        "data-testid": "settings-nav-" + sec.id,
        onClick: function () {
          activeSection = sec.id;
          navEl.querySelectorAll("button").forEach(function (b) {
            var bAct = b.getAttribute("data-testid") === "settings-nav-" + sec.id;
            b.className = "tab" + (bAct ? " active" : "");
          });
          renderSectionContent(contentPanel, sec.id, navEl);
        }
      });
      navEl.appendChild(btn);
    });

    renderSectionContent(contentPanel, activeSection);

    var workbench = window.FOSS.dom.el("div", {
      className: "workbench-panel tool-stack-workbench",
      "data-testid": "settings-split"
    }, [
      navEl,
      contentPanel
    ]);

    page.appendChild(workbench);
    container.appendChild(page);
  }

  function renderSectionContent(panel, secId) {
    panel.replaceChildren();

    if (secId === "appearance") {
      renderAppearance(panel);
    } else if (secId === "sidebar") {
      renderSidebarCustomizer(panel);
    } else if (secId === "defaults") {
      renderToolDefaults(panel);
    } else if (secId === "home") {
      renderHomeSettings(panel);
    } else if (secId === "models") {
      renderModelsAndTools(panel);
    } else if (secId === "keybindings") {
      renderKeybindings(panel);
    } else if (secId === "shell") {
      renderShell(panel);
    } else if (secId === "privacy") {
      renderPrivacy(panel);
    } else if (secId === "updates" || secId === "about") {
      renderAbout(panel);
    }
  }

  function renderScaleCustomizer(panel) {
    var currentScale = window.FOSS.store.get("ui_scale", 1.0);
    var scaleDebounceTimer = null;
    var visualDebounceTimer = null;

    var scaleOutput = window.FOSS.dom.el("output", {
      id: "settings-scale-value",
      text: Math.round(currentScale * 100) + "%"
    });

    var scaleInput = window.FOSS.dom.el("input", {
      type: "range",
      id: "settings-scale-slider",
      min: "0.50",
      max: "2.50",
      step: "0.05",
      value: String(currentScale),
      "data-testid": "settings-ui-scale-slider",
      "aria-label": "UI font and scale factor",
      onInput: function (e) {
        var scaleValue = parseFloat(e.target.value);
        scaleOutput.textContent = Math.round(scaleValue * 100) + "%";
        if (visualDebounceTimer) cancelAnimationFrame(visualDebounceTimer);
        visualDebounceTimer = requestAnimationFrame(function () {
          window.FOSS.theme.applyScale(scaleValue);
        });
        if (scaleDebounceTimer) clearTimeout(scaleDebounceTimer);
        scaleDebounceTimer = setTimeout(function () {
          window.FOSS.theme.setScale(scaleValue);
        }, 150);
      },
      onChange: function (e) {
        if (scaleDebounceTimer) clearTimeout(scaleDebounceTimer);
        var scaleValue = parseFloat(e.target.value);
        window.FOSS.theme.setScale(scaleValue);
      }
    });

    var stepDownBtn = window.FOSS.dom.el("button", {
      title: "Decrease UI scale",
      className: "btn btn-secondary btn-sm",
      "data-testid": "settings-scale-step-down",
      "aria-label": "Decrease UI scale",
      onClick: function () {
        if (scaleDebounceTimer) clearTimeout(scaleDebounceTimer);
        var cur = parseFloat(scaleInput.value);
        var next = Math.round(Math.max(0.50, cur - 0.05) * 100) / 100;
        scaleInput.value = String(next);
        scaleOutput.textContent = Math.round(next * 100) + "%";
        window.FOSS.theme.setScale(next);
      }
    }, [window.FOSS.icons.el("minus", 14)]);

    var stepUpBtn = window.FOSS.dom.el("button", {
      title: "Increase UI scale",
      className: "btn btn-secondary btn-sm",
      "data-testid": "settings-scale-step-up",
      "aria-label": "Increase UI scale",
      onClick: function () {
        if (scaleDebounceTimer) clearTimeout(scaleDebounceTimer);
        var cur = parseFloat(scaleInput.value);
        var next = Math.round(Math.min(2.50, cur + 0.05) * 100) / 100;
        scaleInput.value = String(next);
        scaleOutput.textContent = Math.round(next * 100) + "%";
        window.FOSS.theme.setScale(next);
      }
    }, [window.FOSS.icons.el("plus", 14)]);

    var presets = [50, 75, 100, 125, 150, 200, 250];
    var presetBtns = presets.map(function (pct) {
      return window.FOSS.dom.el("button", {
        title: "Set interface zoom to " + pct + "%",
        className: "btn btn-secondary btn-sm",
        text: pct + "%",
        "data-testid": "settings-scale-preset-" + pct,
        onClick: function () {
          if (scaleDebounceTimer) clearTimeout(scaleDebounceTimer);
          var scaleValue = pct / 100;
          scaleInput.value = String(scaleValue);
          scaleOutput.textContent = pct + "%";
          window.FOSS.theme.setScale(scaleValue);
        }
      });
    });
    var presetRow = window.FOSS.dom.el("div", { className: "row gap-2 mt-2" }, presetBtns);

    var sliderRow = window.FOSS.dom.el("div", { className: "slider-field row gap-2 items-center" }, [
      stepDownBtn,
      scaleInput,
      stepUpBtn,
      scaleOutput
    ]);

    var scaleField = window.FOSS.dom.el("div", { className: "field" }, [
      window.FOSS.dom.el("label", { text: "Text & UI Scaling (50% - 250%)" }),
      sliderRow,
      presetRow,
      window.FOSS.dom.el("span", {
        className: "hint",
        text: "Tip: Hold Ctrl + Scroll Wheel anywhere to zoom in or out (Ctrl+0 to reset)."
      })
    ]);
    panel.appendChild(scaleField);
  }

  function renderAppearance(panel) {
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Appearance & Themes" }));

    // Theme selector
    var currentTheme = window.FOSS.store.get("theme", "dark");
    var themeSelect = window.FOSS.dom.el("select", {
      "data-testid": "settings-theme-select",
      "aria-label": "Select theme",
      onChange: function (e) {
        window.FOSS.theme.setTheme(e.target.value);
      }
    }, [
      window.FOSS.dom.el("option", { value: "dark", text: "Dark (Default)", selected: currentTheme === "dark" }),
      window.FOSS.dom.el("option", { value: "light", text: "Light", selected: currentTheme === "light" }),
      window.FOSS.dom.el("option", { value: "solarized", text: "Solarized", selected: currentTheme === "solarized" }),
      window.FOSS.dom.el("option", { value: "monokai", text: "Monokai", selected: currentTheme === "monokai" }),
      window.FOSS.dom.el("option", { value: "cyberpunk", text: "Cyberpunk", selected: currentTheme === "cyberpunk" }),
      window.FOSS.dom.el("option", { value: "burnt_orange", text: "Burnt Orange", selected: currentTheme === "burnt_orange" }),
      window.FOSS.dom.el("option", { value: "burnt_orange_dark", text: "Burnt Orange Dark", selected: currentTheme === "burnt_orange_dark" })
    ]);
    var themeField = window.FOSS.dom.el("div", { className: "field" }, [
      window.FOSS.dom.el("label", { text: "Color Theme" }),
      themeSelect,
      window.FOSS.dom.el("span", { className: "hint", text: "Choose from 7 WCAG AA contrast-verified color themes." })
    ]);
    panel.appendChild(themeField);

    renderScaleCustomizer(panel);
  }

  function renderSidebarCustomizer(panel) {
    panel.replaceChildren();
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Sidebar and Navigation Customizer" }));
    panel.appendChild(window.FOSS.dom.el("p", {
      className: "desc",
      text: "Drag sections or app cards to reorder. Place apps in multiple sections or hide tools."
    }));

    var editor = window.FOSS.dom.el("div", { className: "stack", "data-testid": "settings-sidebar-editor" });
    var layout = window.FOSS.router.resolveSidebarLayout();
    var registeredTools = window.FOSS.router.getRegisteredTools();

    function persistAndRefresh() {
      window.FOSS.store.set("sidebar_layout", layout);
      var favSec = layout.sections.find(function (s) { return s.id === "sec_favorites"; });
      if (favSec) {
        var favIds = (favSec.items || []).map(function (it) { return it.id; });
        window.FOSS.store.set("favorites", favIds);
        window.dispatchEvent(new CustomEvent("foss:favorites-changed", { detail: { favorites: favIds } }));
      }
      window.FOSS.router.renderSidebar();
      renderSidebarCustomizer(panel);
    }

    function handleAutoScroll(e, container) {
      var rect = container.getBoundingClientRect();
      var edgeZone = 50;
      var scrollSpeed = 16;
      if (e.clientY < rect.top + edgeZone) {
        container.scrollTop -= scrollSpeed;
        if (window.scrollY > 0) window.scrollBy(0, -scrollSpeed);
      } else if (e.clientY > rect.bottom - edgeZone) {
        container.scrollTop += scrollSpeed;
        window.scrollBy(0, scrollSpeed);
      }
    }

    editor.addEventListener("dragover", function (e) {
      handleAutoScroll(e, panel.closest(".settings-page") || panel);
    });

    // Top action bar
    var newSecInput = window.FOSS.dom.el("input", {
      type: "text",
      className: "input",
      placeholder: "New section name (e.g. Favorites)",
      "data-testid": "settings-new-section-input",
      "aria-label": "New section name"
    });

    var addSecBtn = window.FOSS.dom.el("button", {
      title: "Add Section",
      className: "btn btn-primary btn-sm",
      text: "Add Section",
      "data-testid": "settings-add-section-btn",
      onClick: function () {
        var name = (newSecInput.value || "").trim();
        if (!name) return;
        var newId = "sec_" + Date.now();
        layout.sections.push({ id: newId, name: name, collapsed: false, items: [] });
        newSecInput.value = "";
        persistAndRefresh();
      }
    });

    var resetBtn = window.FOSS.dom.el("button", {
      title: "Reset Sidebar Layout",
      className: "btn btn-secondary btn-sm",
      text: "Reset Sidebar Layout",
      "data-testid": "settings-reset-sidebar-btn",
      onClick: function () {
        window.FOSS.store.set("sidebar_layout", null);
        layout = window.FOSS.router.resolveSidebarLayout();
        persistAndRefresh();
      }
    });

    var actionBar = window.FOSS.dom.el("div", { className: "row gap-2" }, [
      newSecInput,
      addSecBtn,
      resetBtn
    ]);
    editor.appendChild(actionBar);

    // Section cards loop
    layout.sections.forEach(function (sec, secIdx) {
      var secCard = window.FOSS.dom.el("div", {
        className: "card card-compact stack-sm",
        "data-testid": "settings-section-" + sec.id,
        draggable: "true"
      });

      secCard.ondragstart = function (e) {
        e.dataTransfer.setData("text/plain", JSON.stringify({ type: "section", secId: sec.id }));
      };
      secCard.ondragover = function (e) {
        e.preventDefault();
        secCard.classList.add("drop-target-above");
      };
      secCard.ondragleave = function () {
        secCard.classList.remove("drop-target-above");
      };
      secCard.ondrop = function (e) {
        e.preventDefault();
        secCard.classList.remove("drop-target-above");
        try {
          var data = JSON.parse(e.dataTransfer.getData("text/plain"));
          if (data.type === "section" && data.secId !== sec.id) {
            var srcIdx = layout.sections.findIndex(function (s) { return s.id === data.secId; });
            if (srcIdx >= 0) {
              var moved = layout.sections.splice(srcIdx, 1)[0];
              layout.sections.splice(secIdx, 0, moved);
              persistAndRefresh();
            }
          } else if (data.type === "app" && data.fromSec !== sec.id) {
            var fromS = layout.sections.find(function (s) { return s.id === data.fromSec; });
            if (fromS) {
              var itIdx = fromS.items.findIndex(function (it) { return it.id === data.appId; });
              if (itIdx >= 0) {
                var movedItem = fromS.items.splice(itIdx, 1)[0];
                sec.items.push(movedItem);
                persistAndRefresh();
              }
            }
          }
        } catch (dropErr) { return; }
      };

      var nameInput = window.FOSS.dom.el("input", {
        type: "text",
        className: "input",
        value: sec.name,
        "data-testid": "settings-section-name-" + sec.id,
        "aria-label": "Section name for " + sec.name,
        onChange: function (e) {
          sec.name = e.target.value.trim() || sec.name;
          window.FOSS.store.set("sidebar_layout", layout);
          window.FOSS.router.renderSidebar();
        }
      });

      var deleteBtn = window.FOSS.dom.el("button", {
        title: "Delete",
        className: "btn btn-ghost btn-sm",
        text: "Delete",
        "data-testid": "settings-delete-section-" + sec.id,
        disabled: layout.sections.length <= 1,
        onClick: function () {
          if (layout.sections.length <= 1) return;
          layout.sections = layout.sections.filter(function (s) { return s.id !== sec.id; });
          persistAndRefresh();
        }
      });

      var secHeader = window.FOSS.dom.el("div", { className: "row-between" }, [
        window.FOSS.dom.el("div", { className: "row gap-2" }, [
          window.FOSS.icons.el("grip", 16),
          nameInput
        ]),
        deleteBtn
      ]);
      secCard.appendChild(secHeader);

      // App rows inside section
      var itemsContainer = window.FOSS.dom.el("div", { className: "stack-sm" });
      sec.items.forEach(function (item, itemIdx) {
        var tool = registeredTools.find(function (t) { return t.id === item.id; });
        var appRow = window.FOSS.dom.el("div", {
          className: "row-between p-2 rounded surface-hover",
          "data-testid": "settings-app-row-" + item.id,
          draggable: "true"
        });

        appRow.ondragstart = function (e) {
          e.stopPropagation();
          e.dataTransfer.setData("text/plain", JSON.stringify({ type: "app", appId: item.id, fromSec: sec.id }));
        };
        appRow.ondragover = function (e) {
          e.preventDefault();
          e.stopPropagation();
          appRow.classList.add("drop-target-above");
        };
        appRow.ondragleave = function () {
          appRow.classList.remove("drop-target-above");
        };
        appRow.ondrop = function (e) {
          e.preventDefault();
          e.stopPropagation();
          appRow.classList.remove("drop-target-above");
          try {
            var data = JSON.parse(e.dataTransfer.getData("text/plain"));
            if (data.type === "app") {
              var fromS = layout.sections.find(function (s) { return s.id === data.fromSec; });
              if (fromS) {
                var itIdx = fromS.items.findIndex(function (it) { return it.id === data.appId; });
                if (itIdx >= 0) {
                  var movedItem = fromS.items.splice(itIdx, 1)[0];
                  sec.items.splice(itemIdx, 0, movedItem);
                  persistAndRefresh();
                }
              }
            }
          } catch (dropErr) { return; }
        };

        var removeAppBtn = window.FOSS.dom.el("button", {
          className: "btn btn-ghost btn-sm",
          "aria-label": "Remove tool from section",
          title: "Remove from section",
          "data-testid": "settings-remove-app-" + item.id,
          onClick: function () {
            sec.items.splice(itemIdx, 1);
            persistAndRefresh();
          }
        }, [window.FOSS.icons.el("close", 14)]);

        var iconEl = window.FOSS.icons.el(tool ? tool.icon || "file" : "file", 18);
        var labelGroup = window.FOSS.dom.el("div", { className: "row gap-2 items-center" }, [
          window.FOSS.icons.el("grip", 14),
          iconEl,
          window.FOSS.dom.el("span", { className: "font-semibold text-sm", text: tool ? tool.title : item.id })
        ]);

        appRow.appendChild(labelGroup);
        appRow.appendChild(removeAppBtn);
        itemsContainer.appendChild(appRow);
      });

      // Add tool dropdown for section
      var addAppSelect = window.FOSS.dom.el("select", {
        className: "select select-sm mt-1",
        "data-dense": "true",
        "aria-label": "Add tool to " + sec.name,
        onChange: function (e) {
          var toolId = e.target.value;
          if (!toolId) return;
          if (!sec.items.some(function (it) { return it.id === toolId; })) {
            sec.items.push({ id: toolId, visible: true });
            persistAndRefresh();
          }
        }
      }, [
        window.FOSS.dom.el("option", { value: "", text: "+ Add tool to section...", disabled: true, selected: true })
      ].concat(
        registeredTools.map(function (t) {
          return window.FOSS.dom.el("option", { value: t.id, text: t.title });
        })
      ));

      secCard.appendChild(itemsContainer);
      secCard.appendChild(addAppSelect);
      editor.appendChild(secCard);
    });

    panel.appendChild(editor);
  }

  function renderToolDefaults(panel) {
    panel.replaceChildren();
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Per-App Defaults" }));
    panel.appendChild(window.FOSS.dom.el("p", {
      className: "desc",
      text: "Choose an app, edit its startup defaults, and save. Apps read these values when they open or reset."
    }));

    var tools = window.FOSS.router.getRegisteredTools().filter(function (t) {
      return window.FOSS.toolDefaults.getFields(t.id).length > 0;
    });
    if (tools.length === 0) {
      panel.appendChild(window.FOSS.dom.el("p", { className: "desc", text: "No apps expose configurable defaults." }));
      return;
    }

    var selectedId = tools[0].id;
    var formHost = window.FOSS.dom.el("div", { className: "stack", "data-testid": "settings-defaults-form-host" });
    var collected = {};

    function showForm() {
      collected = {};
      formHost.replaceChildren();
      formHost.appendChild(window.FOSS.toolDefaults.buildForm(selectedId, collected));
    }

    var toolSelect = window.FOSS.dom.el("select", {
      className: "select",
      "data-testid": "settings-defaults-tool-select",
      "aria-label": "Choose app",
      onChange: function (e) {
        selectedId = e.target.value;
        showForm();
      }
    }, tools.map(function (t) {
      return window.FOSS.dom.el("option", { value: t.id, text: t.title });
    }));

    var saveBtn = window.FOSS.dom.el("button", {
      title: "Save Defaults",
      className: "btn btn-primary",
      text: "Save Defaults",
      "data-testid": "settings-defaults-save-btn",
      onClick: function () {
        window.FOSS.toolDefaults.save(selectedId, collected);
        window.FOSS.toast.show("Defaults saved", "success");
        showForm();
      }
    });

    var resetBtn = window.FOSS.dom.el("button", {
      title: "Restore App Defaults",
      className: "btn btn-secondary",
      text: "Restore App Defaults",
      "data-testid": "settings-defaults-reset-btn",
      onClick: function () {
        window.FOSS.store.set("tool_defaults." + selectedId, {});
        window.FOSS.toast.show("Defaults restored", "info");
        showForm();
      }
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "field" }, [
      window.FOSS.dom.el("label", { text: "App" }),
      toolSelect
    ]));
    panel.appendChild(formHost);
    panel.appendChild(window.FOSS.dom.el("div", { className: "row gap-2" }, [saveBtn, resetBtn]));
    showForm();
  }

  function renderHomeSettings(panel) {
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Home & Workspaces" }));

    var stack = window.FOSS.dom.el("div", { className: "stack" });

    var currentStartup = window.FOSS.store.get("startup_view", "home") || "home";
    var startupOptions = [
      { value: "home", text: "Application Hub (Default)" },
      { value: "pdf", text: "PDF Tools" },
      { value: "images", text: "Image Studio" },
      { value: "media", text: "Media Studio" },
      { value: "converter", text: "File Converter" },
      { value: "data", text: "Data Studio" },
      { value: "model3d", text: "3D Model Viewer" },
      { value: "network_monitor", text: "Network Monitor" }
    ];
    var startupSelect = window.FOSS.dom.el("select", {
      className: "select",
      "data-testid": "settings-startup-view-select",
      "aria-label": "Default startup workspace",
      onChange: function (e) {
        window.FOSS.store.set("startup_view", e.target.value);
      }
    }, startupOptions.map(function (opt) {
      return window.FOSS.dom.el("option", {
        value: opt.value,
        text: opt.text,
        selected: currentStartup === opt.value
      });
    }));

    var startupField = window.FOSS.dom.el("div", { className: "field" }, [
      window.FOSS.dom.el("label", { text: "Default Startup Workspace" }),
      startupSelect,
      window.FOSS.dom.el("span", { className: "hint", text: "Choose which workspace opens when FOSSEverything starts." })
    ]);
    stack.appendChild(startupField);

    var collapsedCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      className: "checkbox",
      id: "settings-sidebar-collapsed-toggle",
      "data-testid": "settings-sidebar-collapsed-toggle",
      "aria-label": "Start with Collapsed Sidebar",
      checked: Boolean(window.FOSS.store.get("sidebar_collapsed", false)),
      onChange: function (e) {
        var collapsed = Boolean(e.target.checked);
        window.FOSS.store.set("sidebar_collapsed", collapsed);
        var appEl = document.querySelector(".app");
        if (appEl) appEl.classList.toggle("sidebar-rail", collapsed);
      }
    });
    var collapsedLabel = window.FOSS.dom.el("label", {
      className: "row gap-2 items-center",
      htmlFor: "settings-sidebar-collapsed-toggle"
    }, [
      collapsedCheck,
      window.FOSS.dom.el("span", { text: "Start with Collapsed Sidebar" })
    ]);
    stack.appendChild(collapsedLabel);

    var clearRecentsBtn = window.FOSS.dom.el("button", {
      title: "Clear Recent Files History",
      className: "btn btn-secondary",
      text: "Clear Recent Files History",
      "data-testid": "settings-clear-recents-btn",
      onClick: function () {
        window.FOSS.api("clear_recents", {}).then(function () {
          window.FOSS.toast.show("Recent files history cleared", "success");
        });
      }
    });
    stack.appendChild(window.FOSS.dom.el("div", { className: "row" }, [clearRecentsBtn]));

    panel.appendChild(stack);
  }

  function renderKeybindings(panel) {
    // Implements interactive Rebind, Clear, and Reset buttons
    panel.replaceChildren();
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Keyboard Shortcuts" }));
    panel.appendChild(window.FOSS.dom.el("p", {
      className: "desc",
      text: "Customize keyboard shortcuts for global actions. Click Rebind and press any key combination."
    }));

    var defaultKeymap = (window.FOSS.shortcuts && window.FOSS.shortcuts.DEFAULT_KEYMAP) || {
      "open_palette": { label: "Command Palette", key: "k", ctrl: true, alt: false, shift: false, display: "Ctrl+K" },
      "go_home": { label: "Navigate to Home", key: "Home", ctrl: false, alt: true, shift: false, display: "Alt+Home" },
      "open_settings": { label: "Open Settings", key: "s", ctrl: false, alt: true, shift: false, display: "Alt+S" },
      "toggle_fullscreen": { label: "Toggle Fullscreen", key: "F11", ctrl: false, alt: false, shift: false, display: "F11" },
      "zoom_in": { label: "Zoom In", key: "=", ctrl: true, alt: false, shift: false, display: "Ctrl+=" },
      "zoom_out": { label: "Zoom Out", key: "-", ctrl: true, alt: false, shift: false, display: "Ctrl+-" },
      "zoom_reset": { label: "Reset Zoom", key: "0", ctrl: true, alt: false, shift: false, display: "Ctrl+0" }
    };

    var keymap = window.FOSS.store.get("custom_keybindings", JSON.parse(JSON.stringify(defaultKeymap)));

    // Cleanup previous rebind listener if any
    if (rebindKeyHandler) {
      window.removeEventListener("keydown", rebindKeyHandler, true);
      rebindKeyHandler = null;
    }

    var resetBtn = window.FOSS.dom.el("button", {
      title: "Reset to Defaults",
      className: "btn btn-secondary btn-sm mb-3",
      text: "Reset to Defaults",
      "data-testid": "settings-reset-shortcuts-btn",
      onClick: function () {
        activeRebindAction = null;
        window.FOSS.store.set("custom_keybindings", JSON.parse(JSON.stringify(defaultKeymap)));
        renderKeybindings(panel);
      }
    });
    panel.appendChild(resetBtn);

    var tableWrap = window.FOSS.dom.el("div", { className: "table-wrap scroll-x" });
    var table = window.FOSS.dom.el("table", { className: "table" });
    var thead = window.FOSS.dom.el("thead", {}, [
      window.FOSS.dom.el("tr", {}, [
        window.FOSS.dom.el("th", { text: "Action" }),
        window.FOSS.dom.el("th", { text: "Shortcut" }),
        window.FOSS.dom.el("th", { text: "Manage" })
      ])
    ]);
    table.appendChild(thead);

    var tbody = window.FOSS.dom.el("tbody");

    function formatBinding(ctrl, alt, shift, key) {
      var parts = [];
      if (ctrl) parts.push("Ctrl");
      if (alt) parts.push("Alt");
      if (shift) parts.push("Shift");
      var keyStr = key.length === 1 ? key.toUpperCase() : key;
      parts.push(keyStr);
      return parts.join("+");
    }

    var actions = Object.keys(defaultKeymap);
    actions.forEach(function (action) {
      var binding = keymap[action] || defaultKeymap[action];
      var isListening = activeRebindAction === action;

      var nameCell = window.FOSS.dom.el("td", { text: binding.label || defaultKeymap[action].label || action });

      var badgeText = isListening ? "Press keys (Esc cancels)..." : (binding.display || "Unassigned");
      var kbdBadge = window.FOSS.dom.el("kbd", {
        className: "kbd" + (isListening ? " bg-primary text-primary-content" : ""),
        "data-testid": "settings-kbd-" + action,
        text: badgeText
      });
      var kbdCell = window.FOSS.dom.el("td", {}, [kbdBadge]);

      var rebindBtn = window.FOSS.dom.el("button", {
        title: isListening,
        className: "btn " + (isListening ? "btn-primary" : "btn-secondary") + " btn-sm",
        text: isListening ? "Listening..." : "Rebind",
        "data-testid": "settings-rebind-" + action,
        onClick: function () {
          if (isListening) {
            activeRebindAction = null;
            renderKeybindings(panel);
            return;
          }
          activeRebindAction = action;
          renderKeybindings(panel);

          rebindKeyHandler = function (e) {
            if (e.key === "Control" || e.key === "Shift" || e.key === "Alt" || e.key === "Meta") {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            window.removeEventListener("keydown", rebindKeyHandler, true);
            rebindKeyHandler = null;

            if (e.key !== "Escape") {
              var isCtrl = e.ctrlKey || e.metaKey;
              var isAlt = e.altKey;
              var isShift = e.shiftKey;
              var keyName = e.key;
              var displayStr = formatBinding(isCtrl, isAlt, isShift, keyName);
              keymap[action] = {
                label: binding.label || defaultKeymap[action].label,
                key: keyName,
                ctrl: isCtrl,
                alt: isAlt,
                shift: isShift,
                display: displayStr
              };
              window.FOSS.store.set("custom_keybindings", keymap);
            }
            activeRebindAction = null;
            renderKeybindings(panel);
          };
          window.addEventListener("keydown", rebindKeyHandler, true);
        }
      });

      var clearBtn = window.FOSS.dom.el("button", {
        title: "Clear",
        className: "btn btn-ghost btn-sm",
        text: "Clear",
        "data-testid": "settings-clear-" + action,
        onClick: function () {
          window.FOSS.confirm({
            title: "Confirm Shortcut Removal",
            message: "Remove the custom shortcut for " + (binding.label || action) + "?"
          }).then(function (confirmed) {
            if (!confirmed) return;
            activeRebindAction = null;
            keymap[action] = {
              label: binding.label || defaultKeymap[action].label,
              key: "",
              ctrl: false,
              alt: false,
              shift: false,
              display: "None"
            };
            window.FOSS.store.set("custom_keybindings", keymap);
            renderKeybindings(panel);
          });
        }
      });

      var actionsCell = window.FOSS.dom.el("td", {}, [
        window.FOSS.dom.el("div", { className: "row gap-2" }, [rebindBtn, clearBtn])
      ]);

      var row = window.FOSS.dom.el("tr", { "data-testid": "settings-keybinding-row-" + action }, [
        nameCell,
        kbdCell,
        actionsCell
      ]);
      tbody.appendChild(row);
    });

    table.appendChild(tbody);
    tableWrap.appendChild(table);
    panel.appendChild(tableWrap);
  }

  function renderShell(panel) {
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "File Associations & Windows Shell" }));

    var regBtn = window.FOSS.dom.el("button", {
      title: "Register Windows Context Menu",
      className: "btn btn-primary",
      text: "Register Windows Context Menu",
      "data-testid": "settings-shell-register-btn",
      onClick: function () {
        window.FOSS.api("shell_register", {}).then(function (res) {
          window.FOSS.toast.show(res.message || "Context menu updated", "success");
        });
      }
    });

    var unregBtn = window.FOSS.dom.el("button", {
      title: "Unregister Context Menu",
      className: "btn btn-secondary",
      text: "Unregister Context Menu",
      "data-testid": "settings-shell-unregister-btn",
      onClick: function () {
        window.FOSS.api("shell_unregister", {}).then(function (res) {
          window.FOSS.toast.show(res.message || "Context menu removed", "info");
        });
      }
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "row" }, [regBtn, unregBtn]));
  }

  function renderPrivacy(panel) {
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "Privacy & Data Storage" }));

    var openDataBtn = window.FOSS.dom.el("button", {
      title: "Open Data Directory",
      className: "btn btn-secondary",
      text: "Open Data Directory",
      "data-testid": "settings-open-data-dir-btn",
      onClick: function () {
        window.FOSS.api("get_data_dir", {}).then(function (res) {
          if (res && res.path) window.FOSS.api("open_path", { path: res.path });
        });
      }
    });

    var resetDefaultsBtn = window.FOSS.dom.el("button", {
      title: "Reset All Settings",
      className: "btn btn-secondary",
      text: "Reset All Settings",
      "data-testid": "settings-reset-defaults-btn",
      onClick: function () {
        window.FOSS.dialogs.confirm("Reset all settings to defaults?").then(function (confirmed) {
          if (confirmed) {
            window.FOSS.api("reset_settings_defaults", {}).then(function (res) {
              window.FOSS.store.loadAll().then(function () {
                window.FOSS.theme.init();
                var msg = (res && res.message) ? res.message : "Settings reset to defaults";
                window.FOSS.toast.show(msg, "success");
              });
            });
          }
        });
      }
    });

    panel.appendChild(window.FOSS.dom.el("div", { className: "row" }, [openDataBtn, resetDefaultsBtn]));
  }

  function renderModelsAndTools(panel) {
    var D = window.FOSS.dom;
    var activeJob = null;
    var currentModelsDir = "";

    panel.appendChild(D.el("h2", { className: "card-title", text: "Optional Models & External Tools" }));
    panel.appendChild(D.el("p", {
      className: "desc",
      text: "ONNX background removal weights download on-demand into ~/.u2net only when explicitly requested."
    }));

    var statusLine = D.el("div", {
      className: "text-xs text-muted mb-2",
      "data-testid": "settings-models-status",
      text: "Loading model & tool inventory..."
    });

    var progressComp = window.FOSS.components.progress({
      testid: "settings-models-progress",
      message: "",
      onCancel: function () {
        if (activeJob && activeJob.cancel) {
          activeJob.cancel();
          statusLine.textContent = "Cancelling download...";
        }
      }
    });
    progressComp.el.classList.add("hidden");

    var openDirBtn = D.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "settings-models-open-dir-btn",
      text: "Open ~/.u2net Folder",
      onClick: function () {
        if (currentModelsDir) {
          window.FOSS.api("open_path", { path: currentModelsDir });
        }
      }
    });

    var refreshBtn = D.el("button", {
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "settings-models-refresh-btn",
      text: "Refresh Inventory",
      onClick: function () {
        loadModelsAndDiagnostics();
      }
    });

    panel.appendChild(D.el("div", { className: "row gap-2 items-center flex-wrap mb-2" }, [refreshBtn, openDirBtn]));
    panel.appendChild(statusLine);
    panel.appendChild(progressComp.el);

    var modelsHost = D.el("div", { className: "card card-compact flex-col gap-2 mt-2", "data-testid": "settings-models-list" });
    var toolsHost = D.el("div", { className: "card card-compact flex-col gap-2 mt-3", "data-testid": "settings-tools-list" });
    panel.appendChild(modelsHost);
    panel.appendChild(toolsHost);

    function loadModelsAndDiagnostics() {
      window.FOSS.api("images_models_status", {}, { silent: true }).then(function (res) {
        modelsHost.replaceChildren();
        modelsHost.appendChild(D.el("h3", { className: "card-title text-sm", text: "Background Removal ONNX Models (~/.u2net)" }));
        if (!res || !res.models) {
          modelsHost.appendChild(D.el("p", { className: "text-xs text-muted", text: "Unable to load model catalog." }));
          return;
        }
        currentModelsDir = res.models_dir || "";
        var totalMb = res.total_downloaded_mb !== undefined ? res.total_downloaded_mb : 0;
        var rtBadge = D.el("span", {
          className: "badge text-xs " + (res.runtime_available ? "success" : "warning"),
          text: res.runtime_available ? "Runtime Ready (rembg + onnxruntime)" : "Runtime Missing"
        });
        modelsHost.appendChild(D.el("div", { className: "row gap-2 items-center flex-wrap mb-1" }, [
          rtBadge,
          D.el("span", { className: "text-xs text-muted", text: "Cache size: " + totalMb + " MB in " + (currentModelsDir || "~/.u2net") })
        ]));
        statusLine.textContent = "Cached AI weights: " + totalMb + " MB";

        res.models.forEach(function (m) {
          var row = D.el("div", { className: "row items-center justify-between gap-2 settings-row-line" });
          var info = D.el("div", { className: "flex-col" }, [
            D.el("span", { className: "text-sm font-semibold", text: m.label }),
            D.el("span", { className: "text-xs text-muted", text: m.download_size + (m.downloaded ? " (installed)" : " (not downloaded)") })
          ]);
          var actions = D.el("div", { className: "row gap-2 items-center" });
          if (m.downloaded) {
            actions.appendChild(D.el("span", { className: "badge success text-xs", text: "Installed" }));
            actions.appendChild(D.el("button", {
              className: "btn btn-ghost btn-sm",
              type: "button",
              "data-testid": "settings-model-del-" + m.id,
              text: "Delete",
              onClick: function () {
                statusLine.textContent = "Deleting " + m.id + "...";
                window.FOSS.api("images_delete_model", { model: m.id }).then(function () {
                  statusLine.textContent = "Deleted " + m.id + ".";
                  loadModelsAndDiagnostics();
                });
              }
            }));
          } else {
            actions.appendChild(D.el("span", { className: "badge warning text-xs", text: "Pending" }));
            actions.appendChild(D.el("button", {
              className: "btn btn-secondary btn-sm",
              type: "button",
              "data-testid": "settings-model-dl-" + m.id,
              text: "Download",
              onClick: function () {
                progressComp.el.classList.remove("hidden");
                progressComp.update(2, "Starting download for " + m.label + "...");
                statusLine.textContent = "Downloading " + m.label + "...";
                window.FOSS.job("images_download_model", { model: m.id }, {
                  onStart: function (h) { activeJob = h; },
                  onProgress: function (pct, msg) {
                    progressComp.update(pct, msg || ("Downloading " + m.label + "..."));
                  }
                }).then(function (jRes) {
                  activeJob = null;
                  progressComp.el.classList.add("hidden");
                  if (jRes && jRes.ok === false) {
                    statusLine.textContent = jRes.error || "Download stopped.";
                  } else {
                    statusLine.textContent = "Downloaded " + m.label + ".";
                  }
                  loadModelsAndDiagnostics();
                });
              }
            }));
          }
          row.appendChild(info);
          row.appendChild(actions);
          modelsHost.appendChild(row);
        });
      });

      window.FOSS.api("diagnostics_report", {}, { silent: true }).then(function (rep) {
        toolsHost.replaceChildren();
        toolsHost.appendChild(D.el("h3", { className: "card-title text-sm", text: "Local External Tools & Optional Runtimes" }));
        var deps = (rep && rep.dependencies) || {};
        var keys = Object.keys(deps);
        if (!keys.length) {
          toolsHost.appendChild(D.el("p", { className: "text-xs text-muted", text: "No external dependency probes returned." }));
          return;
        }
        keys.forEach(function (depKey) {
          var dep = deps[depKey] || {};
          var row = D.el("div", { className: "row items-center justify-between gap-2 settings-row-line" }, [
            D.el("div", { className: "flex-col" }, [
              D.el("span", { className: "text-sm font-semibold", text: depKey }),
              D.el("span", { className: "text-xs text-muted", text: dep.path || dep.version || (dep.available ? "Detected locally" : "Not detected on PATH") })
            ]),
            D.el("span", {
              className: "badge text-xs " + (dep.available ? "success" : "badge-neutral"),
              text: dep.available ? "Available" : "Optional / Missing"
            })
          ]);
          toolsHost.appendChild(row);
        });
      });
    }

    loadModelsAndDiagnostics();
  }

  function renderAbout(panel) {
    var D = window.FOSS.dom;
    panel.replaceChildren();

    var latestAssetUrl = "";
    var latestExpectedSha256 = "";
    var latestCanAutoInstall = false;
    var currentInstallValid = false;
    var currentInstallKind = "";
    var activeJob = null;

    var versionBadge = D.el("span", {
      className: "badge badge-neutral text-xs font-mono",
      "data-testid": "settings-about-version",
      text: "v0.1.0"
    });

    var detectedSelect = D.el("select", {
      className: "select select-sm grow",
      "data-testid": "settings-updater-detected",
      "aria-label": "Detected installations"
    });

    var pathInput = D.el("input", {
      type: "text",
      className: "input input-sm grow font-mono",
      "data-testid": "settings-updater-path",
      placeholder: "Enter existing FOSSEverything folder or executable directory...",
      "aria-label": "Installation location"
    });

    var validationBadge = D.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "settings-updater-validation",
      text: "Checking..."
    });

    var validationReason = D.el("div", {
      className: "text-xs text-muted",
      "data-testid": "settings-updater-reason",
      text: ""
    });

    var updateStatus = D.el("div", {
      className: "text-xs text-muted",
      "data-testid": "settings-updater-status",
      text: "Click Check for Updates to check GitHub releases for newer builds."
    });

    var notesBox = D.el("pre", {
      className: "code-block hidden",
      "data-testid": "settings-updater-notes",
      text: ""
    });

    var progressComp = window.FOSS.components.progress({
      testid: "settings-updater-progress",
      message: "",
      onCancel: function () {
        if (activeJob && activeJob.cancel) activeJob.cancel();
      }
    });
    progressComp.el.classList.add("hidden");

    var applyBtn = D.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "settings-updater-apply",
      disabled: true,
      text: "Download & Install Update",
      onClick: function () {
        var targetDir = pathInput.value.trim();
        if (!targetDir || !currentInstallValid) return;
        progressComp.el.classList.remove("hidden");
        progressComp.update(5, "Starting update...");
        updateStatus.textContent = "Applying update into " + targetDir + "...";
        applyBtn.disabled = true;

        window.FOSS.job("updater_apply", {
          confirm: true,
          target_dir: targetDir,
          asset_url: latestAssetUrl,
          expected_sha256: latestExpectedSha256
        }, {
          onStart: function (h) { activeJob = h; },
          onProgress: function (pct, msg) {
            var liveMsg = msg || "Downloading update...";
            progressComp.update(pct, liveMsg);
            updateStatus.textContent = liveMsg;
          }
        }).then(function (res) {
          activeJob = null;
          progressComp.el.classList.add("hidden");
          refreshApplyEnabled();
          if (res && res.cancelled) {
            updateStatus.textContent = "Update download cancelled.";
          } else if (res && res.ok === false) {
            updateStatus.textContent = "Update failed: " + (res.error || "Unknown error");
          } else if (res && res.launched && res.will_restart) {
            updateStatus.textContent = "Installer launched targeting " + targetDir + ". Closing FOSSEverything to apply update and restart...";
          } else if (res && res.launched) {
            updateStatus.textContent = "Installer launched targeting " + targetDir + ".";
          } else {
            updateStatus.textContent = (res && res.output) || ("Updated installation at " + targetDir + ".");
          }
        }).catch(function (err) {
          activeJob = null;
          progressComp.el.classList.add("hidden");
          refreshApplyEnabled();
          updateStatus.textContent = "Update error: " + ((err && err.message) || String(err));
        });
      }
    });

    function refreshApplyEnabled() {
      var canGitPull = currentInstallKind === "git";
      var canBinaryUpdate = Boolean(latestAssetUrl && latestCanAutoInstall);
      applyBtn.disabled = !(currentInstallValid && (canGitPull || canBinaryUpdate));
    }

    function validatePath(rawPath) {
      var trimmedPath = String(rawPath || "").trim();
      if (!trimmedPath) {
        currentInstallValid = false;
        currentInstallKind = "";
        validationBadge.className = "badge badge-warning text-xs";
        validationBadge.textContent = "Path empty";
        validationReason.textContent = "Enter or browse to an existing install folder.";
        refreshApplyEnabled();
        return;
      }
      window.FOSS.api("updater_validate_path", { path: trimmedPath }, { silent: true }).then(function (res) {
        currentInstallValid = Boolean(res && res.valid);
        currentInstallKind = (res && res.kind) || "";
        var verTag = (res && res.detected_version) ? (" (v" + res.detected_version + ")") : "";
        if (currentInstallValid) {
          validationBadge.className = "badge badge-success text-xs";
          validationBadge.textContent = "Valid " + currentInstallKind + verTag;
        } else {
          validationBadge.className = "badge badge-danger text-xs";
          validationBadge.textContent = "Not detected";
        }
        validationReason.textContent = (res && res.reason) || "";
        refreshApplyEnabled();
      });
    }

    function runAutoDetect() {
      window.FOSS.api("updater_detect_installs", {}, { silent: true }).then(function (res) {
        if (!res) return;
        if (res.current_version) versionBadge.textContent = "v" + res.current_version;
        var installs = res.installations || [];
        detectedSelect.replaceChildren();
        if (!installs.length) {
          detectedSelect.appendChild(D.el("option", { value: "", text: "No existing install auto-detected" }));
          validatePath(pathInput.value);
          return;
        }
        installs.forEach(function (item) {
          var tag = item.is_current ? "[Current] " : "";
          var ver = item.detected_version ? ("v" + item.detected_version + " - ") : "";
          detectedSelect.appendChild(D.el("option", {
            value: item.path,
            text: tag + ver + item.kind + " (" + item.path + ")"
          }));
        });
        if (!pathInput.value.trim()) {
          pathInput.value = installs[0].path;
        }
        validatePath(pathInput.value);
      });
    }

    detectedSelect.addEventListener("change", function () {
      if (detectedSelect.value) {
        pathInput.value = detectedSelect.value;
        validatePath(pathInput.value);
      }
    });

    pathInput.addEventListener("input", function () {
      validatePath(pathInput.value);
    });

    var browseBtn = D.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "settings-updater-browse",
      text: "Browse...",
      onClick: function () {
        window.FOSS.api("select_folder", { title: "Select Existing FOSSEverything Install Folder" }).then(function (res) {
          var dir = (res && (res.output_dir || res.path || (res.paths && res.paths[0]))) || "";
          if (dir) {
            pathInput.value = dir;
            validatePath(dir);
          }
        });
      }
    });

    var detectBtn = D.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "settings-updater-detect",
      text: "Auto-Detect",
      onClick: function () {
        pathInput.value = "";
        runAutoDetect();
      }
    });

    var checkBtn = D.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "settings-updater-check",
      text: "Check for Updates",
      onClick: function () {
        updateStatus.textContent = "Checking GitHub Releases...";
        window.FOSS.api("updater_check", { confirm: true }, { silent: true }).then(function (res) {
          if (!res || res.ok === false) {
            updateStatus.textContent = "Update check failed: " + ((res && res.error) || "Offline or unreachable");
            return;
          }
          latestAssetUrl = res.update_available ? (res.asset_url || "") : "";
          latestExpectedSha256 = res.update_available ? (res.expected_sha256 || "") : "";
          latestCanAutoInstall = Boolean(res.update_available && res.can_auto_install);
          if (res.update_available && !res.can_auto_install && res.release_url) {
            updateStatus.textContent = "Update available: v" + res.latest_version + " (auto-install unavailable without published checksum - open Releases page: " + res.release_url + ")";
          } else if (res.update_available) {
            updateStatus.textContent = "Update available: v" + res.latest_version + " (current: v" + res.current_version + ")";
          } else {
            updateStatus.textContent = "Up to date (v" + res.current_version + ").";
          }
          if (res.release_notes) {
            notesBox.textContent = res.release_notes;
            notesBox.classList.remove("hidden");
          }
          refreshApplyEnabled();
        });
      }
    });

    panel.appendChild(D.el("div", { className: "stack-sm" }, [
      D.el("div", { className: "row items-center justify-between flex-wrap gap-2" }, [
        D.el("h2", { className: "card-title", text: "Updates & About FOSSEverything" }),
        versionBadge
      ]),
      D.el("p", { className: "desc", text: "MIT License | 100% Local & Offline Processing | GitHub: DontKwo/FOSSEverything" }),
      D.el("div", { className: "card card-compact stack-sm", "data-testid": "settings-updater-card" }, [
        D.el("h3", { className: "card-title text-sm font-semibold", text: "Target Installation Location" }),
        D.el("div", { className: "row gap-2 items-center flex-wrap" }, [
          D.el("span", { className: "text-xs text-muted", text: "Detected:" }),
          detectedSelect,
          detectBtn
        ]),
        D.el("div", { className: "row gap-2 items-center flex-wrap" }, [
          pathInput,
          browseBtn,
          validationBadge
        ]),
        validationReason,
        D.el("div", { className: "row gap-2 items-center flex-wrap" }, [
          checkBtn,
          applyBtn
        ]),
        progressComp.el,
        updateStatus,
        notesBox
      ])
    ]));

    runAutoDetect();
  }

  window.FOSS.settings = {
    render: render
  };
})();
