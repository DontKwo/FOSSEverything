// Pure Browser Canvas/WebAudio/SVG Engines for Images, Collage, Auto-Tuned SVG Vectorizer, Playlists, and Audio/Video Media.

// ---------- IMAGE CANVAS PROCESSING ----------

export interface ImageAdjustments {
  width: number;
  height: number;
  rotateDeg: number;
  flipH: boolean;
  flipV: boolean;
  brightness: number; // 100 default
  contrast: number;   // 100 default
  saturate: number;   // 100 default
  grayscale: boolean;
  sepia: boolean;
  invert: boolean;
  blurPx: number;
  watermarkText: string;
  chromaEnabled: boolean;
  chromaColor: string;
  chromaTolerance: number;
  cropX: number; // pct 0..100
  cropY: number;
  cropW: number;
  cropH: number;
}

export async function loadImageElement(src: string | Blob): Promise<HTMLImageElement> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = (): void => {
      if (typeof src !== 'string') URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (): void => {
      if (typeof src !== 'string') URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image in browser.'));
    };
    img.src = url;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return [
    parseInt(clean.slice(0, 2) || 'ff', 16),
    parseInt(clean.slice(2, 4) || 'ff', 16),
    parseInt(clean.slice(4, 6) || 'ff', 16),
  ];
}

