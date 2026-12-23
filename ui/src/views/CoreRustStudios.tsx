import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { MoreOptionsMenu, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { DEFAULT_PALETTE_COLORS } from '../lib/catalog';
import { callApi, downloadBytes } from '../lib/fossBridge';
import { ToolWorkspace } from '../components/ToolWorkspace';
import { fossStyles } from '../styles';

export function EncodingStudioView(): React.ReactElement {
  const [text, setText] = useState<string>('FOSSEverything');
  const [method, setMethod] = useState<string>('base64');
  const [direction, setDirection] = useState<string>('encode');
  const [output, setOutput] = useState<string>('');
  const [hashes, setHashes] = useState<{ sha256?: string; sha512?: string }>({});

  const execute = async (): Promise<void> => {
    if (method === 'jwt') {
      const res = await callApi('encoding_jwt_decode', { token: text });
      setOutput(res.ok ? JSON.stringify(res, null, 2) : `Error: ${res.error}`);
      return;
    }
    const res = await callApi('encoding_transform', { text, method, direction });
    setOutput(res.ok ? String(res.result ?? '') : `Error: ${res.error}`);
    const hRes = await callApi('encoding_hash_text', { text });
    if (hRes.ok) {
      setHashes({ sha256: String(hRes.sha256 || ''), sha512: String(hRes.sha512 || '') });
    }
  };

  return (
    <ToolWorkspace toolId="encoding">
      <div {...stylex.props(fossStyles.rowWrap)}>
        <select value={method} onChange={(ev) => setMethod(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Encoding codec" data-testid="encoding.method">
          <option value="base64">Base64</option>
          <option value="hex">Hexadecimal</option>
          <option value="url">URL Percent</option>
          <option value="html">HTML Entities</option>
          <option value="binary">Binary Bits</option>
          <option value="rot13">ROT13</option>
          <option value="jwt">JWT Inspect</option>
        </select>
        {method !== 'jwt' && method !== 'rot13' ? (
          <select value={direction} onChange={(ev) => setDirection(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Direction" data-testid="encoding.direction">
            <option value="encode">Encode</option>
            <option value="decode">Decode</option>
          </select>
        ) : null}
        <button type="button" className="ui-pulse-confirm" aria-label="Run encoding transform" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="encoding.run_btn" onClick={() => void execute()}>
          Transform
        </button>
      </div>
      <div {...stylex.props(fossStyles.twoColGrid)}>
        <textarea value={text} onChange={(ev) => setText(ev.target.value)} {...stylex.props(fossStyles.codeArea)} data-testid="encoding.input" aria-label="Encoding input" />
        <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} data-testid="encoding.output" aria-label="Encoding output" />
      </div>
      {hashes.sha256 ? (
        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.mono)} data-testid="encoding.hashes">
          <span>SHA-256: {hashes.sha256}</span>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}

export function TextWordStudioView(): React.ReactElement {
  const [tab, setTab] = useState<string>('transform');
  const [text, setText] = useState<string>('Fast local Rust core with deterministic output.');
  const [secondText, setSecondText] = useState<string>('Fast local Rust WASM core.\nDeterministic output.');
  const [result, setResult] = useState<string>('');
  const [stats, setStats] = useState<Record<string, unknown>>({});

  useEffect(() => {
    void callApi('word_counter_analyze', { text }).then((res) => {
      if (res.ok) setStats(res);
    });
  }, [text]);

  return (
    <ToolWorkspace
      toolId="text_tools"
      tabs={[
        { id: 'transform', label: 'Transform & Words' },
        { id: 'diff', label: 'Side-by-Side Diff' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
    >
      <div {...stylex.props(fossStyles.rowWrap)} data-testid="text_tools.stats_row">
        <span {...stylex.props(fossStyles.badge)}>Words: {String(stats.words ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Chars: {String(stats.characters ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Sentences: {String(stats.sentences ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Flesch Ease: {String(stats.flesch_ease ?? 100)}</span>
      </div>

      {tab === 'transform' ? (
        <>
          <div {...stylex.props(fossStyles.rowWrap)}>
            {(['upper', 'lower', 'title'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className="ui-pulse-confirm"
                aria-label={`Convert to ${mode} case`}
                {...stylex.props(fossStyles.btn)}
                data-testid={`text_tools.case.${mode}`}
                onClick={() => void callApi('text_tools_case', { text, mode }).then((res) => setResult(String(res.result ?? res.error ?? '')))}
              >
                {mode}
              </button>
            ))}
            <button
              type="button"
              className="ui-pulse-confirm"
              aria-label="Deduplicate lines"
              {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
              data-testid="text_tools.dedupe_btn"
              onClick={() => void callApi('text_tools_lines', { text, operation: 'dedupe' }).then((res) => setResult(String(res.result ?? '')))}
            >
              Dedupe Lines
            </button>
            <MoreOptionsMenu label="More options">
              {(['camel', 'snake', 'kebab'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-label={`Convert to ${mode} case`}
                  {...stylex.props(fossStyles.btn)}
                  data-testid={`text_tools.case.${mode}`}
                  onClick={() => void callApi('text_tools_case', { text, mode }).then((res) => setResult(String(res.result ?? res.error ?? '')))}
                >
                  {mode}
                </button>
              ))}
            </MoreOptionsMenu>
          </div>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={text} onChange={(ev) => setText(ev.target.value)} {...stylex.props(fossStyles.codeArea)} data-testid="text_tools.input" aria-label="Text input" />
            <textarea readOnly value={result} {...stylex.props(fossStyles.codeArea)} data-testid="text_tools.output" aria-label="Transformed text output" />
          </div>
        </>
      ) : (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={text} onChange={(ev) => setText(ev.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Original text" data-testid="text_tools.diff_orig" />
            <textarea value={secondText} onChange={(ev) => setSecondText(ev.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Changed text" data-testid="text_tools.diff_new" />
          </div>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Compute unified diff"
            {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
            data-testid="text_tools.diff_btn"
            onClick={() => void callApi('text_tools_diff', { text1: text, text2: secondText }).then((res) => setResult(String(res.unified ?? '')))}
          >
            Compute Diff
          </button>
          <textarea readOnly value={result} {...stylex.props(fossStyles.codeArea)} aria-label="Unified diff result" data-testid="text_tools.diff_output" />
        </div>
      )}
    </ToolWorkspace>
  );
}

interface UnitCategory {
  id: string;
  name: string;
  units: { id: string; label: string; symbol: string }[];
}

export function UnitConverterStudioView(): React.ReactElement {
  const [cats, setCats] = useState<UnitCategory[]>([]);
  const [catId, setCatId] = useState<string>('length');
  const [value, setValue] = useState<number>(1000);
  const [fromUnit, setFromUnit] = useState<string>('m');
  const [toUnit, setToUnit] = useState<string>('km');
  const [prefixFactor, setPrefixFactor] = useState<string>('1');
  const [expr, setExpr] = useState<string>('10 km / 2 hr');
  const [exprTarget, setExprTarget] = useState<string>('m_s');
  const [answer, setAnswer] = useState<string>('1 km');

  useEffect(() => {
    void callApi('units_catalog', {}).then((res) => {
      if (res.ok && Array.isArray(res.categories)) {
        setCats(res.categories as UnitCategory[]);
      }
    });
  }, []);

  const currentCat = cats.find((cat) => cat.id === catId) ?? cats[0];
  const prefixWarning = prefixFactor !== '1' && /^(k|m|u|n|M|G)/i.test(fromUnit) && fromUnit !== 'm';

  const convert = async (): Promise<void> => {
    const scale = Number(prefixFactor) || 1;
    const res = await callApi('units_convert', { value: value * scale, from_unit: fromUnit, to_unit: toUnit });
    setAnswer(res.ok ? `${res.formatted} ${toUnit} (${res.dimensionality})` : `Error: ${res.error}`);
  };

  return (
    <ToolWorkspace toolId="unit_converter">
      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <select
            value={catId}
            aria-label="Unit category"
            {...stylex.props(fossStyles.input)}
            data-testid="unit_converter.cat_select"
            onChange={(ev) => {
              const next = ev.target.value;
              setCatId(next);
              const found = cats.find((cat) => cat.id === next);
              if (found && found.units.length >= 2) {
                setFromUnit(found.units[0].id);
                setToUnit(found.units[1].id);
              }
            }}
          >
            {cats.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>

          <NumericField
            id="unit.val"
            ariaLabel="Unit conversion magnitude"
            value={value}
            onChange={setValue}
            testId="unit_converter.value_input"
          />

          <select
            value={prefixFactor}
            aria-label="SI Prefix Multiplier"
            {...stylex.props(fossStyles.input)}
            data-testid="unit_converter.prefix_select"
            onChange={(ev) => setPrefixFactor(ev.target.value)}
          >
            <option value="1">No prefix (1x)</option>
            <option value="1e3">kilo (1e3)</option>
            <option value="1e6">mega (1e6)</option>
            <option value="1e-3">milli (1e-3)</option>
          </select>

          <select
            value={fromUnit}
            aria-label="From unit"
            {...stylex.props(fossStyles.input)}
            data-testid="unit_converter.from_unit_select"
            onChange={(ev) => setFromUnit(ev.target.value)}
          >
            {(currentCat?.units ?? [{ id: 'm', label: 'Meter', symbol: 'm' }]).map((unitOpt) => (
              <option key={unitOpt.id} value={unitOpt.id}>{unitOpt.label} ({unitOpt.symbol})</option>
            ))}
          </select>

          <select
            value={toUnit}
            aria-label="To unit"
            {...stylex.props(fossStyles.input)}
            data-testid="unit_converter.to_unit_select"
            onChange={(ev) => setToUnit(ev.target.value)}
          >
            {(currentCat?.units ?? [{ id: 'km', label: 'Kilometer', symbol: 'km' }]).map((unitOpt) => (
              <option key={unitOpt.id} value={unitOpt.id}>{unitOpt.label} ({unitOpt.symbol})</option>
            ))}
          </select>

          <button type="button" className="ui-pulse-confirm" aria-label="Convert unit value" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="unit_converter.convert_btn" onClick={() => void convert()}>
            Convert
          </button>
        </div>

        {prefixWarning ? (
          <div {...stylex.props(fossStyles.badge, fossStyles.badgeWarn)} data-testid="unit_converter-prefix-warning" role="alert">
            Combined SI prefix multiplier applied to already prefixed unit ({fromUnit}): double-check target scale.
          </div>
        ) : (
          <div data-testid="unit_converter-prefix-warning" hidden />
        )}

        <strong data-testid="unit_converter.result" {...stylex.props(fossStyles.resultText)}>{answer}</strong>
      </div>

      <div {...stylex.props(fossStyles.surfaceCard)}>
        <strong>Compound Dimensional Expression</strong>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="text" value={expr} onChange={(ev) => setExpr(ev.target.value)} {...stylex.props(fossStyles.input, fossStyles.inputGrow)} aria-label="Unit expression" data-testid="unit_converter.expr_input" />
          <input type="text" value={exprTarget} onChange={(ev) => setExprTarget(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Target compound unit" data-testid="unit_converter.expr_target" />
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Evaluate unit expression"
            {...stylex.props(fossStyles.btn)}
            data-testid="unit_converter.expr_btn"
            onClick={() => void callApi('units_expression', { expression: expr, target_unit: exprTarget }).then((res) => setAnswer(res.ok ? String(res.formatted) : String(res.error)))}
          >
            Evaluate
          </button>
        </div>
      </div>
    </ToolWorkspace>
  );
}

function safeHtmlElement(node: ChildNode, keyPrefix: string): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const allowed = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'pre', 'code', 'blockquote', 'strong', 'em', 'a', 'hr', 'br', 'div', 'span']);
  const safeTag = allowed.has(tag) ? tag : 'span';
  const props: Record<string, unknown> = { key: keyPrefix };
  if (safeTag === 'a') {
    const href = el.getAttribute('href') || '';
    if (/^(https?:|mailto:|#)/i.test(href)) {
      props.href = href;
      props.rel = 'noopener noreferrer';
    }
  }
  const children = Array.from(el.childNodes).map((child: ChildNode, idx: number): React.ReactNode => safeHtmlElement(child, `${keyPrefix}-${idx}`));
  return React.createElement(safeTag, props, ...children);
}

function renderSafeMarkdownNodes(html: string): React.ReactNode[] {
  if (typeof DOMParser === 'undefined' || !html) {
    return [];
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.body.childNodes).map((child: ChildNode, idx: number): React.ReactNode => safeHtmlElement(child, `md-${idx}`));
}

export function MarkdownStudioView(): React.ReactElement {
  const [md, setMd] = useState<string>('# Heading\n\nLive **CommonMark / GFM** compiled in Rust WASM.\n\n| Engine | Speed |\n| --- | --- |\n| foss-core | Instant |');
  const [flavor, setFlavor] = useState<string>('github');
  const [html, setHtml] = useState<string>('');

  useEffect(() => {
    void callApi('markdown_to_html', { markdown: md, flavor }).then((res) => {
      if (res.ok && typeof res.html === 'string') {
        setHtml(res.html);
      }
    });
  }, [md, flavor]);

  return (
    <ToolWorkspace toolId="markdown">
      <div {...stylex.props(fossStyles.rowWrap)}>
        <select value={flavor} onChange={(ev) => setFlavor(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Markdown flavor" data-testid="markdown.flavor">
          <option value="github">GitHub Flavored Markdown</option>
          <option value="commonmark">Strict CommonMark</option>
        </select>
        <button type="button" className="ui-pulse-confirm" aria-label="Insert Markdown table template" {...stylex.props(fossStyles.btn)} data-testid="markdown.insert_table" onClick={() => setMd((prevMd) => `${prevMd}\n\n| Col 1 | Col 2 |\n| --- | --- |\n| A | B |`)}>Insert Table</button>
        <button type="button" className="ui-pulse-confirm" aria-label="Download rendered HTML" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="markdown.export_html" onClick={() => downloadBytes(new TextEncoder().encode(html), 'document.html', 'text/html;charset=utf-8')}>Download HTML</button>
      </div>
      <div {...stylex.props(fossStyles.twoColGrid)}>
        <textarea value={md} onChange={(ev) => setMd(ev.target.value)} {...stylex.props(fossStyles.codeArea)} data-testid="markdown.input" aria-label="Markdown source" />
        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.previewPanel)} data-testid="markdown.preview">
          {renderSafeMarkdownNodes(html)}
        </div>
      </div>
    </ToolWorkspace>
  );
}

export function PaletteStudioView(): React.ReactElement {
  const [c1, setC1] = useState<string>(DEFAULT_PALETTE_COLORS.foreground);
  const [c2, setC2] = useState<string>(DEFAULT_PALETTE_COLORS.background);
  const [ratio, setRatio] = useState<string>('17.85 (AAA Pass)');
  const [swatches, setSwatches] = useState<Array<{ hex: string; name: string; percentage: number }>>([]);

  useEffect(() => {
    void callApi('palette_contrast', { color1: c1, color2: c2 }).then((res) => {
      if (res.ok) {
        const grade = res.aaa_normal ? 'AAA Pass' : res.aa_normal ? 'AA Pass' : 'Low Contrast';
        setRatio(`${res.ratio}:1 (${grade})`);
      }
    });
  }, [c1, c2]);

  const onImageFile = (file: File): void => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(128, img.width);
      canvas.height = Math.max(1, Math.round((img.height / img.width) * canvas.width));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const raw = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let bin = '';
        for (let idx = 0; idx < raw.length; idx += 1) bin += String.fromCharCode(raw[idx]);
        const res = await callApi('palette_extract_rgba', { rgba_base64: btoa(bin), num_colors: 6 });
        if (res.ok && Array.isArray(res.palette)) {
          setSwatches(res.palette as Array<{ hex: string; name: string; percentage: number }>);
        }
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <ToolWorkspace toolId="palette">
      <div {...stylex.props(fossStyles.surfaceCard)}>
        <strong>WCAG 2.1 Contrast Checker</strong>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="text" value={c1} onChange={(ev) => setC1(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Foreground Hex" data-testid="palette.color1" />
          <input type="text" value={c2} onChange={(ev) => setC2(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Background Hex" data-testid="palette.color2" />
          <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)} data-testid="palette.ratio_badge">{ratio}</span>
        </div>
      </div>

      <StyledDropzone accept="image/*" label="Drop any PNG/JPEG/WebP image to extract k-means++ color swatches offline" onSelectFile={onImageFile} />

      {swatches.length > 0 ? (
        <div {...stylex.props(fossStyles.rowWrap)} data-testid="palette.swatches">
          {swatches.map((swatch) => (
            <div key={swatch.hex} {...stylex.props(fossStyles.surfaceCard, fossStyles.swatchCard)}>
              <svg {...stylex.props(fossStyles.swatchBox)} viewBox="0 0 120 44" aria-hidden="true">
                <rect width="120" height="44" rx="6" fill={swatch.hex} />
              </svg>
              <strong>{swatch.hex}</strong>
              <span {...stylex.props(fossStyles.muted)}>{swatch.name} ({swatch.percentage}%)</span>
            </div>
          ))}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}

export function QrStudioView(): React.ReactElement {
  const [schema, setSchema] = useState<string>('raw');
  const [payload, setPayload] = useState<string>('https://dontkwo.github.io/FOSSEverything/');
  const [ssid, setSsid] = useState<string>('HomeLab-5G');
  const [svg, setSvg] = useState<string>('');

  const generate = async (): Promise<void> => {
    const res =
      schema === 'wifi'
        ? await callApi('qr_generate', { schema: 'wifi', ssid, password: '' })
        : schema === 'barcode'
          ? await callApi('qr_generate_barcode', { value: payload })
          : await callApi('qr_generate', { payload });
    if (res.ok && typeof res.svg === 'string') {
      setSvg(res.svg);
    }
  };

  useEffect(() => {
    void generate();
  }, [schema, payload, ssid]);

  return (
    <ToolWorkspace toolId="qr">
      <div {...stylex.props(fossStyles.rowWrap)}>
        <select value={schema} onChange={(ev) => setSchema(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Code type" data-testid="qr.schema">
          <option value="raw">QR URL / Text</option>
          <option value="wifi">WiFi QR Code</option>
          <option value="barcode">Code-39 Barcode SVG</option>
        </select>
        {schema === 'wifi' ? (
          <input type="text" value={ssid} onChange={(ev) => setSsid(ev.target.value)} placeholder="WiFi SSID" {...stylex.props(fossStyles.input)} aria-label="WiFi SSID" data-testid="qr.wifi_ssid" />
        ) : (
          <input type="text" value={payload} onChange={(ev) => setPayload(ev.target.value)} {...stylex.props(fossStyles.input, fossStyles.inputGrow)} aria-label="QR payload" data-testid="qr.payload" />
        )}
        <button type="button" className="ui-pulse-confirm" aria-label="Download QR SVG" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="qr.download_btn" onClick={() => downloadBytes(new TextEncoder().encode(svg), 'fosseverything-code.svg', 'image/svg+xml')}>
          Download SVG
        </button>
      </div>
      {svg ? (
        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.qrPreviewCard)} data-testid="qr.svg_preview">
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
            alt="Generated QR code or barcode"
            {...stylex.props(fossStyles.qrImg)}
          />
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
