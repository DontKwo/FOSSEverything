// Pure Browser Engines for Structured Data, QR/Barcodes, Archives (fflate), Metadata Scrub, Batch Renamer & Resume ATS.
import * as fflate from 'fflate';
import { DEFAULT_TOOL_COLORS } from '../tokens.stylex';
import { hashBytesHex, transformTextCase, type ApiResult } from './textEncodingUnits';

// ---------- STRUCTURED DATA & TABLES ----------

export function parseCsvRows(text: string, delim: string = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cur);
      cur = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
}

export function serializeCsvRows(rows: string[][], delim: string = ','): string {
  return rows
    .map((row: string[]): string =>
      row
        .map((cell: string): string => {
          const textVal = String(cell ?? '');
          return textVal.includes(delim) || textVal.includes('"') || textVal.includes('\n') ? `"${textVal.replace(/"/g, '""')}"` : textVal;
        })
        .join(delim),
    )
    .join('\n');
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return s
      .slice(1, -1)
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map(parseYamlScalar);
  }
  return s;
}

export function parseSimpleYaml(text: string): unknown {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length === 0) return {};
  if (lines[0].trim().startsWith('- ')) {
    return lines.map((l) => parseYamlScalar(l.trim().slice(2)));
  }
  const root: Record<string, unknown> = {};
  let currentKey: string | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') && currentKey) {
      const existing = root[currentKey];
      const arr = Array.isArray(existing) ? existing : [];
      arr.push(parseYamlScalar(trimmed.slice(2)));
      root[currentKey] = arr;
      continue;
    }
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0) {
      const entryKey = trimmed.slice(0, colonIdx).trim();
      const entryVal = trimmed.slice(colonIdx + 1).trim();
      currentKey = entryKey;
      root[entryKey] = entryVal ? parseYamlScalar(entryVal) : [];
    }
  }
  return root;
}

export function toSimpleYaml(inputData: unknown, indent: number = 0): string {
  const pad = ' '.repeat(indent);
  if (inputData === null || inputData === undefined) return 'null';
  if (typeof inputData === 'boolean' || typeof inputData === 'number') return String(inputData);
  if (typeof inputData === 'string') {
    return /[:#\-\n{}\[\]]/.test(inputData) || inputData === '' ? JSON.stringify(inputData) : inputData;
  }
  if (Array.isArray(inputData)) {
    if (inputData.length === 0) return '[]';
    return inputData
      .map((item: unknown): string => {
        if (item && typeof item === 'object') {
          const nested = toSimpleYaml(item, indent + 2).split('\n');
          return `${pad}- ${nested[0].trimStart()}\n${nested.slice(1).join('\n')}`.trimEnd();
        }
        return `${pad}- ${toSimpleYaml(item, indent + 2)}`;
      })
      .join('\n');
  }
  const obj = inputData as Record<string, unknown>;
  const entries = Object.entries(obj);
  if (entries.length === 0) return '{}';
  return entries
    .map(([keyStr, entryVal]: [string, unknown]): string => {
      if (entryVal && typeof entryVal === 'object' && !(Array.isArray(entryVal) && entryVal.length === 0)) {
        return `${pad}${keyStr}:\n${toSimpleYaml(entryVal, indent + 2)}`;
      }
      return `${pad}${keyStr}: ${toSimpleYaml(entryVal, indent)}`;
    })
    .join('\n');
}

export function parseSimpleToml(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let target: Record<string, unknown> = out;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) {
      const key = sec[1].trim();
      out[key] = out[key] && typeof out[key] === 'object' ? out[key] : {};
      target = out[key] as Record<string, unknown>;
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) {
      const entryKey = line.slice(0, eq).trim();
      target[entryKey] = parseYamlScalar(line.slice(eq + 1));
    }
  }
  return out;
}

