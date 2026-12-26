// Pure client-side Browser Engine for Encoding, Text/Word/Diff/Citations, Markdown, and Scientific Units.

export interface ApiResult extends Record<string, unknown> {
  ok: boolean;
  error?: string;
}

// ---------- ENCODING & HASHING ----------

function utf8ToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? clean : clean + '='.repeat(4 - (clean.length % 4));
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function htmlEncode(str: string, numeric: boolean = false): string {
  if (numeric) {
    return Array.from(str)
      .map((ch) => `&#${ch.codePointAt(0)};`)
      .join('');
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function htmlDecode(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_m: string, code: string): string => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m: string, code: string): string => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function caesarShift(text: string, shift: number): string {
  const norm = ((shift % 26) + 26) % 26;
  return text.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + norm) % 26) + base);
  });
}

export function transformEncoding(text: string, method: string, direction: string): ApiResult {
  try {
    const m = method.toLowerCase();
    const enc = direction !== 'decode';
    if (m === 'base64' || m === 'base64url') {
      if (enc) {
        let b = bytesToBase64(utf8ToBytes(text));
        if (m === 'base64url') b = b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        return { ok: true, result: b };
      }
      return { ok: true, result: bytesToUtf8(base64ToBytes(text)) };
    }
    if (m === 'hex') {
      if (enc) {
        const hex = Array.from(utf8ToBytes(text))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        return { ok: true, result: hex };
      }
      const clean = text.replace(/[^0-9a-fA-F]/g, '');
      if (clean.length % 2 !== 0) return { ok: false, error: 'Hex string must have even length.' };
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      }
      return { ok: true, result: bytesToUtf8(bytes) };
    }
    if (m === 'url') {
      return { ok: true, result: enc ? encodeURIComponent(text) : decodeURIComponent(text) };
    }
    if (m === 'html' || m === 'html_numeric') {
      return { ok: true, result: enc ? htmlEncode(text, m === 'html_numeric') : htmlDecode(text) };
    }
    if (m === 'binary') {
      if (enc) {
        const bits = Array.from(utf8ToBytes(text))
          .map((b) => b.toString(2).padStart(8, '0'))
          .join(' ');
        return { ok: true, result: bits };
      }
      const chunks = text.trim().split(/\s+/).filter(Boolean);
      const bytes = new Uint8Array(chunks.map((c) => parseInt(c, 2) & 0xff));
      return { ok: true, result: bytesToUtf8(bytes) };
    }
    if (m === 'rot13') {
      return { ok: true, result: caesarShift(text, 13) };
    }
    if (m === 'caesar') {
      return { ok: true, result: caesarShift(text, enc ? 3 : -3) };
    }
    if (m === 'morse') {
      const MORSE_ENC: Record<string, string> = {
        A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
        I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
        Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
        Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
        5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
      };
      if (enc) {
        return {
          ok: true,
          result: text.toUpperCase().split(/\s+/).map((w) => Array.from(w).map((ch) => MORSE_ENC[ch] || ch).join(' ')).join(' / '),
        };
      }
      const inv: Record<string, string> = Object.fromEntries(Object.entries(MORSE_ENC).map(([k, v]) => [v, k]));
      return {
        ok: true,
        result: text.trim().split(/\s*\/\s*/).map((w) => w.trim().split(/\s+/).map((c) => inv[c] || c).join('')).join(' '),
      };
    }
    return { ok: false, error: `Unsupported encoding method '${method}'` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function decodeJwtUnverified(token: string): ApiResult {
  try {
    const parts = token.trim().split('.');
    if (parts.length < 2) return { ok: false, error: 'JWT must contain at least header.payload segments.' };
    const header = JSON.parse(bytesToUtf8(base64ToBytes(parts[0])));
    const payload = JSON.parse(bytesToUtf8(base64ToBytes(parts[1])));
    return {
      ok: true,
      header,
      payload,
      has_signature: parts.length >= 3 && parts[2].length > 0,
      signature_preview: parts[2] || '',
    };
  } catch (err) {
    return { ok: false, error: `Invalid JWT: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function hashBytesHex(bytes: Uint8Array, algo: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return 'WebCrypto unavailable in this context';
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest(algo, copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashTextAll(text: string): Promise<ApiResult> {
  const bytes = utf8ToBytes(text);
  const [sha1, sha256, sha384, sha512] = await Promise.all([
    hashBytesHex(bytes, 'SHA-1'),
    hashBytesHex(bytes, 'SHA-256'),
    hashBytesHex(bytes, 'SHA-384'),
    hashBytesHex(bytes, 'SHA-512'),
  ]);
  return { ok: true, sha1, sha256, sha384, sha512 };
}

// ---------- TEXT TOOLS, DIFF & WORD ANALYTICS ----------

export function transformTextCase(text: string, mode: string): string {
  const words = (s: string): string[] =>
    s
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_\-]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  switch (mode) {
    case 'upper':
      return text.toUpperCase();
    case 'lower':
      return text.toLowerCase();
    case 'title':
      return text.replace(/\b\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
    case 'sentence':
      return text.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (m) => m.toUpperCase());
    case 'snake':
      return text
        .split(/\r?\n/)
        .map((line) => words(line).map((w) => w.toLowerCase()).join('_'))
        .join('\n');
    case 'kebab':
      return text
        .split(/\r?\n/)
        .map((line) => words(line).map((w) => w.toLowerCase()).join('-'))
        .join('\n');
    case 'camel':
      return text
        .split(/\r?\n/)
        .map((line) => {
          const ws = words(line);
          return ws
            .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
            .join('');
        })
        .join('\n');
    case 'pascal':
      return text
        .split(/\r?\n/)
        .map((line) =>
          words(line)
            .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
            .join(''),
        )
        .join('\n');
    case 'invert':
      return Array.from(text)
        .map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()))
        .join('');
    default:
      return text;
  }
}

export function operateLines(text: string, op: string): string {
  const lines = text.split(/\r?\n/);
  switch (op) {
    case 'sort':
      return [...lines].sort((a, b) => a.localeCompare(b)).join('\n');
    case 'sort_desc':
      return [...lines].sort((a, b) => b.localeCompare(a)).join('\n');
    case 'reverse':
      return [...lines].reverse().join('\n');
    case 'dedupe':
      return Array.from(new Set(lines)).join('\n');
    case 'trim_empty':
      return lines.map((l) => l.trim()).filter(Boolean).join('\n');
    case 'number':
      return lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
    case 'strip_ws':
      return lines.map((l) => l.replace(/\s+/g, ' ').trim()).join('\n');
    default:
      return text;
  }
}

export interface DiffRow {
  type: 'same' | 'added' | 'removed';
  leftNum: number | null;
  rightNum: number | null;
  text: string;
}

export function computeLineDiff(leftText: string, rightText: string, ignoreCase: boolean = false): DiffRow[] {
  const a = leftText.split(/\r?\n/);
  const b = rightText.split(/\r?\n/);
  const norm = (s: string): string => (ignoreCase ? s.toLowerCase() : s);
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = norm(a[i]) === norm(b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (norm(a[i]) === norm(b[j])) {
      rows.push({ type: 'same', leftNum: i + 1, rightNum: j + 1, text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'removed', leftNum: i + 1, rightNum: null, text: a[i] });
      i += 1;
    } else {
      rows.push({ type: 'added', leftNum: null, rightNum: j + 1, text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    rows.push({ type: 'removed', leftNum: i + 1, rightNum: null, text: a[i] });
    i += 1;
  }
  while (j < n) {
    rows.push({ type: 'added', leftNum: null, rightNum: j + 1, text: b[j] });
    j += 1;
  }
  return rows;
}

function estimateSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const groups = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function analyzeWords(text: string): ApiResult {
  const trimmed = text.trim();
  const wordTokens = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const words = wordTokens.length;
  const sentences = trimmed ? Math.max(1, trimmed.split(/[.!?]+/).filter((s) => s.trim()).length) : 0;
  const syllables = wordTokens.reduce((acc, w) => acc + estimateSyllables(w), 0);
  const readingMinutes = Number((words / 225).toFixed(2));
  const fkGrade = words > 0 && sentences > 0 ? Number((0.39 * (words / sentences) + 11.8 * (syllables / words) - 15.59).toFixed(1)) : 0;
  const freq: Record<string, number> = {};
  for (const w of wordTokens) {
    const tokKey = w.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (tokKey.length >= 3) freq[tokKey] = (freq[tokKey] || 0) + 1;
  }
  const topWords = Object.entries(freq).sort((pairA, pairB) => pairB[1] - pairA[1]).slice(0, 8).map(([word, count]) => ({ word, count }));

  return {
    ok: true,
    words,
    characters: text.length,
    characters_no_spaces: text.replace(/\s/g, '').length,
    lines: text ? text.split(/\r?\n/).length : 0,
    sentences,
    syllables,
    reading_minutes: readingMinutes,
    flesch_kincaid_grade: fkGrade,
    top_words: topWords,
  };
}

// ---------- MARKDOWN ----------

function escapeHtmlBasic(rawText: string): string {
  return rawText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inlineMd(text: string): string {
  let out = escapeHtmlBasic(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  const anchorTag = 'a';
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, `<${anchorTag} href="$2" target="_blank" rel="noopener noreferrer">$1</${anchorTag}>`);
  return out;
}

export function renderMarkdownHtml(markdown: string, flavor: string = 'gfm'): { html: string; toc: { level: number; text: string }[] } {
  const lines = String(markdown || '').split(/\r?\n/);
  const parts: string[] = [];
  const toc: { level: number; text: string }[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let inList = false;
  let listTag = 'ul';

  const closeList = (): void => {
    if (inList) {
      parts.push(`</${listTag}>`);
      inList = false;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        parts.push(`<pre><code>${escapeHtmlBasic(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      parts.push('<hr />');
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      closeList();
      const lvl = heading[1].length;
      const txt = heading[2];
      toc.push({ level: lvl, text: txt });
      parts.push(`<h${lvl}>${inlineMd(txt)}</h${lvl}>`);
      continue;
    }
    if (flavor !== 'commonmark' && trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|/.test(lines[i + 1].trim())) {
      closeList();
      const parseCells = (row: string): string[] =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseCells(trimmed);
      i += 1;
      const bodyRows: string[][] = [];
      while (i + 1 < lines.length && lines[i + 1].trim().includes('|')) {
        i += 1;
        bodyRows.push(parseCells(lines[i]));
      }
      parts.push(
        `<table><thead><tr>${headers.map((h) => `<th>${inlineMd(h)}</th>`).join('')}</tr></thead><tbody>${bodyRows
          .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
      continue;
    }
    if (trimmed.startsWith('> ')) {
      closeList();
      parts.push(`<blockquote>${inlineMd(trimmed.slice(2))}</blockquote>`);
      continue;
    }
    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ulMatch || olMatch) {
      const wantTag = olMatch ? 'ol' : 'ul';
      if (!inList || listTag !== wantTag) {
        closeList();
        listTag = wantTag;
        parts.push(`<${listTag}>`);
        inList = true;
      }
      let item = (ulMatch ? ulMatch[1] : olMatch?.[1]) || '';
      if (item.startsWith('[ ] ')) item = `\u2610 ${inlineMd(item.slice(4))}`;
      else if (/^\[[xX]\] /.test(item)) item = `\u2611 ${inlineMd(item.slice(4))}`;
      else item = inlineMd(item);
      parts.push(`<li>${item}</li>`);
      continue;
    }
    closeList();
    parts.push(`<p>${inlineMd(line)}</p>`);
  }
  closeList();
  if (inCode) {
    parts.push(`<pre><code>${escapeHtmlBasic(codeLines.join('\n'))}</code></pre>`);
  }
  return { html: parts.join('\n'), toc };
}

// ---------- SCIENTIFIC UNIT CONVERTER ----------

interface UnitDef {
  id: string;
  label: string;
  symbol: string;
  factor: number; // to SI base (linear)
}

interface UnitCategoryDef {
  id: string;
  name: string;
  dim: string;
  siBase: string;
  units: UnitDef[];
}

export const UNIT_CATEGORIES: UnitCategoryDef[] = [
  {
    id: 'length',
    name: 'Length',
    dim: '[L]',
    siBase: 'm',
    units: [
      { id: 'm', label: 'Meter', symbol: 'm', factor: 1 },
      { id: 'km', label: 'Kilometer', symbol: 'km', factor: 1000 },
      { id: 'cm', label: 'Centimeter', symbol: 'cm', factor: 0.01 },
      { id: 'mm', label: 'Millimeter', symbol: 'mm', factor: 0.001 },
      { id: 'um', label: 'Micrometer', symbol: 'um', factor: 1e-6 },
      { id: 'in', label: 'Inch', symbol: 'in', factor: 0.0254 },
      { id: 'ft', label: 'Foot', symbol: 'ft', factor: 0.3048 },
      { id: 'yd', label: 'Yard', symbol: 'yd', factor: 0.9144 },
      { id: 'mi', label: 'Mile (Statute)', symbol: 'mi', factor: 1609.344 },
      { id: 'nmi', label: 'Nautical Mile', symbol: 'nmi', factor: 1852 },
    ],
  },
  {
    id: 'mass',
    name: 'Mass & Weight',
    dim: '[M]',
    siBase: 'kg',
    units: [
      { id: 'kg', label: 'Kilogram', symbol: 'kg', factor: 1 },
      { id: 'g', label: 'Gram', symbol: 'g', factor: 0.001 },
      { id: 'mg', label: 'Milligram', symbol: 'mg', factor: 1e-6 },
      { id: 'tonne', label: 'Metric Tonne', symbol: 't', factor: 1000 },
      { id: 'lb', label: 'Pound (avoirdupois)', symbol: 'lb', factor: 0.45359237 },
      { id: 'oz', label: 'Ounce', symbol: 'oz', factor: 0.028349523125 },
      { id: 'slug', label: 'Slug', symbol: 'slug', factor: 14.593902937 },
    ],
  },
  {
    id: 'time',
    name: 'Time',
    dim: '[T]',
    siBase: 's',
    units: [
      { id: 's', label: 'Second', symbol: 's', factor: 1 },
      { id: 'ms', label: 'Millisecond', symbol: 'ms', factor: 0.001 },
      { id: 'min', label: 'Minute', symbol: 'min', factor: 60 },
      { id: 'hr', label: 'Hour', symbol: 'hr', factor: 3600 },
      { id: 'day', label: 'Day', symbol: 'd', factor: 86400 },
      { id: 'week', label: 'Week', symbol: 'wk', factor: 604800 },
      { id: 'year', label: 'Julian Year', symbol: 'yr', factor: 31557600 },
    ],
  },
  {
    id: 'temperature',
    name: 'Temperature',
    dim: '[Theta]',
    siBase: 'K',
    units: [
      { id: 'C', label: 'Celsius', symbol: 'degC', factor: 1 },
      { id: 'F', label: 'Fahrenheit', symbol: 'degF', factor: 1 },
      { id: 'K', label: 'Kelvin', symbol: 'K', factor: 1 },
      { id: 'R', label: 'Rankine', symbol: 'degR', factor: 1 },
    ],
  },
  {
    id: 'velocity',
    name: 'Velocity & Speed',
    dim: '[L T^-1]',
    siBase: 'm/s',
    units: [
      { id: 'm_s', label: 'Meters per second', symbol: 'm/s', factor: 1 },
      { id: 'km_h', label: 'Kilometers per hour', symbol: 'km/h', factor: 1 / 3.6 },
      { id: 'mph', label: 'Miles per hour', symbol: 'mph', factor: 0.44704 },
      { id: 'ft_s', label: 'Feet per second', symbol: 'ft/s', factor: 0.3048 },
      { id: 'kt', label: 'Knots', symbol: 'kt', factor: 1852 / 3600 },
      { id: 'mach', label: 'Mach (Sea Level ISA)', symbol: 'M', factor: 340.29 },
    ],
  },
  {
    id: 'area',
    name: 'Area',
    dim: '[L^2]',
    siBase: 'm^2',
    units: [
      { id: 'm2', label: 'Square Meter', symbol: 'm^2', factor: 1 },
      { id: 'cm2', label: 'Square Centimeter', symbol: 'cm^2', factor: 1e-4 },
      { id: 'km2', label: 'Square Kilometer', symbol: 'km^2', factor: 1e6 },
      { id: 'ft2', label: 'Square Foot', symbol: 'ft^2', factor: 0.09290304 },
      { id: 'in2', label: 'Square Inch', symbol: 'in^2', factor: 0.00064516 },
      { id: 'acre', label: 'Acre', symbol: 'ac', factor: 4046.8564224 },
      { id: 'ha', label: 'Hectare', symbol: 'ha', factor: 10000 },
    ],
  },
  {
    id: 'volume',
    name: 'Volume',
    dim: '[L^3]',
    siBase: 'm^3',
    units: [
      { id: 'm3', label: 'Cubic Meter', symbol: 'm^3', factor: 1 },
      { id: 'L', label: 'Liter', symbol: 'L', factor: 0.001 },
      { id: 'mL', label: 'Milliliter', symbol: 'mL', factor: 1e-6 },
      { id: 'gal_us', label: 'US Gallon', symbol: 'gal', factor: 0.003785411784 },
      { id: 'floz_us', label: 'US Fluid Ounce', symbol: 'fl oz', factor: 2.95735295625e-5 },
      { id: 'ft3', label: 'Cubic Foot', symbol: 'ft^3', factor: 0.028316846592 },
      { id: 'in3', label: 'Cubic Inch', symbol: 'in^3', factor: 1.6387064e-5 },
    ],
  },
  {
    id: 'pressure',
    name: 'Pressure & Stress',
    dim: '[M L^-1 T^-2]',
    siBase: 'Pa',
    units: [
      { id: 'Pa', label: 'Pascal', symbol: 'Pa', factor: 1 },
      { id: 'kPa', label: 'Kilopascal', symbol: 'kPa', factor: 1000 },
      { id: 'MPa', label: 'Megapascal', symbol: 'MPa', factor: 1e6 },
      { id: 'bar', label: 'Bar', symbol: 'bar', factor: 1e5 },
      { id: 'psi', label: 'PSI', symbol: 'psi', factor: 6894.757293168 },
      { id: 'atm', label: 'Atmosphere', symbol: 'atm', factor: 101325 },
      { id: 'torr', label: 'Torr / mmHg', symbol: 'Torr', factor: 133.322368421 },
    ],
  },
  {
    id: 'energy',
    name: 'Energy & Work',
    dim: '[M L^2 T^-2]',
    siBase: 'J',
    units: [
      { id: 'J', label: 'Joule', symbol: 'J', factor: 1 },
      { id: 'kJ', label: 'Kilojoule', symbol: 'kJ', factor: 1000 },
      { id: 'MJ', label: 'Megajoule', symbol: 'MJ', factor: 1e6 },
      { id: 'Wh', label: 'Watt-hour', symbol: 'Wh', factor: 3600 },
      { id: 'kWh', label: 'Kilowatt-hour', symbol: 'kWh', factor: 3.6e6 },
      { id: 'cal', label: 'Calorie (th)', symbol: 'cal', factor: 4.184 },
      { id: 'kcal', label: 'Kilocalorie (Food)', symbol: 'kcal', factor: 4184 },
      { id: 'btu', label: 'BTU (IT)', symbol: 'BTU', factor: 1055.05585262 },
    ],
  },
  {
    id: 'power',
    name: 'Power',
    dim: '[M L^2 T^-3]',
    siBase: 'W',
    units: [
      { id: 'W', label: 'Watt', symbol: 'W', factor: 1 },
      { id: 'kW', label: 'Kilowatt', symbol: 'kW', factor: 1000 },
      { id: 'MW', label: 'Megawatt', symbol: 'MW', factor: 1e6 },
      { id: 'hp', label: 'Mechanical Horsepower', symbol: 'hp', factor: 745.69987158227 },
      { id: 'btu_h', label: 'BTU / hour', symbol: 'BTU/h', factor: 0.29307107 },
    ],
  },
  {
    id: 'force',
    name: 'Force',
    dim: '[M L T^-2]',
    siBase: 'N',
    units: [
      { id: 'N', label: 'Newton', symbol: 'N', factor: 1 },
      { id: 'kN', label: 'Kilonewton', symbol: 'kN', factor: 1000 },
      { id: 'MN', label: 'Meganewton', symbol: 'MN', factor: 1e6 },
      { id: 'lbf', label: 'Pound-force', symbol: 'lbf', factor: 4.4482216152605 },
      { id: 'kgf', label: 'Kilogram-force', symbol: 'kgf', factor: 9.80665 },
    ],
  },
  {
    id: 'data',
    name: 'Digital Storage',
    dim: '[Data]',
    siBase: 'B',
    units: [
      { id: 'B', label: 'Byte', symbol: 'B', factor: 1 },
      { id: 'KB', label: 'Kilobyte (10^3)', symbol: 'KB', factor: 1e3 },
      { id: 'MB', label: 'Megabyte (10^6)', symbol: 'MB', factor: 1e6 },
      { id: 'GB', label: 'Gigabyte (10^9)', symbol: 'GB', factor: 1e9 },
      { id: 'TB', label: 'Terabyte (10^12)', symbol: 'TB', factor: 1e12 },
      { id: 'KiB', label: 'Kibibyte (2^10)', symbol: 'KiB', factor: 1024 },
      { id: 'MiB', label: 'Mebibyte (2^20)', symbol: 'MiB', factor: 1048576 },
      { id: 'GiB', label: 'Gibibyte (2^30)', symbol: 'GiB', factor: 1073741824 },
    ],
  },
  {
    id: 'angle',
    name: 'Angle',
    dim: '[1]',
    siBase: 'rad',
    units: [
      { id: 'rad', label: 'Radian', symbol: 'rad', factor: 1 },
      { id: 'deg', label: 'Degree', symbol: 'deg', factor: Math.PI / 180 },
      { id: 'arcmin', label: 'Arcminute', symbol: 'arcmin', factor: Math.PI / 10800 },
      { id: 'rev', label: 'Revolution', symbol: 'rev', factor: 2 * Math.PI },
    ],
  },
  {
    id: 'fuel_economy',
    name: 'Fuel Economy',
    dim: 'fuel_economy',
    siBase: 'km/L',
    units: [
      { id: 'mpg', label: 'Miles per US gallon', symbol: 'mpg', factor: 1 },
      { id: 'km_L', label: 'Kilometers per liter', symbol: 'km/L', factor: 1 },
      { id: 'L_100km', label: 'Liters per 100 km', symbol: 'L/100km', factor: 1 },
    ],
  },
];

function convertTemperature(tempInput: number, fromU: string, toU: string): number | null {
  let kelvinVal: number;
  if (fromU === 'C') kelvinVal = tempInput + 273.15;
  else if (fromU === 'F') kelvinVal = (tempInput - 32) * (5 / 9) + 273.15;
  else if (fromU === 'K') kelvinVal = tempInput;
  else if (fromU === 'R') kelvinVal = tempInput * (5 / 9);
  else return null;
  if (toU === 'C') return kelvinVal - 273.15;
  if (toU === 'F') return (kelvinVal - 273.15) * (9 / 5) + 32;
  if (toU === 'K') return kelvinVal;
  if (toU === 'R') return kelvinVal * (9 / 5);
  return null;
}

function convertFuel(fuelInput: number, fromU: string, toU: string): number | null {
  if (fuelInput <= 0) return 0;
  let kmPerL: number;
  if (fromU === 'km_L') kmPerL = fuelInput;
  else if (fromU === 'mpg') kmPerL = fuelInput * 0.425143707;
  else if (fromU === 'L_100km') kmPerL = 100 / fuelInput;
  else return null;
  if (toU === 'km_L') return kmPerL;
  if (toU === 'mpg') return kmPerL / 0.425143707;
  if (toU === 'L_100km') return 100 / kmPerL;
  return null;
}

function findUnit(unitId: string): { cat: UnitCategoryDef; unit: UnitDef } | null {
  for (const cat of UNIT_CATEGORIES) {
    const unit = cat.units.find((unitItem: UnitDef): boolean => unitItem.id === unitId || unitItem.symbol === unitId);
    if (unit) return { cat, unit };
  }
  return null;
}

export function formatSignificant(numInput: number, sigFigs: number = 7, mode: string = 'standard'): string {
  if (!Number.isFinite(numInput)) return String(numInput);
  if (numInput === 0) return '0';
  if (mode === 'scientific') return numInput.toExponential(Math.max(1, sigFigs - 1));
  return Number(numInput.toPrecision(Math.max(1, Math.min(15, sigFigs)))).toString();
}

export function convertUnitPair(value: number, fromUnit: string, toUnit: string, sigFigs: number = 7, mode: string = 'standard'): ApiResult {
  const src = findUnit(fromUnit);
  const dst = findUnit(toUnit);
  if (!src || !dst) {
    return { ok: false, error: `Unknown unit: ${!src ? fromUnit : toUnit}` };
  }
  if (src.cat.id !== dst.cat.id) {
    return { ok: false, error: `Incompatible dimensions: ${src.cat.name} vs ${dst.cat.name}` };
  }
  let res: number | null = null;
  if (src.cat.id === 'temperature') res = convertTemperature(value, src.unit.id, dst.unit.id);
  else if (src.cat.id === 'fuel_economy') res = convertFuel(value, src.unit.id, dst.unit.id);
  else res = (value * src.unit.factor) / dst.unit.factor;

  if (res === null) return { ok: false, error: 'Conversion failed' };
  const formatted = formatSignificant(res, sigFigs, mode);
  return {
    ok: true,
    result: res,
    formatted,
    dimensionality: src.cat.dim,
    si_base: src.cat.siBase,
    formula_str: `${value} ${src.unit.symbol} = ${formatted} ${dst.unit.symbol}`,
  };
}

export function buildCompatibleTable(value: number, fromUnit: string, categoryId: string = '', sigFigs: number = 7, mode: string = 'standard'): ApiResult {
  const src = findUnit(fromUnit);
  const cat = UNIT_CATEGORIES.find((catItem: UnitCategoryDef): boolean => catItem.id === categoryId) ?? src?.cat;
  if (!cat) return { ok: false, error: `Unknown unit/category: ${fromUnit}` };
  const rows = cat.units.map((unitItem: UnitDef) => {
    const conv = convertUnitPair(value, src ? src.unit.id : cat.units[0].id, unitItem.id, sigFigs, mode);
    return {
      unit: unitItem.id,
      symbol: unitItem.symbol,
      label: unitItem.label,
      result: conv.ok ? conv.formatted : '-',
      numeric: conv.ok ? conv.result : null,
    };
  });
  return { ok: true, items: rows, category_id: cat.id, dimensionality: cat.dim, si_base: cat.siBase };
}

export function evaluateUnitExpression(expr: string, targetUnit: string = '', sigFigs: number = 7): ApiResult {
  const clean = expr.trim();
  // Support compact physical expressions like "10 km / 2 hr" or "50 mph * 3 hr" or single "100 km"
  const mDiv = /^\s*([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z0-9_]+)\s*\/\s*([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z0-9_]+)\s*$/.exec(clean);
  if (mDiv) {
    const v1 = Number(mDiv[1]);
    const u1 = findUnit(mDiv[2]);
    const v2 = Number(mDiv[3]);
    const u2 = findUnit(mDiv[4]);
    if (u1 && u2 && u1.cat.id === 'length' && u2.cat.id === 'time' && v2 !== 0) {
      const mps = (v1 * u1.unit.factor) / (v2 * u2.unit.factor);
      const tgt = targetUnit ? findUnit(targetUnit) : findUnit('m_s');
      if (tgt && tgt.cat.id === 'velocity') {
        const convertedVal = mps / tgt.unit.factor;
        const formatted = formatSignificant(convertedVal, sigFigs);
        return { ok: true, formatted, result: convertedVal, formula_str: `${clean} = ${formatted} ${tgt.unit.symbol}`, si_base: 'm/s' };
      }
      const formatted = formatSignificant(mps, sigFigs);
      return { ok: true, formatted, result: mps, formula_str: `${clean} = ${formatted} m/s`, si_base: 'm/s' };
    }
  }
  const mSingle = /^\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*([a-zA-Z0-9_]+)\s*$/.exec(clean);
  if (mSingle && targetUnit) {
    return convertUnitPair(Number(mSingle[1]), mSingle[2], targetUnit, sigFigs);
  }
  return { ok: false, error: 'Use forms like "10 km / 2 hr" or "120 km" with a compatible target unit.' };
}
