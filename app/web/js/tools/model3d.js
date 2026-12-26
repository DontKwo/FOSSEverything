// 3D Model Studio: Inspect, slice with cutting planes, rescale, measure, repair, and export.
window.FOSS = window.FOSS || {};

(function () {
  var AXIS_FONT_SIZE = 10;
  var NOTICE_FONT_SIZE = 14;

  var tokenColor = window.FOSS.theme.tokenColor;

  var currentModelPath = "";
  var currentModelInfo = null;
  var currentVertices = null;
  var currentFaces = null;
  var modelMeshBuffer = null;
  var modelBounds = { center: [0, 0, 0], span: 1.0, min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] };
  var cuttingPlanes = [
    { origin: [0, 0, 0], normal: [0, 0, 1] }
  ];
  var selectedPlaneIdx = 0;
  var cutPieces = [];
  var selectedPieceIdx = -1;
  var renderMode = "shaded";
  var displayUnit = "mm";
  var showAxes = true;
  var showScales = true;
  var showBoundingBox = true;
  var measurePoints = { a: [0, 0, 0], b: [10, 10, 10] };
  var measureVisual = { a: null, b: null };
  var pickMode = null;
  var opsQueue = [];
  var liveDraftOps = { scale: null, rotate: null, simplify: null };
  var livePreviewTimer = null;

  function getEffectiveOperations() {
    var list = opsQueue.slice();
    if (liveDraftOps.scale) list.push(liveDraftOps.scale);
    if (liveDraftOps.rotate) list.push(liveDraftOps.rotate);
    if (liveDraftOps.simplify) list.push(liveDraftOps.simplify);
    return list;
  }

  function scheduleLivePreview(onDone) {
    if (!currentModelPath) return;
    if (livePreviewTimer) clearTimeout(livePreviewTimer);
    livePreviewTimer = setTimeout(function () {
      livePreviewTimer = null;
      applyOperationsPreview(onDone);
    }, 180);
  }

  var DEFAULT_BINDINGS = {
    leftDrag: "rotate",
    shiftLeftDrag: "pan",
    ctrlLeftDrag: "zoom",
    middleDrag: "pan",
    rightDrag: "pan",
    wheel: "zoom",
    invertX: false,
    invertY: false
  };

  function getControlsConfig() {
    var saved = window.FOSS.store ? window.FOSS.store.get("model3d_controls", null) : null;
    return Object.assign({}, DEFAULT_BINDINGS, saved || {});
  }

  function formatControlsHint(cfg) {
    var actionName = function (val) {
      if (val === "rotate") return "Rotate";
      if (val === "pan") return "Pan";
      if (val === "zoom") return "Zoom";
      return "Off";
    };
    return "Left: " + actionName(cfg.leftDrag)
      + " | Shift: " + actionName(cfg.shiftLeftDrag)
      + " | Mid/Right: " + actionName(cfg.rightDrag)
      + " | Wheel: " + actionName(cfg.wheel);
  }

  var camera = {
    yaw: 0.785,
    pitch: 0.523,
    distance: 3.0,
    target: [0, 0, 0]
  };

  var SAVE_TYPE_DEFS = {
    stl: { name: "STL Mesh (*.stl)", extensions: ["stl"] },
    obj: { name: "OBJ Wavefront (*.obj)", extensions: ["obj"] },
    gltf: { name: "GLTF Scene (*.gltf)", extensions: ["gltf"] },
    glb: { name: "GLB Binary Scene (*.glb)", extensions: ["glb"] },
    ply: { name: "PLY Polygon (*.ply)", extensions: ["ply"] },
    step: { name: "STEP CAD Solid (*.step)", extensions: ["step"] },
    iges: { name: "IGES CAD Surface (*.iges)", extensions: ["iges"] }
  };

  function applyStoredDefaults() {
    var defs = window.FOSS.toolDefaults.all("model3d");
    renderMode = defs.render_mode || "shaded";
    showScales = defs.show_grid !== false;
    displayUnit = defs.unit === "inch" ? "inch" : "mm";
    showAxes = defs.show_axes !== false;
    showBoundingBox = !!defs.show_bbox;
  }

  function unitLabel() {
    return displayUnit === "inch" ? "in" : "mm";
  }

  function modelSaveTypes(preferred) {
    var order = (preferred ? [preferred] : []).concat(["stl", "obj", "gltf"]);
    var seen = {};
    var out = [];
    order.forEach(function (ext) {
      if (SAVE_TYPE_DEFS[ext] && !seen[ext]) {
        seen[ext] = true;
        out.push(SAVE_TYPE_DEFS[ext]);
      }
    });
    return out;
  }

  function sourceExt() {
    var match = /\.([A-Za-z0-9]+)$/.exec(currentModelPath || "");
    var ext = match ? match[1].toLowerCase() : "";
    if (ext === "stp") return "step";
    if (ext === "igs") return "iges";
    return ext;
  }

  function pickModelSavePath(title, preferred) {
    return window.FOSS.api("select_save_path", {
      title: title,
      default_name: "model",
      file_types: modelSaveTypes(preferred || sourceExt())
    }).then(function (res) {
      return (res && (res.path || (res.paths && res.paths[0]))) || "";
    });
  }

  function base64ToFloat32Array(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Float32Array(bytes.buffer);
  }

  function base64ToUint32Array(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Uint32Array(bytes.buffer);
  }

  function buildMeshBuffers(vertices, faces) {
    if (!vertices || !faces) return null;
    var faceLimit = Math.min(faces.length / 3, 500000);
    var posArr = new Float32Array(faceLimit * 9);
    var normArr = new Float32Array(faceLimit * 9);
    var wireframeArr = new Float32Array(faceLimit * 18);

    var minX = Infinity, maxX = -Infinity;
    var minY = Infinity, maxY = -Infinity;
    var minZ = Infinity, maxZ = -Infinity;

    for (var v = 0; v < vertices.length; v += 3) {
      var vx = vertices[v];
      var vy = vertices[v + 1];
      var vz = vertices[v + 2];
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
    }

    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var cz = (minZ + maxZ) / 2;
    var span = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1.0;
    modelBounds = { center: [cx, cy, cz], span: span, min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
    camera.target = [0, 0, 0];
    camera.distance = span * 2.2;

    var outIdx = 0;
    for (var f = 0; f < faceLimit * 3; f += 3) {
      var i0 = faces[f] * 3;
      var i1 = faces[f + 1] * 3;
      var i2 = faces[f + 2] * 3;

      var x0 = vertices[i0] - cx, y0 = vertices[i0 + 1] - cy, z0 = vertices[i0 + 2] - cz;
      var x1 = vertices[i1] - cx, y1 = vertices[i1 + 1] - cy, z1 = vertices[i1 + 2] - cz;
      var x2 = vertices[i2] - cx, y2 = vertices[i2 + 1] - cy, z2 = vertices[i2 + 2] - cz;

      var ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
      var bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
      var nx = ay * bz - az * by;
      var ny = az * bx - ax * bz;
      var nz = ax * by - ay * bx;
      var nLen = Math.hypot(nx, ny, nz) || 1.0;
      nx /= nLen; ny /= nLen; nz /= nLen;

      // Solid triangle vertices
      posArr[outIdx] = x0; posArr[outIdx + 1] = y0; posArr[outIdx + 2] = z0;
      normArr[outIdx] = nx; normArr[outIdx + 1] = ny; normArr[outIdx + 2] = nz;
      outIdx += 3;

      posArr[outIdx] = x1; posArr[outIdx + 1] = y1; posArr[outIdx + 2] = z1;
      normArr[outIdx] = nx; normArr[outIdx + 1] = ny; normArr[outIdx + 2] = nz;
      outIdx += 3;

      posArr[outIdx] = x2; posArr[outIdx + 1] = y2; posArr[outIdx + 2] = z2;
      normArr[outIdx] = nx; normArr[outIdx + 1] = ny; normArr[outIdx + 2] = nz;
      outIdx += 3;

      // Wireframe triangle edges: (v0, v1), (v1, v2), (v2, v0)
      var wBase = (f / 3) * 18;
      wireframeArr[wBase + 0] = x0; wireframeArr[wBase + 1] = y0; wireframeArr[wBase + 2] = z0;
      wireframeArr[wBase + 3] = x1; wireframeArr[wBase + 4] = y1; wireframeArr[wBase + 5] = z1;

      wireframeArr[wBase + 6] = x1; wireframeArr[wBase + 7] = y1; wireframeArr[wBase + 8] = z1;
      wireframeArr[wBase + 9] = x2; wireframeArr[wBase + 10] = y2; wireframeArr[wBase + 11] = z2;

      wireframeArr[wBase + 12] = x2; wireframeArr[wBase + 13] = y2; wireframeArr[wBase + 14] = z2;
      wireframeArr[wBase + 15] = x0; wireframeArr[wBase + 16] = y0; wireframeArr[wBase + 17] = z0;
    }

    return {
      positions: posArr,
      normals: normArr,
      wireframePositions: wireframeArr,
      vertexCount: faceLimit * 3,
      wireframeCount: faceLimit * 6
    };
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    var f = 1.0 / Math.tan(fovRad / 2);
    var nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, (2 * far * near) * nf, 0
    ]);
  }

  function mat4LookAt(eye, center, up) {
    var z0 = eye[0] - center[0], z1 = eye[1] - center[1], z2 = eye[2] - center[2];
    var len = Math.hypot(z0, z1, z2) || 1.0;
    z0 /= len; z1 /= len; z2 /= len;

    var x0 = up[1] * z2 - up[2] * z1;
    var x1 = up[2] * z0 - up[0] * z2;
    var x2 = up[0] * z1 - up[1] * z0;
    len = Math.hypot(x0, x1, x2) || 1.0;
    x0 /= len; x1 /= len; x2 /= len;

    var y0 = z1 * x2 - z2 * x1;
    var y1 = z2 * x0 - z0 * x2;
    var y2 = z0 * x1 - z1 * x0;

    return new Float32Array([
      x0, y0, z0, 0,
      x1, y1, z1, 0,
      x2, y2, z2, 0,
      -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]),
      -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]),
      -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]),
      1
    ]);
  }

  function mat4Multiply(a, b) {
    var out = new Float32Array(16);
    for (var col = 0; col < 4; col++) {
      for (var row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[0 * 4 + row] * b[col * 4 + 0] +
          a[1 * 4 + row] * b[col * 4 + 1] +
          a[2 * 4 + row] * b[col * 4 + 2] +
          a[3 * 4 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  function mat4Invert(m) {
    var inv = new Float32Array(16);
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    var det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
    if (!det || Math.abs(det) < 1e-12) return null;
    det = 1.0 / det;
    for (var i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  }

  function unprojectNdc(nx, ny, nz, invMat) {
    var x = invMat[0] * nx + invMat[4] * ny + invMat[8] * nz + invMat[12];
    var y = invMat[1] * nx + invMat[5] * ny + invMat[9] * nz + invMat[13];
    var z = invMat[2] * nx + invMat[6] * ny + invMat[10] * nz + invMat[14];
    var w = invMat[3] * nx + invMat[7] * ny + invMat[11] * nz + invMat[15];
    if (Math.abs(w) < 1e-9) return [x, y, z];
    return [x / w, y / w, z / w];
  }

  function projectWorldToCanvas(pt, vpMat, w, h) {
    var cx = vpMat[0] * pt[0] + vpMat[4] * pt[1] + vpMat[8] * pt[2] + vpMat[12];
    var cy = vpMat[1] * pt[0] + vpMat[5] * pt[1] + vpMat[9] * pt[2] + vpMat[13];
    var cw = vpMat[3] * pt[0] + vpMat[7] * pt[1] + vpMat[11] * pt[2] + vpMat[15];
    if (cw <= 0.0001) return null;
    var ndcX = cx / cw;
    var ndcY = cy / cw;
    var screenX = (ndcX * 0.5 + 0.5) * w;
    var screenY = (0.5 - ndcY * 0.5) * h;
    return [screenX, screenY];
  }

  function eulerDegToBasis(rxDeg, ryDeg, rzDeg) {
    var rx = (rxDeg || 0) * Math.PI / 180;
    var ry = (ryDeg || 0) * Math.PI / 180;
    var rz = (rzDeg || 0) * Math.PI / 180;
    var cx = Math.cos(rx), sx = Math.sin(rx);
    var cy = Math.cos(ry), sy = Math.sin(ry);
    var cz = Math.cos(rz), sz = Math.sin(rz);
    // Rotation Rz(yaw) * Ry(pitch) * Rx(roll) applied to basis (u=[1,0,0], v=[0,1,0], n=[0,0,1])
    var u = [cy * cz, cy * sz, -sy];
    var v = [sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy];
    var n = [cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy];
    return {
      u: u,
      v: v,
      normal: [
        Math.round(n[0] * 1000) / 1000,
        Math.round(n[1] * 1000) / 1000,
        Math.round(n[2] * 1000) / 1000
      ]
    };
  }

  // Shared 3D Viewport Singleton
  var sharedViewportInstance = null;

  function getSharedViewport() {
    if (sharedViewportInstance) return sharedViewportInstance;

    var container = window.FOSS.dom.el("div", {
      className: "model3d-viewport-wrapper",
      "data-testid": "model3d-viewport-container"
    });

    var canvas = window.FOSS.dom.el("canvas", {
      width: 640,
      height: 480,
      "data-testid": "model3d-canvas"
    });

    var measureOverlayCanvas = window.FOSS.dom.el("canvas", {
      width: 640,
      height: 480,
      className: "model3d-overlay-canvas",
      "data-testid": "model3d-measure-overlay",
      "data-overlay": "true",
      "data-decorative": "true"
    });

    var tripodCanvas = window.FOSS.dom.el("canvas", {
      width: 72,
      height: 72,
      className: "model3d-tripod",
      "data-testid": "model3d-tripod",
      "data-overlay": "true",
      "data-decorative": "true"
    });

    var bboxBadge = window.FOSS.dom.el("div", {
      className: "model3d-overlay-badge hidden",
      "data-testid": "model3d-bbox-dimensions",
      text: "L: -- x W: -- x H: --"
    });

    var scaleBadge = window.FOSS.dom.el("div", {
      className: "model3d-overlay-badge hidden",
      "data-testid": "model3d-scale-indicator",
      text: "Scale: --"
    });

    applyStoredDefaults();

    var axesCheckbox = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: showAxes,
      "data-testid": "model3d-view-axes",
      "aria-label": "Toggle Coordinate Directions",
      title: "Toggle Coordinate Directions (X: Red, Y: Green, Z: Blue)",
      onChange: function () {
        showAxes = axesCheckbox.checked;
        render();
      }
    });

    var scalesCheckbox = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: showScales,
      "data-testid": "model3d-view-scales",
      "aria-label": "Toggle Coordinate Grid",
      title: "Toggle Coordinate Reference Grid and Scales",
      onChange: function () {
        showScales = scalesCheckbox.checked;
        render();
      }
    });

    var bboxCheckbox = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: showBoundingBox,
      "data-testid": "model3d-view-bbox",
      "aria-label": "Toggle Bounding Box",
      title: "Toggle Bounding Box and Dimensions",
      onChange: function () {
        showBoundingBox = bboxCheckbox.checked;
        render();
      }
    });

    var resetBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm",
      "data-testid": "model3d-reset-view-btn",
      title: "Reset View",
      type: "button",
      onClick: function () {
        camera.yaw = 0.785;
        camera.pitch = 0.523;
        camera.distance = modelBounds.span * 2.2;
        camera.target = [0, 0, 0];
        render();
      }
    }, [window.FOSS.dom.el("span", { text: "Reset" })]);

    var renderModeSelect = window.FOSS.dom.el("select", {
      className: "select",
      "data-testid": "model3d-render-mode",
      "aria-label": "Render Mode",
      title: "Render Mode",
      onChange: function () {
        renderMode = renderModeSelect.value;
        render();
      }
    }, [
      window.FOSS.dom.el("option", { value: "shaded", text: "Shaded" }),
      window.FOSS.dom.el("option", { value: "wireframe", text: "Wireframe" }),
      window.FOSS.dom.el("option", { value: "normal", text: "Normals" })
    ]);

    var emptyHint = window.FOSS.dom.el("div", {
      className: "model3d-overlay-badge",
      "data-testid": "model3d-viewport-hint",
      text: formatControlsHint(getControlsConfig())
    });

    function openControlsModal() {
      var cfg = getControlsConfig();
      var actionOpts = [
        { value: "rotate", label: "Rotate" },
        { value: "pan", label: "Pan" },
        { value: "zoom", label: "Zoom" },
        { value: "none", label: "Disabled" }
      ];
      function makeBindSelect(key, label) {
        var sel = window.FOSS.dom.el("select", { className: "select select-sm", title: label, "aria-label": label },
          actionOpts.map(function (o) { return window.FOSS.dom.el("option", { value: o.value, text: o.label }); })
        );
        sel.value = cfg[key] || "none";
        return { key: key, label: label, el: sel };
      }
      var leftSel = makeBindSelect("leftDrag", "Left Mouse Drag");
      var shiftSel = makeBindSelect("shiftLeftDrag", "Shift + Left Drag");
      var ctrlSel = makeBindSelect("ctrlLeftDrag", "Ctrl + Left Drag");
      var midSel = makeBindSelect("middleDrag", "Middle Mouse Drag");
      var rightSel = makeBindSelect("rightDrag", "Right Mouse Drag");

      var wheelSel = window.FOSS.dom.el("select", { className: "select select-sm", title: "Mouse Wheel", "aria-label": "Mouse Wheel" }, [
        window.FOSS.dom.el("option", { value: "zoom", text: "Zoom Camera" }),
        window.FOSS.dom.el("option", { value: "none", text: "Disabled" })
      ]);
      wheelSel.value = cfg.wheel || "zoom";

      var invXChk = window.FOSS.dom.el("input", { type: "checkbox", checked: !!cfg.invertX, "aria-label": "Invert Horizontal Orbit" });
      var invYChk = window.FOSS.dom.el("input", { type: "checkbox", checked: !!cfg.invertY, "aria-label": "Invert Vertical Orbit" });

      var body = window.FOSS.dom.el("div", { className: "stack-sm" }, [
        window.FOSS.components.field(leftSel.label, leftSel.el),
        window.FOSS.components.field(shiftSel.label, shiftSel.el),
        window.FOSS.components.field(ctrlSel.label, ctrlSel.el),
        window.FOSS.components.field(midSel.label, midSel.el),
        window.FOSS.components.field(rightSel.label, rightSel.el),
        window.FOSS.components.field("Scroll Wheel", wheelSel),
        window.FOSS.dom.el("div", { className: "row gap-4 mt-1" }, [
          window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [invXChk, window.FOSS.dom.el("span", { text: "Invert Orbit X" })]),
          window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [invYChk, window.FOSS.dom.el("span", { text: "Invert Orbit Y" })])
        ])
      ]);

      window.FOSS.dialogs.custom({
        title: "3D Viewport Mouse Controls",
        content: body,
        confirmText: "Save Controls",
        testid: "model3d-controls-modal",
        onConfirm: function () {
          var nextCfg = {
            leftDrag: leftSel.el.value,
            shiftLeftDrag: shiftSel.el.value,
            ctrlLeftDrag: ctrlSel.el.value,
            middleDrag: midSel.el.value,
            rightDrag: rightSel.el.value,
            wheel: wheelSel.value,
            invertX: !!invXChk.checked,
            invertY: !!invYChk.checked
          };
          window.FOSS.store.set("model3d_controls", nextCfg);
          emptyHint.textContent = formatControlsHint(nextCfg);
        }
      });
    }

    var controlsBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm",
      type: "button",
      "data-testid": "model3d-controls-btn",
      title: "Customize mouse drag and wheel controls",
      onClick: openControlsModal
    }, [window.FOSS.icons.el("sliders", 14), window.FOSS.dom.el("span", { text: "Controls" })]);

    function syncControls() {
      renderModeSelect.value = renderMode;
      scalesCheckbox.checked = showScales;
      axesCheckbox.checked = showAxes;
      bboxCheckbox.checked = showBoundingBox;
    }
    syncControls();

    var toolbar = window.FOSS.dom.el("div", {
      className: "model3d-viewport-toolbar btn-group",
      "data-testid": "model3d-viewport-toolbar"
    }, [
      resetBtn,
      window.FOSS.dom.el("button", {
        className: "btn btn-ghost btn-sm",
        "data-testid": "model3d-view-top",
        title: "Top View",
        type: "button",
        onClick: function () {
          camera.yaw = 0;
          camera.pitch = 1.55;
          render();
        }
      }, [window.FOSS.dom.el("span", { text: "Top" })]),
      window.FOSS.dom.el("button", {
        className: "btn btn-ghost btn-sm",
        "data-testid": "model3d-view-front",
        title: "Front View",
        type: "button",
        onClick: function () {
          camera.yaw = 0;
          camera.pitch = 0;
          render();
        }
      }, [window.FOSS.dom.el("span", { text: "Front" })]),
      window.FOSS.dom.el("button", {
        className: "btn btn-ghost btn-sm",
        "data-testid": "model3d-view-side",
        title: "Side View",
        type: "button",
        onClick: function () {
          camera.yaw = 1.57;
          camera.pitch = 0;
          render();
        }
      }, [window.FOSS.dom.el("span", { text: "Side" })]),
      renderModeSelect,
      window.FOSS.dom.el("label", {
        className: "row items-center gap-xs text-xs",
        style: "cursor: pointer; margin-left: var(--space-2);"
      }, [
        axesCheckbox,
        window.FOSS.dom.el("span", { text: "Axes" })
      ]),
      window.FOSS.dom.el("label", {
        className: "row items-center gap-xs text-xs",
        style: "cursor: pointer; margin-left: var(--space-1);"
      }, [
        scalesCheckbox,
        window.FOSS.dom.el("span", { text: "Grid" })
      ]),
      window.FOSS.dom.el("label", {
        className: "row items-center gap-xs text-xs",
        style: "cursor: pointer; margin-left: var(--space-1);"
      }, [
        bboxCheckbox,
        window.FOSS.dom.el("span", { text: "Bounds" })
      ]),
      controlsBtn
    ]);

    var overlayStack = window.FOSS.dom.el("div", {
      className: "model3d-overlay-stack"
    }, [scaleBadge, bboxBadge]);

    var emptyOverlay = window.FOSS.dom.el("div", {
      className: "model3d-empty-overlay" + (modelMeshBuffer ? " hidden" : ""),
      "data-overlay": "true",
      "data-testid": "model3d-empty-overlay"
    }, [
      window.FOSS.dom.el("div", { className: "model3d-empty-overlay-box" }, [
        window.FOSS.dom.el("p", { className: "text-sm font-semibold", text: "No 3D Model Loaded" }),
        window.FOSS.dom.el("p", { className: "text-xs text-muted", text: "Click Open 3D Model above to load STL, OBJ, PLY, GLTF, STEP, or IGES." })
      ])
    ]);

    var loadingTitleEl = window.FOSS.dom.el("p", {
      className: "text-sm font-semibold",
      "data-testid": "model3d-loading-title",
      text: "Loading 3D model..."
    });
    var loadingDetailEl = window.FOSS.dom.el("p", {
      className: "text-xs text-muted font-mono",
      "data-testid": "model3d-loading-status",
      text: "Checking responsiveness (0.0s)..."
    });
    var loadingDismissBtn = window.FOSS.dom.el("button", {
      type: "button",
      className: "btn btn-ghost btn-sm hidden",
      "data-testid": "model3d-loading-dismiss-btn",
      title: "Hide loading indicator while processing continues",
      text: "Hide Indicator",
      onClick: function () {
        finishLoading();
      }
    });
    var loadingOverlay = window.FOSS.dom.el("div", {
      className: "model3d-empty-overlay hidden",
      "data-overlay": "true",
      "data-testid": "model3d-loading-overlay"
    }, [
      window.FOSS.dom.el("div", { className: "model3d-empty-overlay-box" }, [
        loadingTitleEl,
        loadingDetailEl,
        loadingDismissBtn
      ])
    ]);

    var loadWatchTimer = null;
    var loadRafId = 0;
    var webglContextLost = false;

    function finishLoading() {
      if (loadWatchTimer) {
        clearInterval(loadWatchTimer);
        loadWatchTimer = null;
      }
      if (loadRafId && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(loadRafId);
        loadRafId = 0;
      }
      loadingOverlay.classList.add("hidden");
      loadingDismissBtn.classList.add("hidden");
    }

    function startLoading(label) {
      finishLoading();
      var startMs = Date.now();
      var lastBeatMs = performance.now();
      var maxLagMs = 0;
      loadingTitleEl.textContent = label || "Loading 3D model...";
      loadingDetailEl.textContent = "Checking UI responsiveness (0.0s)...";
      loadingOverlay.classList.remove("hidden");
      if (emptyOverlay) emptyOverlay.classList.add("hidden");

      function beat() {
        var now = performance.now();
        var delta = now - lastBeatMs;
        if (delta > maxLagMs) maxLagMs = delta;
        lastBeatMs = now;
        if (!loadingOverlay.classList.contains("hidden") && window.requestAnimationFrame) {
          loadRafId = window.requestAnimationFrame(beat);
        }
      }
      if (window.requestAnimationFrame) {
        loadRafId = window.requestAnimationFrame(beat);
      }

      loadWatchTimer = setInterval(function () {
        var elapsedSec = (Date.now() - startMs) / 1000;
        var currentStallMs = Math.max(maxLagMs, performance.now() - lastBeatMs);
        if (webglContextLost) {
          loadingDetailEl.textContent = "Viewport frozen: WebGL GPU context was lost (" + elapsedSec.toFixed(1) + "s).";
          loadingDismissBtn.classList.remove("hidden");
        } else if (currentStallMs > 1800) {
          loadingDetailEl.textContent = "Stall detected: UI paused for " + (currentStallMs / 1000).toFixed(1) + "s while processing mesh (" + elapsedSec.toFixed(1) + "s total).";
          loadingDismissBtn.classList.remove("hidden");
        } else if (elapsedSec >= 8.0) {
          loadingDetailEl.textContent = "Still loading heavy mesh (" + elapsedSec.toFixed(1) + "s elapsed, viewport responsive)...";
          loadingDismissBtn.classList.remove("hidden");
        } else {
          loadingDetailEl.textContent = "Viewport responsive (" + elapsedSec.toFixed(1) + "s elapsed)...";
        }
      }, 250);
    }

    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      webglContextLost = true;
      loadingTitleEl.textContent = "3D Viewport Frozen (WebGL Lost)";
      loadingDetailEl.textContent = "GPU graphics context was reset. Reload the model to recover.";
      loadingDismissBtn.classList.remove("hidden");
      loadingOverlay.classList.remove("hidden");
    });
    canvas.addEventListener("webglcontextrestored", function () {
      webglContextLost = false;
      finishLoading();
      render();
    });

    var canvasStage = window.FOSS.dom.el("div", {
      className: "model3d-canvas-stage"
    }, [canvas, measureOverlayCanvas, tripodCanvas, emptyOverlay, loadingOverlay]);

    var viewportFooter = window.FOSS.dom.el("div", {
      className: "model3d-viewport-footer",
      "data-testid": "model3d-viewport-footer"
    }, [emptyHint, overlayStack]);

    container.appendChild(toolbar);
    container.appendChild(canvasStage);
    container.appendChild(viewportFooter);

    var gl = null;
    var shaderProg = null;
    var posBuffer = null;
    var normBuffer = null;
    var linesPosBuffer = null;

    try {
      gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (gl) {
        var vsSource = [
          "attribute vec3 aPos;",
          "attribute vec3 aNorm;",
          "uniform mat4 uProj;",
          "uniform mat4 uView;",
          "varying vec3 vNorm;",
          "varying vec3 vPos;",
          "void main() {",
          "  vNorm = aNorm;",
          "  vPos = aPos;",
          "  gl_Position = uProj * uView * vec4(aPos, 1.0);",
          "}"
        ].join("\n");

        var fsSource = [
          "precision mediump float;",
          "varying vec3 vNorm;",
          "varying vec3 vPos;",
          "uniform vec4 uColor;",
          "uniform vec3 uLightDir;",
          "uniform int uUnlit;",
          "void main() {",
          "  if (uUnlit == 1) {",
          "    gl_FragColor = uColor;",
          "  } else if (uUnlit == 2) {",
          "    gl_FragColor = vec4(normalize(vNorm) * 0.5 + 0.5, 1.0);",
          "  } else {",
          "    vec3 norm = normalize(vNorm);",
          "    vec3 light = normalize(uLightDir);",
          "    float diff = max(dot(norm, light), 0.25);",
          "    vec3 col = uColor.rgb * diff;",
          "    gl_FragColor = vec4(col, uColor.a);",
          "  }",
          "}"
        ].join("\n");

        function compileShader(type, src) {
          var s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          return s;
        }

        var vs = compileShader(gl.VERTEX_SHADER, vsSource);
        var fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
        shaderProg = gl.createProgram();
        gl.attachShader(shaderProg, vs);
        gl.attachShader(shaderProg, fs);
        gl.linkProgram(shaderProg);

        shaderProg.aPos = gl.getAttribLocation(shaderProg, "aPos");
        shaderProg.aNorm = gl.getAttribLocation(shaderProg, "aNorm");
        shaderProg.uProj = gl.getUniformLocation(shaderProg, "uProj");
        shaderProg.uView = gl.getUniformLocation(shaderProg, "uView");
        shaderProg.uColor = gl.getUniformLocation(shaderProg, "uColor");
        shaderProg.uLightDir = gl.getUniformLocation(shaderProg, "uLightDir");
        shaderProg.uUnlit = gl.getUniformLocation(shaderProg, "uUnlit");

        posBuffer = gl.createBuffer();
        normBuffer = gl.createBuffer();
        linesPosBuffer = gl.createBuffer();
      }
    } catch (e) {
      gl = null;
    }

    function drawLines(coords, color) {
      if (!gl || !coords || coords.length === 0) return;
      gl.uniform1i(shaderProg.uUnlit, 1);
      gl.uniform4fv(shaderProg.uColor, new Float32Array(color));
      gl.bindBuffer(gl.ARRAY_BUFFER, linesPosBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, coords, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(shaderProg.aPos);
      gl.vertexAttribPointer(shaderProg.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(shaderProg.aNorm);
      gl.vertexAttrib3f(shaderProg.aNorm, 0, 1, 0);
      gl.drawArrays(gl.LINES, 0, coords.length / 3);
    }

    function renderTripodGizmo() {
      if (!tripodCanvas) return;
      if (!showAxes) {
        tripodCanvas.classList.add("hidden");
        return;
      }
      tripodCanvas.classList.remove("hidden");
      var tctx = tripodCanvas.getContext("2d");
      if (!tctx) return;
      tctx.clearRect(0, 0, 72, 72);

      var cx = 36;
      var cy = 36;
      var len = 24;
      var cosP = Math.cos(camera.pitch);
      var sinP = Math.sin(camera.pitch);
      var sinY = Math.sin(camera.yaw);
      var cosY = Math.cos(camera.yaw);

      var axisStyle = getComputedStyle(document.documentElement);
      var axes = [
        { label: "X", dir: [cosY, -sinY * sinP], color: axisStyle.getPropertyValue("--danger-text").trim() },
        { label: "Y", dir: [0, -cosP], color: axisStyle.getPropertyValue("--success-text").trim() },
        { label: "Z", dir: [-sinY, -cosY * sinP], color: axisStyle.getPropertyValue("--accent-text").trim() }
      ];

      axes.forEach(function (ax) {
        var ex = cx + ax.dir[0] * len;
        var ey = cy + ax.dir[1] * len;
        tctx.beginPath();
        tctx.moveTo(cx, cy);
        tctx.lineTo(ex, ey);
        tctx.strokeStyle = ax.color;
        tctx.lineWidth = 2.5;
        tctx.stroke();

        tctx.fillStyle = ax.color;
        tctx.font = "bold 0.625rem sans-serif";
        var offsetX = ax.dir[0] >= 0 ? 4 : -10;
        var offsetY = ax.dir[1] >= 0 ? 10 : -4;
        tctx.fillText(ax.label, ex + offsetX, ey + offsetY);
      });
    }

    function render() {
      if (!canvas) return;
      var w = canvas.clientWidth || 640;
      var h = canvas.clientHeight || 480;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (measureOverlayCanvas && (measureOverlayCanvas.width !== w || measureOverlayCanvas.height !== h)) {
        measureOverlayCanvas.width = w;
        measureOverlayCanvas.height = h;
      }
      if (measureOverlayCanvas) {
        var octx = measureOverlayCanvas.getContext("2d");
        if (octx) octx.clearRect(0, 0, w, h);
      }

      renderTripodGizmo();

      if (showBoundingBox && modelBounds && modelBounds.min && modelBounds.max) {
        var dx = modelBounds.max[0] - modelBounds.min[0];
        var dy = modelBounds.max[1] - modelBounds.min[1];
        var dz = modelBounds.max[2] - modelBounds.min[2];
        bboxBadge.textContent = "L: " + dx.toFixed(2) + " x W: " + dy.toFixed(2) + " x H: " + dz.toFixed(2) + " " + unitLabel();
        bboxBadge.classList.remove("hidden");
      } else {
        bboxBadge.classList.add("hidden");
      }

      if (showScales && modelBounds) {
        var sp = modelBounds.span || 1.0;
        var st = sp / 10;
        scaleBadge.textContent = "Grid: " + st.toFixed(st < 1 ? 2 : 1) + " " + unitLabel() + " | Span: " + sp.toFixed(2) + " " + unitLabel();
        scaleBadge.classList.remove("hidden");
      } else {
        scaleBadge.classList.add("hidden");
      }

      if (!gl) {
        var ctx2d = canvas.getContext("2d");
        if (ctx2d) {
          ctx2d.clearRect(0, 0, w, h);
          ctx2d.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text-muted").trim();
          ctx2d.font = "0.875rem sans-serif";
          ctx2d.textAlign = "center";
          ctx2d.fillText("WebGL not available.", w / 2, h / 2);
        }
        return;
      }

      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.12, 0.14, 0.17, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(shaderProg);

      var aspect = w / Math.max(1, h);
      var proj = mat4Perspective(0.785, aspect, 0.05, 5000.0);

      var eyeX = camera.target[0] + camera.distance * Math.sin(camera.yaw) * Math.cos(camera.pitch);
      var eyeY = camera.target[1] + camera.distance * Math.sin(camera.pitch);
      var eyeZ = camera.target[2] + camera.distance * Math.cos(camera.yaw) * Math.cos(camera.pitch);
      var view = mat4LookAt([eyeX, eyeY, eyeZ], camera.target, [0, 1, 0]);

      gl.uniformMatrix4fv(shaderProg.uProj, false, proj);
      gl.uniformMatrix4fv(shaderProg.uView, false, view);
      gl.uniform3f(shaderProg.uLightDir, 0.4, 0.8, 0.6);

      // Render Reference Grid
      if (showScales) {
        var gridPoints = [];
        var gHalf = Math.max((modelBounds.span || 1.0) * 1.5, 5.0);
        var gStep = gHalf / 5;
        var gFloor = modelBounds && modelBounds.min ? (modelBounds.min[1] - modelBounds.center[1]) : 0;
        for (var coord = -gHalf; coord <= gHalf + 0.001; coord += gStep) {
          gridPoints.push(coord, gFloor, -gHalf, coord, gFloor, gHalf);
          gridPoints.push(-gHalf, gFloor, coord, gHalf, gFloor, coord);
        }
        drawLines(new Float32Array(gridPoints), [0.38, 0.44, 0.52, 0.4]);
      }

      // Render 3D Model Mesh or Wireframe
      if (modelMeshBuffer) {
        if (renderMode === "wireframe") {
          gl.uniform1i(shaderProg.uUnlit, 1);
          gl.uniform4f(shaderProg.uColor, 0.9, 0.55, 0.2, 1.0);
          gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, modelMeshBuffer.wireframePositions, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(shaderProg.aPos);
          gl.vertexAttribPointer(shaderProg.aPos, 3, gl.FLOAT, false, 0, 0);
          gl.disableVertexAttribArray(shaderProg.aNorm);
          gl.drawArrays(gl.LINES, 0, modelMeshBuffer.wireframeCount);
        } else {
          gl.uniform1i(shaderProg.uUnlit, renderMode === "normal" ? 2 : 0);
          gl.uniform4f(shaderProg.uColor, 0.65, 0.68, 0.76, 1.0);

          gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, modelMeshBuffer.positions, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(shaderProg.aPos);
          gl.vertexAttribPointer(shaderProg.aPos, 3, gl.FLOAT, false, 0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, normBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, modelMeshBuffer.normals, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(shaderProg.aNorm);
          gl.vertexAttribPointer(shaderProg.aNorm, 3, gl.FLOAT, false, 0, 0);

          gl.drawArrays(gl.TRIANGLES, 0, modelMeshBuffer.vertexCount);
        }
      }

      // Render 3D Coordinate Axes
      if (showAxes) {
        var axisLen = Math.max((modelBounds.span || 1.0) * 0.5, 1.0);
        var xAxis = new Float32Array([
          0, 0, 0, axisLen, 0, 0,
          axisLen * 0.9, axisLen * 0.03, 0, axisLen, 0, 0,
          axisLen * 0.9, -axisLen * 0.03, 0, axisLen, 0, 0,
          -axisLen * 0.35, 0, 0, 0, 0, 0
        ]);
        drawLines(xAxis, [0.92, 0.22, 0.22, 1.0]);

        var yAxis = new Float32Array([
          0, 0, 0, 0, axisLen, 0,
          axisLen * 0.03, axisLen * 0.9, 0, 0, axisLen, 0,
          -axisLen * 0.03, axisLen * 0.9, 0, 0, axisLen, 0,
          0, -axisLen * 0.35, 0, 0, 0, 0
        ]);
        drawLines(yAxis, [0.2, 0.85, 0.25, 1.0]);

        var zAxis = new Float32Array([
          0, 0, 0, 0, 0, axisLen,
          0, axisLen * 0.03, axisLen * 0.9, 0, 0, axisLen,
          0, -axisLen * 0.03, axisLen * 0.9, 0, 0, axisLen,
          0, 0, -axisLen * 0.35, 0, 0, 0
        ]);
        drawLines(zAxis, [0.25, 0.55, 0.95, 1.0]);
      }

      // Render Bounding Box Wireframe
      if (showBoundingBox && modelBounds && modelBounds.min && modelBounds.max) {
        var bMin = modelBounds.min;
        var bMax = modelBounds.max;
        var mcx = modelBounds.center[0];
        var mcy = modelBounds.center[1];
        var mcz = modelBounds.center[2];
        var x0 = bMin[0] - mcx, x1 = bMax[0] - mcx;
        var y0 = bMin[1] - mcy, y1 = bMax[1] - mcy;
        var z0 = bMin[2] - mcz, z1 = bMax[2] - mcz;

        var bboxEdges = new Float32Array([
          x0, y0, z0, x1, y0, z0,
          x1, y0, z0, x1, y1, z0,
          x1, y1, z0, x0, y1, z0,
          x0, y1, z0, x0, y0, z0,
          x0, y0, z1, x1, y0, z1,
          x1, y0, z1, x1, y1, z1,
          x1, y1, z1, x0, y1, z1,
          x0, y1, z1, x0, y0, z1,
          x0, y0, z0, x0, y0, z1,
          x1, y0, z0, x1, y0, z1,
          x1, y1, z0, x1, y1, z1,
          x0, y1, z0, x0, y1, z1
        ]);
        drawLines(bboxEdges, [0.65, 0.45, 0.85, 0.9]);
      }

      // Render Cutting Planes
      cuttingPlanes.forEach(function (plane, pIdx) {
        var norm = plane.normal;
        var orig = plane.origin;
        var mcx = modelBounds.center[0];
        var mcy = modelBounds.center[1];
        var mcz = modelBounds.center[2];
        var ox = orig[0] - mcx;
        var oy = orig[1] - mcy;
        var oz = orig[2] - mcz;

        var pSpan = Math.max((modelBounds.span || 1.0) * 0.8, 1.0);
        var uFinal = plane.uAxis;
        var vVec = plane.vAxis;
        if (!uFinal || !vVec) {
          var uVec = [0, 1, 0];
          if (Math.abs(norm[1]) > 0.9) uVec = [1, 0, 0];
          vVec = [norm[1] * uVec[2] - norm[2] * uVec[1], norm[2] * uVec[0] - norm[0] * uVec[2], norm[0] * uVec[1] - norm[1] * uVec[0]];
          var vLen = Math.hypot(vVec[0], vVec[1], vVec[2]) || 1.0;
          vVec[0] /= vLen; vVec[1] /= vLen; vVec[2] /= vLen;
          uFinal = [vVec[1] * norm[2] - vVec[2] * norm[1], vVec[2] * norm[0] - vVec[0] * norm[2], vVec[0] * norm[1] - vVec[1] * norm[0]];
        }

        var c0 = [ox - uFinal[0] * pSpan - vVec[0] * pSpan, oy - uFinal[1] * pSpan - vVec[1] * pSpan, oz - uFinal[2] * pSpan - vVec[2] * pSpan];
        var c1 = [ox + uFinal[0] * pSpan - vVec[0] * pSpan, oy + uFinal[1] * pSpan - vVec[1] * pSpan, oz + uFinal[2] * pSpan - vVec[2] * pSpan];
        var c2 = [ox + uFinal[0] * pSpan + vVec[0] * pSpan, oy + uFinal[1] * pSpan + vVec[1] * pSpan, oz + uFinal[2] * pSpan + vVec[2] * pSpan];
        var c3 = [ox - uFinal[0] * pSpan + vVec[0] * pSpan, oy - uFinal[1] * pSpan + vVec[1] * pSpan, oz - uFinal[2] * pSpan + vVec[2] * pSpan];

        var pColor = (pIdx === selectedPlaneIdx) ? [0.95, 0.45, 0.15, 0.9] : [0.35, 0.65, 0.95, 0.6];
        var pEdges = new Float32Array([
          c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
          c1[0], c1[1], c1[2], c2[0], c2[1], c2[2],
          c2[0], c2[1], c2[2], c3[0], c3[1], c3[2],
          c3[0], c3[1], c3[2], c0[0], c0[1], c0[2]
        ]);
        drawLines(pEdges, pColor);
      });

      // Render 3D Measurement Markers (Point A, Point B, and connecting 3D line)
      var vpMat = mat4Multiply(proj, view);
      var mcxM = modelBounds.center[0];
      var mcyM = modelBounds.center[1];
      var mczM = modelBounds.center[2];
      var markerSize = Math.max((modelBounds.span || 1.0) * 0.045, 0.2);

      function toLocalPos(pt) {
        return [pt[0] - mcxM, pt[1] - mcyM, pt[2] - mczM];
      }

      function drawMarkerCrosshair(localPt, colorVec) {
        var x = localPt[0], y = localPt[1], z = localPt[2], r = markerSize;
        var lines = new Float32Array([
          x - r, y, z, x + r, y, z,
          x, y - r, z, x, y + r, z,
          x, y, z - r, x, y, z + r,
          x - r, y, z, x, y + r, z,
          x, y + r, z, x + r, y, z,
          x + r, y, z, x, y - r, z,
          x, y - r, z, x - r, y, z,
          x, y, z - r, x, y + r, z
        ]);
        gl.disable(gl.DEPTH_TEST);
        drawLines(lines, colorVec);
        gl.enable(gl.DEPTH_TEST);
      }

      var localA = measureVisual.a ? toLocalPos(measureVisual.a) : null;
      var localB = measureVisual.b ? toLocalPos(measureVisual.b) : null;
      if (localA && localB) {
        gl.disable(gl.DEPTH_TEST);
        drawLines(new Float32Array([
          localA[0], localA[1], localA[2],
          localB[0], localB[1], localB[2]
        ]), [0.98, 0.85, 0.22, 1.0]);
        gl.enable(gl.DEPTH_TEST);
      }
      if (localA) drawMarkerCrosshair(localA, [0.18, 0.92, 0.55, 1.0]);
      if (localB) drawMarkerCrosshair(localB, [0.98, 0.45, 0.18, 1.0]);

      if (measureOverlayCanvas) {
        var octx2 = measureOverlayCanvas.getContext("2d");
        if (octx2) {
          var hudStyle = getComputedStyle(document.documentElement);
          var bgHudCol = hudStyle.getPropertyValue("--bg-app").trim() || hudStyle.getPropertyValue("--bg-surface").trim();
          var colPointA = hudStyle.getPropertyValue("--success-text").trim();
          var colPointB = hudStyle.getPropertyValue("--danger-text").trim();
          var colDist = hudStyle.getPropertyValue("--warning-text").trim();
          var drawTag = function (localPt, labelText, fillCss) {
            var p2d = projectWorldToCanvas(localPt, vpMat, w, h);
            if (!p2d) return;
            octx2.save();
            octx2.beginPath();
            octx2.arc(p2d[0], p2d[1], 5, 0, Math.PI * 2);
            octx2.fillStyle = fillCss;
            octx2.fill();
            octx2.strokeStyle = bgHudCol;
            octx2.lineWidth = 1.5;
            octx2.stroke();
            octx2.font = "bold 0.6875rem sans-serif";
            var tw = octx2.measureText(labelText).width;
            var bx = Math.min(w - tw - 12, p2d[0] + 8);
            var by = Math.max(18, p2d[1] - 8);
            octx2.fillStyle = bgHudCol;
            octx2.fillRect(bx - 4, by - 11, tw + 8, 15);
            octx2.fillStyle = fillCss;
            octx2.fillText(labelText, bx, by);
            octx2.restore();
          };
          if (localA) drawTag(localA, "A (" + measureVisual.a[0].toFixed(1) + "," + measureVisual.a[1].toFixed(1) + "," + measureVisual.a[2].toFixed(1) + ")", colPointA);
          if (localB) drawTag(localB, "B (" + measureVisual.b[0].toFixed(1) + "," + measureVisual.b[1].toFixed(1) + "," + measureVisual.b[2].toFixed(1) + ")", colPointB);
          if (localA && localB) {
            var midLocal = [(localA[0] + localB[0]) * 0.5, (localA[1] + localB[1]) * 0.5, (localA[2] + localB[2]) * 0.5];
            var d3d = Math.hypot(
              measureVisual.b[0] - measureVisual.a[0],
              measureVisual.b[1] - measureVisual.a[1],
              measureVisual.b[2] - measureVisual.a[2]
            );
            drawTag(midLocal, d3d.toFixed(2) + " " + unitLabel(), colDist);
          }
        }
      }
    }

    function getRayFromClient(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(1, rect.width);
      var h = Math.max(1, rect.height);
      var nx = ((clientX - rect.left) / w) * 2 - 1;
      var ny = -((clientY - rect.top) / h) * 2 + 1;
      var proj = mat4Perspective(0.785, w / h, 0.05, 5000.0);
      var eyeX = camera.target[0] + camera.distance * Math.sin(camera.yaw) * Math.cos(camera.pitch);
      var eyeY = camera.target[1] + camera.distance * Math.sin(camera.pitch);
      var eyeZ = camera.target[2] + camera.distance * Math.cos(camera.yaw) * Math.cos(camera.pitch);
      var view = mat4LookAt([eyeX, eyeY, eyeZ], camera.target, [0, 1, 0]);
      var inv = mat4Invert(mat4Multiply(proj, view));
      if (!inv) return null;
      var nearPt = unprojectNdc(nx, ny, -1.0, inv);
      var farPt = unprojectNdc(nx, ny, 1.0, inv);
      var dx = farPt[0] - nearPt[0];
      var dy = farPt[1] - nearPt[1];
      var dz = farPt[2] - nearPt[2];
      var dlen = Math.hypot(dx, dy, dz) || 1.0;
      return {
        origin: nearPt,
        dir: [dx / dlen, dy / dlen, dz / dlen]
      };
    }

    function pickModelPoint(clientX, clientY) {
      var ray = getRayFromClient(clientX, clientY);
      if (!ray || !modelMeshBuffer || !modelMeshBuffer.positions) {
        return [modelBounds.center[0], modelBounds.center[1], modelBounds.center[2]];
      }
      var pos = modelMeshBuffer.positions;
      var ro = ray.origin;
      var rd = ray.dir;
      var bestT = Infinity;
      var bestLocal = null;
      var snapTol = Math.max((modelBounds.span || 1.0) * 0.035, 0.05);

      for (var i = 0; i < pos.length; i += 9) {
        var v0x = pos[i], v0y = pos[i + 1], v0z = pos[i + 2];
        var v1x = pos[i + 3], v1y = pos[i + 4], v1z = pos[i + 5];
        var v2x = pos[i + 6], v2y = pos[i + 7], v2z = pos[i + 8];

        var e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
        var e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;
        var px = rd[1] * e2z - rd[2] * e2y;
        var py = rd[2] * e2x - rd[0] * e2z;
        var pz = rd[0] * e2y - rd[1] * e2x;
        var det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-8) continue;

        var invDet = 1.0 / det;
        var tx = ro[0] - v0x, ty = ro[1] - v0y, tz = ro[2] - v0z;
        var u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < -0.001 || u > 1.001) continue;

        var qx = ty * e1z - tz * e1y;
        var qy = tz * e1x - tx * e1z;
        var qz = tx * e1y - ty * e1x;
        var v = (rd[0] * qx + rd[1] * qy + rd[2] * qz) * invDet;
        if (v < -0.001 || u + v > 1.001) continue;

        var t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (t > 0.0 && t < bestT) {
          bestT = t;
          var hx = ro[0] + rd[0] * t;
          var hy = ro[1] + rd[1] * t;
          var hz = ro[2] + rd[2] * t;
          // Vertex snap when close to any corner of the hit triangle
          var d0 = Math.hypot(hx - v0x, hy - v0y, hz - v0z);
          var d1 = Math.hypot(hx - v1x, hy - v1y, hz - v1z);
          var d2 = Math.hypot(hx - v2x, hy - v2y, hz - v2z);
          var minD = Math.min(d0, d1, d2);
          if (minD <= snapTol) {
            if (minD === d0) bestLocal = [v0x, v0y, v0z];
            else if (minD === d1) bestLocal = [v1x, v1y, v1z];
            else bestLocal = [v2x, v2y, v2z];
          } else {
            bestLocal = [hx, hy, hz];
          }
        }
      }

      if (bestLocal) {
        return [
          bestLocal[0] + modelBounds.center[0],
          bestLocal[1] + modelBounds.center[1],
          bestLocal[2] + modelBounds.center[2]
        ];
      }
      // Fallback: intersect ray with plane through model center perpendicular to view
      var eyeDx = ro[0] - camera.target[0];
      var eyeDy = ro[1] - camera.target[1];
      var eyeDz = ro[2] - camera.target[2];
      var denom = rd[0] * rd[0] + rd[1] * rd[1] + rd[2] * rd[2] || 1.0;
      var tFallback = -(eyeDx * rd[0] + eyeDy * rd[1] + eyeDz * rd[2]) / denom;
      return [
        ro[0] + rd[0] * tFallback + modelBounds.center[0],
        ro[1] + rd[1] * tFallback + modelBounds.center[1],
        ro[2] + rd[2] * tFallback + modelBounds.center[2]
      ];
    }

    // Interactive mouse drag controls
    var isDragging = false;
    var didDragMove = false;
    var dragAction = "rotate";
    var lastMouseX = 0;
    var lastMouseY = 0;
    var downX = 0;
    var downY = 0;

    function resolveDragAction(e) {
      var cfg = getControlsConfig();
      if (e.button === 1) return cfg.middleDrag || "pan";
      if (e.button === 2) return cfg.rightDrag || "pan";
      if (e.button === 0) {
        if (e.shiftKey) return cfg.shiftLeftDrag || "pan";
        if (e.ctrlKey || e.metaKey) return cfg.ctrlLeftDrag || "zoom";
        return cfg.leftDrag || "rotate";
      }
      return "none";
    }

    canvas.addEventListener("contextmenu", function (e) {
      e.preventDefault();
    });

    canvas.addEventListener("mousedown", function (e) {
      var act = resolveDragAction(e);
      if (act === "none") return;
      if (e.button === 1) e.preventDefault();
      isDragging = true;
      didDragMove = false;
      dragAction = act;
      downX = lastMouseX = e.clientX;
      downY = lastMouseY = e.clientY;
      canvas.style.setProperty("cursor", "grabbing");
    });

    window.addEventListener("mousemove", function (e) {
      if (!isDragging) return;
      var dx = e.clientX - lastMouseX;
      var dy = e.clientY - lastMouseY;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) {
        didDragMove = true;
      }
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;

      var cfg = getControlsConfig();
      if (dragAction === "rotate") {
        var sx = cfg.invertX ? -1 : 1;
        var sy = cfg.invertY ? -1 : 1;
        camera.yaw -= dx * 0.01 * sx;
        camera.pitch = Math.max(-1.52, Math.min(1.52, camera.pitch + dy * 0.01 * sy));
      } else if (dragAction === "pan") {
        var panSpeed = camera.distance * 0.002;
        var cY = Math.cos(camera.yaw);
        var sY = Math.sin(camera.yaw);
        camera.target[0] -= (dx * cY) * panSpeed;
        camera.target[1] += dy * panSpeed;
        camera.target[2] += (dx * sY) * panSpeed;
      } else if (dragAction === "zoom") {
        var factor = Math.pow(1.008, dy);
        camera.distance = Math.max(0.1, Math.min(2000.0, camera.distance * factor));
      }
      render();
    });

    window.addEventListener("mouseup", function () {
      if (isDragging) {
        isDragging = false;
        canvas.style.setProperty("cursor", pickMode ? "crosshair" : "grab");
      }
    });

    canvas.addEventListener("wheel", function (e) {
      var cfg = getControlsConfig();
      if (cfg.wheel === "none") return;
      e.preventDefault();
      var zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      camera.distance = Math.max(0.1, Math.min(2000.0, camera.distance * zoomFactor));
      render();
    }, { passive: false });

    canvas.addEventListener("click", function (e) {
      if (didDragMove) {
        didDragMove = false;
        return;
      }
      if (pickMode && sharedViewportInstance.onPickPoint) {
        var pickedPt = pickModelPoint(e.clientX, e.clientY);
        if (pickMode === "point_a") {
          measureVisual.a = pickedPt;
        } else if (pickMode === "point_b") {
          measureVisual.b = pickedPt;
        }
        sharedViewportInstance.onPickPoint(pickMode, pickedPt);
        pickMode = null;
        canvas.style.setProperty("cursor", "grab");
        render();
      }
    });

    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () {
        render();
      });
      ro.observe(container);
    }

    sharedViewportInstance = {
      el: container,
      canvas: canvas,
      render: render,
      startLoading: startLoading,
      finishLoading: finishLoading,
      setPickMode: function (mode) {
        pickMode = mode;
        canvas.style.setProperty("cursor", mode ? "crosshair" : "grab");
      },
      onPickPoint: null,
      onUnitChange: null
    };

    window.addEventListener("foss:tool-defaults-changed", function (e) {
      if (!e.detail || e.detail.toolId !== "model3d") return;
      applyStoredDefaults();
      syncControls();
      render();
      if (sharedViewportInstance.onUnitChange) sharedViewportInstance.onUnitChange();
    });

    setTimeout(render, 50);
    return sharedViewportInstance;
  }

  var activeToolbarSync = null;

  function applyMeshBufferResponse(res) {
    if (!res || !res.info) return;
    currentModelInfo = res.info;
    if (res.vertices && res.faces) {
      try {
        currentVertices = base64ToFloat32Array(res.vertices);
        currentFaces = base64ToUint32Array(res.faces);
        modelMeshBuffer = buildMeshBuffers(currentVertices, currentFaces);
        var vp = getSharedViewport();
        var ov = document.querySelector("[data-testid='model3d-empty-overlay']");
        if (ov) ov.classList.add("hidden");
        vp.render();
      } catch (err) {
        // Ignore buffer errors
      }
    }
    if (activeToolbarSync) activeToolbarSync();
  }

  function applyOperationsPreview(onDone) {
    if (!currentModelPath) return Promise.resolve(null);
    var vp = sharedViewportInstance || getSharedViewport();
    if (vp && vp.startLoading) vp.startLoading("Updating 3D preview...");
    return window.FOSS.api("model3d_apply_ops", {
      file_path: currentModelPath,
      operations: getEffectiveOperations()
    }).then(function (res) {
      if (res && res.ok !== false) {
        applyMeshBufferResponse(res);
        if (onDone) onDone(res);
      }
      if (vp && vp.finishLoading) vp.finishLoading();
      return res;
    }).catch(function (err) {
      if (vp && vp.finishLoading) vp.finishLoading();
      window.FOSS.toast.show({ message: (err && err.message) || "Failed to apply operation.", type: "error" });
    });
  }

  // Model Loading helper
  function loadModelGeometry(path, onLoaded) {
    currentModelPath = path;
    opsQueue = [];
    liveDraftOps = { scale: null, rotate: null, simplify: null };
    if (livePreviewTimer) {
      clearTimeout(livePreviewTimer);
      livePreviewTimer = null;
    }
    measureVisual.a = null;
    measureVisual.b = null;
    var vp = sharedViewportInstance || getSharedViewport();
    if (vp && vp.startLoading) vp.startLoading("Loading 3D model...");
    window.FOSS.api("model3d_load", { file_path: path }).then(function (res) {
      if (res && res.info) {
        applyMeshBufferResponse(res);
        if (onLoaded) onLoaded(res);
      }
      if (vp && vp.finishLoading) vp.finishLoading();
    }).catch(function (err) {
      if (vp && vp.finishLoading) vp.finishLoading();
      window.FOSS.toast.show({ message: err.message || "Failed to load 3D model.", type: "error" });
    });
  }

  // Top Model Toolbar
  function createModelToolbar(onModelChange) {
    var toolbar = window.FOSS.dom.el("div", {
      className: "model3d-topbar",
      "data-testid": "model3d-topbar"
    });

    var fileBadge = window.FOSS.dom.el("span", {
      className: "font-mono text-xs text-muted",
      "data-testid": "model3d-loaded-file",
      "data-truncate-ok": "true",
      title: currentModelPath ? currentModelPath.split(/[/\\]/).pop() : "No model loaded",
      text: currentModelPath ? currentModelPath.split(/[/\\]/).pop() : "No model loaded"
    });

    var chipsContainer = window.FOSS.dom.el("div", {
      className: "row gap-1 items-center",
      "data-testid": "model3d-chips"
    });

    function updateChips() {
      chipsContainer.replaceChildren();
      if (currentModelInfo) {
        var vCount = currentModelInfo.vertex_count || 0;
        var fCount = currentModelInfo.triangle_count || 0;
        var wt = currentModelInfo.watertight ? "Watertight" : "Non-Manifold";
        chipsContainer.appendChild(window.FOSS.dom.el("span", { className: "badge text-xs", text: vCount + " Vertices" }));
        chipsContainer.appendChild(window.FOSS.dom.el("span", { className: "badge text-xs", text: fCount + " Faces" }));
        chipsContainer.appendChild(window.FOSS.dom.el("span", { className: "badge " + (currentModelInfo.watertight ? "success" : "neutral") + " text-xs", text: wt }));
      }
      var fName = currentModelPath ? currentModelPath.split(/[/\\]/).pop() : "No model loaded";
      fileBadge.textContent = fName;
      fileBadge.title = fName;
    }

    updateChips();
    activeToolbarSync = function () {
      updateChips();
      if (onModelChange) onModelChange();
    };

    var openBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "model3d-open-btn",
      onClick: function () {
        window.FOSS.api("select_files", {
          title: "Open 3D Model",
          file_types: ["stl", "obj", "ply", "off", "glb", "gltf", "3mf", "step", "stp", "iges", "igs"]
        }).then(function (res) {
          if (res && res.paths && res.paths.length > 0) {
            loadModelGeometry(res.paths[0], function () {
              updateChips();
              activeToolbarSync = function () {
                updateChips();
                if (onModelChange) onModelChange();
              };
              if (onModelChange) onModelChange();
            });
          }
        });
      }
    }, [window.FOSS.icons.el("folder", 14), window.FOSS.dom.el("span", { text: "Open 3D Model" })]);

    var centerOriginBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-center-origin-btn",
      title: "Center model bounding box at (0,0,0) in live preview and queue",
      text: "Center Origin",
      onClick: function () {
        if (!currentModelPath) return;
        opsQueue.push({ op: "center_origin", label: "Center Origin" });
        applyOperationsPreview(function () {
          window.FOSS.toast.show({ message: "Centered preview updated (queued for save).", type: "info" });
        });
      }
    });

    var repairBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-repair-btn",
      title: "Repair holes, duplicate faces, and normals in live preview and queue",
      text: "Repair Mesh",
      onClick: function () {
        if (!currentModelPath) return;
        opsQueue.push({ op: "repair", label: "Repair Mesh" });
        applyOperationsPreview(function () {
          window.FOSS.toast.show({ message: "Repaired preview updated (queued for save).", type: "info" });
        });
      }
    });

    var watertightBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-watertight-btn",
      title: "Attempt to close open shells and non-manifold holes into a watertight solid mesh",
      text: "Make Watertight",
      onClick: function () {
        if (!currentModelPath) return;
        opsQueue.push({ op: "make_watertight", label: "Make Watertight Solid" });
        applyOperationsPreview(function (res) {
          var isWt = res && res.info && res.info.watertight;
          window.FOSS.toast.show({
            message: isWt ? "Mesh converted to watertight solid (queued for save)." : "Watertight repair pass applied (queued for save).",
            type: isWt ? "success" : "info"
          });
        });
      }
    });

    var saveModifiedBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "model3d-save-modified-btn",
      title: "Save or convert current preview with all edits applied",
      text: "Save / Export...",
      onClick: function () {
        if (!currentModelPath) return;
        pickModelSavePath("Save / Export 3D Model").then(function (outP) {
          if (!outP) return;
          window.FOSS.api("model3d_apply_ops", {
            file_path: currentModelPath,
            operations: getEffectiveOperations(),
            output_path: outP
          }).then(function (res) {
            if (res && res.output_path) {
              window.FOSS.toast.show({ message: "Saved model to " + res.output_path, type: "success" });
            }
          });
        });
      }
    });

    var leftGroup = window.FOSS.dom.el("div", { className: "row gap-2 items-center flex-wrap" }, [
      openBtn,
      fileBadge,
      chipsContainer
    ]);

    var rightGroup = window.FOSS.dom.el("div", { className: "row gap-1 items-center flex-wrap" }, [
      centerOriginBtn,
      repairBtn,
      watertightBtn,
      saveModifiedBtn
    ]);

    toolbar.appendChild(leftGroup);
    toolbar.appendChild(rightGroup);
    return { el: toolbar, update: updateChips };
  }

  // Tab 1: Inspector & Tools
  function renderUnifiedInspector(panel, ctx) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "tool-page-model3d");

    var viewport = getSharedViewport();

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "model3d-inspector-status",
      text: "Ready"
    });

    var topbarObj = createModelToolbar(function () {
      updateInspectorData();
      if (typeof updateOpsQueueUI === "function") updateOpsQueueUI();
    });

    var unitSelect = window.FOSS.dom.el("select", {
      className: "select select-sm",
      "data-testid": "model3d-unit-select",
      "aria-label": "Display Unit",
      title: "Display Unit",
      onChange: function () {
        displayUnit = unitSelect.value;
        viewport.render();
        updateInspectorData();
      }
    }, [
      window.FOSS.dom.el("option", { value: "mm", text: "mm" }),
      window.FOSS.dom.el("option", { value: "inch", text: "inch" })
    ]);
    unitSelect.value = displayUnit;

    // Inspector Cards (compact ribbon groups)
    var infoCard = window.FOSS.dom.el("div", {
      className: "card card-compact",
      "data-testid": "model3d-info-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Geometry" }),
        unitSelect
      ]),
      window.FOSS.dom.el("div", { className: "grid grid-cols-3 gap-1 text-xs", "data-testid": "model3d-info-grid" }, [
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "Fmt: " }), window.FOSS.dom.el("span", { "data-testid": "model3d-format", text: currentModelInfo ? currentModelInfo.format || "Mesh" : "N/A" })]),
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "WT: " }), window.FOSS.dom.el("span", { "data-testid": "model3d-watertight", text: currentModelInfo ? (currentModelInfo.watertight ? "Yes" : "No") : "N/A" })]),
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "Verts: " }), window.FOSS.dom.el("span", { "data-testid": "model3d-vertex-count", text: currentModelInfo ? String(currentModelInfo.vertex_count || 0) : "0" })]),
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "Faces: " }), window.FOSS.dom.el("span", { "data-testid": "model3d-face-count", text: currentModelInfo ? String(currentModelInfo.triangle_count || 0) : "0" })]),
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "Vol: " }), window.FOSS.dom.el("span", { "data-testid": "model3d-volume", text: currentModelInfo ? String(currentModelInfo.volume ? currentModelInfo.volume.toFixed(2) : "0.00") : "0.00" })]),
        window.FOSS.dom.el("div", {}, [window.FOSS.dom.el("span", { className: "text-muted", text: "Area: " }), window.FOSS.dom.el("span", { text: currentModelInfo ? String(currentModelInfo.surface_area ? currentModelInfo.surface_area.toFixed(2) : "0.00") : "0.00" })])
      ]),
      window.FOSS.dom.el("div", { className: "text-xs" }, [
        window.FOSS.dom.el("span", { className: "text-muted", text: "Size: " }),
        window.FOSS.dom.el("span", {
          "data-testid": "model3d-bbox-lwh",
          className: "font-mono font-semibold",
          text: modelBounds && modelBounds.min ? (modelBounds.max[0] - modelBounds.min[0]).toFixed(2) + " x " + (modelBounds.max[1] - modelBounds.min[1]).toFixed(2) + " x " + (modelBounds.max[2] - modelBounds.min[2]).toFixed(2) + " " + unitLabel() : "--"
        })
      ])
    ]);

    function updateInspectorData() {
      var stats = currentModelInfo || {};
      var fmtEl = panel.querySelector("[data-testid='model3d-format']");
      if (fmtEl) fmtEl.textContent = stats.format || stats.backend || "Mesh";
      var wtEl = panel.querySelector("[data-testid='model3d-watertight']");
      if (wtEl) wtEl.textContent = stats.watertight ? "Yes" : "No";
      var vEl = panel.querySelector("[data-testid='model3d-vertex-count']");
      if (vEl) vEl.textContent = String(stats.vertex_count || 0);
      var fEl = panel.querySelector("[data-testid='model3d-face-count']");
      if (fEl) fEl.textContent = String(stats.triangle_count || 0);
      var volEl = panel.querySelector("[data-testid='model3d-volume']");
      if (volEl) volEl.textContent = String(stats.volume ? stats.volume.toFixed(2) : "0.00");
      unitSelect.value = displayUnit;
      var lwhEl = panel.querySelector("[data-testid='model3d-bbox-lwh']");
      if (lwhEl && modelBounds && modelBounds.min) {
        var dx = modelBounds.max[0] - modelBounds.min[0];
        var dy = modelBounds.max[1] - modelBounds.min[1];
        var dz = modelBounds.max[2] - modelBounds.min[2];
        var fxLive = (typeof scaleXInput !== "undefined" && !liveDraftOps.scale) ? (parseFloat(scaleXInput.value) || 1.0) : 1.0;
        var fyLive = (typeof scaleYInput !== "undefined" && !liveDraftOps.scale) ? (parseFloat(scaleYInput.value) || 1.0) : 1.0;
        var fzLive = (typeof scaleZInput !== "undefined" && !liveDraftOps.scale) ? (parseFloat(scaleZInput.value) || 1.0) : 1.0;
        var scaledNote = (fxLive !== 1 || fyLive !== 1 || fzLive !== 1) ? " (scaled)" : "";
        lwhEl.textContent = (dx * fxLive).toFixed(2) + " x " + (dy * fyLive).toFixed(2) + " x " + (dz * fzLive).toFixed(2) + " " + unitLabel() + scaledNote;
      }
      if (typeof updateDimReadouts === "function") {
        updateDimReadouts();
      }
      if (typeof updateSimplifyEstimate === "function") {
        updateSimplifyEstimate();
      }
    }

    // Scale Model Card
    var factorInput = window.FOSS.dom.el("input", {
      type: "number",
      step: "0.1",
      value: "1.0",
      className: "input",
      "data-testid": "model3d-scale-factor",
      "aria-label": "Scale Factor",
      title: "Scale Factor (e.g. 2.0 = double size, 0.5 = half size)",
      style: "width: 5rem;"
    });

    var scaleXInput = window.FOSS.dom.el("input", {
      type: "number",
      step: "0.1",
      value: "1.0",
      className: "input",
      "data-testid": "model3d-scale-x",
      "aria-label": "Scale X",
      title: "Scale X Factor",
      style: "min-width: 0; width: 100%;"
    });
    var dimXReadout = window.FOSS.dom.el("div", { className: "text-xs text-muted font-mono mt-1", "data-testid": "model3d-dim-x", text: "X: --" });

    var scaleYInput = window.FOSS.dom.el("input", {
      type: "number",
      step: "0.1",
      value: "1.0",
      className: "input",
      "data-testid": "model3d-scale-y",
      "aria-label": "Scale Y",
      title: "Scale Y Factor",
      style: "min-width: 0; width: 100%;"
    });
    var dimYReadout = window.FOSS.dom.el("div", { className: "text-xs text-muted font-mono mt-1", "data-testid": "model3d-dim-y", text: "Y: --" });

    var scaleZInput = window.FOSS.dom.el("input", {
      type: "number",
      step: "0.1",
      value: "1.0",
      className: "input",
      "data-testid": "model3d-scale-z",
      "aria-label": "Scale Z",
      title: "Scale Z Factor",
      style: "min-width: 0; width: 100%;"
    });
    var dimZReadout = window.FOSS.dom.el("div", { className: "text-xs text-muted font-mono mt-1", "data-testid": "model3d-dim-z", text: "Z: --" });

    var defaultUniformScale = window.FOSS.toolDefaults.get("model3d", "uniform_scale", true) !== false;
    var uniformCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: defaultUniformScale,
      "data-testid": "model3d-uniform-scale-check",
      "aria-label": "Uniform scale across axes",
      title: "Uniform scale across axes"
    });

    function updateDimReadouts() {
      if (!dimXReadout) return;
      if (!modelBounds || !modelBounds.min) {
        dimXReadout.textContent = "X: --";
        dimYReadout.textContent = "Y: --";
        dimZReadout.textContent = "Z: --";
        return;
      }
      var dx = modelBounds.max[0] - modelBounds.min[0];
      var dy = modelBounds.max[1] - modelBounds.min[1];
      var dz = modelBounds.max[2] - modelBounds.min[2];

      var fx = parseFloat(scaleXInput.value) || 1.0;
      var fy = parseFloat(scaleYInput.value) || 1.0;
      var fz = parseFloat(scaleZInput.value) || 1.0;
      var appX = liveDraftOps.scale ? (liveDraftOps.scale.factor_x || 1.0) : 1.0;
      var appY = liveDraftOps.scale ? (liveDraftOps.scale.factor_y || 1.0) : 1.0;
      var appZ = liveDraftOps.scale ? (liveDraftOps.scale.factor_z || 1.0) : 1.0;
      var multX = liveScaleSynced ? (fx / appX) : fx;
      var multY = liveScaleSynced ? (fy / appY) : fy;
      var multZ = liveScaleSynced ? (fz / appZ) : fz;

      dimXReadout.textContent = "X: " + (dx * multX).toFixed(2) + " " + unitLabel();
      dimYReadout.textContent = "Y: " + (dy * multY).toFixed(2) + " " + unitLabel();
      dimZReadout.textContent = "Z: " + (dz * multZ).toFixed(2) + " " + unitLabel();
      var lwhEl = panel.querySelector("[data-testid='model3d-bbox-lwh']");
      if (lwhEl) {
        var isScaled = Math.abs(fx - 1) > 1e-4 || Math.abs(fy - 1) > 1e-4 || Math.abs(fz - 1) > 1e-4;
        lwhEl.textContent = (dx * multX).toFixed(2) + " x " + (dy * multY).toFixed(2) + " x " + (dz * multZ).toFixed(2) + " " + unitLabel() + (isScaled ? " (scaled)" : "");
      }
    }

    var liveScaleSynced = false;

    function onScaleInputChanged() {
      var factor = parseFloat(factorInput.value || "1.0");
      var fx = uniformCheck.checked ? factor : parseFloat(scaleXInput.value || factorInput.value || "1.0");
      var fy = uniformCheck.checked ? factor : parseFloat(scaleYInput.value || factorInput.value || "1.0");
      var fz = uniformCheck.checked ? factor : parseFloat(scaleZInput.value || factorInput.value || "1.0");
      if (!Number.isFinite(fx) || fx <= 0) fx = 1.0;
      if (!Number.isFinite(fy) || fy <= 0) fy = 1.0;
      if (!Number.isFinite(fz) || fz <= 0) fz = 1.0;
      if (Math.abs(fx - 1) > 1e-4 || Math.abs(fy - 1) > 1e-4 || Math.abs(fz - 1) > 1e-4) {
        liveDraftOps.scale = {
          op: "scale",
          factor: factor,
          factor_x: fx,
          factor_y: fy,
          factor_z: fz,
          label: uniformCheck.checked ? ("Scale x" + fx) : ("Scale (" + fx + ", " + fy + ", " + fz + ")")
        };
      } else {
        liveDraftOps.scale = null;
      }
      liveScaleSynced = false;
      updateDimReadouts();
      scheduleLivePreview(function () {
        liveScaleSynced = Boolean(liveDraftOps.scale);
        updateInspectorData();
      });
    }

    factorInput.addEventListener("input", function () {
      if (uniformCheck.checked) {
        scaleXInput.value = factorInput.value;
        scaleYInput.value = factorInput.value;
        scaleZInput.value = factorInput.value;
      }
      onScaleInputChanged();
    });

    scaleXInput.addEventListener("input", onScaleInputChanged);
    scaleYInput.addEventListener("input", onScaleInputChanged);
    scaleZInput.addEventListener("input", onScaleInputChanged);

    uniformCheck.addEventListener("change", function () {
      if (uniformCheck.checked) {
        scaleXInput.value = factorInput.value;
        scaleYInput.value = factorInput.value;
        scaleZInput.value = factorInput.value;
      }
      onScaleInputChanged();
    });

    var scaleResultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "model3d-scale-result",
      style: "min-width: 0; max-width: 100%; overflow-x: hidden;"
    });

    var applyScaleBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "model3d-apply-scale-btn",
      title: "Commit current scale to operations queue",
      text: "Apply Scale",
      onClick: function () {
        if (!currentModelPath) return;
        var factor = parseFloat(factorInput.value || "1.0");
        var fx = uniformCheck.checked ? factor : parseFloat(scaleXInput.value || factorInput.value || "1.0");
        var fy = uniformCheck.checked ? factor : parseFloat(scaleYInput.value || factorInput.value || "1.0");
        var fz = uniformCheck.checked ? factor : parseFloat(scaleZInput.value || factorInput.value || "1.0");
        liveDraftOps.scale = null;
        liveScaleSynced = false;
        opsQueue.push({
          op: "scale",
          factor: factor,
          factor_x: fx,
          factor_y: fy,
          factor_z: fz,
          label: uniformCheck.checked ? ("Scale x" + fx) : ("Scale (" + fx + ", " + fy + ", " + fz + ")")
        });
        factorInput.value = "1.0";
        scaleXInput.value = "1.0";
        scaleYInput.value = "1.0";
        scaleZInput.value = "1.0";
        applyOperationsPreview(function () {
          scaleResultHost.replaceChildren(window.FOSS.components.resultCard({
            title: "Scale Queued in Preview",
            message: "Applied scale (" + fx + ", " + fy + ", " + fz + ")."
          }));
          scaleResultHost.classList.remove("hidden");
          statusBar.textContent = "Queued scale (" + fx + ", " + fy + ", " + fz + ") to live preview.";
        });
      }
    });

    var inchToMmBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm",
      title: "Set scale multiplier from inches to millimeters (25.4x)",
      text: "In -> Mm (x25.4)",
      onClick: function () {
        factorInput.value = "25.4";
        scaleXInput.value = "25.4";
        scaleYInput.value = "25.4";
        scaleZInput.value = "25.4";
        onScaleInputChanged();
      }
    });

    var mmToInchBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm",
      title: "Set scale multiplier from millimeters to inches (0.03937x)",
      text: "Mm -> In (/25.4)",
      onClick: function () {
        factorInput.value = "0.03937";
        scaleXInput.value = "0.03937";
        scaleYInput.value = "0.03937";
        scaleZInput.value = "0.03937";
        onScaleInputChanged();
      }
    });

    var scaleCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-1",
      "data-testid": "model3d-scale-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Scale" }),
        window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [
          factorInput,
          applyScaleBtn
        ])
      ]),
      window.FOSS.dom.el("div", { className: "row items-center justify-between flex-wrap gap-1" }, [
        window.FOSS.dom.el("label", { className: "row gap-1 items-center text-xs" }, [
          uniformCheck,
          window.FOSS.dom.el("span", { text: "Uniform" })
        ]),
        window.FOSS.dom.el("div", { className: "row gap-1 items-center" }, [
          inchToMmBtn,
          mmToInchBtn
        ])
      ]),
      window.FOSS.dom.el("div", { className: "axis-triple-row gap-1 w-full" }, [
        window.FOSS.dom.el("div", {}, [scaleXInput, dimXReadout]),
        window.FOSS.dom.el("div", {}, [scaleYInput, dimYReadout]),
        window.FOSS.dom.el("div", {}, [scaleZInput, dimZReadout])
      ]),
      scaleResultHost
    ]);

    // Measurement Card
    var p1x = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point A X", title: "Point A X", value: "0", style: "min-width: 0; width: 100%;" });
    var p1y = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point A Y", title: "Point A Y", value: "0", style: "min-width: 0; width: 100%;" });
    var p1z = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point A Z", title: "Point A Z", value: "0", style: "min-width: 0; width: 100%;" });

    var p2x = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point B X", title: "Point B X", value: "10", style: "min-width: 0; width: 100%;" });
    var p2y = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point B Y", title: "Point B Y", value: "10", style: "min-width: 0; width: 100%;" });
    var p2z = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Point B Z", title: "Point B Z", value: "10", style: "min-width: 0; width: 100%;" });

    var pickPointABtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-pick-a-btn",
      title: "Click a point directly on the 3D surface to set Point A (snaps to vertices)",
      text: "Pick Point A",
      onClick: function () {
        viewport.setPickMode("point_a");
        window.FOSS.toast.show({ message: "Click on 3D model surface to select Point A.", type: "info" });
      }
    });

    var pickPointBBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-pick-b-btn",
      title: "Click a point directly on the 3D surface to set Point B (snaps to vertices)",
      text: "Pick Point B",
      onClick: function () {
        viewport.setPickMode("point_b");
        window.FOSS.toast.show({ message: "Click on 3D model surface to select Point B.", type: "info" });
      }
    });

    viewport.onUnitChange = updateInspectorData;

    function syncMeasureVisualFromInputs() {
      measureVisual.a = [parseFloat(p1x.value || "0"), parseFloat(p1y.value || "0"), parseFloat(p1z.value || "0")];
      measureVisual.b = [parseFloat(p2x.value || "0"), parseFloat(p2y.value || "0"), parseFloat(p2z.value || "0")];
      viewport.render();
    }

    function computeDistanceNow() {
      var ptA = [parseFloat(p1x.value || "0"), parseFloat(p1y.value || "0"), parseFloat(p1z.value || "0")];
      var ptB = [parseFloat(p2x.value || "0"), parseFloat(p2y.value || "0"), parseFloat(p2z.value || "0")];
      measureVisual.a = ptA;
      measureVisual.b = ptB;
      viewport.render();
      window.FOSS.api("model3d_measure", { p1: ptA, p2: ptB }).then(function (res) {
        if (res && res.distance !== undefined) {
          var valEl = distanceDisplay.querySelector("[data-testid='model3d-distance-value']");
          if (valEl) valEl.textContent = String(res.distance) + " " + unitLabel();
        }
      });
    }

    [p1x, p1y, p1z, p2x, p2y, p2z].forEach(function (inp) {
      inp.addEventListener("input", syncMeasureVisualFromInputs);
    });

    viewport.onPickPoint = function (mode, pt) {
      if (mode === "point_a") {
        p1x.value = pt[0].toFixed(2);
        p1y.value = pt[1].toFixed(2);
        p1z.value = pt[2].toFixed(2);
        measureVisual.a = [pt[0], pt[1], pt[2]];
      } else if (mode === "point_b") {
        p2x.value = pt[0].toFixed(2);
        p2y.value = pt[1].toFixed(2);
        p2z.value = pt[2].toFixed(2);
        measureVisual.b = [pt[0], pt[1], pt[2]];
      }
      if (measureVisual.a && measureVisual.b) {
        computeDistanceNow();
      } else {
        viewport.render();
      }
    };

    var distanceDisplay = window.FOSS.dom.el("span", {
      className: "badge badge-neutral font-mono font-semibold text-xs",
      "data-testid": "model3d-distance-display"
    }, [
      window.FOSS.dom.el("span", { "data-testid": "model3d-distance-value", text: "--" })
    ]);

    var calcDistanceBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      "data-testid": "model3d-measure-btn",
      title: "Calculate Euclidean 3D distance between Point A and Point B",
      text: "Calc",
      onClick: computeDistanceNow
    });

    var clearMeasureBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-sm",
      "data-testid": "model3d-clear-measure-btn",
      title: "Clear measurement points from 3D viewport",
      text: "Clear",
      onClick: function () {
        measureVisual.a = null;
        measureVisual.b = null;
        viewport.setPickMode(null);
        var valEl = distanceDisplay.querySelector("[data-testid='model3d-distance-value']");
        if (valEl) valEl.textContent = "--";
        viewport.render();
      }
    });

    // Whole-Model Rotation Card
    var rotXInput = window.FOSS.dom.el("input", { type: "number", step: "15", value: "0", className: "input", "data-testid": "model3d-rot-x", "aria-label": "Rotate X (deg)", title: "Rotate around X axis (degrees)", style: "min-width: 0; width: 100%;" });
    var rotYInput = window.FOSS.dom.el("input", { type: "number", step: "15", value: "0", className: "input", "data-testid": "model3d-rot-y", "aria-label": "Rotate Y (deg)", title: "Rotate around Y axis (degrees)", style: "min-width: 0; width: 100%;" });
    var rotZInput = window.FOSS.dom.el("input", { type: "number", step: "15", value: "0", className: "input", "data-testid": "model3d-rot-z", "aria-label": "Rotate Z (deg)", title: "Rotate around Z axis (degrees)", style: "min-width: 0; width: 100%;" });

    function onRotateInputChanged() {
      var rx = parseFloat(rotXInput.value || "0") || 0;
      var ry = parseFloat(rotYInput.value || "0") || 0;
      var rz = parseFloat(rotZInput.value || "0") || 0;
      if (rx || ry || rz) {
        liveDraftOps.rotate = { op: "rotate", rx: rx, ry: ry, rz: rz, label: "Rotate (" + rx + ", " + ry + ", " + rz + " deg)" };
      } else {
        liveDraftOps.rotate = null;
      }
      scheduleLivePreview(function () {
        statusBar.textContent = liveDraftOps.rotate
          ? ("Live rotation preview (" + rx + ", " + ry + ", " + rz + " deg).")
          : "Rotation reset to 0 deg.";
      });
    }

    [rotXInput, rotYInput, rotZInput].forEach(function (inp) {
      inp.addEventListener("input", onRotateInputChanged);
    });

    var applyRotateBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "model3d-apply-rotate-btn",
      title: "Commit whole-model rotation to operations queue",
      text: "Rotate Model",
      onClick: function () {
        if (!currentModelPath) return;
        var rx = parseFloat(rotXInput.value || "0");
        var ry = parseFloat(rotYInput.value || "0");
        var rz = parseFloat(rotZInput.value || "0");
        if (!rx && !ry && !rz) return;
        liveDraftOps.rotate = null;
        opsQueue.push({ op: "rotate", rx: rx, ry: ry, rz: rz, label: "Rotate (" + rx + ", " + ry + ", " + rz + " deg)" });
        rotXInput.value = "0";
        rotYInput.value = "0";
        rotZInput.value = "0";
        applyOperationsPreview(function () {
          statusBar.textContent = "Queued rotation (" + rx + ", " + ry + ", " + rz + " deg).";
        });
      }
    });

    var rotateCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-1",
      "data-testid": "model3d-rotate-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Rotate Model (deg)" }),
        applyRotateBtn
      ]),
      window.FOSS.dom.el("div", { className: "axis-triple-row gap-1 w-full" }, [rotXInput, rotYInput, rotZInput])
    ]);

    // Simplify Mesh Card (default 100%, live face estimate + live preview on input)
    var simplifyRatioInput = window.FOSS.dom.el("input", {
      type: "number",
      min: "5",
      max: "100",
      step: "5",
      value: "100",
      className: "input",
      "data-testid": "model3d-simplify-ratio",
      "aria-label": "Keep face percentage",
      title: "Target percentage of triangles to keep (5-100%)",
      style: "width: 4.5rem;"
    });

    var simplifyEstLabel = window.FOSS.dom.el("div", {
      className: "text-xs text-muted font-mono",
      "data-testid": "model3d-simplify-est",
      text: "100% (no reduction)"
    });

    function updateSimplifyEstimate() {
      var pct = Math.max(5, Math.min(100, parseFloat(simplifyRatioInput.value || "100") || 100));
      var baseFaces = (currentModelInfo && currentModelInfo.triangle_count) ? Number(currentModelInfo.triangle_count) : 0;
      if (baseFaces > 0) {
        var estFaces = Math.max(4, Math.round(baseFaces * (pct / 100.0)));
        simplifyEstLabel.textContent = "Est. " + estFaces + " / " + baseFaces + " faces (" + Math.round(pct) + "%)";
      } else {
        simplifyEstLabel.textContent = Math.round(pct) + "% target faces";
      }
    }

    simplifyRatioInput.addEventListener("input", function () {
      var pct = Math.max(5, Math.min(100, parseFloat(simplifyRatioInput.value || "100") || 100));
      updateSimplifyEstimate();
      if (pct < 100) {
        liveDraftOps.simplify = { op: "simplify", ratio: pct / 100.0, label: "Simplify (" + Math.round(pct) + "%)" };
      } else {
        liveDraftOps.simplify = null;
      }
      scheduleLivePreview(function (res) {
        if (res) {
          statusBar.textContent = "Live simplified preview: " + res.face_count + " faces (" + Math.round(pct) + "%).";
        }
      });
    });

    var simplifyBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      type: "button",
      "data-testid": "model3d-simplify-btn",
      title: "Commit mesh simplification to operations queue",
      text: "Simplify",
      onClick: function () {
        if (!currentModelPath) return;
        var rawPct = parseFloat(simplifyRatioInput.value || "100");
        var pct = Math.max(5, Math.min(98, rawPct >= 100 ? 50 : rawPct));
        var ratio = Math.round(pct) / 100.0;
        liveDraftOps.simplify = null;
        opsQueue.push({ op: "simplify", ratio: ratio, label: "Simplify (" + Math.round(pct) + "%)" });
        simplifyRatioInput.value = "100";
        updateSimplifyEstimate();
        applyOperationsPreview(function (res) {
          if (res) {
            statusBar.textContent = "Simplified mesh preview to " + res.face_count + " faces.";
          }
        });
      }
    });

    var simplifyCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-1",
      "data-testid": "model3d-simplify-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Simplify Mesh (%)" }),
        window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [simplifyRatioInput, simplifyBtn])
      ]),
      simplifyEstLabel
    ]);

    // Operations Queue & Save Card
    var opsListHost = window.FOSS.dom.el("div", {
      className: "row flex-wrap gap-1",
      "data-testid": "model3d-ops-list"
    });
    var opsSaveResultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "model3d-save-result",
      style: "min-width: 0; max-width: 100%; overflow-x: hidden;"
    });

    var clearOpsBtn = window.FOSS.dom.el("button", {
      className: "btn btn-ghost btn-xs",
      type: "button",
      "data-testid": "model3d-clear-ops-btn",
      title: "Clear all queued operations and revert preview to original file",
      text: "Reset Ops",
      onClick: function () {
        if (!opsQueue.length && !liveDraftOps.scale && !liveDraftOps.rotate && !liveDraftOps.simplify) return;
        opsQueue = [];
        liveDraftOps = { scale: null, rotate: null, simplify: null };
        liveScaleSynced = false;
        factorInput.value = "1.0";
        scaleXInput.value = "1.0";
        scaleYInput.value = "1.0";
        scaleZInput.value = "1.0";
        rotXInput.value = "0";
        rotYInput.value = "0";
        rotZInput.value = "0";
        simplifyRatioInput.value = "100";
        applyOperationsPreview(function () {
          statusBar.textContent = "Cleared operation queue; reverted to source model.";
        });
      }
    });

    var saveOpsBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary btn-sm",
      type: "button",
      "data-testid": "model3d-ops-save-btn",
      title: "Combine all queued operations and save to a new file",
      text: "Save Combined...",
      onClick: function () {
        if (!currentModelPath) return;
        pickModelSavePath("Save Combined Model").then(function (outP) {
          if (!outP) return;
          window.FOSS.api("model3d_apply_ops", {
            file_path: currentModelPath,
            operations: getEffectiveOperations(),
            output_path: outP
          }).then(function (res) {
            if (res && res.output_path) {
              opsSaveResultHost.replaceChildren();
              opsSaveResultHost.appendChild(window.FOSS.components.resultCard({
                title: "Modified Model Saved",
                outputPath: res.output_path
              }));
              opsSaveResultHost.classList.remove("hidden");
              statusBar.textContent = "Saved combined model to " + res.output_path;
            }
          });
        });
      }
    });

    function updateOpsQueueUI() {
      opsListHost.replaceChildren();
      if (!opsQueue.length) {
        opsListHost.appendChild(window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "No pending operations. Transform or repair to queue edits." }));
        return;
      }
      opsQueue.forEach(function (item, idx) {
        var chip = window.FOSS.dom.el("span", {
          className: "model3d-ops-chip",
          "data-testid": "model3d-op-chip-" + idx
        }, [
          window.FOSS.dom.el("span", { text: (idx + 1) + ". " + (item.label || item.op) }),
          window.FOSS.dom.el("button", {
            type: "button",
            className: "btn btn-ghost btn-xs",
            "data-dense": "true",
            title: "Remove operation",
            "aria-label": "Remove operation",
            text: "x",
            onClick: function () {
              opsQueue.splice(idx, 1);
              applyOperationsPreview();
            }
          })
        ]);
        opsListHost.appendChild(chip);
      });
    }
    updateOpsQueueUI();

    var opsQueueCard = window.FOSS.dom.el("div", {
      className: "card card-compact flex-col gap-1",
      "data-testid": "model3d-ops-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Operations Queue" }),
        window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [clearOpsBtn, saveOpsBtn])
      ]),
      opsListHost,
      opsSaveResultHost
    ]);

    var measureCard = window.FOSS.dom.el("div", {
      className: "card card-compact",
      "data-testid": "model3d-measure-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("div", { className: "card-title text-xs font-semibold", text: "Measure" }),
        window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [
          distanceDisplay,
          calcDistanceBtn,
          clearMeasureBtn
        ])
      ]),
      window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [
        pickPointABtn,
        window.FOSS.dom.el("div", { className: "axis-triple-row gap-1 grow" }, [p1x, p1y, p1z])
      ]),
      window.FOSS.dom.el("div", { className: "row items-center gap-1" }, [
        pickPointBBtn,
        window.FOSS.dom.el("div", { className: "axis-triple-row gap-1 grow" }, [p2x, p2y, p2z])
      ])
    ]);

    var setupGrid = window.FOSS.dom.el("div", {
      className: "model3d-setup-grid",
      "data-testid": "model3d-sidebar"
    }, [
      infoCard,
      scaleCard,
      rotateCard,
      simplifyCard,
      measureCard,
      opsQueueCard
    ]);

    var setupPanel = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "model3d-setup-panel"
    }, [
      topbarObj.el,
      setupGrid,
      statusBar
    ]);

    var workbench = window.FOSS.dom.el("div", {
      className: "workbench-panel tool-stack-workbench",
      "data-testid": "model3d-workbench"
    }, [
      setupPanel,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [viewport.el])
    ]);

    panel.appendChild(workbench);

    viewport.render();
  }

  // Tab 2: Cut Plane
  function renderCut(panel, ctx) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "tool-page-model3d");

    var viewport = getSharedViewport();

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "model3d-cut-status",
      text: "Ready"
    });

    var topbarObj = createModelToolbar();

    // Plane Origin & Normal Inputs
    var origX = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Origin X", title: "Origin X", value: "0", style: "min-width: 0; width: 100%;" });
    var origY = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Origin Y", title: "Origin Y", value: "0", style: "min-width: 0; width: 100%;" });
    var origZ = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Origin Z", title: "Origin Z", value: "0", style: "min-width: 0; width: 100%;" });

    var normX = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Normal X", title: "Normal X", value: "0", style: "min-width: 0; width: 100%;" });
    var normY = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Normal Y", title: "Normal Y", value: "0", style: "min-width: 0; width: 100%;" });
    var normZ = window.FOSS.dom.el("input", { type: "number", className: "input", "aria-label": "Normal Z", title: "Normal Z", value: "1", style: "min-width: 0; width: 100%;" });

    var angleRoll = window.FOSS.dom.el("input", { type: "number", className: "input", "data-testid": "model3d-cut-roll", "aria-label": "Roll X (deg)", title: "Roll X (deg)", value: "0", min: "-180", max: "180", style: "min-width: 0; width: 100%;" });
    var anglePitch = window.FOSS.dom.el("input", { type: "number", className: "input", "data-testid": "model3d-cut-pitch", "aria-label": "Pitch Y (deg)", title: "Pitch Y (deg)", value: "0", min: "-180", max: "180", style: "min-width: 0; width: 100%;" });
    var angleYaw = window.FOSS.dom.el("input", { type: "number", className: "input", "data-testid": "model3d-cut-yaw", "aria-label": "Yaw Z (deg)", title: "Yaw Z (deg)", value: "0", min: "-180", max: "180", style: "min-width: 0; width: 100%;" });
    var modeSelect = window.FOSS.dom.el("select", { className: "select select-sm text-xs", "data-testid": "model3d-cut-orient-mode", "aria-label": "Plane Orientation Mode", title: "Plane Orientation Mode" }, [
      window.FOSS.dom.el("option", { value: "normal", text: "Normal Vectors (X, Y, Z)" }),
      window.FOSS.dom.el("option", { value: "angles", text: "Euler Angles (Roll, Pitch, Yaw)" })
    ]);

    function normalToAngles(nx, ny, nz) {
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
      nx /= len; ny /= len; nz /= len;
      var pitch = Math.asin(Math.max(-1, Math.min(1, nx))) * (180 / Math.PI);
      var roll = Math.atan2(-ny, nz) * (180 / Math.PI);
      return {
        roll: Math.round(roll * 10) / 10,
        pitch: Math.round(pitch * 10) / 10,
        yaw: 0
      };
    }

    function syncInputsWithCurrentPlane() {
      var p = cuttingPlanes[selectedPlaneIdx] || { origin: [0, 0, 0], normal: [0, 0, 1] };
      origX.value = String(p.origin[0]);
      origY.value = String(p.origin[1]);
      origZ.value = String(p.origin[2]);
      normX.value = String(p.normal[0]);
      normY.value = String(p.normal[1]);
      normZ.value = String(p.normal[2]);

      if (p.euler) {
        angleRoll.value = String(p.euler[0] || 0);
        anglePitch.value = String(p.euler[1] || 0);
        angleYaw.value = String(p.euler[2] || 0);
      } else {
        var ang = normalToAngles(p.normal[0], p.normal[1], p.normal[2]);
        angleRoll.value = String(ang.roll);
        anglePitch.value = String(ang.pitch);
        angleYaw.value = String(ang.yaw);
      }
    }

    function updateCurrentPlane(fromAngle) {
      if (!cuttingPlanes[selectedPlaneIdx]) return;
      cuttingPlanes[selectedPlaneIdx].origin = [
        parseFloat(origX.value || "0"),
        parseFloat(origY.value || "0"),
        parseFloat(origZ.value || "0")
      ];
      if (fromAngle) {
        var rx = parseFloat(angleRoll.value || "0");
        var ry = parseFloat(anglePitch.value || "0");
        var rz = parseFloat(angleYaw.value || "0");
        var basis = eulerDegToBasis(rx, ry, rz);
        normX.value = String(basis.normal[0]);
        normY.value = String(basis.normal[1]);
        normZ.value = String(basis.normal[2]);
        cuttingPlanes[selectedPlaneIdx].normal = basis.normal;
        cuttingPlanes[selectedPlaneIdx].uAxis = basis.u;
        cuttingPlanes[selectedPlaneIdx].vAxis = basis.v;
        cuttingPlanes[selectedPlaneIdx].euler = [rx, ry, rz];
      } else {
        cuttingPlanes[selectedPlaneIdx].normal = [
          parseFloat(normX.value || "0"),
          parseFloat(normY.value || "0"),
          parseFloat(normZ.value || "1")
        ];
        cuttingPlanes[selectedPlaneIdx].uAxis = null;
        cuttingPlanes[selectedPlaneIdx].vAxis = null;
        cuttingPlanes[selectedPlaneIdx].euler = null;
        var ang = normalToAngles(cuttingPlanes[selectedPlaneIdx].normal[0], cuttingPlanes[selectedPlaneIdx].normal[1], cuttingPlanes[selectedPlaneIdx].normal[2]);
        angleRoll.value = String(ang.roll);
        anglePitch.value = String(ang.pitch);
        angleYaw.value = String(ang.yaw);
      }
      if (typeof updatePlanesUI === "function") updatePlanesUI();
      viewport.render();
    }

    [origX, origY, origZ, normX, normY, normZ].forEach(function (inp) {
      inp.addEventListener("input", function () { updateCurrentPlane(false); });
    });
    [angleRoll, anglePitch, angleYaw].forEach(function (inp) {
      inp.addEventListener("input", function () { updateCurrentPlane(true); });
    });

    syncInputsWithCurrentPlane();

    var pickOriginBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      title: "Click on 3D model surface to place the cut plane origin",
      text: "Pick Origin",
      onClick: function () {
        viewport.setPickMode("plane_origin");
        window.FOSS.toast.show({ message: "Click on 3D model to place plane origin.", type: "info" });
      }
    });

    viewport.onPickPoint = function (mode, pt) {
      if (mode === "plane_origin") {
        origX.value = pt[0].toFixed(2);
        origY.value = pt[1].toFixed(2);
        origZ.value = pt[2].toFixed(2);
        updateCurrentPlane(false);
      }
    };

    var viewDirBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      title: "Align plane normal to the current camera viewing angle",
      text: "From View Direction",
      onClick: function () {
        var cosP = Math.cos(camera.pitch);
        var sinP = Math.sin(camera.pitch);
        var sinY = Math.sin(camera.yaw);
        var cosY = Math.cos(camera.yaw);
        normX.value = (cosP * sinY).toFixed(3);
        normY.value = sinP.toFixed(3);
        normZ.value = (cosP * cosY).toFixed(3);
        updateCurrentPlane(false);
      }
    });

    var planesListEl = window.FOSS.dom.el("div", {
      className: "flex-col gap-1",
      "data-testid": "model3d-planes-list"
    });
    var planesTitleEl = window.FOSS.dom.el("span", {
      className: "card-title text-sm font-semibold",
      text: "Cutting Planes (" + cuttingPlanes.length + ")"
    });

    function updatePlanesUI() {
      planesTitleEl.textContent = "Cutting Planes (" + cuttingPlanes.length + ") - Editing #" + (selectedPlaneIdx + 1);
      planesListEl.replaceChildren();
      cuttingPlanes.forEach(function (pl, idx) {
        var isSel = idx === selectedPlaneIdx;
        var origText = pl.origin.map(function (v) { return Number(v).toFixed(1); }).join(", ");
        var normText = pl.normal.map(function (v) { return Number(v).toFixed(2); }).join(", ");
        var editBtn = window.FOSS.dom.el("button", {
          type: "button",
          className: "btn btn-xs " + (isSel ? "btn-primary" : "btn-secondary"),
          "data-testid": "model3d-edit-plane-btn-" + idx,
          title: "Edit Plane " + (idx + 1) + " Origin and Orientation",
          onClick: function (ev) {
            ev.stopPropagation();
            selectedPlaneIdx = idx;
            syncInputsWithCurrentPlane();
            updatePlanesUI();
            viewport.render();
            if (origX) origX.focus();
          }
        }, [window.FOSS.icons.el("edit", 12), window.FOSS.dom.el("span", { text: isSel ? "Editing" : "Edit" })]);

        var rowActions = [editBtn];
        if (cuttingPlanes.length > 1) {
          rowActions.push(window.FOSS.dom.el("button", {
            type: "button",
            className: "btn btn-ghost btn-xs text-danger",
            title: "Delete Plane",
            onClick: function (ev) {
              ev.stopPropagation();
              cuttingPlanes.splice(idx, 1);
              if (selectedPlaneIdx >= cuttingPlanes.length) selectedPlaneIdx = cuttingPlanes.length - 1;
              syncInputsWithCurrentPlane();
              updatePlanesUI();
              viewport.render();
            }
          }, [window.FOSS.icons.el("trash", 12)]));
        }

        var pItem = window.FOSS.dom.el("div", {
          className: "row justify-between items-center gap-2 p-2 rounded border border-border" + (isSel ? " bg-raised border-accent" : ""),
          "data-testid": "model3d-plane-item-" + idx,
          onClick: function () {
            selectedPlaneIdx = idx;
            syncInputsWithCurrentPlane();
            updatePlanesUI();
            viewport.render();
          }
        }, [
          window.FOSS.dom.el("div", { className: "row items-center gap-1 flex-wrap" }, [
            window.FOSS.dom.el("span", { className: "badge " + (isSel ? "accent" : "neutral") + " text-xs font-semibold", text: "Plane " + (idx + 1) }),
            window.FOSS.dom.el("span", { className: "badge neutral text-xs font-mono", text: "Pos (" + origText + ")" }),
            window.FOSS.dom.el("span", { className: "badge neutral text-xs font-mono", text: "Dir (" + normText + ")" })
          ]),
          window.FOSS.dom.el("div", { className: "row items-center gap-1" }, rowActions)
        ]);
        planesListEl.appendChild(pItem);
      });
    }

    var addPlaneBtn = window.FOSS.dom.el("button", {
      className: "btn btn-secondary btn-sm",
      "data-testid": "model3d-add-plane-btn",
      title: "Add another cutting plane",
      text: "+ Add Plane",
      onClick: function () {
        var defaultNorm = cuttingPlanes.length === 1 ? [0, 1, 0] : (cuttingPlanes.length === 2 ? [1, 0, 0] : [0, 0, 1]);
        cuttingPlanes.push({ origin: [0, 0, 0], normal: defaultNorm });
        selectedPlaneIdx = cuttingPlanes.length - 1;
        syncInputsWithCurrentPlane();
        updatePlanesUI();
        viewport.render();
      }
    });

    var planesCard = window.FOSS.dom.el("div", {
      className: "card card-compact",
      "data-testid": "model3d-planes-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center mb-1" }, [
        planesTitleEl,
        addPlaneBtn
      ]),
      planesListEl
    ]);

    updatePlanesUI();

    var originCard = window.FOSS.dom.el("div", {
      className: "card card-compact",
      "data-testid": "model3d-origin-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("span", { className: "card-title text-xs font-semibold", text: "Origin" }),
        pickOriginBtn
      ]),
      window.FOSS.dom.el("div", { className: "axis-triple-row gap-1" }, [origX, origY, origZ])
    ]);

    var normalInputsGrid = window.FOSS.dom.el("div", { className: "axis-triple-row gap-1" }, [normX, normY, normZ]);
    var angleInputsGrid = window.FOSS.dom.el("div", { className: "axis-triple-row gap-1 hidden", "data-testid": "model3d-cut-euler-grid" }, [angleRoll, anglePitch, angleYaw]);

    modeSelect.addEventListener("change", function () {
      var isAngle = modeSelect.value === "angles";
      normalInputsGrid.classList.toggle("hidden", isAngle);
      angleInputsGrid.classList.toggle("hidden", !isAngle);
    });

    var normalCard = window.FOSS.dom.el("div", {
      className: "card card-compact",
      "data-testid": "model3d-normal-card"
    }, [
      window.FOSS.dom.el("div", { className: "row justify-between items-center" }, [
        window.FOSS.dom.el("span", { className: "card-title text-xs font-semibold", text: "Orientation" }),
        modeSelect,
        viewDirBtn
      ]),
      normalInputsGrid,
      angleInputsGrid
    ]);

    var defaultCapCut = window.FOSS.toolDefaults.get("model3d", "cap_cut", true) !== false;
    var solidCapCheck = window.FOSS.dom.el("input", {
      type: "checkbox",
      checked: defaultCapCut,
      "data-testid": "model3d-cap-check",
      "aria-label": "Cap Cut Faces (Watertight Solid)",
      title: "Cap Cut Faces (Watertight Solid)"
    });

    var solidCapLabel = window.FOSS.dom.el("label", { className: "row items-center gap-2 text-xs" }, [
      solidCapCheck,
      window.FOSS.dom.el("span", { text: "Cap Cut Cross-Sections (Watertight Solid)" })
    ]);

    var resultHost = window.FOSS.dom.el("div", {
      className: "hidden",
      "data-testid": "model3d-cut-result",
      style: "min-width: 0; max-width: 100%; overflow-x: hidden;"
    });

    var cutPiecesListEl = window.FOSS.dom.el("div", {
      className: "flex-col gap-1",
      style: "max-height: 10rem; overflow-y: auto;"
    });

    var cutPiecesCard = window.FOSS.dom.el("div", {
      className: "card card-compact hidden",
      "data-testid": "model3d-cut-pieces-card"
    }, [
      window.FOSS.dom.el("div", { className: "card-title text-sm font-semibold", text: "Cut Pieces" }),
      cutPiecesListEl,
      window.FOSS.dom.el("div", { className: "row gap-1 items-center flex-wrap" }, [
        window.FOSS.dom.el("button", {
          title: "Export Piece",
          className: "btn btn-secondary btn-sm",
          "data-testid": "model3d-export-piece-btn",
          text: "Export Piece",
          onClick: function () {
            if (selectedPieceIdx < 0 || !cutPieces[selectedPieceIdx]) {
              window.FOSS.toast.show({ message: "Select a cut piece first.", type: "info" });
              return;
            }
            pickModelSavePath("Save Cut Piece", "stl").then(function (outP) {
              if (!outP) return;
              window.FOSS.api("model3d_export", { file_path: cutPieces[selectedPieceIdx], output_path: outP });
            });
          }
        }),
        window.FOSS.dom.el("button", {
          className: "btn btn-secondary btn-sm",
          "data-testid": "model3d-export-all-pieces-btn",
          text: "Export All Pieces",
          onClick: function () {
            if (!cutPieces || !cutPieces.length) return;
            window.FOSS.api("select_directory", { title: "Select Destination Directory" }).then(function (dirRes) {
              var outDir = (dirRes && dirRes.paths && dirRes.paths[0]) || "";
              if (!outDir) return;
              cutPieces.forEach(function (piecePath, idx) {
                var targetPath = outDir + "/piece_" + (idx + 1) + ".stl";
                window.FOSS.api("model3d_export", { file_path: piecePath, output_path: targetPath });
              });
              window.FOSS.toast.show({ message: "Exported all pieces to " + outDir, type: "success" });
            });
          }
        }),
        window.FOSS.dom.el("button", {
          title: "Cut Piece Again",
          className: "btn btn-secondary btn-sm",
          "data-testid": "model3d-recut-piece-btn",
          text: "Cut Piece Again",
          onClick: function () {
            if (selectedPieceIdx < 0 || !cutPieces[selectedPieceIdx]) return;
            loadModelGeometry(cutPieces[selectedPieceIdx]);
          }
        })
      ])
    ]);

    function updateCutPiecesUI(pieces) {
      cutPieces = pieces || [];
      cutPiecesListEl.replaceChildren();
      if (cutPieces.length > 0) {
        cutPiecesCard.classList.remove("hidden");
        cutPieces.forEach(function (pPath, idx) {
          var row = window.FOSS.dom.el("div", {
            className: "row justify-between items-center p-1",
            style: "cursor: pointer; border-radius: var(--radius-sm); border: var(--border-w) solid var(--border); min-width: 0; max-width: 100%; overflow-x: hidden;" + (idx === selectedPieceIdx ? " background: var(--bg-raised); border-color: var(--accent);" : ""),
            "data-testid": "model3d-piece-item-" + idx,
            onClick: function () {
              selectedPieceIdx = idx;
              updateCutPiecesUI(cutPieces);
              loadModelGeometry(pPath);
            }
          }, [
            window.FOSS.dom.el("span", { className: "text-xs font-semibold", text: "Piece " + (idx + 1) }),
            window.FOSS.dom.el("span", {
              className: "text-xs text-muted truncate font-mono",
              "data-truncate-ok": "true",
              title: pPath.split(/[/\\]/).pop(),
              style: "min-width: 0; max-width: 60%;",
              text: pPath.split(/[/\\]/).pop()
            })
          ]);
          cutPiecesListEl.appendChild(row);
        });
      }
    }

    var cutBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary",
      "data-testid": "model3d-cut-btn",
      text: "Slice Model Across Plane(s)",
      onClick: function () {
        if (!currentModelPath) {
          window.FOSS.toast.show({ message: "Please open a 3D model first.", type: "error" });
          return;
        }
        window.FOSS.api("select_directory", { title: "Select Destination Directory for Cut Pieces" }).then(function (dirRes) {
          var outDir = (dirRes && dirRes.paths && dirRes.paths[0]) || "";
          if (!outDir) return;
          statusBar.textContent = "Slicing 3D model...";
          if (viewport && viewport.startLoading) viewport.startLoading("Slicing 3D mesh...");
          window.FOSS.api("model3d_cut", {
            file_path: currentModelPath,
            planes: cuttingPlanes.map(function (pl) { return { origin: pl.origin, normal: pl.normal }; }),
            operations: getEffectiveOperations(),
            output_dir: outDir,
            cap: solidCapCheck.checked
          }).then(function (res) {
            if (viewport && viewport.finishLoading) viewport.finishLoading();
            if (res && res.pieces) {
              statusBar.textContent = "Sliced into " + res.pieces.length + " piece(s).";
              resultHost.replaceChildren();
              resultHost.appendChild(window.FOSS.components.resultCard({
                title: "Cut Completed",
                outputPath: outDir
              }));
              resultHost.classList.remove("hidden");
              updateCutPiecesUI(res.pieces);
            }
          }).catch(function () {
            if (viewport && viewport.finishLoading) viewport.finishLoading();
          });
        });
      }
    });

    var setupGridCut = window.FOSS.dom.el("div", {
      className: "model3d-setup-grid",
      "data-testid": "model3d-cut-sidebar"
    }, [
      planesCard,
      originCard,
      normalCard,
      window.FOSS.dom.el("div", { className: "card card-compact flex-col gap-2" }, [
        solidCapLabel,
        cutBtn,
        resultHost,
        cutPiecesCard
      ])
    ]);

    var setupPanelCut = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "model3d-setup-panel"
    }, [
      topbarObj.el,
      setupGridCut,
      statusBar
    ]);

    var workbenchCut = window.FOSS.dom.el("div", {
      className: "workbench-panel tool-stack-workbench",
      "data-testid": "model3d-workbench"
    }, [
      setupPanelCut,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [viewport.el])
    ]);

    panel.appendChild(workbenchCut);

    viewport.render();
  }

  // Tab 3: Export & Convert
  function renderExport(panel, ctx) {
    panel.replaceChildren();
    panel.setAttribute("data-testid", "tool-page-model3d");

    var viewport = getSharedViewport();

    var statusBar = window.FOSS.dom.el("div", {
      className: "text-xs text-muted",
      "data-testid": "model3d-export-status",
      text: "Ready"
    });

    var topbarObj = createModelToolbar();

    var defaultExportFormat = String(window.FOSS.toolDefaults.get("model3d", "export_format", "stl"));
    var formatSelect = window.FOSS.dom.el("select", {
      className: "input",
      "data-testid": "model3d-export-format",
      "aria-label": "Target Format",
      title: "Target Format",
      style: "width: 100%;"
    }, [
      window.FOSS.dom.el("option", { value: "stl", text: "STL (Mesh)" }),
      window.FOSS.dom.el("option", { value: "obj", text: "OBJ (Wavefront)" }),
      window.FOSS.dom.el("option", { value: "gltf", text: "GLTF (Scene)" }),
      window.FOSS.dom.el("option", { value: "ply", text: "PLY (Polygon)" }),
      window.FOSS.dom.el("option", { value: "step", text: "STEP (CAD Solid)" }),
      window.FOSS.dom.el("option", { value: "iges", text: "IGES (CAD Surface)" })
    ]);
    formatSelect.value = defaultExportFormat;

    var exportBtn = window.FOSS.dom.el("button", {
      className: "btn btn-primary",
      "data-testid": "model3d-export-btn",
      text: "Export 3D Model",
      onClick: function () {
        if (!currentModelPath) {
          window.FOSS.toast.show({ message: "Open a 3D model first.", type: "error" });
          return;
        }
        var chosen = formatSelect.value;
        var types = [SAVE_TYPE_DEFS[chosen]].concat(modelSaveTypes("").filter(function (t) { return t.extensions[0] !== chosen; }));
        window.FOSS.api("select_save_path", { title: "Export 3D Model", default_name: "model", file_types: types }).then(function (saveRes) {
          var outP = (saveRes && (saveRes.path || (saveRes.paths && saveRes.paths[0]))) || "";
          if (!outP) return;
          window.FOSS.api("model3d_export", {
            file_path: currentModelPath,
            output_path: outP,
            operations: getEffectiveOperations()
          }).then(function (res) {
            if (res && res.output_path) {
              window.FOSS.toast.show({ message: "Exported to " + res.output_path, type: "success" });
            }
          });
        });
      }
    });

    var setupPanelExport = window.FOSS.dom.el("div", {
      className: "card card-compact tool-setup-panel",
      "data-testid": "model3d-setup-panel"
    }, [
      topbarObj.el,
      window.FOSS.dom.el("div", {
        className: "tool-setup-bar",
        "data-testid": "model3d-export-sidebar"
      }, [
        window.FOSS.dom.el("span", { className: "text-xs text-muted", text: "Target Format:" }),
        formatSelect,
        exportBtn
      ]),
      statusBar
    ]);

    var workbenchExport = window.FOSS.dom.el("div", {
      className: "workbench-panel tool-stack-workbench",
      "data-testid": "model3d-workbench"
    }, [
      setupPanelExport,
      window.FOSS.dom.el("div", { className: "tool-output-stage" }, [viewport.el])
    ]);

    panel.appendChild(workbenchExport);

    viewport.render();
  }

  window.FOSS.router.register({
    id: "model3d",
    title: "3D Model Studio",
    navName: "3D Models",
    category: "Visuals",
    icon: "model3d",
    workbench: true,
    defaults: [
      { key: "render_mode", label: "Default render mode", type: "select", options: [{ value: "shaded", label: "Shaded" }, { value: "wireframe", label: "Wireframe" }, { value: "normal", label: "Normals" }], default: "shaded" },
      { key: "show_grid", label: "Show reference grid", type: "toggle", default: true },
      { key: "show_axes", label: "Show coordinate axes", type: "toggle", default: true },
      { key: "show_bbox", label: "Show bounding box by default", type: "toggle", default: false },
      { key: "unit", label: "Default unit", type: "select", options: [{ value: "mm", label: "Millimeters (mm)" }, { value: "inch", label: "Inches (in)" }], default: "mm" },
      { key: "export_format", label: "Default export format", type: "select", options: ["stl", "obj", "gltf", "ply", "step", "iges"], default: "stl" },
      { key: "cap_cut", label: "Cap cut cross-sections (watertight solid)", type: "toggle", default: true },
      { key: "uniform_scale", label: "Uniform scale across axes by default", type: "toggle", default: true }
    ],
    tabs: [
      { id: "inspector", label: "Inspector & Tools", render: renderUnifiedInspector },
      { id: "cut", label: "Cut Plane", render: renderCut },
      { id: "export", label: "Export & Convert", render: renderExport }
    ]
  });
})();