export function toSimpleToml(inputData: unknown): string {
  if (!inputData || typeof inputData !== 'object' || Array.isArray(inputData)) {
    return `value = ${JSON.stringify(inputData)}`;
  }
  const topLines: string[] = [];
  const secLines: string[] = [];
  for (const [keyStr, entryVal] of Object.entries(inputData as Record<string, unknown>)) {
    if (entryVal && typeof entryVal === 'object' && !Array.isArray(entryVal)) {
      secLines.push(`[${keyStr}]`);
      for (const [subKey, subVal] of Object.entries(entryVal as Record<string, unknown>)) {
        secLines.push(`${subKey} = ${JSON.stringify(subVal)}`);
      }
      secLines.push('');
    } else {
      topLines.push(`${keyStr} = ${JSON.stringify(entryVal)}`);
    }
  }
  return [...topLines, ...secLines].join('\n').trim();
}

export function toSimpleXml(inputData: unknown, tag: string = 'root', indent: number = 0): string {
  const pad = ' '.repeat(indent);
  const esc = (rawVal: unknown): string => String(rawVal ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (inputData === null || inputData === undefined || typeof inputData !== 'object') {
    return `${pad}<${tag}>${esc(inputData)}</${tag}>`;
  }
  if (Array.isArray(inputData)) {
    return `${pad}<${tag}>\n${inputData.map((item: unknown): string => toSimpleXml(item, 'item', indent + 2)).join('\n')}\n${pad}</${tag}>`;
  }
  const inner = Object.entries(inputData as Record<string, unknown>)
    .map(([keyStr, entryVal]: [string, unknown]): string => toSimpleXml(entryVal, keyStr.replace(/[^a-zA-Z0-9_-]/g, '_') || 'field', indent + 2))
    .join('\n');
  return `${pad}<${tag}>\n${inner}\n${pad}</${tag}>`;
}

export function parseStructuredData(content: string, format: string): unknown {
  const fmt = format.toLowerCase();
  if (fmt === 'json') return JSON.parse(content);
  if (fmt === 'yaml' || fmt === 'yml') return parseSimpleYaml(content);
  if (fmt === 'toml') return parseSimpleToml(content);
  if (fmt === 'csv' || fmt === 'tsv') {
    const rows = parseCsvRows(content, fmt === 'tsv' ? '\t' : ',');
    if (rows.length === 0) return [];
    const headers = rows[0];
    return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, idx) => [h, r[idx] ?? ''])));
  }
  if (fmt === 'xml' && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(content, 'application/xml');
    const errNode = doc.querySelector('parsererror');
    if (errNode) throw new Error(errNode.textContent || 'Invalid XML');
    const nodeToObj = (el: Element): unknown => {
      const children = Array.from(el.children);
      if (children.length === 0) return el.textContent ?? '';
      const obj: Record<string, unknown> = {};
      for (const ch of children) {
        const v = nodeToObj(ch);
        if (ch.tagName in obj) {
          const prev = obj[ch.tagName];
          obj[ch.tagName] = Array.isArray(prev) ? [...prev, v] : [prev, v];
        } else {
          obj[ch.tagName] = v;
        }
      }
      return obj;
    };
    return doc.documentElement ? { [doc.documentElement.tagName]: nodeToObj(doc.documentElement) } : {};
  }
  return JSON.parse(content);
}