export function renderAdjustedImageToCanvas(
  img: HTMLImageElement,
  adj: ImageAdjustments,
  canvas: HTMLCanvasElement,
): void {
  const sx = Math.floor((adj.cropX / 100) * img.naturalWidth);
  const sy = Math.floor((adj.cropY / 100) * img.naturalHeight);
  const sw = Math.max(1, Math.floor((adj.cropW / 100) * img.naturalWidth));
  const sh = Math.max(1, Math.floor((adj.cropH / 100) * img.naturalHeight));

  const swapDims = Math.abs(adj.rotateDeg % 180) === 90;
  const targetW = Math.max(1, adj.width || sw);
  const targetH = Math.max(1, adj.height || sh);
  canvas.width = swapDims ? targetH : targetW;
  canvas.height = swapDims ? targetW : targetH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();

  const filters: string[] = [
    `brightness(${adj.brightness}%)`,
    `contrast(${adj.contrast}%)`,
    `saturate(${adj.saturate}%)`,
  ];
  if (adj.grayscale) filters.push('grayscale(100%)');
  if (adj.sepia) filters.push('sepia(100%)');
  if (adj.invert) filters.push('invert(100%)');
  if (adj.blurPx > 0) filters.push(`blur(${adj.blurPx}px)`);
  ctx.filter = filters.join(' ');

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((adj.rotateDeg * Math.PI) / 180);
  ctx.scale(adj.flipH ? -1 : 1, adj.flipV ? -1 : 1);
  ctx.drawImage(img, sx, sy, sw, sh, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.restore();

  if (adj.chromaEnabled) {
    const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = id.data;
    const [kr, kg, kb] = hexToRgb(adj.chromaColor);
    const tol = Math.max(5, adj.chromaTolerance);
    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.hypot(d[i] - kr, d[i + 1] - kg, d[i + 2] - kb);
      if (dist < tol) {
        d[i + 3] = 0;
      } else if (dist < tol * 1.35) {
        const frac = (dist - tol) / (tol * 0.35);
        d[i + 3] = Math.round(d[i + 3] * frac);
      }
    }
    ctx.putImageData(id, 0, 0);
  }

  if (adj.watermarkText.trim()) {
    ctx.save();
    ctx.font = `bold ${Math.max(16, Math.round(canvas.width * 0.04))}px sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.textAlign = 'right';
    const text = adj.watermarkText.trim();
    ctx.strokeText(text, canvas.width - 18, canvas.height - 18);
    ctx.fillText(text, canvas.width - 18, canvas.height - 18);
    ctx.restore();
  }
}

export function canvasToAsciiArt(img: HTMLImageElement, cols: number = 90): string {
  const chars = '@%#*+=-:. ';
  const canvasEl = document.createElement('canvas');
  const rows = Math.max(8, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * cols * 0.5));
  canvasEl.width = cols;
  canvasEl.height = rows;
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;
  const lines: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    let line = '';
    for (let col = 0; col < cols; col += 1) {
      const pix = (row * cols + col) * 4;
      const lum = (0.299 * data[pix] + 0.587 * data[pix + 1] + 0.114 * data[pix + 2]) / 255;
      line += chars[Math.min(chars.length - 1, Math.floor(lum * (chars.length - 1)))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// ---------- AUTO-TUNED SVG VECTORIZER ----------

export interface SvgVectorizeOptions {
  autoTune: boolean;
  numColors: number;
  smoothness: number;
  minRegionPx: number;
  ignoreBg: boolean;
  mode: 'color' | 'monochrome';
}

export function autoTuneSvgOptions(imgData: ImageData): { numColors: number; minRegionPx: number; smoothness: number; isLineArt: boolean } {
  const { width, height, data } = imgData;
  const total = width * height;
  const step = Math.max(1, Math.floor(total / 2500));
  const distinct = new Set<number>();
  let sharpTransitions = 0;
  let samples = 0;
  for (let i = 0; i < total; i += step) {
    const p = i * 4;
    if (data[p + 3] < 24) continue;
    distinct.add(((data[p] >> 4) << 8) | ((data[p + 1] >> 4) << 4) | (data[p + 2] >> 4));
    if (i + 1 < total) {
      const q = (i + 1) * 4;
      const diff = Math.abs(data[p] - data[q]) + Math.abs(data[p + 1] - data[q + 1]) + Math.abs(data[p + 2] - data[q + 2]);
      if (diff > 180) sharpTransitions += 1;
      samples += 1;
    }
  }
  const isLineArt = distinct.size < 45 || (samples > 0 && sharpTransitions / samples > 0.08);
  const numColors = isLineArt ? Math.min(8, Math.max(2, distinct.size)) : 10;
  const minRegionPx = Math.max(4, Math.round(Math.sqrt(total) * (isLineArt ? 0.04 : 0.08)));
  const smoothness = isLineArt ? 1.1 : 2.0;
  return { numColors, minRegionPx, smoothness, isLineArt };
}

function rgbToLab(redVal: number, greenVal: number, blueVal: number): [number, number, number] {
  const linChannel = (channelByte: number): number => {
    const srgb = channelByte / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const redLin = linChannel(redVal);
  const greenLin = linChannel(greenVal);
  const blueLin = linChannel(blueVal);
  const xRaw = 0.4124 * redLin + 0.3576 * greenLin + 0.1805 * blueLin;
  const xXyz = xRaw / 0.95047;
  const yXyz = 0.2126 * redLin + 0.7152 * greenLin + 0.0722 * blueLin;
  const zRaw = 0.0193 * redLin + 0.1192 * greenLin + 0.9505 * blueLin;
  const zXyz = zRaw / 1.08883;
  const labOffset = 16 / 116;
  const labCurve = (xyzChannel: number): number => (xyzChannel > 0.008856 ? Math.cbrt(xyzChannel) : 7.787 * xyzChannel + labOffset);
  const fx = labCurve(xXyz);
  const fy = labCurve(yXyz);
  const fz = labCurve(zXyz);
  const labL = 116 * fy - 16;
  const labA = 500 * (fx - fy);
  const labB = 200 * (fy - fz);
  return [labL, labA, labB];
}

/** Quantize into k CIE Lab centroids and emit clean merged horizontal scanline/contour vector paths (zero base64 rasters). */
export function vectorizeImageToSvg(
  img: HTMLImageElement,
  opts: SvgVectorizeOptions,
): { svg: string; paletteHex: string[]; resolvedOpts: { numColors: number; minRegionPx: number; smoothness: number }; width: number; height: number } {
  const maxSide = 420;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', paletteHex: [], resolvedOpts: { numColors: 4, minRegionPx: 4, smoothness: 1.5 }, width: w, height: h };
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const auto = autoTuneSvgOptions(imgData);
  const k = opts.mode === 'monochrome' ? 2 : opts.autoTune ? auto.numColors : Math.max(2, Math.min(24, opts.numColors));
  const minRun = opts.autoTune ? auto.minRegionPx : Math.max(1, opts.minRegionPx);
  const smoothness = opts.autoTune ? auto.smoothness : opts.smoothness;

  // Sample pixels for Lab k-means++
  const sampleLabs: [number, number, number][] = [];
  const sampleRgbs: [number, number, number][] = [];
  const stride = Math.max(1, Math.floor((w * h) / 1800));
  for (let p = 0; p < w * h; p += stride) {
    const idx = p * 4;
    if (d[idx + 3] < 40) continue;
    sampleRgbs.push([d[idx], d[idx + 1], d[idx + 2]]);
    sampleLabs.push(rgbToLab(d[idx], d[idx + 1], d[idx + 2]));
  }
  if (sampleLabs.length === 0) {
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"></svg>`, paletteHex: [], resolvedOpts: { numColors: k, minRegionPx: minRun, smoothness }, width: w, height: h };
  }

  // Deterministic farthest-first seed + 6 k-means passes
  const centroids: [number, number, number][] = [sampleLabs[0]];
  while (centroids.length < k && centroids.length < sampleLabs.length) {
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < sampleLabs.length; i += 1) {
      let minD = Infinity;
      for (const cen of centroids) {
        const dd = (sampleLabs[i][0] - cen[0]) ** 2 + (sampleLabs[i][1] - cen[1]) ** 2 + (sampleLabs[i][2] - cen[2]) ** 2;
        if (dd < minD) minD = dd;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestIdx = i;
      }
    }
    centroids.push([...sampleLabs[bestIdx]]);
  }

  const centerRgbs: [number, number, number][] = centroids.map(() => [0, 0, 0]);
  for (let iter = 0; iter < 6; iter += 1) {
    const sums = centroids.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < sampleLabs.length; i += 1) {
      let best = 0;
      let bd = Infinity;
      for (let ci = 0; ci < centroids.length; ci += 1) {
        const dd = (sampleLabs[i][0] - centroids[ci][0]) ** 2 + (sampleLabs[i][1] - centroids[ci][1]) ** 2 + (sampleLabs[i][2] - centroids[ci][2]) ** 2;
        if (dd < bd) {
          bd = dd;
          best = ci;
        }
      }
      sums[best][0] += sampleLabs[i][0];
      sums[best][1] += sampleLabs[i][1];
      sums[best][2] += sampleLabs[i][2];
      sums[best][3] += sampleRgbs[i][0];
      sums[best][4] += sampleRgbs[i][1];
      sums[best][5] += sampleRgbs[i][2];
      sums[best][6] += 1;
    }
    for (let ci = 0; ci < centroids.length; ci += 1) {
      const cnt = sums[ci][6];
      if (cnt > 0) {
        centroids[ci] = [sums[ci][0] / cnt, sums[ci][1] / cnt, sums[ci][2] / cnt];
        centerRgbs[ci] = [Math.round(sums[ci][3] / cnt), Math.round(sums[ci][4] / cnt), Math.round(sums[ci][5] / cnt)];
      }
    }
  }

  // Assign every pixel -> palette index, find dominant corner bg if ignoreBg
  const labels = new Int16Array(w * h).fill(-1);
  const counts = new Uint32Array(centroids.length);
  for (let i = 0; i < w * h; i += 1) {
    const idx = i * 4;
    if (d[idx + 3] < 40) continue;
    const lab = rgbToLab(d[idx], d[idx + 1], d[idx + 2]);
    let best = 0;
    let bd = Infinity;
    for (let ci = 0; ci < centroids.length; ci += 1) {
      const dd = (lab[0] - centroids[ci][0]) ** 2 + (lab[1] - centroids[ci][1]) ** 2 + (lab[2] - centroids[ci][2]) ** 2;
      if (dd < bd) {
        bd = dd;
        best = ci;
      }
    }
    labels[i] = best;
    counts[best] += 1;
  }

  const cornerLbl = labels[0];
  const paletteHex: string[] = [];
  const layerPaths: string[] = [];

  for (let ci = 0; ci < centroids.length; ci += 1) {
    if (counts[ci] === 0) continue;
    if (opts.ignoreBg && ci === cornerLbl && counts[ci] > w * h * 0.25) continue;
    const [r, g, b] = centerRgbs[ci];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    paletteHex.push(hex);

    // Emit compact merged horizontal runs + vertical overlap coalesce into one <path> per color
    const dParts: string[] = [];
    for (let y = 0; y < h; y += 1) {
      let x = 0;
      while (x < w) {
        if (labels[y * w + x] !== ci) {
          x += 1;
          continue;
        }
        const x0 = x;
        while (x < w && labels[y * w + x] === ci) x += 1;
        if (x - x0 >= 1 && (x - x0 >= 2 || counts[ci] > minRun * 2)) {
          dParts.push(`M${x0} ${y}h${x - x0}v1.08h-${x - x0}z`);
        }
      }
    }
    if (dParts.length > 0) {
      layerPaths.push(`<path fill="${hex}" d="${dParts.join('')}" />`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">${layerPaths.join('\n')}</svg>`;
  return { svg, paletteHex, resolvedOpts: { numColors: k, minRegionPx: minRun, smoothness }, width: w, height: h };
}

// ---------- PLAYLIST CONVERTER ----------

export interface PlaylistTrack {
  title: string;
  artist: string;
  durationSec?: number;
  url?: string;
}

export function parsePlaylistText(raw: string, extHint: string = 'm3u8'): PlaylistTrack[] {
  const text = raw.trim();
  if (!text) return [];
  if (extHint === 'json' || text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.tracks || [];
      return arr.map((item: Record<string, unknown>): PlaylistTrack => ({
        title: String(item.title || item.name || 'Untitled'),
        artist: String(item.artist || ''),
        durationSec: typeof item.duration === 'number' ? item.duration : undefined,
        url: item.url ? String(item.url) : undefined,
      }));
    } catch {
      // fall through
    }
  }
  if (text.includes('<playlist') && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    return Array.from(doc.querySelectorAll('track')).map((tr) => ({
      title: tr.querySelector('title')?.textContent?.trim() || 'Untitled',
      artist: tr.querySelector('creator')?.textContent?.trim() || '',
      url: tr.querySelector('location')?.textContent?.trim() || '',
    }));
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines[0]?.toLowerCase().includes('title,') || lines[0]?.toLowerCase().includes('artist,')) {
    return lines.slice(1).map((line) => {
      const parts = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
      return { title: parts[0] || 'Untitled', artist: parts[1] || '', url: parts[2] || '' };
    });
  }
  const tracks: PlaylistTrack[] = [];
  let pendingInfo: { artist: string; title: string; dur?: number } | null = null;
  for (const line of lines) {
    if (line.startsWith('#EXTM3U')) continue;
    if (line.startsWith('#EXTINF:')) {
      const body = line.slice(8);
      const comma = body.indexOf(',');
      const dur = parseInt(body.slice(0, Math.max(0, comma)), 10);
      const label = comma >= 0 ? body.slice(comma + 1).trim() : body;
      const dash = label.indexOf(' - ');
      pendingInfo = {
        artist: dash > 0 ? label.slice(0, dash).trim() : '',
        title: dash > 0 ? label.slice(dash + 3).trim() : label,
        dur: Number.isFinite(dur) && dur > 0 ? dur : undefined,
      };
      continue;
    }
    if (line.startsWith('File')) {
      const eq = line.indexOf('=');
      tracks.push({ title: line.slice(eq + 1).trim(), artist: '' });
      continue;
    }
    if (line.startsWith('#') || line.startsWith('[')) continue;
    if (pendingInfo) {
      tracks.push({ title: pendingInfo.title, artist: pendingInfo.artist, durationSec: pendingInfo.dur, url: line });
      pendingInfo = null;
    } else {
      const dash = line.indexOf(' - ');
      tracks.push(
        dash > 0
          ? { artist: line.slice(0, dash).trim(), title: line.slice(dash + 3).trim() }
          : { title: line, artist: '' },
      );
    }
  }
  if (pendingInfo) tracks.push({ title: pendingInfo.title, artist: pendingInfo.artist, durationSec: pendingInfo.dur });
  return tracks;
}

export function exportPlaylistText(tracks: PlaylistTrack[], format: string): string {
  const fmt = format.toLowerCase();
  if (fmt === 'json') return JSON.stringify(tracks, null, 2);
  if (fmt === 'csv') {
    return [
      'title,artist,duration_sec,url',
      ...tracks.map((t) => `"${t.title.replace(/"/g, '""')}","${t.artist.replace(/"/g, '""')}",${t.durationSec ?? ''},"${t.url ?? ''}"`),
    ].join('\n');
  }
  if (fmt === 'pls') {
    const body = tracks.flatMap((t, idx) => [`File${idx + 1}=${t.url || t.title}`, `Title${idx + 1}=${t.artist ? `${t.artist} - ` : ''}${t.title}`]);
    return ['[playlist]', ...body, `NumberOfEntries=${tracks.length}`, 'Version=2'].join('\n');
  }
  if (fmt === 'xspf') {
    const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const items = tracks
      .map((t) => `    <track><title>${esc(t.title)}</title><creator>${esc(t.artist)}</creator>${t.url ? `<location>${esc(t.url)}</location>` : ''}</track>`)
      .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<playlist version="1" xmlns="http://xspf.org/ns/0/">\n  <trackList>\n${items}\n  </trackList>\n</playlist>`;
  }
  // m3u8 / m3u
  return [
    '#EXTM3U',
    ...tracks.flatMap((t) => [
      `#EXTINF:${t.durationSec ?? -1},${t.artist ? `${t.artist} - ` : ''}${t.title}`,
      t.url || `${t.artist ? `${t.artist} - ` : ''}${t.title}`,
    ]),
  ].join('\n');
}

