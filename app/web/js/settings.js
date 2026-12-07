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
    if (targetSection) activeSection = targetSection;
    clearContainer(container);

    var page = window.FOSS.dom.el("div", { className: "page settings-page", "data-testid": "settings-view" });

    var header = window.FOSS.dom.el("div", { className: "page-head" }, [
      window.FOSS.dom.el("h1", { className: "title", text: "Settings" }),
      window.FOSS.dom.el("p", { className: "desc", text: "Configure themes, sidebar navigation, keybindings, shell integration, and privacy." })
    ]);
    page.appendChild(header);

    var savedSplitWidth = window.FOSS.store ? window.FOSS.store.get("split_settings-split_left", "18rem") : "18rem";
    var split = window.FOSS.dom.el("div", {
      className: "split resizable settings-split",
      "data-testid": "settings-split",
      "data-split-key": "settings-split",
      style: "--split-left: " + savedSplitWidth + ";"
    });

    // Left nav sections list
    var sections = [
      { id: "appearance", label: "Appearance & Theme" },
      { id: "sidebar", label: "Sidebar & Apps" },
      { id: "defaults", label: "Per-App Defaults" },
      { id: "home", label: "Home & Workspaces" },
      { id: "models", label: "Optional Models & Tools" },
      { id: "keybindings", label: "Keybindings" },
      { id: "shell", label: "File Associations & Shell" },
      { id: "privacy", label: "Privacy & Data" },
      { id: "updates", label: "Updates" },
      { id: "about", label: "About" }
    ];

    var contentPanel = window.FOSS.dom.el("div", { className: "card settings-content", "data-testid": "settings-content-panel" });

    var navEl = window.FOSS.dom.el("div", { className: "card settings-nav stack-sm", style: "min-width: 14rem;" });
    sections.forEach(function (sec) {
      var isAct = activeSection === sec.id;
      var btn = window.FOSS.dom.el("button", {
        className: "btn " + (isAct ? "btn-primary" : "btn-ghost"),
        text: sec.label,
        "data-testid": "settings-nav-" + sec.id,
        onClick: function () {
          activeSection = sec.id;
          navEl.querySelectorAll("button").forEach(function (b) {
            var bAct = b.getAttribute("data-testid") === "settings-nav-" + sec.id;
            b.className = "btn " + (bAct ? "btn-primary" : "btn-ghost");
          });
          renderSectionContent(contentPanel, sec.id, navEl);
        }
      });
      navEl.appendChild(btn);
    });
    split.appendChild(navEl);

    var divider = window.FOSS.dom.el("div", {
      className: "split-divider",
      "data-side": "left",
      role: "separator",
      "aria-label": "Resize settings panels",
      tabindex: "0"
    });
    split.appendChild(divider);

    // Right content panel
    renderSectionContent(contentPanel, activeSection, navEl);
    split.appendChild(contentPanel);

    page.appendChild(split);
    container.appendChild(page);
  }

  function renderSectionContent(panel, secId, navEl) {
    clearContainer(panel);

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
    } else if (secId === "updates") {
      renderUpdates(panel, false);
    } else if (secId === "about") {
      renderAbout(panel, navEl);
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
    clearContainer(panel);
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
        } catch (err) {
          void err;
        }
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
          } catch (err) {
            void err;
          }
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
    clearContainer(panel);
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
      clearContainer(formHost);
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
    clearContainer(panel);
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
        className: "btn btn-ghost btn-sm",
        text: "Clear",
        "data-testid": "settings-clear-" + action,
        onClick: function () {
          if (!window.confirm("Clear keybinding for " + (binding.label || action) + "?")) return;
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
        clearContainer(modelsHost);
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
        clearContainer(toolsHost);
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

  function renderUpdates(panel, autoTrigger) {
    var D = window.FOSS.dom;
    var activeJob = null;
    var latestInfo = null;

    clearContainer(panel);
    panel.appendChild(D.el("h2", { className: "card-title", text: "Software Updates" }));
    panel.appendChild(D.el("p", {
      className: "desc",
      text: "Check official DontKwo/FOSSEverything main releases and install updates automatically while preserving your settings and local data."
    }));

    var versionBadge = D.el("span", {
      className: "badge badge-neutral text-xs",
      "data-testid": "settings-updates-current-version",
      text: "Installed: checking..."
    });

    var statusLine = D.el("div", {
      className: "text-sm text-muted",
      "data-testid": "settings-updates-status",
      text: "Click Search for Updates to check GitHub Releases."
    });

    var checkBtn = D.el("button", {
      className: "btn btn-primary",
      type: "button",
      "data-testid": "settings-updates-check-btn",
      text: "Search for Updates"
    });

    var actionsRow = D.el("div", {
      className: "row gap-2 items-center flex-wrap",
      "data-testid": "settings-updates-actions"
    });

    var progressComp = window.FOSS.components.progress({
      testid: "settings-updates-progress",
      message: "",
      onCancel: function () {
        if (activeJob && activeJob.cancel) {
          activeJob.cancel();
          statusLine.textContent = "Cancelling update download...";
        }
      }
    });
    progressComp.el.classList.add("hidden");

    var notesHost = D.el("div", {
      className: "card card-compact hidden stack-sm",
      "data-testid": "settings-updates-notes"
    });

    var autoCheckInput = D.el("input", {
      type: "checkbox",
      className: "checkbox",
      id: "settings-updates-auto-check-toggle",
      "data-testid": "settings-updates-auto-check",
      "aria-label": "Check for updates automatically on startup",
      checked: Boolean(window.FOSS.store.get("auto_check_updates", false)),
      onChange: function (e) {
        window.FOSS.store.set("auto_check_updates", Boolean(e.target.checked));
      }
    });
    var autoCheckLabel = D.el("label", {
      className: "row gap-2 items-center",
      htmlFor: "settings-updates-auto-check-toggle"
    }, [
      autoCheckInput,
      D.el("span", { className: "text-sm", text: "Check for updates automatically on startup (optional)" })
    ]);

    function formatSizeMb(bytes) {
      if (!bytes || bytes <= 0) return "";
      return " (" + (bytes / (1024 * 1024)).toFixed(1) + " MB)";
    }

    function runUpdateInstall() {
      if (!latestInfo || !latestInfo.download_url || !latestInfo.asset_name) return;
      actionsRow.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
      checkBtn.disabled = true;
      progressComp.el.classList.remove("hidden");
      progressComp.update(2, "Preparing update download...");
      statusLine.textContent = "Downloading " + latestInfo.asset_name + "...";

      window.FOSS.job("updates_install", {
        confirm: true,
        download_url: latestInfo.download_url,
        asset_name: latestInfo.asset_name,
        expected_size: latestInfo.asset_size || 0,
        install_dir: latestInfo.install_dir || ""
      }, {
        onStart: function (h) { activeJob = h; },
        onProgress: function (pct, msg) {
          progressComp.update(pct, msg || "Downloading update...");
        }
      }).then(function (res) {
        activeJob = null;
        checkBtn.disabled = false;
        actionsRow.querySelectorAll("button").forEach(function (b) { b.disabled = false; });
        if (res && res.ok === false) {
          progressComp.el.classList.add("hidden");
          statusLine.textContent = res.error || "Update installation stopped.";
          return;
        }
        progressComp.update(100, (res && res.message) || "Updater launched.");
        statusLine.textContent = (res && res.message) || "Updater launched.";
      });
    }

    function renderResult(res) {
      clearContainer(actionsRow);
      clearContainer(notesHost);
      notesHost.classList.add("hidden");
      latestInfo = res;

      if (!res || res.ok === false) {
        statusLine.textContent = (res && res.error) ? res.error : "Unable to check for updates.";
        return;
      }

      if (res.current_version) {
        versionBadge.textContent = "Installed: v" + res.current_version;
      }

      var hasDifferent = Boolean(res.update_available || res.is_different);
      if (!hasDifferent) {
        statusLine.textContent = "You are running the latest version (v" + res.latest_version + ").";
      } else if (res.download_url && res.asset_name) {
        var labelPrefix = res.update_available ? "Update available: " : "Release differs from local version: ";
        statusLine.textContent = labelPrefix + "v" + res.current_version + " -> v" + res.latest_version + formatSizeMb(res.asset_size);
        actionsRow.appendChild(D.el("button", {
          className: "btn btn-primary",
          type: "button",
          "data-testid": "settings-updates-install-btn",
          text: "Download & Install Update",
          onClick: runUpdateInstall
        }));
      } else {
        statusLine.textContent = "Release v" + res.latest_version + " found, but no automatic package matched this platform.";
      }

      if (res.release_url) {
        actionsRow.appendChild(D.el("button", {
          className: "btn btn-secondary",
          type: "button",
          "data-testid": "settings-updates-release-link-btn",
          text: "Release Notes",
          onClick: function () {
            window.FOSS.api("open_url", { url: res.release_url });
          }
        }));
      }

      if (res.release_notes) {
        notesHost.appendChild(D.el("h3", { className: "card-title text-sm", text: "Release Notes (v" + res.latest_version + ")" }));
        notesHost.appendChild(D.el("pre", { className: "text-xs text-muted", text: res.release_notes }));
        notesHost.classList.remove("hidden");
      }
    }

    function runUpdateCheck() {
      checkBtn.disabled = true;
      clearContainer(actionsRow);
      notesHost.classList.add("hidden");
      statusLine.textContent = "Checking official main releases on GitHub...";
      window.FOSS.api("updates_check", { confirm: true }, { silent: true }).then(function (res) {
        checkBtn.disabled = false;
        renderResult(res);
      }).catch(function () {
        checkBtn.disabled = false;
        statusLine.textContent = "Unable to check for updates right now.";
      });
    }

    checkBtn.addEventListener("click", runUpdateCheck);

    window.FOSS.api("get_version", {}, { silent: true }).then(function (res) {
      if (res && res.ok && res.version) {
        versionBadge.textContent = "Installed: v" + res.version;
      }
    });

    panel.appendChild(D.el("div", { className: "stack" }, [
      D.el("div", { className: "row gap-2 items-center flex-wrap" }, [versionBadge, checkBtn]),
      statusLine,
      actionsRow,
      progressComp.el,
      notesHost,
      autoCheckLabel
    ]));

    if (autoTrigger) {
      runUpdateCheck();
    }
  }

  function renderAbout(panel, navEl) {
    panel.appendChild(window.FOSS.dom.el("h2", { className: "card-title", text: "About FOSSEverything" }));
    var verLine = window.FOSS.dom.el("p", {
      className: "desc",
      "data-testid": "settings-about-version",
      text: "Loading version..."
    });
    panel.appendChild(verLine);

    window.FOSS.api("get_version", {}, { silent: true }).then(function (res) {
      var ver = (res && res.ok && res.version) ? res.version : "0.1.0";
      verLine.textContent = "Version " + ver + " | MIT License";
    });

    var checkUpdatesBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "settings-about-check-updates-btn",
      text: "Search for Updates",
      onClick: function () {
        activeSection = "updates";
        if (navEl) {
          navEl.querySelectorAll("button").forEach(function (b) {
            var isUpd = b.getAttribute("data-testid") === "settings-nav-updates";
            b.className = "btn " + (isUpd ? "btn-primary" : "btn-ghost");
          });
        }
        clearContainer(panel);
        renderUpdates(panel, true);
      }
    });
    panel.appendChild(window.FOSS.dom.el("div", { className: "row mt-2" }, [checkUpdatesBtn]));
  }

  window.FOSS.settings = {
    render: render
  };
})();
