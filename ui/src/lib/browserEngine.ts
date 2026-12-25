// Unified Client-Side Browser Dispatch Engine for FOSSEverything.
// Powers tools cleanly in Live Web / Android sessions without blocking boot on desktop-only binaries.
import {
  analyzeWords,
  buildCompatibleTable,
  caesarShift,
  convertUnitPair,
  decodeJwtUnverified,
  evaluateUnitExpression,
  hashTextAll,
  operateLines,
  renderMarkdownHtml,
  transformEncoding,
  transformTextCase,
  UNIT_CATEGORIES,
  type ApiResult,
} from './browser/textEncodingUnits';
import {
  convertStructuredData,
  createZipFromFiles,
  describeCronExpr,
  evaluateJsonPathSimple,
  inspectAndScrubMetadata,
  inspectZipBytes,
  parseCsvRows,
  parseStructuredData,
  previewBatchRename,
  renderCode39Svg,
  serializeCsvRows,
} from './browser/dataQrRenamerArchiveMeta';
import { analyzeMesh, parseMeshBytes } from './browser/model3dEngine';
import { DEFAULT_TOOL_COLORS } from './catalog';
import { base64ToUint8Array, uint8ArrayToBase64 } from './fossBridge';
import QRCode from 'qrcode';

export async function dispatchBrowserApi(
  method: string,
  params: Record<string, unknown>,
): Promise<ApiResult | null> {
  if (method === 'ping') return { ok: true, pong: true, mode: 'browser', engine: 'foss-browser' };
  if (method === 'get_version') return { ok: true, version: '0.2.0-web', engine: 'foss-browser' };

  if (method === 'copy_to_clipboard') {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(String(params.text || '')).catch(() => undefined);
    }
    return { ok: true };
  }

  // Encoding & Hash
  if (method === 'encoding_transform') {
    return transformEncoding(String(params.text || ''), String(params.method || 'base64'), String(params.direction || 'encode'));
  }
  if (method === 'encoding_caesar') {
    return { ok: true, result: caesarShift(String(params.text || ''), Number(params.shift || 3)) };
  }
  if (method === 'encoding_jwt_decode') return decodeJwtUnverified(String(params.token || ''));
  if (method === 'encoding_hash_text') return hashTextAll(String(params.text || ''));

  // Text / Word Counter
  if (method === 'text_tools_case') {
    return { ok: true, result: transformTextCase(String(params.text || ''), String(params.mode || 'lower')) };
  }
  if (method === 'text_tools_lines') {
    return { ok: true, result: operateLines(String(params.text || ''), String(params.operation || 'sort')) };
  }
  if (method === 'text_tools_cleanup') {
    return { ok: true, result: String(params.text || '').replace(/[ \t]+/g, ' ').trim() };
  }
  if (method === 'text_tools_regex_replace') {
    try {
      const rx = new RegExp(String(params.pattern || ''), String(params.flags || 'g'));
      return { ok: true, result: String(params.text || '').replace(rx, String(params.replacement || '')) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid regex' };
    }
  }
  if (method === 'word_counter_analyze') return analyzeWords(String(params.text || ''));

  // Markdown
  if (method === 'markdown_to_html' || method === 'render_markdown') {
    const { html, toc } = renderMarkdownHtml(String(params.markdown || ''), String(params.flavor || 'gfm'));
    return { ok: true, html, toc };
  }

  // Units
  if (method === 'units_catalog') {
    return {
      ok: true,
      categories: UNIT_CATEGORIES.map((c) => ({
        id: c.id,
        name: c.name,
        dimensionality: c.dim,
        si_base: c.siBase,
        units: c.units.map((u) => ({ id: u.id, label: u.label, symbol: u.symbol })),
      })),
    };
  }
  if (method === 'units_convert') {
    return convertUnitPair(
      Number(params.value || 0),
      String(params.from_unit || 'm'),
      String(params.to_unit || 'km'),
      Number(params.sig_figs || 7),
      String(params.format_mode || 'standard'),
    );
  }
  if (method === 'units_compatible_table') {
    return buildCompatibleTable(
      Number(params.value || 0),
      String(params.from_unit || 'm'),
      String(params.category_id || ''),
      Number(params.sig_figs || 7),
      String(params.format_mode || 'standard'),
    );
  }
  if (method === 'units_expression') {
    return evaluateUnitExpression(String(params.expression || ''), String(params.target_unit || ''), Number(params.sig_figs || 7));
  }

  // Data Studio
  if (method === 'data_format_code') {
    const lang = String(params.language || 'json').toLowerCase();
    const content = String(params.content || '');
    const indent = Number(params.indent || 2);
    return convertStructuredData(content, lang, lang, indent);
  }
  if (method === 'data_minify_code') {
    const lang = String(params.language || 'json').toLowerCase();
    const content = String(params.content || '');
    if (lang === 'json') {
      try {
        return { ok: true, result: JSON.stringify(JSON.parse(content)) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
      }
    }
    return { ok: true, result: content.replace(/\s+/g, ' ').trim() };
  }
  if (method === 'data_validate_syntax') {
    try {
      parseStructuredData(String(params.content || ''), String(params.format || 'json'));
      return { ok: true, valid: true, message: 'Syntax valid' };
    } catch (err) {
      return { ok: true, valid: false, error: err instanceof Error ? err.message : 'Syntax error' };
    }
  }
  if (method === 'data_convert_format') {
    return convertStructuredData(
      String(params.content || ''),
      String(params.source_format || 'json'),
      String(params.target_format || 'yaml'),
      Number(params.indent || 2),
    );
  }
  if (method === 'data_query_jsonpath') {
    try {
      const parsed = JSON.parse(String(params.content || '{}'));
      const matched = evaluateJsonPathSimple(parsed, String(params.expression || '$'));
      return { ok: true, result: JSON.stringify(matched, null, 2) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'JSONPath query failed' };
    }
  }
  if (method === 'data_csv_to_table') {
    const rows = parseCsvRows(String(params.content || ''), String(params.delimiter || ','));
    return { ok: true, headers: rows[0] || [], rows: rows.slice(1) };
  }
  if (method === 'data_dedup_table') {
    const rows = parseCsvRows(String(params.content || ''));
    const seen = new Set<string>();
    const kept = rows.filter((r, i) => {
      if (i === 0) return true;
      const k = r.join('\0');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { ok: true, result: serializeCsvRows(kept), duplicates_removed: rows.length - kept.length };
  }
  if (method === 'data_transpose_table') {
    const rows = parseCsvRows(String(params.content || ''));
    if (rows.length === 0) return { ok: true, result: '' };
    const cols = Math.max(...rows.map((r) => r.length));
    const trans = Array.from({ length: cols }, (_, c) => rows.map((r) => r[c] ?? ''));
    return { ok: true, result: serializeCsvRows(trans) };
  }
  if (method === 'data_cron_describe') {
    return { ok: true, description: describeCronExpr(String(params.expression || '')) };
  }

  // Archives
  if (method === 'archive_list_bytes') {
    const bytes = base64ToUint8Array(String(params.bytes_base64 || ''));
    return inspectZipBytes(bytes);
  }
  if (method === 'archive_create_bytes') {
    const entries = (Array.isArray(params.entries) ? params.entries : []) as { name: string; bytes_base64: string }[];
    const level = Number(params.compression_level ?? 6);
    const { bytes, sha256 } = await createZipFromFiles(
      entries.map((e) => ({ name: e.name, bytes: base64ToUint8Array(e.bytes_base64) })),
      level,
    );
    return { ok: true, bytes_base64: uint8ArrayToBase64(bytes), size_bytes: bytes.byteLength, sha256 };
  }

  // Metadata
  if (method === 'metadata_inspect_bytes' || method === 'metadata_strip_bytes') {
    const bytes = base64ToUint8Array(String(params.bytes_base64 || ''));
    const filename = String(params.filename || 'file.png');
    const out = inspectAndScrubMetadata(bytes, filename);
    return {
      ok: true,
      metadata: out.metadata,
      removed_fields_count: out.removed,
      bytes_base64: uint8ArrayToBase64(out.cleanBytes),
      size_bytes: out.cleanBytes.byteLength,
    };
  }

  // Renamer preview
  if (method === 'renamer_preview') {
    const names = Array.isArray(params.names) ? params.names.map(String) : [];
    const rows = previewBatchRename(names, {
      prefix: String(params.prefix || ''),
      suffix: String(params.suffix || ''),
      find: String(params.find || ''),
      replace: String(params.replace || ''),
      useRegex: Boolean(params.use_regex),
      caseMode: String(params.case_mode || 'none'),
      addCounter: Boolean(params.add_counter),
      counterPad: Number(params.counter_pad || 2),
      counterStart: Number(params.counter_start || 1),
      extMode: (params.ext_mode as 'keep' | 'lower' | 'upper') || 'keep',
    });
    return { ok: true, rows };
  }

  // QR & Barcodes
  if (method === 'qr_generate_svg') {
    const svg = await QRCode.toString(String(params.text || 'https://github.com/DontKwo/FOSSEverything'), {
      type: 'svg',
      errorCorrectionLevel: (params.ecc as 'L' | 'M' | 'Q' | 'H') || 'M',
      color: {
        dark: String(params.fg || DEFAULT_TOOL_COLORS.darkInk),
        light: String(params.bg || DEFAULT_TOOL_COLORS.whitePaper),
      },
      margin: Number(params.margin ?? 2),
    });
    return { ok: true, svg };
  }
  if (method === 'qr_barcode_svg') {
    return { ok: true, svg: renderCode39Svg(String(params.text || 'FOSS-2026'), String(params.fg || DEFAULT_TOOL_COLORS.darkInk), String(params.bg || DEFAULT_TOOL_COLORS.whitePaper)) };
  }

  // 3D Mesh Bytes
  if (method === 'model3d_info_bytes') {
    const bytes = base64ToUint8Array(String(params.bytes_base64 || ''));
    const filename = String(params.filename || 'model.stl');
    const mesh = parseMeshBytes(bytes, filename);
    const diag = analyzeMesh(mesh, filename.split('.').pop() || 'STL');
    return {
      ok: true,
      format: diag.format,
      vertices: diag.vertices,
      faces: diag.faces,
      surface_area: diag.surfaceArea,
      volume: diag.signedVolume,
      watertight: diag.watertight,
      open_boundary_edges: diag.openBoundaryEdges,
      size: diag.size,
      bounds_min: diag.boundsMin,
      bounds_max: diag.boundsMax,
    };
  }

  return null;
}