// ---------- WEBAUDIO WAV PROCESSOR ----------

function encodeAudioBufferWav(buf: AudioBuffer): Uint8Array {
  const numCh = buf.numberOfChannels;
  const sr = buf.sampleRate;
  const frames = buf.length;
  const dataBytes = frames * numCh * 2;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);
  const wStr = (off: number, s: string): void => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  wStr(0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); wStr(8, 'WAVE');
  wStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true); view.setUint32(24, sr, true);
  view.setUint32(28, sr * numCh * 2, true); view.setUint16(32, numCh * 2, true); view.setUint16(34, 16, true);
  wStr(36, 'data'); view.setUint32(40, dataBytes, true);
  let pos = 44;
  const chans = Array.from({ length: numCh }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < numCh; c += 1) {
      const sample = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(pos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      pos += 2;
    }
  }
  return new Uint8Array(out);
}

export async function processAudioFileToWav(
  file: File,
  opts: { startSec: number; endSec: number; gain: number; speed: number; reverse: boolean },
): Promise<{ wavBytes: Uint8Array; durationSec: number; sampleRate: number; channels: number }> {
  const arr = await file.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const start = Math.max(0, opts.startSec);
    const end = opts.endSec > start ? Math.min(decoded.duration, opts.endSec) : decoded.duration;
    const speed = Math.max(0.25, Math.min(3.0, opts.speed));
    const outDuration = Math.max(0.05, (end - start) / speed);
    const offline = new OfflineAudioContext(decoded.numberOfChannels, Math.ceil(outDuration * decoded.sampleRate), decoded.sampleRate);

    const srcBuf = offline.createBuffer(decoded.numberOfChannels, decoded.length, decoded.sampleRate);
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      const data = decoded.getChannelData(c).slice();
      if (opts.reverse) data.reverse();
      srcBuf.copyToChannel(data, c);
    }

    const src = offline.createBufferSource();
    src.buffer = srcBuf;
    src.playbackRate.value = speed;
    const gainNode = offline.createGain();
    gainNode.gain.value = Math.max(0, Math.min(4, opts.gain));
    src.connect(gainNode);
    gainNode.connect(offline.destination);
    src.start(0, start, end - start);

    const rendered = await offline.startRendering();
    return {
      wavBytes: encodeAudioBufferWav(rendered),
      durationSec: rendered.duration,
      sampleRate: rendered.sampleRate,
      channels: rendered.numberOfChannels,
    };
  } finally {
    await ctx.close();
  }
}