export function convertStructuredData(content: string, srcFmt: string, dstFmt: string, indent: number = 2): ApiResult {
  try {
    const parsed = parseStructuredData(content, srcFmt);
    const dst = dstFmt.toLowerCase();
    if (dst === 'json') return { ok: true, result: JSON.stringify(parsed, null, indent) };
    if (dst === 'yaml' || dst === 'yml') return { ok: true, result: toSimpleYaml(parsed) };
    if (dst === 'toml') return { ok: true, result: toSimpleToml(parsed) };
    if (dst === 'xml') return { ok: true, result: toSimpleXml(parsed) };
    if (dst === 'csv') {
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const keys = Array.from(
        new Set(arr.flatMap((row) => (row && typeof row === 'object' ? Object.keys(row as Record<string, unknown>) : ['value']))),
      );
      const rows = [
        keys,
        ...arr.map((row) =>
          row && typeof row === 'object'
            ? keys.map((k) => String((row as Record<string, unknown>)[k] ?? ''))
            : [String(row ?? '')],
        ),
      ];
      return { ok: true, result: serializeCsvRows(rows) };
    }
    return { ok: false, error: `Unsupported target format '${dstFmt}'` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function evaluateJsonPathSimple(data: unknown, expr: string): unknown {
  const path = expr.trim().replace(/^\$\.?/, '');
  if (!path) return data;
  const tokens = path.split('.').flatMap((seg) => {
    const out: string[] = [];
    const rx = /([^\[\]]+)|\[(\d+|\*)\]/g;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(seg)) !== null) {
      out.push(m[1] ?? m[2]);
    }
    return out;
  });
  let cur: unknown = data;
  for (const tok of tokens) {
    if (cur === null || cur === undefined) return undefined;
    if (tok === '*' && Array.isArray(cur)) continue;
    if (Array.isArray(cur) && /^\d+$/.test(tok)) {
      cur = cur[Number(tok)];
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[tok];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function describeCronExpr(expr: string): string {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return 'Standard 5-field cron format required: min hour day month weekday';
  const [min, hr, dom, mon, dow] = parts;
  return `Runs at minute '${min}', hour '${hr}', day-of-month '${dom}', month '${mon}', day-of-week '${dow}'.`;
}

// ---------- ARCHIVES (FFLATE ZIP & GZIP) ----------

export interface ArchiveMember {
  name: string;
  size: number;
  compressed_size: number;
  is_dir: boolean;
}

export async function inspectZipBytes(bytes: Uint8Array): Promise<ApiResult> {
  try {
    const entries: ArchiveMember[] = [];
    const unzipped = fflate.unzipSync(bytes);
    for (const [name, content] of Object.entries(unzipped)) {
      entries.push({
        name,
        size: content.byteLength,
        compressed_size: content.byteLength,
        is_dir: name.endsWith('/'),
      });
    }
    const sha256 = await hashBytesHex(bytes, 'SHA-256');
    return { ok: true, entries, sha256, rawEntries: unzipped };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid ZIP archive' };
  }
}

export async function createZipFromFiles(files: { name: string; bytes: Uint8Array }[], level: number = 6): Promise<{ bytes: Uint8Array; sha256: string }> {
  const payload: fflate.Zippable = {};
  for (const f of files) {
    const safeName = f.name.replace(/^\/+/, '').replace(/\.\.\//g, '');
    payload[safeName] = [f.bytes, { level: Math.max(0, Math.min(9, level)) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }];
  }
  const zipped = fflate.zipSync(payload);
  const sha256 = await hashBytesHex(zipped, 'SHA-256');
  return { bytes: zipped, sha256 };
}

// ---------- METADATA INSPECTOR & LOSSLESS SCRUBBER ----------

export function inspectAndScrubMetadata(bytes: Uint8Array, filename: string): { metadata: Record<string, string>; cleanBytes: Uint8Array; removed: number } {
  const lower = filename.toLowerCase();
  const meta: Record<string, string> = { filename, size_bytes: String(bytes.byteLength) };

  // PNG: keep critical chunks + tRNS/pHYs/sRGB/gAMA/cHRM/iCCP; drop tEXt/zTXt/iTXt/eXIf/tIME/dSIG
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const keepChunks: Uint8Array[] = [bytes.subarray(0, 8)];
    let off = 8;
    let removed = 0;
    const stripTypes = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'dSIG']);
    while (off + 12 <= bytes.length) {
      const len = view.getUint32(off, false);
      const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
      const end = off + 12 + len;
      if (end > bytes.length) break;
      if (stripTypes.has(type)) {
        removed += 1;
        const preview = new TextDecoder().decode(bytes.subarray(off + 8, Math.min(off + 8 + len, off + 96))).replace(/\0+/g, ': ');
        meta[`PNG_${type}_${removed}`] = preview || `${len} bytes`;
      } else {
        keepChunks.push(bytes.subarray(off, end));
      }
      off = end;
      if (type === 'IEND') break;
    }
    const total = keepChunks.reduce((acc, c) => acc + c.byteLength, 0);
    const clean = new Uint8Array(total);
    let pos = 0;
    for (const c of keepChunks) {
      clean.set(c, pos);
      pos += c.byteLength;
    }
    return { metadata: meta, cleanBytes: clean, removed };
  }

  // JPEG: keep SOF/DHT/DQT/DRI/SOS + APP0(JFIF); drop APP1(EXIF/XMP)..APP15 & COM
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const parts: Uint8Array[] = [bytes.subarray(0, 2)];
    let off = 2;
    let removed = 0;
    while (off + 2 <= bytes.length) {
      if (bytes[off] !== 0xff) {
        parts.push(bytes.subarray(off));
        break;
      }
      const marker = bytes[off + 1];
      if (marker === 0xda || marker === 0xd9) {
        parts.push(bytes.subarray(off));
        break;
      }
      if (off + 4 > bytes.length) {
        parts.push(bytes.subarray(off));
        break;
      }
      const segLen = (bytes[off + 2] << 8) | bytes[off + 3];
      const end = Math.min(bytes.length, off + 2 + segLen);
      if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
        removed += 1;
        meta[`JPEG_0xFF${marker.toString(16).toUpperCase()}_${removed}`] = `${segLen} bytes stripped`;
      } else {
        parts.push(bytes.subarray(off, end));
      }
      off = end;
    }
    const total = parts.reduce((acc, c) => acc + c.byteLength, 0);
    const clean = new Uint8Array(total);
    let pos = 0;
    for (const c of parts) {
      clean.set(c, pos);
      pos += c.byteLength;
    }
    return { metadata: meta, cleanBytes: clean, removed };
  }

  // Office OOXML (.docx/.xlsx/.pptx): inspect/scrub docProps/* inside ZIP via fflate
  if (lower.endsWith('.docx') || lower.endsWith('.xlsx') || lower.endsWith('.pptx')) {
    try {
      const z = fflate.unzipSync(bytes);
      const next: fflate.Zippable = {};
      let removed = 0;
      for (const [entry, val] of Object.entries(z)) {
        if (entry.startsWith('docProps/')) {
          removed += 1;
          meta[entry] = new TextDecoder().decode(val).slice(0, 180);
          next[entry] = new Uint8Array(0);
        } else {
          next[entry] = val;
        }
      }
      return { metadata: meta, cleanBytes: fflate.zipSync(next), removed };
    } catch {
      return { metadata: meta, cleanBytes: bytes, removed: 0 };
    }
  }

  return { metadata: meta, cleanBytes: bytes, removed: 0 };
}

