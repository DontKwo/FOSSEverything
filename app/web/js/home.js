// Home view with hero search, categorized workspace tiles, and recent files.
window.FOSS = window.FOSS || {};

(function () {
  var selectedCategory = "All";
  var searchQuery = "";
  var NETWORK_TOOL_IDS = ["sherlock", "playlist"];
  var DEFAULT_APPS = [
    { id: "pdf", name: "PDF Tools", category: "Documents", description: "Merge, reorder, split, extract text, and password protect PDFs." },
    { id: "images", name: "Image Tools", category: "Visuals", description: "Convert formats, crop, resize, rotate, flip, remove background, and compress images." },
    { id: "ocr", name: "OCR Studio", category: "Documents", description: "Extract text from scans and images; create searchable PDFs completely offline." },
    { id: "resume", name: "Resume Builder", category: "Documents", description: "Build a master resume and check bullets and reorder sections to tailor per job." },
    { id: "playlist", name: "Playlist Converter", category: "Media", description: "100% offline M3U8/CSV/JSON playlist conversion with optional Spotify and YouTube sync." },
    { id: "converter", name: "File Converter", category: "Files & Storage", description: "Universal file converter: convert any document, image, media, 3D, or data file format into any other." },
    { id: "compressor", name: "File Compressor", category: "Files & Storage", description: "Centralized compression for PDF documents, images, video, audio, and archives." },
    { id: "metadata", name: "Metadata Tools", category: "Security & Network", description: "Inspect, edit, or remove image/PDF/office/audio/video metadata before sharing." },
    { id: "qr", name: "QR and Barcodes", category: "Utilities", description: "Generate custom offline QR codes and scan/decode barcodes from images and PDFs." },
    { id: "renamer", name: "Batch Renamer", category: "Files & Storage", description: "Rename files with search & replace, numbering, prefixes, casing, and undo safety." },
    { id: "unit_converter", name: "Unit Converter", category: "Data & Text", description: "Dimensional analysis across 30 physical categories and compound expressions." },
    { id: "data", name: "Data Studio", category: "Data & Text", description: "Format, minify, validate, convert, and query JSON, YAML, TOML, CSV, XML, and SQL." },
    { id: "markdown", name: "Markdown Preview", category: "Documents", description: "Live GitHub-flavored Markdown editor with instant side-by-side preview and HTML export." },
    { id: "palette", name: "Color Palette", category: "Visuals", description: "Extract dominant color palettes and sample exact pixel colors with mouse eyedropper." },
    { id: "collage", name: "Photo Collage", category: "Visuals", description: "Create customizable photo grid collages and side-by-side compositions." },
    { id: "model3d", name: "3D Model Studio", category: "Visuals", description: "Cut with planes, inspect geometry, repair mesh, scale, measure, and convert STL/OBJ/PLY/STEP." },
    { id: "text_tools", name: "Text Tools", category: "Data & Text", description: "Case conversion, word counter, readability analytics, grammar inspection, citations, and diff." },
    { id: "encoding", name: "Encoding / Decoding", category: "Data & Text", description: "Encode and decode text and files between Base64, URL, HTML entities, hex, and binary." },
    { id: "network_monitor", name: "Network Monitor", category: "Security & Network", description: "Watch live outbound connections by process, flag unknown destinations, and query history." },
    { id: "sherlock", name: "Sherlock Username Search", category: "Security & Network", description: "Check username availability across public websites (online utility)." },
    { id: "data_brokers", name: "Data Broker Remover", category: "Security & Network", description: "Local-first legal deletion & opt-out generator for 600+ data brokers." },
    { id: "svg_converter", name: "SVG Vectorizer", category: "Visuals", description: "Convert raster images and PDFs into clean multi-color SVG, AI, EPS, PDF, and DXF vectors." },
    { id: "archive", name: "Archive Studio", category: "Files & Storage", description: "Create, list, and extract ZIP, TAR, and TAR.GZ archives offline." },
    { id: "media", name: "Audio & Video", category: "Media", description: "Trim clips, extract MP3 audio, generate optional local Whisper subtitles, adjust speed, reverse, and create GIFs." },
  ];
  var allApps = DEFAULT_APPS.slice();

  function syncApps(baseList) {
    var map = {};
    (baseList || []).forEach(function (app) {
      map[app.id] = app;
    });

    if (window.FOSS && window.FOSS.router && window.FOSS.router.getRegisteredTools) {
      var registered = window.FOSS.router.getRegisteredTools();
      registered.forEach(function (t) {
        if (!map[t.id]) {
          map[t.id] = {
            id: t.id,
            name: t.title,
            category: t.category || "Utilities",
            description: t.description || ""
          };
        }
      });
    }

    allApps = Object.values(map);
  }


  function render(container) {
    container.replaceChildren();
    var page = window.FOSS.dom.el("div", { className: "page home-page", "data-testid": "home-view" });

    // Hero section
    var heroTitle = window.FOSS.dom.el("h1", {
      className: "home-hero-title",
      text: "FOSSEverything"
    });
    var heroSub = window.FOSS.dom.el("p", {
      className: "home-hero-sub",
      "data-testid": "home-hero-sub",
      text: allApps.length + " tools for PDFs, images, media, 3D models and data. Files stay on this computer."
    });
    var hero = window.FOSS.dom.el("div", { className: "home-hero stack-sm" }, [heroTitle, heroSub]);
    page.appendChild(hero);

    // Search bar
    var searchInput = window.FOSS.dom.el("input", {
      type: "search",
      className: "home-search-input",
      placeholder: "Search tools, keywords, or format extensions...",
      "data-testid": "home-search-input",
      "aria-label": "Search tools",
      value: searchQuery,
      onInput: function (e) {
        searchQuery = e.target.value.toLowerCase().trim();
        updateGrid();
      }
    });
    page.appendChild(searchInput);

    // Filters row: Category chips and Favorites-only switch
    var layout = window.FOSS.router.resolveSidebarLayout();
    var sectionNames = (layout.sections || [])
      .filter(function (s) {
        return s.id !== "sec_favorites" && (s.items || []).some(function (it) { return it.visible; });
      })
      .map(function (s) { return s.name; });
    var categories = ["All", "Favorites"].concat(sectionNames);

    if (categories.indexOf(selectedCategory) === -1) {
      selectedCategory = "All";
    }

    var filterRow = window.FOSS.dom.el('div', { className: 'row gap-2 flex-wrap mb-3' });
    categories.forEach(function (cat) {
      var chip = window.FOSS.dom.el('button', {
        title: cat,
        className: 'chip ' + (selectedCategory === cat ? 'active' : ''),
        text: cat,
        "aria-pressed": selectedCategory === cat ? "true" : "false",
        "data-testid": "home-filter-" + cat.toLowerCase().replace(/[^a-z0-9]/g, "-"),
        onClick: function () {
          selectedCategory = cat;
          Array.from(filterRow.children).forEach(function (child) {
            if (child.tagName === 'BUTTON') {
              var isActive = child.textContent === cat;
              child.className = 'chip ' + (isActive ? 'active' : '');
              child.setAttribute("aria-pressed", isActive ? "true" : "false");
            }
          });
          updateGrid();
        }
      });
      filterRow.appendChild(chip);
    });

    page.appendChild(filterRow);

    // Grid container
    var grid = window.FOSS.dom.el("div", { className: "grid-auto home-grid ui-rubber-scroll", "data-testid": "home-apps-grid" });
    page.appendChild(grid);

    // Recent files and outputs section
    var recentsContainer = window.FOSS.dom.el("div", { className: "stack home-recents", "data-testid": "home-recents-section" });
    page.appendChild(recentsContainer);

    container.appendChild(page);

    // Load apps and render grid
    syncApps(DEFAULT_APPS);
    updateGrid();
    window.FOSS.api("get_apps", {}).then(function (res) {
      if (res && res.ok && res.apps) {
        syncApps(res.apps);
        updateGrid();
      }
    });

    loadRecents(recentsContainer);
  }

  function matchesSearch(app) {
    if (!searchQuery) return true;
    var matchName = app.name.toLowerCase().indexOf(searchQuery) !== -1;
    var matchDesc = app.description.toLowerCase().indexOf(searchQuery) !== -1;
    var matchKw = app.keywords && app.keywords.some(function (k) { return k.toLowerCase().indexOf(searchQuery) !== -1; });
    return matchName || matchDesc || matchKw;
  }

  function updateGrid() {
    var grid = document.querySelector(".home-grid");
    if (!grid) return;
    grid.replaceChildren();

    var hideUnchecked = window.FOSS.store.get("hide_unchecked_on_home", false);
    var hiddenMap = {};
    var layout = (window.FOSS.router && window.FOSS.router.resolveSidebarLayout)
      ? window.FOSS.router.resolveSidebarLayout()
      : null;

    if (hideUnchecked && layout) {
      (layout.sections || []).forEach(function (section) {
        (section.items || []).forEach(function (item) {
          if (item.visible === false) hiddenMap[item.id] = true;
        });
      });
    }

    var isFavFilter = selectedCategory === "Favorites";
    var sectionToolIds = null;
    if (selectedCategory !== "All" && !isFavFilter && layout) {
      var targetSec = (layout.sections || []).find(function (section) {
        return section.name === selectedCategory;
      });
      if (targetSec) {
        sectionToolIds = {};
        (targetSec.items || []).forEach(function (item) {
          if (item.visible !== false) {
            sectionToolIds[item.id] = true;
          }
        });
      }
    }

    var filtered = allApps.filter(function (app) {
      if (hideUnchecked && hiddenMap[app.id]) return false;
      if (isFavFilter) return window.FOSS.store.isFavorite(app.id) && matchesSearch(app);
      if (selectedCategory !== "All") {
        if (sectionToolIds) {
          if (!sectionToolIds[app.id]) return false;
        } else if (app.category !== selectedCategory) {
          return false;
        }
      }
      return matchesSearch(app);
    });

    if (filtered.length === 0 && isFavFilter && !searchQuery) {
      grid.appendChild(window.FOSS.dom.el("div", {
        className: "empty",
        "data-testid": "home-empty-favorites"
      }, [
        window.FOSS.icons.el("star", 32),
        window.FOSS.dom.el("h3", { className: "empty-title", text: "No favorite tools yet" }),
        window.FOSS.dom.el("p", {
          className: "empty-desc",
          text: "Click the star on any tool card, or the star in the top bar while a tool is open, to pin it here."
        })
      ]));
      return;
    }

    if (filtered.length === 0) {
      grid.appendChild(window.FOSS.dom.el("div", {
        className: "empty",
        "data-testid": "home-empty-search"
      }, [
        window.FOSS.icons.el("search", 32),
        window.FOSS.dom.el("h3", { className: "empty-title", text: "No matching tools found" }),
        window.FOSS.dom.el("p", { className: "empty-desc", text: "Try clearing search filters or choosing another category." })
      ]));
      return;
    }

    filtered.forEach(function (app) {
      var isFav = window.FOSS.store.isFavorite(app.id);

      var starBtn = window.FOSS.dom.el("button", {
        className: "btn btn-icon btn-ghost btn-sm tile-fav-btn",
        "aria-label": isFav ? "Unfavorite " + app.name : "Favorite " + app.name,
        title: isFav ? "Remove favorite" : "Add to favorites",
        "data-testid": "home-card-star-" + app.id,
        onClick: function (e) {
          e.stopPropagation();
          window.FOSS.store.toggleFavorite(app.id);
        }
      }, [window.FOSS.dom.el("span", { className: "ui-icon-morph" }, [window.FOSS.icons.el(isFav ? "star_filled" : "star", 16)])]);

      var iconBox = window.FOSS.dom.el("div", { className: "tile-icon", "aria-hidden": "true" }, [
        window.FOSS.icons.el(app.id, 24)
      ]);

      var tileHead = window.FOSS.dom.el("div", { className: "row tile-head" }, [
        window.FOSS.dom.el("h3", { className: "tile-title", text: app.name }),
        starBtn
      ]);

      var tileDesc = window.FOSS.dom.el("p", {
        className: "tile-desc",
        text: app.description,
        title: app.description,
        "data-truncate-ok": "true"
      });

      var tileBody = window.FOSS.dom.el("div", { className: "tile-body" }, [
        tileHead,
        tileDesc
      ]);
      if (NETWORK_TOOL_IDS.indexOf(app.id) !== -1) {
        tileBody.appendChild(window.FOSS.dom.el("span", {
          className: "tile-net-badge",
          "data-testid": "home-tile-net-" + app.id,
          text: "Uses network"
        }));
      }

      var tile = window.FOSS.dom.el("div", {
        className: "card app-tile",
        role: "button",
        tabindex: "0",
        "data-testid": "home-tile-" + app.id,
        onClick: function () {
          window.FOSS.router.open(app.id);
        },
        onKeyDown: function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            window.FOSS.router.open(app.id);
          }
        }
      }, [iconBox, tileBody]);

      grid.appendChild(tile);
    });
  }

  function loadRecents(container) {
    window.FOSS.api("get_recents", {}).then(function (res) {
      if (!res || !res.ok) return;
      var files = res.recent_files || [];
      var outputs = res.recent_outputs || [];
      if (files.length === 0 && outputs.length === 0) return;

      container.replaceChildren();
      var recentsCard = window.FOSS.dom.el("div", { className: "card home-recents-card" });
      var title = window.FOSS.dom.el("h2", { className: "card-title", text: "Recent Files & Outputs" });
      recentsCard.appendChild(title);

      var listEl = window.FOSS.dom.el("div", { className: "file-list" });
      files.slice(0, 5).forEach(function (f) {
        var openBtn = window.FOSS.dom.el("button", {
          title: "Open",
          className: "btn btn-sm btn-secondary",
          text: "Open",
          "data-testid": "recent-open-btn",
          onClick: function () {
            window.FOSS.api("open_path", { path: f.path });
          }
        });
        var item = window.FOSS.dom.el("div", { className: "file-list-item" }, [
          window.FOSS.dom.el("div", { className: "stack-sm" }, [
            window.FOSS.dom.el("span", { className: "picker-name", text: f.name, title: f.name, "data-truncate-ok": "true" }),
            window.FOSS.dom.el("span", { className: "picker-path", text: f.folder, title: f.folder, "data-truncate-ok": "true" })
          ]),
          openBtn
        ]);
        listEl.appendChild(item);
      });
      recentsCard.appendChild(listEl);
      container.appendChild(recentsCard);
    });
  }

  window.addEventListener("foss:favorites-changed", function () {
    if (window.FOSS.router.getActiveView() === "home") updateGrid();
  });

  window.FOSS.home = {
    render: render
  };
})();

