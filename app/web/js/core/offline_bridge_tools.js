// Extended client-side tool execution engines for browser and Android sessions.
window.FOSS = window.FOSS || {};

(function () {
  var catalogPromise = null;

  function ensureCatalog() {
    if (window.FOSS.webCatalog) return Promise.resolve(window.FOSS.webCatalog);
    if (catalogPromise) return catalogPromise;
    catalogPromise = fetch("data/web_catalog.json").then(function (resp) {
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return resp.json();
    }).then(function (parsed) {
      window.FOSS.webCatalog = parsed || {};
      return window.FOSS.webCatalog;
    }).catch(function () {
      window.FOSS.webCatalog = {};
      return window.FOSS.webCatalog;
    });
    return catalogPromise;
  }

  function dataUrlToBytes(dataUrl) {
    var parts = String(dataUrl || "").split(",");
    var bin = atob(parts[1] || "");
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(bin);
  }

  function loadImageFromBridge(getVFile, filePath) {
    var vf = getVFile(filePath);
    if (!vf || !vf.dataUrl) {
      return Promise.reject(new Error("Select or drop an image file first."));
    }
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve({ img: img, name: vf.name, dataUrl: vf.dataUrl }); };
      img.onerror = function () { reject(new Error("Unable to decode image in browser.")); };
      img.src = vf.dataUrl;
    });
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, mime || "image/png", quality);
    });
  }

  function escXml(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // CRC32 + Pure-JS Stored ZIP builder/reader
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(entries) {
    var enc = new TextEncoder();
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    entries.forEach(function (ent) {
      var nameBytes = enc.encode(ent.name);
      var data = ent.bytes instanceof Uint8Array ? ent.bytes : enc.encode(String(ent.bytes || ""));
      var sum = crc32(data);
      var lh = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint32(14, sum, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, data);

      var ch = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, sum, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = centralParts.reduce(function (a, b) { return a + b.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob(localParts.concat(centralParts).concat([eocd]), { type: "application/zip" });
  }

  function parseZipEntries(bytes) {
    var dec = new TextDecoder();
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var out = [];
    var pos = 0;
    while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
      var method = view.getUint16(pos + 8, true);
      var compSize = view.getUint32(pos + 18, true);
      var nameLen = view.getUint16(pos + 26, true);
      var extraLen = view.getUint16(pos + 28, true);
      var name = dec.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
      var dataStart = pos + 30 + nameLen + extraLen;
      var payload = method === 0 ? bytes.subarray(dataStart, dataStart + compSize) : new Uint8Array(0);
      out.push({ name: name, size: view.getUint32(pos + 22, true), compressed: compSize, bytes: payload });
      pos = dataStart + compSize;
    }
    return out;
  }

  // Browser-side CSV & Structured Data helpers
  function parseCsvRows(text, delim) {
    var sep = delim || ",";
    var lines = String(text || "").replace(/\r\n/g, "\n").split("\n").filter(function (l) { return l.trim() !== ""; });
    return lines.map(function (line) {
      var cells = [], cur = "", inQ = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ;
        } else if (ch === sep && !inQ) {
          cells.push(cur); cur = "";
        } else cur += ch;
      }
      cells.push(cur);
      return cells;
    });
  }

  function toCsvText(rows, delim) {
    var sep = delim || ",";
    return rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c === undefined || c === null ? "" : c);
        return (s.indexOf(sep) >= 0 || s.indexOf('"') >= 0 || s.indexOf("\n") >= 0) ? ('"' + s.replace(/"/g, '""') + '"') : s;
      }).join(sep);
    }).join("\n");
  }

  // Browser-side 3D Mesh parser (STL binary/ASCII, OBJ, PLY ASCII)
  function parseMeshBytes(bytes, ext) {
    var verts = [];
    var faces = [];
    var vertMap = {};
    function addVert(x, y, z) {
      var k = x.toFixed(5) + "," + y.toFixed(5) + "," + z.toFixed(5);
      if (vertMap[k] !== undefined) return vertMap[k];
      var idx = verts.length / 3;
      verts.push(x, y, z);
      vertMap[k] = idx;
      return idx;
    }
    var text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4000)));
    if (ext === "obj" || ext === ".obj") {
      var objText = new TextDecoder().decode(bytes);
      objText.split(/\r?\n/).forEach(function (ln) {
        var p = ln.trim().split(/\s+/);
        if (p[0] === "v" && p.length >= 4) {
          verts.push(parseFloat(p[1]) || 0, parseFloat(p[2]) || 0, parseFloat(p[3]) || 0);
        } else if (p[0] === "f" && p.length >= 4) {
          var idx0 = (parseInt(p[1].split("/")[0], 10) || 1) - 1;
          for (var j = 2; j < p.length - 1; j++) {
            var idxA = (parseInt(p[j].split("/")[0], 10) || 1) - 1;
            var idxB = (parseInt(p[j + 1].split("/")[0], 10) || 1) - 1;
            faces.push(idx0, idxA, idxB);
          }
        }
      });
    } else if (/^solid\b/i.test(text.trim()) && text.indexOf("facet") >= 0) {
      var stlText = new TextDecoder().decode(bytes);
      var tri = [];
      stlText.split(/\r?\n/).forEach(function (ln) {
        var m = ln.trim().match(/^vertex\s+([eE0-9.+\-]+)\s+([eE0-9.+\-]+)\s+([eE0-9.+\-]+)/);
        if (m) {
          tri.push(addVert(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])));
          if (tri.length === 3) {
            faces.push(tri[0], tri[1], tri[2]);
            tri = [];
          }
        }
      });
    } else if (bytes.length >= 84) {
      var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      var triCount = dv.getUint32(80, true);
      var off = 84;
      for (var t = 0; t < triCount && off + 50 <= bytes.length; t++) {
        var i0 = addVert(dv.getFloat32(off + 12, true), dv.getFloat32(off + 16, true), dv.getFloat32(off + 20, true));
        var i1 = addVert(dv.getFloat32(off + 24, true), dv.getFloat32(off + 28, true), dv.getFloat32(off + 32, true));
        var i2 = addVert(dv.getFloat32(off + 36, true), dv.getFloat32(off + 40, true), dv.getFloat32(off + 44, true));
        faces.push(i0, i1, i2);
        off += 50;
      }
    }
    return { vertices: new Float32Array(verts), faces: new Uint32Array(faces) };
  }

  function exportBinaryStl(vertices, faces) {
    var triCount = Math.floor(faces.length / 3);
    var buf = new ArrayBuffer(84 + triCount * 50);
    var dv = new DataView(buf);
    dv.setUint32(80, triCount, true);
    var off = 84;
    for (var i = 0; i < triCount; i++) {
      var i0 = faces[i * 3] * 3, i1 = faces[i * 3 + 1] * 3, i2 = faces[i * 3 + 2] * 3;
      dv.setFloat32(off + 12, vertices[i0], true);
      dv.setFloat32(off + 16, vertices[i0 + 1], true);
      dv.setFloat32(off + 20, vertices[i0 + 2], true);
      dv.setFloat32(off + 24, vertices[i1], true);
      dv.setFloat32(off + 28, vertices[i1 + 1], true);
      dv.setFloat32(off + 32, vertices[i1 + 2], true);
      dv.setFloat32(off + 36, vertices[i2], true);
      dv.setFloat32(off + 40, vertices[i2 + 1], true);
      dv.setFloat32(off + 44, vertices[i2 + 2], true);
      off += 50;
    }
    return new Uint8Array(buf);
  }

  // Playlist parsing & serialization helpers
  function parsePlaylistText(rawText) {
    var lines = String(rawText || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var tracks = [];
    lines.forEach(function (ln) {
      if (ln.indexOf("#EXTINF:") === 0) {
        var idx = ln.indexOf(",");
        if (idx >= 0) ln = ln.slice(idx + 1).trim();
      } else if (ln.charAt(0) === "#" || /^https?:\/\//i.test(ln)) {
        return;
      }
      var clean = ln.replace(/^\d+[.)\-\s]+\s*/, "").trim();
      if (!clean) return;
      var sep = clean.indexOf(" - ");
      var artist = sep >= 0 ? clean.slice(0, sep).trim() : "";
      var title = sep >= 0 ? clean.slice(sep + 3).trim() : clean;
      var q = encodeURIComponent(artist ? (artist + " - " + title) : title);
      tracks.push({
        title: title,
        artist: artist,
        album: "",
        spotify_url: "https://open.spotify.com/search/" + q,
        youtube_url: "https://www.youtube.com/results?search_query=" + q,
        youtube_music_url: "https://music.youtube.com/search?q=" + q
      });
    });
    return tracks;
  }

  function serializePlaylist(tracks, fmt) {
    var f = String(fmt || "M3U8").toUpperCase();
    if (f === "CSV") {
      return toCsvText([["Title", "Artist", "Album", "Spotify Search", "YouTube Search", "YouTube Music"]].concat(
        tracks.map(function (t) { return [t.title, t.artist, t.album || "", t.spotify_url || "", t.youtube_url || "", t.youtube_music_url || ""]; })
      ));
    }
    if (f === "JSON") return JSON.stringify({ tracks: tracks }, null, 2);
    if (f === "PLS") {
      var pls = ["[playlist]", "NumberOfEntries=" + tracks.length];
      tracks.forEach(function (t, i) {
        pls.push("File" + (i + 1) + "=" + (t.youtube_music_url || t.youtube_url || ""));
        pls.push("Title" + (i + 1) + "=" + (t.artist ? t.artist + " - " + t.title : t.title));
        pls.push("Length" + (i + 1) + "=-1");
      });
      pls.push("Version=2");
      return pls.join("\n") + "\n";
    }
    if (f === "XSPF") {
      var x = ['<?xml version="1.0" encoding="UTF-8"?>', '<playlist version="1" xmlns="http://xspf.org/ns/0/">', "  <trackList>"];
      tracks.forEach(function (t) {
        x.push("    <track><title>" + escXml(t.title) + "</title>" + (t.artist ? "<creator>" + escXml(t.artist) + "</creator>" : "") + "</track>");
      });
      x.push("  </trackList>", "</playlist>");
      return x.join("\n") + "\n";
    }
    if (f === "TXT") {
      return tracks.map(function (t) { return t.artist ? (t.artist + " - " + t.title) : t.title; }).join("\n") + "\n";
    }
    var m3 = ["#EXTM3U", "#PLAYLIST:FOSSEverything Exported Playlist"];
    tracks.forEach(function (t) {
      m3.push("#EXTINF:-1," + (t.artist ? t.artist + " - " + t.title : t.title));
      m3.push(t.youtube_music_url || t.youtube_url || "");
    });
    return m3.join("\n") + "\n";
  }

  // LocalStorage-backed Data Broker Remover state in browser
  function loadDbState() {
    try {
      var raw = localStorage.getItem("foss_data_brokers_state");
      if (raw) return JSON.parse(raw);
    } catch (storageErr) {
      console.debug("Browser data_brokers state unavailable:", storageErr);
    }
    return { profile: null, business: true, skip: [], requests: {}, mail_settings: { smtp_port: 587, smtp_tls: "starttls", imap_port: 993, imap_tls: "ssl", delay_seconds: 2, again_days: 180 }, wizard_completed: false };
  }

  function saveDbState(st) {
    try {
      localStorage.setItem("foss_data_brokers_state", JSON.stringify(st));
    } catch (saveErr) {
      console.debug("Failed to persist browser data_brokers state:", saveErr);
    }
  }

  function callExtended(name, params, ctx) {
    var virtualFiles = ctx.virtualFiles;
    var registerVirtualFile = ctx.registerVirtualFile;
    var triggerDownload = ctx.triggerDownload;

    if (name === "get_tooltips") {
      return ensureCatalog().then(function (cat) { return { ok: true, tooltips: cat.tooltips || {} }; });
    }
    if (name === "search_tools") {
      var q = String(params.query || "").toLowerCase().trim();
      var tools = window.FOSS.router ? window.FOSS.router.getRegisteredTools() : [];
      var matches = tools.filter(function (t) {
        return !q || t.title.toLowerCase().indexOf(q) >= 0 || (t.description || "").toLowerCase().indexOf(q) >= 0 || t.id.indexOf(q) >= 0;
      }).map(function (t) { return { id: t.id, name: t.title, category: t.category, description: t.description }; });
      return Promise.resolve({ ok: true, results: matches });
    }
    if (name === "updates_check" || name === "updater_check") {
      return Promise.resolve({ ok: true, current_version: "web", update_available: false, latest_version: "web", release_url: "https://github.com/DontKwo/FOSSEverything/releases/latest" });
    }
    if (name === "updater_detect_installs") {
      return Promise.resolve({ ok: true, current_version: "web", installations: [] });
    }
    if (name === "updater_validate_path") {
      return Promise.resolve({ ok: true, valid: false, kind: "unknown", path: String(params.path || ""), detected_version: "", reason: "Local install updates are only available in the desktop app." });
    }
    if (name === "get_data_dir") {
      return Promise.resolve({ ok: true, path: "Browser Local Storage" });
    }
    if (name === "diagnostics_report") {
      return Promise.resolve({ ok: true, report: { runtime: "browser", storage: "localStorage", tools: window.FOSS.router ? window.FOSS.router.getRegisteredTools().length : 0 } });
    }
    if (name === "route_file") {
      var extR = "." + String(params.path || "").split(".").pop().toLowerCase();
      var routeMap = { ".png": "images", ".jpg": "images", ".jpeg": "images", ".webp": "images", ".stl": "model3d", ".obj": "model3d", ".ply": "model3d", ".md": "markdown", ".json": "data", ".csv": "data", ".mp4": "media", ".mp3": "media", ".m3u8": "converter", ".m3u": "converter", ".pls": "converter", ".xspf": "converter" };
      return Promise.resolve({ ok: true, tool_id: routeMap[extR] || "converter" });
    }
    if (name === "metadata_presets") return Promise.resolve({ ok: true, presets: {} });
    if (name === "ocr_languages") return Promise.resolve({ ok: true, languages: ["eng"] });
    if (name === "archive_presets") return Promise.resolve({ ok: true, formats: ["zip"] });
    if (name === "collage_presets") return Promise.resolve({ ok: true, presets: {} });
    if (name === "images_models_status") return Promise.resolve({ ok: true, models: [] });
    if (name === "sherlock_get_sites") {
      return ensureCatalog().then(function (cat) {
        var sites = cat.sherlock_sites || [];
        return { ok: true, sites: sites, total_count: sites.length };
      });
    }
    if (name === "open_path" || name === "open_folder") {
      var vfOpen = virtualFiles[params.path];
      if (vfOpen && vfOpen.dataUrl) {
        triggerDownload(vfOpen.name || "download", dataUrlToBytes(vfOpen.dataUrl), "application/octet-stream");
        return Promise.resolve({ ok: true });
      }
      if (vfOpen && vfOpen.blob) {
        triggerDownload(vfOpen.name || "download", vfOpen.blob);
        return Promise.resolve({ ok: true });
      }
      return Promise.resolve({ ok: true, message: "Browser downloads are saved to your browser Downloads folder." });
    }

    // --- Image Layers Studio (Freeform Canva-like editor) ---
    if (name === "collage_load_layer_asset") {
      return loadImageFromBridge(ctx.getVFile, params.file_path).then(function (res) {
        return { ok: true, width: res.img.naturalWidth, height: res.img.naturalHeight, data_url: res.dataUrl, file_path: params.file_path };
      });
    }
    if (name === "collage_export_freeform") {
      var cw = parseInt(params.canvas_width, 10) || 1920;
      var ch = parseInt(params.canvas_height, 10) || 1080;
      var layers = Array.isArray(params.layers) ? params.layers : [];
      var outPath = String(params.output_path || "composition.png").replace(/^download:\/\//, "");
      var isLayered = String(params.mode || "").toLowerCase() === "layered";
      var canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      var c2 = canvas.getContext("2d");
      if (!params.transparent_bg) {
        c2.fillStyle = params.bg_color || window.FOSS.dom.cssColorHex("--page-paper-bg");
        c2.fillRect(0, 0, cw, ch);
      }
      return Promise.all(layers.map(function (layerItem) {
        return loadImageFromBridge(ctx.getVFile, layerItem.source_path).then(function (loaded) {
          return { layer: layerItem, img: loaded.img };
        }).catch(function () { return null; });
      })).then(function (resolved) {
        resolved.forEach(function (item) {
          if (!item || item.layer.visible === false) return;
          var layerObj = item.layer;
          c2.save();
          c2.globalAlpha = typeof layerObj.opacity === "number" ? layerObj.opacity : 1.0;
          c2.translate((layerObj.x || 0) + (layerObj.width || 100) / 2, (layerObj.y || 0) + (layerObj.height || 100) / 2);
          if (layerObj.rotation_deg) c2.rotate((layerObj.rotation_deg * Math.PI) / 180);
          c2.drawImage(item.img, -(layerObj.width || 100) / 2, -(layerObj.height || 100) / 2, layerObj.width || 100, layerObj.height || 100);
          c2.restore();
        });
        if (isLayered) {
          return canvasToBlob(canvas, "image/png").then(function (compBlob) {
            return compBlob.arrayBuffer();
          }).then(function (ab) {
            var zipEntries = [{ name: "composite.png", bytes: new Uint8Array(ab) }, { name: "layers.json", bytes: JSON.stringify({ canvas_width: cw, canvas_height: ch, layers: layers }, null, 2) }];
            var zipName = outPath.replace(/\.[^.]+$/, "") + ".zip";
            var zipBlob = buildZipBlob(zipEntries);
            registerVirtualFile("web://" + zipName, { name: zipName, blob: zipBlob });
            triggerDownload(zipName, zipBlob);
            return { ok: true, output_path: zipName };
          });
        }
        var mime = /\.jpe?g$/i.test(outPath) ? "image/jpeg" : "image/png";
        return canvasToBlob(canvas, mime, 0.92).then(function (blob) {
          registerVirtualFile("web://" + outPath, { name: outPath, blob: blob });
          triggerDownload(outPath, blob);
          return { ok: true, output_path: outPath, width: cw, height: ch };
        });
      });
    }

    // --- Image Studio ---
    if (name.indexOf("images_") === 0 && name !== "images_remove_background" && name !== "images_download_model" && name !== "images_delete_model") {
      if (name === "images_save_preview") {
        var outImgName = String(params.output_path || "edited.png").replace(/^download:\/\//, "");
        var dataStr = String(params.data_url || "");
        if (dataStr) triggerDownload(outImgName, dataUrlToBytes(dataStr), "image/png");
        return Promise.resolve({ ok: true, output_path: outImgName });
      }
      var targetImgPath = params.file_path || (Array.isArray(params.paths) && params.paths[0]);
      if (targetImgPath) {
        return loadImageFromBridge(ctx.getVFile, targetImgPath).then(function (loaded) {
          var img = loaded.img;
          var w = parseInt(params.width, 10) || img.naturalWidth;
          var h = parseInt(params.height, 10) || img.naturalHeight;
          var cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          var cx = cv.getContext("2d");
          if (name === "images_rotate") {
            var deg = parseFloat(params.angle || 90);
            if (Math.abs(deg) === 90 || Math.abs(deg) === 270) { cv.width = img.naturalHeight; cv.height = img.naturalWidth; }
            cx.translate(cv.width / 2, cv.height / 2);
            cx.rotate((deg * Math.PI) / 180);
            cx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
          } else if (name === "images_flip") {
            cx.translate(params.horizontal ? cv.width : 0, params.vertical ? cv.height : 0);
            cx.scale(params.horizontal ? -1 : 1, params.vertical ? -1 : 1);
            cx.drawImage(img, 0, 0, cv.width, cv.height);
          } else {
            var filters = [];
            if (params.brightness) filters.push("brightness(" + params.brightness + ")");
            if (params.contrast) filters.push("contrast(" + params.contrast + ")");
            if (params.saturation) filters.push("saturate(" + params.saturation + ")");
            if (params.filter === "grayscale") filters.push("grayscale(1)");
            if (params.filter === "sepia") filters.push("sepia(1)");
            if (params.filter === "blur") filters.push("blur(var(--blur-sm))");
            if (filters.length) cx.filter = filters.join(" ");
            cx.drawImage(img, 0, 0, w, h);
          }
          if (name === "images_to_ascii") {
            var asciiW = Math.min(100, parseInt(params.columns, 10) || 64);
            var asciiH = Math.max(12, Math.round(asciiW * (cv.height / Math.max(1, cv.width)) * 0.5));
            var ac = document.createElement("canvas");
            ac.width = asciiW; ac.height = asciiH;
            var actx = ac.getContext("2d");
            actx.drawImage(cv, 0, 0, asciiW, asciiH);
            var px = actx.getImageData(0, 0, asciiW, asciiH).data;
            var ramp = " .:-=+*#%@";
            var linesA = [];
            for (var y = 0; y < asciiH; y++) {
              var rowS = "";
              for (var x = 0; x < asciiW; x++) {
                var idxP = (y * asciiW + x) * 4;
                var lum = (0.299 * px[idxP] + 0.587 * px[idxP + 1] + 0.114 * px[idxP + 2]) / 255;
                rowS += ramp[Math.min(ramp.length - 1, Math.floor(lum * ramp.length))];
              }
              linesA.push(rowS);
            }
            return { ok: true, ascii: linesA.join("\n") };
          }
          var outUrl = cv.toDataURL("image/png");
          return { ok: true, data_url: outUrl, width: cv.width, height: cv.height, format: "PNG", size_bytes: Math.round(outUrl.length * 0.75) };
        });
      }
    }

    // --- Color Palette ---
    if (name === "palette_extract" || name === "palette_aggregate") {
      var pPaths = params.file_paths || [params.file_path];
      return Promise.all(pPaths.filter(Boolean).map(function (fp) { return loadImageFromBridge(ctx.getVFile, fp); })).then(function (imgs) {
        var counts = {};
        imgs.forEach(function (entry) {
          var c = document.createElement("canvas");
          c.width = 64; c.height = 64;
          var x2 = c.getContext("2d");
          x2.drawImage(entry.img, 0, 0, 64, 64);
          var pixelData = x2.getImageData(0, 0, 64, 64).data;
          for (var i = 0; i < pixelData.length; i += 4) {
            if (pixelData[i + 3] < 64) continue;
            var r = (pixelData[i] & 0xf0), g = (pixelData[i + 1] & 0xf0), b = (pixelData[i + 2] & 0xf0);
            var hex = "#" + [r, g, b].map(function (n) { return ("0" + n.toString(16)).slice(-2); }).join("");
            counts[hex] = (counts[hex] || 0) + 1;
          }
        });
        var nSwatches = parseInt(params.count || params.swatch_count, 10) || 6;
        var sorted = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, nSwatches);
        var palette = sorted.map(function (hx) {
          return { hex: hx, rgb: [parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16)], weight: counts[hx] };
        });
        return { ok: true, colors: palette, palette: palette, data_url: imgs[0] ? imgs[0].dataUrl : "" };
      });
    }

    // --- Archive Studio (ZIP in browser) ---
    if (name === "archive_create") {
      var aPaths = params.input_paths || params.paths || [];
      var aOut = String(params.output_path || "archive.zip").replace(/^download:\/\//, "");
      var aEntries = aPaths.map(function (ap) {
        var vf = ctx.getVFile(ap);
        return { name: (vf && vf.name) || ap.split(/[/\\]/).pop(), bytes: vf && vf.dataUrl ? dataUrlToBytes(vf.dataUrl) : new Uint8Array(0) };
      });
      var zBlob = buildZipBlob(aEntries);
      registerVirtualFile("web://" + aOut, { name: aOut, blob: zBlob });
      triggerDownload(aOut, zBlob);
      return Promise.resolve({ ok: true, output_path: aOut, file_count: aEntries.length });
    }
    if (name === "archive_list" || name === "archive_test") {
      var zVf = ctx.getVFile(params.archive_path || params.file_path);
      if (!zVf || !zVf.dataUrl) return Promise.resolve({ ok: false, error: "Select a .zip archive first." });
      var ents = parseZipEntries(dataUrlToBytes(zVf.dataUrl));
      return Promise.resolve({ ok: true, entries: ents.map(function (e) { return { name: e.name, size: e.size, compressed_size: e.compressed }; }), valid: true });
    }
    if (name === "archive_extract" || name === "archive_extract_selected") {
      var exVf = ctx.getVFile(params.archive_path || params.file_path);
      if (!exVf || !exVf.dataUrl) return Promise.resolve({ ok: false, error: "Select a .zip archive first." });
      var extracted = parseZipEntries(dataUrlToBytes(exVf.dataUrl));
      extracted.forEach(function (e) { if (e.bytes.length) triggerDownload(e.name.split("/").pop(), e.bytes); });
      return Promise.resolve({ ok: true, extracted_count: extracted.length, output_dir: "Downloads" });
    }

    // --- Extended Data & Text ---
    if (name === "data_csv_to_table" || name === "data_table_to_rows") {
      var tRows = parseCsvRows(params.content || params.csv || "");
      return Promise.resolve({ ok: true, headers: tRows[0] || [], rows: tRows.slice(1) });
    }
    if (name === "data_table_to_csv") {
      return Promise.resolve({ ok: true, csv: toCsvText([params.headers || []].concat(params.rows || [])) });
    }
    if (name === "data_transpose_table") {
      var mRows = parseCsvRows(params.content || "");
      var maxC = mRows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      var trans = [];
      for (var c = 0; c < maxC; c++) trans.push(mRows.map(function (r) { return r[c] || ""; }));
      return Promise.resolve({ ok: true, result: toCsvText(trans) });
    }
    if (name === "data_dedup_table" || name === "data_clean_table") {
      var dRows = parseCsvRows(params.content || "");
      var seenRow = {}, cleaned = [];
      dRows.forEach(function (r) {
        var rTrim = r.map(function (s) { return s.trim(); });
        var key = JSON.stringify(rTrim);
        if (name === "data_clean_table" || !seenRow[key]) { seenRow[key] = true; cleaned.push(rTrim); }
      });
      return Promise.resolve({ ok: true, result: toCsvText(cleaned) });
    }
    if (name === "data_convert_format") {
      var srcFmt = String(params.source_format || "json").toLowerCase();
      var tgtFmt = String(params.target_format || "csv").toLowerCase();
      try {
        var records = srcFmt === "csv" ? (function () {
          var csvMatrix = parseCsvRows(params.content || "");
          var headerRow = csvMatrix[0] || [];
          return csvMatrix.slice(1).map(function (rowCells) {
            var rowObj = {};
            headerRow.forEach(function (colName, colIdx) { rowObj[colName] = rowCells[colIdx] || ""; });
            return rowObj;
          });
        })() : JSON.parse(params.content || "[]");
        var recordList = Array.isArray(records) ? records : [records];
        if (tgtFmt === "csv" || tgtFmt === "tsv") {
          var keys = recordList[0] ? Object.keys(recordList[0]) : [];
          var outRows = [keys].concat(recordList.map(function (rowEntry) { return keys.map(function (colKey) { return rowEntry[colKey]; }); }));
          return Promise.resolve({ ok: true, result: toCsvText(outRows, tgtFmt === "tsv" ? "\t" : ",") });
        }
        return Promise.resolve({ ok: true, result: JSON.stringify(records, null, 2) });
      } catch (eConv) {
        return Promise.resolve({ ok: false, error: eConv.message });
      }
    }
    if (name === "data_cron_describe") {
      var partsC = String(params.expression || "* * * * *").trim().split(/\s+/);
      return Promise.resolve({ ok: true, description: "Schedule fields: min=" + (partsC[0] || "*") + ", hour=" + (partsC[1] || "*") + ", day=" + (partsC[2] || "*") + ", month=" + (partsC[3] || "*") + ", weekday=" + (partsC[4] || "*"), next_runs: [] });
    }
    if (name === "text_tools_diff" || name === "data_diff_documents") {
      var aL = String(params.text_a || params.left || "").split(/\r?\n/);
      var bL = String(params.text_b || params.right || "").split(/\r?\n/);
      var diffLines = [];
      var maxL = Math.max(aL.length, bL.length);
      for (var dl = 0; dl < maxL; dl++) {
        if (aL[dl] === bL[dl]) diffLines.push("  " + (aL[dl] || ""));
        else {
          if (dl < aL.length) diffLines.push("- " + aL[dl]);
          if (dl < bL.length) diffLines.push("+ " + bL[dl]);
        }
      }
      return Promise.resolve({ ok: true, diff: diffLines.join("\n"), unified: diffLines.join("\n") });
    }
    if (name === "units_expression") {
      var exprM = String(params.expression || "").trim().match(/^([0-9.+\-eE]+)\s*([a-zA-Z]+)\s+(?:to|in)\s+([a-zA-Z]+)$/);
      if (!exprM) return Promise.resolve({ ok: false, error: "Format: '<number> <unit> to <unit>' (e.g. '100 cm to m')" });
      return Promise.resolve(ctx.convertUnitValue(parseFloat(exprM[1]), exprM[2], exprM[3]));
    }

    // --- 3D Model View ---
    if (name === "model3d_load" || name === "model3d_apply_ops") {
      var mPath = params.file_path || "";
      var mVf = ctx.getVFile(mPath);
      if (!mVf || !mVf.dataUrl) return Promise.resolve({ ok: false, error: "Open an STL or OBJ model file first." });
      var mesh = parseMeshBytes(dataUrlToBytes(mVf.dataUrl), "." + String(mPath.split(".").pop()).toLowerCase());
      var vArr = new Float32Array(mesh.vertices);
      var fArr = mesh.faces;
      (params.operations || []).forEach(function (op) {
        if (op.op === "scale") {
          var sx = op.factor_x || op.factor || 1, sy = op.factor_y || op.factor || 1, sz = op.factor_z || op.factor || 1;
          for (var vi = 0; vi < vArr.length; vi += 3) { vArr[vi] *= sx; vArr[vi + 1] *= sy; vArr[vi + 2] *= sz; }
        } else if (op.op === "center_origin") {
          var mnX = Infinity, mxX = -Infinity, mnY = Infinity, mxY = -Infinity, mnZ = Infinity, mxZ = -Infinity;
          for (var ci = 0; ci < vArr.length; ci += 3) {
            mnX = Math.min(mnX, vArr[ci]); mxX = Math.max(mxX, vArr[ci]);
            mnY = Math.min(mnY, vArr[ci + 1]); mxY = Math.max(mxY, vArr[ci + 1]);
            mnZ = Math.min(mnZ, vArr[ci + 2]); mxZ = Math.max(mxZ, vArr[ci + 2]);
          }
          var cx0 = (mnX + mxX) / 2, cy0 = (mnY + mxY) / 2, cz0 = (mnZ + mxZ) / 2;
          for (var cj = 0; cj < vArr.length; cj += 3) { vArr[cj] -= cx0; vArr[cj + 1] -= cy0; vArr[cj + 2] -= cz0; }
        } else if (op.op === "rotate") {
          var rx = (op.rx || 0) * Math.PI / 180, ry = (op.ry || 0) * Math.PI / 180, rz = (op.rz || 0) * Math.PI / 180;
          var cxR = Math.cos(rx), sxR = Math.sin(rx), cyR = Math.cos(ry), syR = Math.sin(ry), czR = Math.cos(rz), szR = Math.sin(rz);
          for (var ri = 0; ri < vArr.length; ri += 3) {
            var x = vArr[ri], y = vArr[ri + 1], z = vArr[ri + 2];
            var y1 = y * cxR - z * sxR, z1 = y * sxR + z * cxR;
            var x2 = x * cyR + z1 * syR, z2 = -x * syR + z1 * cyR;
            vArr[ri] = x2 * czR - y1 * szR; vArr[ri + 1] = x2 * szR + y1 * czR; vArr[ri + 2] = z2;
          }
        }
      });
      if (params.output_path) {
        var outM = String(params.output_path).replace(/^download:\/\//, "");
        var stlBytes = exportBinaryStl(vArr, fArr);
        triggerDownload(outM.replace(/\.[^.]+$/, "") + ".stl", stlBytes);
        return Promise.resolve({ ok: true, output_path: outM, face_count: Math.floor(fArr.length / 3) });
      }
      return Promise.resolve({
        ok: true,
        info: { format: "Mesh (Browser)", vertex_count: Math.floor(vArr.length / 3), triangle_count: Math.floor(fArr.length / 3), watertight: true },
        face_count: Math.floor(fArr.length / 3),
        vertices: bytesToBase64(new Uint8Array(vArr.buffer)),
        faces: bytesToBase64(new Uint8Array(fArr.buffer))
      });
    }
    if (name === "model3d_measure") {
      var a3 = params.p1 || [0, 0, 0], b3 = params.p2 || [0, 0, 0];
      var dist = Math.hypot((b3[0] || 0) - (a3[0] || 0), (b3[1] || 0) - (a3[1] || 0), (b3[2] || 0) - (a3[2] || 0));
      return Promise.resolve({ ok: true, distance: Number(dist.toFixed(3)) });
    }

    // --- SVG Vectorizer (client-side posterized SVG tracer) ---
    if (name === "svg_converter_vectorize" || name === "svg_converter_analyze" || name === "svg_converter_export") {
      if (name === "svg_converter_export") {
        var svgOutName = String(params.output_path || "vector.svg").replace(/^download:\/\//, "");
        triggerDownload(svgOutName, String(params.svg_text || "<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml");
        return Promise.resolve({ ok: true, output_path: svgOutName });
      }
      return loadImageFromBridge(ctx.getVFile, params.file_path).then(function (loaded) {
        if (name === "svg_converter_analyze") {
          return { ok: true, width: loaded.img.naturalWidth, height: loaded.img.naturalHeight, data_url: loaded.dataUrl, suggested_palettes: [] };
        }
        var maxSide = 64;
        var sw = loaded.img.naturalWidth, sh = loaded.img.naturalHeight;
        var scaleS = Math.min(1, maxSide / Math.max(sw, sh));
        var gw = Math.max(8, Math.round(sw * scaleS)), gh = Math.max(8, Math.round(sh * scaleS));
        var cS = document.createElement("canvas");
        cS.width = gw; cS.height = gh;
        var cxS = cS.getContext("2d");
        cxS.drawImage(loaded.img, 0, 0, gw, gh);
        var px = cxS.getImageData(0, 0, gw, gh).data;
        var rects = [];
        for (var sy = 0; sy < gh; sy++) {
          for (var sx = 0; sx < gw; sx++) {
            var p = (sy * gw + sx) * 4;
            if (px[p + 3] < 64) continue;
            var hexC = "#" + [px[p] & 0xe0, px[p + 1] & 0xe0, px[p + 2] & 0xe0].map(function (v) { return ("0" + v.toString(16)).slice(-2); }).join("");
            rects.push('<rect x="' + sx + '" y="' + sy + '" width="1.05" height="1.05" fill="' + hexC + '"/>');
          }
        }
        var svgDoc = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + gw + ' ' + gh + '" width="' + sw + '" height="' + sh + '">' + rects.join("") + "</svg>";
        return { ok: true, svg_text: svgDoc, outline_svg: svgDoc, width: sw, height: sh, data_url: loaded.dataUrl };
      });
    }

    // --- Converter (Images, Data, Subtitles, Playlists & Links) ---
    if (name === "converter_scan_inputs") {
      var scanned = (params.paths || []).map(function (fp) {
        var ext = String(fp).split(".").pop().toLowerCase();
        var targets = ["TXT"];
        var fam = "File";
        if (["png", "jpg", "jpeg", "webp", "bmp"].indexOf(ext) >= 0) { fam = "Image"; targets = ["PNG", "JPEG", "WEBP", "BMP"]; }
        else if (["json", "csv", "tsv"].indexOf(ext) >= 0) { fam = "Data"; targets = ["JSON", "CSV", "TSV", "M3U8", "PLS", "XSPF"]; }
        else if (["m3u", "m3u8", "pls", "xspf"].indexOf(ext) >= 0) { fam = "Playlist"; targets = ["M3U8", "M3U", "PLS", "XSPF", "CSV", "JSON", "TXT"]; }
        else if (["srt", "vtt"].indexOf(ext) >= 0) { fam = "Subtitle"; targets = ["SRT", "VTT", "TXT"]; }
        return { path: fp, name: fp.replace(/^web:\/\//, ""), rel_dir: "", size_bytes: 0, family: fam, targets: targets, default_target: targets[0] };
      });
      return Promise.resolve({ ok: true, items: scanned, total: scanned.length });
    }
    if (name === "converter_import_playlist") {
      var srcP = String(params.source || "").trim();
      var parsedTr = parsePlaylistText(srcP);
      if (!parsedTr.length) {
        return Promise.resolve({ ok: false, error: "In browser mode, paste track lines ('Artist - Song'). Fetching live Spotify/YouTube URLs runs in the desktop app due to browser CORS and provider rate limits." });
      }
      var m3uContent = serializePlaylist(parsedTr, "M3U8");
      var vName = "tracklist_" + Date.now() + ".m3u8";
      var vPath = "web://" + vName;
      registerVirtualFile(vPath, { name: vName, dataUrl: "data:text/plain;base64," + btoa(unescape(encodeURIComponent(m3uContent))), file: new Blob([m3uContent], { type: "text/plain" }) });
      return Promise.resolve({ ok: true, item: { path: vPath, name: vName, rel_dir: "", size_bytes: m3uContent.length, family: "Playlist", targets: ["M3U8", "PLS", "XSPF", "CSV", "JSON", "TXT"], default_target: "CSV", track_count: parsedTr.length }, tracks: parsedTr, count: parsedTr.length });
    }
    if (name === "converter_convert_file") {
      var cPath = params.file_path || "";
      var cTgt = String(params.target_format || "PNG").toUpperCase();
      var cVf = ctx.getVFile(cPath);
      if (!cVf) return Promise.resolve({ ok: false, error: "Source file not found in browser session." });
      var stemC = cVf.name.replace(/\.[^.]+$/, "");
      var outConv = stemC + "." + cTgt.toLowerCase();
      if (["PNG", "JPEG", "WEBP", "BMP"].indexOf(cTgt) >= 0) {
        return loadImageFromBridge(ctx.getVFile, cPath).then(function (loaded) {
          var cv = document.createElement("canvas");
          cv.width = loaded.img.naturalWidth; cv.height = loaded.img.naturalHeight;
          var cx = cv.getContext("2d");
          if (cTgt === "JPEG") { cx.fillStyle = window.FOSS.dom.cssColorHex("--page-paper-bg"); cx.fillRect(0, 0, cv.width, cv.height); }
          cx.drawImage(loaded.img, 0, 0);
          var mimeMap = { PNG: "image/png", JPEG: "image/jpeg", WEBP: "image/webp", BMP: "image/bmp" };
          return canvasToBlob(cv, mimeMap[cTgt] || "image/png", 0.92).then(function (blob) {
            triggerDownload(outConv, blob);
            return { ok: true, output_path: outConv };
          });
        });
      }
      if (cVf.file) {
        return cVf.file.text().then(function (txt) {
          var extSrc = cVf.name.split(".").pop().toLowerCase();
          var outTxt = txt;
          if (["M3U8", "M3U", "PLS", "XSPF", "CSV", "JSON", "TXT"].indexOf(cTgt) >= 0 && ["m3u", "m3u8", "pls", "xspf"].indexOf(extSrc) >= 0) {
            outTxt = serializePlaylist(parsePlaylistText(txt), cTgt);
          }
          triggerDownload(outConv, outTxt, "text/plain;charset=utf-8");
          return { ok: true, output_path: outConv };
        });
      }
    }

    // --- Media Info & Video Frame ---
    if (name === "media_get_file_url") {
      var mFile = ctx.getVFile(params.file_path);
      return Promise.resolve(mFile && mFile.dataUrl ? { ok: true, url: mFile.dataUrl } : { ok: false, error: "Media file not loaded." });
    }

    // --- Resume Studio ---
    if (name === "resume_load_file") {
      return ctx.readVirtualText(params.file_path).then(function (r) {
        return r.ok ? { ok: true, data: JSON.parse(r.content) } : r;
      });
    }
    if (name === "resume_render_preview") {
      var rd = params.data || {};
      var resHtml = "<div class='card p-4'>" +
        "<h2>" + escXml(rd.full_name || "Your Name") + "</h2>" +
        "<p class='text-xs text-muted'>" + escXml([rd.email, rd.phone, rd.location].filter(Boolean).join(" | ")) + "</p>" +
        (rd.summary ? "<p class='text-sm'>" + escXml(rd.summary) + "</p>" : "") +
        "</div>";
      return Promise.resolve({ ok: true, html: resHtml, data_url: "data:text/html;charset=utf-8," + encodeURIComponent(resHtml) });
    }
    if (name === "resume_save_file" || name === "resume_export") {
      var rOut = String(params.output_path || "resume.json").replace(/^download:\/\//, "");
      triggerDownload(rOut, JSON.stringify(params.data || {}, null, 2), "application/json");
      return Promise.resolve({ ok: true, output_path: rOut });
    }

    // --- Data Broker Remover (Full localStorage Workflow in Browser) ---
    if (name.indexOf("data_brokers_") === 0) {
      return ensureCatalog().then(function (cat) {
        var st = loadDbState(cat);
        var jurs = cat.jurisdictions || [];
        var brokers = cat.brokers || [];
        var prof = st.profile || {};
        var place = prof.place || "us_other";
        var curJur = jurs.find(function (j) { return j.key === place; }) || jurs[0] || {};
        function buildDisclosure(p) {
          var src = p || {};
          var lines = [];
          var incNames = Array.isArray(src.names) && src.names.length
            ? src.names.filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); })
            : (src.name ? [String(src.name).trim()] : []);
          if (incNames.length) lines.push("Name(s): " + incNames.join("; "));
          var incEmails = Array.isArray(src.emails) && src.emails.length
            ? src.emails.filter(function (x) { return x && x.role !== "reply_only" && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); })
            : [];
          if (!incEmails.length && src.email && src.reply_only === false) incEmails.push(String(src.email).trim());
          if (!incEmails.length && src.email2) incEmails.push(String(src.email2).trim());
          if (incEmails.length) lines.push("Email(s) to remove: " + incEmails.join("; "));
          var incPhones = Array.isArray(src.phones)
            ? src.phones.filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); })
            : [];
          if (incPhones.length) lines.push("Phone(s) to erase (DO NOT CALL OR TEXT): " + incPhones.join("; "));
          var incLocs = Array.isArray(src.locations) && src.locations.length
            ? src.locations.filter(function (x) { return x && x.include !== false && (x.city || x.region || x.country); }).map(function (x) { return [x.city, x.region, x.country].filter(Boolean).join(", "); })
            : (src.city || src.region || src.country ? [[src.city, src.region, src.country].filter(Boolean).join(", ")] : []);
          if (incLocs.length) lines.push("Location(s): " + incLocs.join(" | "));
          var incStreets = Array.isArray(src.street_addresses) && src.street_addresses.length
            ? src.street_addresses.filter(function (x) { return x && x.include !== false && String(x.value || "").trim(); }).map(function (x) { return String(x.value).trim(); })
            : ((src.include_street_address && src.street_address) ? [String(src.street_address).trim()] : []);
          if (incStreets.length) lines.push("Street Address(es): " + incStreets.join(" | "));
          if (src.include_date_of_birth && src.date_of_birth) lines.push("Date of birth: " + String(src.date_of_birth).trim());
          var replyNote = src.email ? ("Reply-to burner email ONLY (never searched): " + src.email) : "";
          if (replyNote) lines.push(replyNote);
          return { text: lines.join("\n"), total_identifiers: lines.length, reply_only_protected: src.reply_only !== false };
        }
        if (name === "data_brokers_summary") {
          var reqVals = Object.keys(st.requests || {}).map(function (k) { return st.requests[k]; });
          var counts = { draft: 0, form: 0, sent: 0, acknowledged: 0, answered: 0, done: 0, no_record: 0, refused: 0, bounced: 0, overdue: 0 };
          reqVals.forEach(function (r) { if (r.state === "draft" && r.via === "form") counts.form++; else if (counts[r.state] !== undefined) counts[r.state]++; });
          return {
            ok: true,
            home_dir: "Browser Local Storage",
            outbox_dir: "Browser Downloads",
            profile: st.profile,
            business_enabled: Boolean(st.business),
            brokers_total: brokers.length,
            brokers_with_email: brokers.filter(function (b) { return Boolean(b.email); }).length,
            brokers_form_only: brokers.filter(function (b) { return !b.email && Boolean(b.form_url); }).length,
            brokers_skipped: (st.skip || []).length,
            requests_total: reqVals.length,
            counts: counts,
            law_code: curJur.law_code || "us_other",
            law_name: curJur.law_name || "",
            law_text: curJur.law_text || "",
            deadline_days: curJur.deadline_days || 30,
            law_metadata: curJur,
            regional_tips: curJur.tips || [],
            disclosure_preview: buildDisclosure(prof),
            jurisdictions: jurs,
            wizard_completed: Boolean(st.wizard_completed),
            mail_settings: st.mail_settings || {},
            keyring_warning: cat.keyring_warning || "",
            provider_guides: cat.provider_guides || [],
            scorecard: { applicable_total: brokers.length, funnel: { in_progress: counts.sent, removed_clean: counts.done }, again_days: (st.mail_settings && st.mail_settings.again_days) || 180, coverage_pct: 0 }
          };
        }
        if (name === "data_brokers_preview_profile") {
          return { ok: true, disclosure_preview: buildDisclosure(params) };
        }
        if (name === "data_brokers_save_profile") {
          st.profile = Object.assign({}, params);
          saveDbState(st);
          return { ok: true, profile: st.profile, disclosure_preview: buildDisclosure(st.profile) };
        }
        if (name === "data_brokers_set_business") {
          st.business = Boolean(params.enabled);
          saveDbState(st);
          return { ok: true, business_enabled: st.business };
        }
        if (name === "data_brokers_save_mail_settings") {
          st.mail_settings = Object.assign({}, st.mail_settings || {}, params);
          if (typeof params.wizard_completed === "boolean") st.wizard_completed = params.wizard_completed;
          saveDbState(st);
          return { ok: true, mail_settings: st.mail_settings, wizard_completed: st.wizard_completed };
        }
        if (name === "data_brokers_list_brokers") {
          var qB = String(params.query || "").toLowerCase().trim();
          var skippedMap = {};
          (st.skip || []).forEach(function (k) { skippedMap[k] = true; });
          var rows = brokers.filter(function (b) {
            var brandText = Array.isArray(b.brands) ? b.brands.join(" ").toLowerCase() : "";
            if (qB && b.name.toLowerCase().indexOf(qB) < 0 && brandText.indexOf(qB) < 0) return false;
            if (b.business && !st.business) return false;
            if (params.tier && params.tier !== "all" && b.priority.toLowerCase() !== String(params.tier).toLowerCase()) return false;
            if (params.kind === "email" && !b.email) return false;
            if (params.kind === "form" && (b.email || !b.form_url)) return false;
            return true;
          }).slice(0, parseInt(params.limit, 10) || 200).map(function (b) {
            var req = Object.keys(st.requests || {}).map(function (rk) { return st.requests[rk]; }).find(function (r) { return r.broker === b.key; });
            return Object.assign({}, b, { skipped: Boolean(skippedMap[b.key]), request_state: req ? req.state : "" });
          });
          return { ok: true, brokers: rows, total: rows.length };
        }
        if (name === "data_brokers_toggle_skip") {
          var skList = (st.skip || []).filter(function (k) { return k !== params.broker_key; });
          if (params.skip) skList.push(params.broker_key);
          st.skip = skList;
          saveDbState(st);
          return { ok: true, skipped: Boolean(params.skip) };
        }
        if (name === "data_brokers_generate_letters" || name === "data_brokers_run_autopilot") {
          if (!st.profile || !st.profile.name) return { ok: false, error: "Save your profile first." };
          var createdN = 0;
          var lim = parseInt(params.limit, 10) || 25;
          brokers.filter(function (b) { return (st.skip || []).indexOf(b.key) < 0 && (!b.business || st.business); }).slice(0, lim).forEach(function (b) {
            var existing = Object.keys(st.requests || {}).some(function (rk) { return st.requests[rk].broker === b.key; });
            if (existing) return;
            var refId = "FDB-" + Math.random().toString(36).slice(2, 8).toUpperCase();
            var viaCh = b.email ? "email" : "form";
            st.requests[refId] = { ref: refId, broker: b.key, broker_name: b.name, to: b.email || "", form_url: b.form_url || "", via: viaCh, state: "draft", state_label: viaCh === "form" ? "Web Form Waiting" : "Draft", subject: (curJur.law_name || "Deletion Request") + " [" + refId + "]", body: "To " + b.name + ",\n\n" + (curJur.law_text || "") + "\n\nPlease delete personal data matching " + st.profile.name + ". Communicate ONLY via my burner email.\nRef: " + refId };
            createdN++;
          });
          saveDbState(st);
          return { ok: true, created: createdN, email_drafts_created: createdN, forms_pending_total: Object.keys(st.requests).filter(function (k) { return st.requests[k].via === "form" && st.requests[k].state === "draft"; }).length };
        }
        if (name === "data_brokers_list_requests") {
          var reqList = Object.keys(st.requests || {}).map(function (k) { return st.requests[k]; }).filter(function (r) {
            return !params.status || params.status === "all" || r.state === params.status || (params.status === "form" && r.via === "form" && r.state === "draft");
          });
          return { ok: true, requests: reqList, total: reqList.length, counts: { all: Object.keys(st.requests || {}).length } };
        }
        if (name === "data_brokers_forms_queue") {
          var formsQ = Object.keys(st.requests || {}).map(function (k) { return st.requests[k]; }).filter(function (r) { return r.via === "form" && r.state === "draft"; }).map(function (r) {
            return Object.assign({}, r, { request_text: r.body || "" });
          });
          var copyFields = [];
          if (prof.name) copyFields.push({ label: "Name", value: prof.name });
          if (prof.email2) copyFields.push({ label: "Search Email", value: prof.email2 });
          (prof.phones || []).filter(function (ph) { return ph && ph.include !== false && ph.value; }).forEach(function (ph, idx) {
            copyFields.push({ label: idx ? "Phone #" + (idx + 1) : "Phone", value: ph.value });
          });
          if (prof.city) copyFields.push({ label: "City", value: prof.city });
          if (prof.region) copyFields.push({ label: "State / Region", value: prof.region });
          if (prof.country) copyFields.push({ label: "Country", value: prof.country });
          var streetList = Array.isArray(prof.street_addresses) && prof.street_addresses.length
            ? prof.street_addresses.filter(function (sa) { return sa && sa.include !== false && sa.value; }).map(function (sa) { return sa.value; })
            : ((prof.include_street_address && prof.street_address) ? [prof.street_address] : []);
          streetList.forEach(function (sv, idx) {
            copyFields.push({ label: idx ? "Street Address #" + (idx + 1) : "Street Address", value: sv });
          });
          if (prof.include_date_of_birth && prof.date_of_birth) copyFields.push({ label: "Date of Birth", value: prof.date_of_birth });
          return { ok: true, forms: formsQ, total: formsQ.length, profile_fields: copyFields };
        }
        if (name === "data_brokers_scorecard") {
          var reqListSc = Object.keys(st.requests || {}).map(function (k) { return st.requests[k]; });
          var sentN = reqListSc.filter(function (r) { return r.state === "sent"; }).length;
          var doneN = reqListSc.filter(function (r) { return r.state === "done" || r.state === "no_record"; }).length;
          return { ok: true, applicable_total: brokers.length, funnel: { in_progress: sentN, removed_clean: doneN }, again_days: (st.mail_settings && st.mail_settings.again_days) || 180, coverage_pct: brokers.length ? Math.round((reqListSc.length / brokers.length) * 100) : 0 };
        }
        if (name === "data_brokers_add_custom_request") {
          var cName = String(params.name || "").trim();
          var cUrl = String(params.url || "").trim();
          var cEmail = String(params.email || "").trim();
          var cRef = "FDB-" + Math.random().toString(36).slice(2, 8).toUpperCase();
          var cVia = cEmail ? "email" : "form";
          st.requests[cRef] = { ref: cRef, broker: "custom_" + cRef.toLowerCase(), broker_name: cName, to: cEmail, form_url: cUrl, via: cVia, state: "draft", state_label: cVia === "form" ? "Web Form Waiting" : "Draft", subject: (curJur.law_name || "Deletion Request") + " [" + cRef + "]", body: "To " + cName + ",\n\n" + (curJur.law_text || "") + "\n\nPlease delete personal data matching " + (prof.name || "") + ". Communicate ONLY via my burner email.\nRef: " + cRef };
          saveDbState(st);
          return { ok: true, ref: cRef, channel: cVia };
        }
        if (name === "data_brokers_mark_state") {
          if (st.requests[params.ref]) { st.requests[params.ref].state = params.state; st.requests[params.ref].state_label = params.state; saveDbState(st); }
          return { ok: true };
        }
        if (name === "data_brokers_bulk_mark_sent") {
          var markedN = 0;
          Object.keys(st.requests || {}).forEach(function (k) {
            if ((params.all_drafts && st.requests[k].state === "draft") || (Array.isArray(params.refs) && params.refs.indexOf(k) >= 0)) {
              st.requests[k].state = "sent";
              st.requests[k].state_label = "Sent";
              markedN++;
            }
          });
          saveDbState(st);
          return { ok: true, marked: markedN };
        }
        if (name === "data_brokers_preview_batch") {
          var draftsList = Object.keys(st.requests || {}).map(function (k) { return st.requests[k]; }).filter(function (r) { return r.state === "draft" && r.via === "email"; });
          return { ok: true, recipient_count: draftsList.length, from_address: prof.email || "", forms_pending_total: Object.keys(st.requests || {}).filter(function (k) { return st.requests[k].via === "form" && st.requests[k].state === "draft"; }).length, disclosed_identifiers: buildDisclosure(prof) };
        }
        if (name === "data_brokers_export_backup") {
          triggerDownload("data_brokers_backup.json", JSON.stringify(st, null, 2), "application/json");
          return { ok: true };
        }
        if (name === "data_brokers_export_report") {
          var repRows = Object.keys(st.requests || {}).map(function (k) { var r = st.requests[k]; return [r.ref, r.broker_name, r.to || r.form_url, r.via, r.state]; });
          if (String(params.format || "").toLowerCase() === "html") {
            var htmlRows = repRows.map(function (r) { return "<tr><td>" + escXml(r[0]) + "</td><td>" + escXml(r[1]) + "</td><td>" + escXml(r[3]) + "</td><td>" + escXml(r[4]) + "</td></tr>"; }).join("");
            triggerDownload("data_brokers_report.html", "<!doctype html><html><head><meta charset='utf-8'><title>Data Broker Report</title></head><body><h1>Data Broker Removal Report</h1><table><thead><tr><th>Ref</th><th>Broker</th><th>Channel</th><th>Status</th></tr></thead><tbody>" + htmlRows + "</tbody></table></body></html>", "text/html");
            return { ok: true };
          }
          triggerDownload("data_brokers_report.csv", toCsvText([["Ref", "Broker", "Destination", "Channel", "Status"]].concat(repRows)), "text/csv");
          return { ok: true };
        }
        if (name === "data_brokers_delete_all_data") {
          localStorage.removeItem("foss_data_brokers_state");
          return { ok: true, deleted: true };
        }
        if (name === "data_brokers_send_smtp" || name === "data_brokers_check_replies" || name === "data_brokers_test_connection") {
          return { ok: false, error: "Direct SMTP/IMAP sockets cannot run in a web browser; download the Send Sheet or run the desktop app for automatic SMTP/IMAP." };
        }
        return { ok: false, error: "Operation '" + name + "' requires the FOSSEverything desktop runtime." };
      });
    }

    return null;
  }

  window.FOSS.offlineBridgeTools = {
    call: callExtended
  };
})();