// ---------- BATCH RENAMER ----------

export interface RenameRuleConfig {
  prefix: string;
  suffix: string;
  find: string;
  replace: string;
  useRegex: boolean;
  caseMode: string;
  addCounter: boolean;
  counterPad: number;
  counterStart: number;
  extMode: 'keep' | 'lower' | 'upper';
}

export function previewBatchRename(names: string[], rules: RenameRuleConfig): { original: string; next: string; changed: boolean }[] {
  const used = new Map<string, number>();
  return names.map((orig, idx) => {
    const dot = orig.lastIndexOf('.');
    let stem = dot > 0 ? orig.slice(0, dot) : orig;
    let ext = dot > 0 ? orig.slice(dot) : '';

    if (rules.find) {
      if (rules.useRegex) {
        try {
          stem = stem.replace(new RegExp(rules.find, 'g'), rules.replace);
        } catch {
          // ignore partial regex while typing
        }
      } else {
        stem = stem.split(rules.find).join(rules.replace);
      }
    }
    if (rules.caseMode && rules.caseMode !== 'none') {
      stem = transformTextCase(stem, rules.caseMode);
    }
    if (rules.prefix) stem = `${rules.prefix}${stem}`;
    if (rules.suffix) stem = `${stem}${rules.suffix}`;
    if (rules.addCounter) {
      const seq = String(rules.counterStart + idx).padStart(Math.max(1, rules.counterPad), '0');
      stem = `${stem}_${seq}`;
    }
    if (rules.extMode === 'lower') ext = ext.toLowerCase();
    else if (rules.extMode === 'upper') ext = ext.toUpperCase();

    let proposed = `${stem}${ext}`;
    const count = used.get(proposed.toLowerCase()) || 0;
    if (count > 0) {
      proposed = `${stem}_${count + 1}${ext}`;
    }
    used.set(proposed.toLowerCase(), count + 1);
    return { original: orig, next: proposed, changed: proposed !== orig };
  });
}

// ---------- CODE-128 & CODE-39 VECTOR BARCODES ----------

