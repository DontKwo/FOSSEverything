// Command palette modal and quick tool search.
window.FOSS = window.FOSS || {};

(function () {
  var host = null;
  var isOpen = false;
  var selectedIndex = 0;
  var currentResults = [];

  function getHost() {
    if (!host) {
      host = document.getElementById("palette-host");
    }
    return host;
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    var h = getHost();
    if (!h) return;
    h.replaceChildren();

    var scrim = window.FOSS.dom.el("div", {
      className: "scrim",
      "data-overlay": "true",
      onClick: close
    });

    var input = window.FOSS.dom.el("input", {
      type: "text",
      className: "palette-input",
      placeholder: "Search tools, categories, actions... (Esc to close)",
      "data-testid": "palette-search-input",
      "aria-label": "Search tools",
      onInput: function (e) {
        performSearch(e.target.value);
      },
      onKeyDown: handleKeyDown
    });

    var resultsList = window.FOSS.dom.el("div", {
      className: "palette-results scroll-y",
      "data-testid": "palette-results-list"
    });

    var modal = window.FOSS.dom.el("div", {
      className: "modal palette-modal",
      role: "dialog",
      "aria-modal": "true",
      "data-testid": "command-palette-modal",
      onKeyDown: handleKeyDown
    }, [input, resultsList]);

    h.appendChild(scrim);
    h.appendChild(modal);

    selectedIndex = 0;
    performSearch("");
    setTimeout(function () { input.focus(); }, 50);
  }

  function close() {
    var h = getHost();
    if (h) h.replaceChildren();
    isOpen = false;
  }

  function performSearch(query) {
    selectedIndex = 0;
    var q = (query || "").toLowerCase().trim();

    function processTools(backendResults) {
      var registeredList = [];
      if (window.FOSS.router && typeof window.FOSS.router.getRegisteredTools === "function") {
        registeredList = window.FOSS.router.getRegisteredTools() || [];
      }

      var mergedMap = {};
      (backendResults || []).forEach(function (r) {
        if (r && r.id) {
          mergedMap[r.id] = Object.assign({}, r);
        }
      });

      registeredList.forEach(function (t) {
        if (!t || !t.id || t.id === "home" || t.id === "settings") return;
        var existing = mergedMap[t.id];
        if (!existing) {
          var title = t.title || t.id;
          var desc = t.description || "";
          var cat = t.category || "Utilities";
          var matchQuery = !q || title.toLowerCase().indexOf(q) >= 0 || desc.toLowerCase().indexOf(q) >= 0 || cat.toLowerCase().indexOf(q) >= 0;
          if (matchQuery) {
            mergedMap[t.id] = {
              id: t.id,
              title: title,
              description: desc,
              category: cat,
              icon: t.icon || "file"
            };
          }
        } else {
          if (t.icon && !existing.icon) {
            existing.icon = t.icon;
          }
          if (t.category && !existing.category) {
            existing.category = t.category;
          }
        }
      });

      currentResults = Object.values(mergedMap);
      renderResults();
    }

    window.FOSS.api("search_tools", { query: query }).then(function (res) {
      var backendResults = (res && res.ok && res.results) || [];
      processTools(backendResults);
    }).catch(function () {
      processTools([]);
    });
  }

  function renderResults() {
    var resultsList = document.querySelector(".palette-results");
    if (!resultsList) return;
    resultsList.replaceChildren();

    if (currentResults.length === 0) {
      var emptyEl = window.FOSS.dom.el("div", {
        className: "palette-empty",
        text: "No matching tools or actions found."
      });
      resultsList.appendChild(emptyEl);
      return;
    }

    var inputEl = document.querySelector(".palette-input");
    if (inputEl && inputEl.value.trim() === "") {
      var suggestedLabel = window.FOSS.dom.el("div", {
        className: "palette-category-label",
        text: "Suggested Tools"
      });
      resultsList.appendChild(suggestedLabel);
    }

    var activeEl = null;
    currentResults.forEach(function (r, idx) {
      var isSel = idx === selectedIndex;
      var iconName = r.icon || "file";
      var itemEl = window.FOSS.dom.el("div", {
        className: "palette-item " + (isSel ? "selected active" : ""),
        role: "button",
        tabindex: "0",
        "data-testid": "palette-result-" + r.id,
        onClick: function () {
          selectItem(r);
        }
      }, [
        window.FOSS.dom.el("div", { className: "palette-item-left" }, [
          window.FOSS.icons.el(iconName, 18),
          window.FOSS.dom.el("div", { className: "stack-sm" }, [
            window.FOSS.dom.el("span", { className: "palette-item-title", text: r.title }),
            window.FOSS.dom.el("span", { className: "palette-item-desc", text: r.description || "" })
          ])
        ]),
        window.FOSS.dom.el("span", { className: "badge", text: r.category })
      ]);

      if (isSel) {
        activeEl = itemEl;
      }
      resultsList.appendChild(itemEl);
    });

    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Escape") {
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (currentResults.length > 0) {
        selectedIndex = (selectedIndex + 1) % currentResults.length;
        renderResults();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (currentResults.length > 0) {
        selectedIndex = (selectedIndex - 1 + currentResults.length) % currentResults.length;
        renderResults();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (currentResults[selectedIndex]) {
        selectItem(currentResults[selectedIndex]);
      }
    }
  }

  function selectItem(r) {
    close();
    window.FOSS.router.open(r.id);
  }

  window.FOSS.palette = {
    open: open,
    close: close,
    isOpen: function () { return isOpen; }
  };
})();