const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn',
  'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn',
  'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn',
  'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn',
  'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
};

export function renderCode39Svg(text: string, fg: string = DEFAULT_TOOL_COLORS.darkInk, bg: string = DEFAULT_TOOL_COLORS.whitePaper): string {
  const clean = `*${text.toUpperCase().replace(/[^0-9A-Z\-. ]/g, '')}*`;
  const narrow = 3;
  const wide = 7;
  let cursorX = 16;
  const bars: string[] = [];
  for (const ch of clean) {
    const pattern = CODE39_MAP[ch] || CODE39_MAP[' '];
    for (let i = 0; i < pattern.length; i += 1) {
      const barWidth = pattern[i] === 'w' ? wide : narrow;
      if (i % 2 === 0) bars.push(`<rect x="${cursorX}" y="12" width="${barWidth}" height="74" fill="${fg}" />`);
      cursorX += barWidth;
    }
    cursorX += narrow;
  }
  const width = cursorX + 16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 112" width="${width}" height="112"><rect width="${width}" height="112" fill="${bg}" />${bars.join('')}<text x="${width / 2}" y="103" text-anchor="middle" font-family="monospace" font-size="13" fill="${fg}">${clean.slice(1, -1)}</text></svg>`;
}

// ---------- RESUME ATS ENGINE ----------

export interface ResumeData {
  name: string;
  contact: string;
  summary: string;
  skills: string;
  experience: string;
  education: string;
  targetJobDescription?: string;
}

export function auditResumeAts(r: ResumeData): { score: number; matchedKeywords: string[]; missingKeywords: string[]; hints: string[] } {
  const hints: string[] = [];
  let score = 20;
  if (r.name.trim().length > 2) score += 10;
  else hints.push('Add your full name.');
  if (/@/.test(r.contact)) score += 10;
  else hints.push('Include an email address in contact line.');
  if (r.summary.trim().split(/\s+/).length >= 12) score += 15;
  else hints.push('Expand summary to at least 12+ words.');
  const skillCount = r.skills.split(',').map((s) => s.trim()).filter(Boolean).length;
  if (skillCount >= 5) score += 15;
  else hints.push('List 5+ specific technical skills.');
  if (/\d+%|\$\d+|\d+\s*(ms|x|users|tools|requests)/i.test(r.experience)) score += 15;
  else hints.push('Add quantified impact numbers (%, speedups, scale) in Experience.');
  if (r.education.trim().length > 4) score += 15;
  else hints.push('Include degree/school in Education.');

  const fullText = `${r.summary} ${r.skills} ${r.experience}`.toLowerCase();
  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];
  if (r.targetJobDescription?.trim()) {
    const jdWords = Array.from(new Set(r.targetJobDescription.toLowerCase().match(/[a-z][a-z0-9+.#-]{2,}/g) || [])).slice(0, 30);
    for (const kw of jdWords) {
      if (['with', 'and', 'the', 'for', 'that', 'you', 'will', 'our', 'are', 'from'].includes(kw)) continue;
      if (fullText.includes(kw)) matchedKeywords.push(kw);
      else missingKeywords.push(kw);
    }
  }
  return { score: Math.min(100, score), matchedKeywords, missingKeywords: missingKeywords.slice(0, 12), hints };
}

export function renderResumeHtmlDoc(r: ResumeData): string {
  const esc = (rawText: string): string => rawText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const expLines = r.experience
    .split(/\r?\n/)
    .map((line: string): string => line.trim())
    .filter(Boolean)
    .map((line: string): string => (line.startsWith('-') || line.startsWith('*') ? `<li>${esc(line.slice(1).trim())}</li>` : `<p><strong>${esc(line)}</strong></p>`))
    .join('\n');
  const bodyLines = `<h1>${esc(r.name)}</h1><div class="sub">${esc(r.contact)}</div><h2>Summary</h2><p>${esc(r.summary)}</p><h2>Skills</h2><p>${esc(r.skills)}</p><h2>Experience</h2>${expLines}<h2>Education</h2><p>${esc(r.education).replace(/\n/g, '<br>')}</p>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.name)} - Resume</title></head><body>${bodyLines}</body></html>`;
}
