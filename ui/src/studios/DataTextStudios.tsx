import React, { useEffect, useState } from 'react';
import { MoreOptionsMenu, RubberBandScroll, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { callApi, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';

export function DataStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [tab, setTab] = useState<'format' | 'query' | 'table' | 'tools'>('format');
  const [input, setInput] = useState<string>('{\n  "project": "FOSSEverything",\n  "version": 2,\n  "tools": 24\n}');
  const [fromFmt, setFromFmt] = useState<string>('json');
  const [toFmt, setToFmt] = useState<string>('yaml');
  const [output, setOutput] = useState<string>('');
  const [jsonPath, setJsonPath] = useState<string>('$.tools');
  const [schemaText, setSchemaText] = useState<string>('');
  const [cronExpr, setCronExpr] = useState<string>('*/15 * * * 1-5');

  const runAction = async (method: string, params: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, params);
    if (!res.ok) {
      onStatus(String(res.error || `${label} failed`), true);
      return;
    }
    if (typeof res.result === 'string') setOutput(res.result);
    else if (typeof res.description === 'string') setOutput(res.description);
    else if (typeof res.ics === 'string') setOutput(res.ics);
    else if (res.schema) {
      const schemaStr = JSON.stringify(res.schema, null, 2);
      setSchemaText(schemaStr);
      setOutput(schemaStr);
    } else {
      setOutput(JSON.stringify(res, null, 2));
    }
    onStatus(`${label} completed`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        {([
          ['format', 'Format & Convert'],
          ['query', 'JSONPath & Schema'],
          ['table', 'Markdown / CSV Table'],
          ['tools', 'Cron, ICS & Generators'],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" data-testid={`data.tab.${id}`} className={tab === id ? 'ui-btn-primary' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'format' ? (
        <div className="foss-row-wrap">
          <select aria-label="Source format" value={fromFmt} onChange={(ev) => setFromFmt(ev.target.value)} data-testid="data.from_fmt">
            {['json', 'yaml', 'toml', 'csv', 'tsv', 'xml', 'sql', 'css', 'js'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
          </select>
          <select aria-label="Target format" value={toFmt} onChange={(ev) => setToFmt(ev.target.value)} data-testid="data.to_fmt">
            {['json', 'yaml', 'toml', 'csv', 'tsv', 'xml'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
          </select>
          <button type="button" data-testid="data.format_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void runAction('data_format_code', { text: input, language: fromFmt }, 'Format')}>Format</button>
          <button type="button" data-testid="data.convert_btn" className="ui-pulse-confirm" onClick={() => void runAction('data_convert_format', { text: input, from_format: fromFmt, to_format: toFmt }, 'Convert')}>Convert</button>
          <button type="button" data-testid="data.minify_btn" onClick={() => void runAction('data_minify_code', { text: input, language: fromFmt }, 'Minify')}>Minify</button>
          <button type="button" data-testid="data.validate_btn" onClick={() => void runAction('data_validate_syntax', { text: input, format: fromFmt }, 'Validate')}>Validate</button>
          <MoreOptionsMenu label="More options">
            <div className="foss-row-wrap">
              <button type="button" data-testid="data.inspect_btn" onClick={() => void runAction('data_inspect_structure', { text: input, format: fromFmt }, 'Inspect')}>Inspect Structure</button>
              <button type="button" data-testid="data.save_btn" onClick={() => downloadTextFile(`data_export.${toFmt}`, output || input)}>Save Result</button>
            </div>
          </MoreOptionsMenu>
        </div>
      ) : null}

      {tab === 'query' ? (
        <div className="foss-row-wrap">
          <input type="text" data-testid="data.jsonpath_input" aria-label="JSONPath query" value={jsonPath} onChange={(ev) => setJsonPath(ev.target.value)} className="foss-input-grow" />
          <button type="button" data-testid="data.jsonpath_btn" className="ui-btn-primary" onClick={() => void runAction('data_query_jsonpath', { text: input, path: jsonPath }, 'JSONPath')}>Run Query</button>
          <button type="button" data-testid="data.infer_schema_btn" onClick={() => void runAction('data_infer_schema', { text: input }, 'Infer Schema')}>Infer Schema</button>
          <button type="button" data-testid="data.validate_schema_btn" onClick={() => void runAction('data_validate_against_schema', { text: input, schema: schemaText || '{}' }, 'Validate Schema')}>Validate Schema</button>
        </div>
      ) : null}

      {tab === 'table' ? (
        <div className="foss-row-wrap">
          <button type="button" data-testid="data.table_clean_btn" className="ui-btn-primary" onClick={() => void runAction('data_clean_table', { text: input }, 'Clean Table')}>Align Markdown Table</button>
          <button type="button" data-testid="data.table_dedup_btn" onClick={() => void runAction('data_dedup_table', { text: input }, 'Deduplicate Rows')}>Deduplicate Rows</button>
          <button type="button" data-testid="data.table_transpose_btn" onClick={() => void runAction('data_transpose_table', { text: input }, 'Transpose Table')}>Transpose</button>
          <button type="button" data-testid="data.csv_to_table_btn" onClick={() => void runAction('data_csv_to_table', { text: input }, 'CSV to Table')}>CSV to Markdown</button>
          <button type="button" data-testid="data.table_to_csv_btn" onClick={() => void runAction('data_table_to_csv', { text: input }, 'Table to CSV')}>Markdown to CSV</button>
          <button type="button" data-testid="data.delimiter_btn" onClick={() => void runAction('data_change_delimiter', { text: input, from_delimiter: ',', to_delimiter: '\t' }, 'CSV to TSV')}>Comma to Tab</button>
        </div>
      ) : null}

      {tab === 'tools' ? (
        <div className="foss-row-wrap">
          <input type="text" data-testid="data.cron_input" aria-label="Cron expression" value={cronExpr} onChange={(ev) => setCronExpr(ev.target.value)} />
          <button type="button" data-testid="data.cron_btn" className="ui-btn-primary" onClick={() => void runAction('data_cron_describe', { expression: cronExpr }, 'Describe Cron')}>Explain Cron</button>
          <button type="button" data-testid="data.uuid_btn" onClick={() => void runAction('data_random_value', { kind: 'uuid', count: 5 }, 'UUIDs')}>5 UUIDs</button>
          <button type="button" data-testid="data.hex_btn" onClick={() => void runAction('data_random_value', { kind: 'hex', count: 3 }, 'Hex Keys')}>Hex Tokens</button>
          <button type="button" data-testid="data.ics_btn" onClick={() => void runAction('data_ics_generate', { summary: 'Local Review' }, 'ICS')}>Build ICS Event</button>
        </div>
      ) : null}

      <div className="foss-split-grid">
        <textarea aria-label="Source data" data-testid="data.input" className="ui-mono" value={input} onChange={(ev) => setInput(ev.target.value)} />
        <textarea readOnly aria-label="Output data" data-testid="data.output" className="ui-mono" value={output} />
      </div>
    </div>
  );
}

export function EncodingStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [text, setText] = useState<string>('FOSSEverything local core');
  const [kind, setKind] = useState<string>('base64');
  const [dir, setDir] = useState<'encode' | 'decode'>('encode');
  const [shift, setShift] = useState<number>(3);
  const [output, setOutput] = useState<string>('');
  const [hashes, setHashes] = useState<{ sha256?: string; sha512?: string }>({});
  const [fileName, setFileName] = useState<string>('');

  const run = async (): Promise<void> => {
    const res = await callApi('encoding_transform', { text, kind, direction: dir, shift });
    if (!res.ok) {
      onStatus(String(res.error || 'Transform failed'), true);
      return;
    }
    setOutput(typeof res.result === 'string' ? res.result : JSON.stringify(res, null, 2));
    const hashRes = await callApi('encoding_hash', { text });
    if (hashRes.ok) setHashes({ sha256: String(hashRes.sha256 || ''), sha512: String(hashRes.sha512 || '') });
    onStatus(`${kind.toUpperCase()} ${dir} completed`);
  };

  const handleFile = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    setFileName(picked.name);
    const b64 = await fileToBase64(picked);
    const method = kind === 'hex' ? 'encoding_hex_encode_file' : kind === 'binary' ? 'encoding_binary_encode_file' : 'encoding_base64_encode_file';
    const res = await callApi(method, { bytes_b64: b64 });
    if (res.ok && typeof res.result === 'string') {
      setOutput(res.result);
      onStatus(`Encoded ${picked.name} (${String(res.bytes)} bytes)`);
    } else {
      onStatus(String(res.error || 'File encode failed'), true);
    }
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <select aria-label="Encoding format" data-testid="encoding.kind" value={kind} onChange={(ev) => setKind(ev.target.value)}>
          {['base64', 'base32', 'hex', 'binary', 'url', 'html', 'html_numeric', 'rot13', 'caesar', 'morse', 'jwt', 'sha256', 'sha512'].map((encKind) => (
            <option key={encKind} value={encKind}>{encKind.toUpperCase()}</option>
          ))}
        </select>
        <select aria-label="Direction" data-testid="encoding.dir" value={dir} onChange={(ev) => setDir(ev.target.value as 'encode' | 'decode')}>
          <option value="encode">Encode</option>
          <option value="decode">Decode</option>
        </select>
        {kind === 'caesar' ? (
          <WheelSafeNumberInput ariaLabel="Caesar shift" value={shift} min={1} max={25} step={1} onChange={setShift} />
        ) : null}
        <button type="button" data-testid="encoding.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void run()}>
          Transform
        </button>
        <button
          type="button"
          data-testid="encoding.save_file_btn"
          onClick={async () => {
            const res = await callApi('encoding_base64_decode_to_file', { text: output || text });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(fileName, 'decoded', 'bin'), res.bytes_b64);
              onStatus('Saved decoded binary payload');
            } else {
              onStatus(String(res.error || 'Decode to file failed'), true);
            }
          }}
        >
          Save Decoded File
        </button>
      </div>

      <StyledFilePicker label="Drop any binary file to encode to Base64, Hex, or Binary" fileName={fileName} onSelectFiles={(files) => void handleFile(files)} />

      <div className="foss-split-grid">
        <textarea aria-label="Input text" data-testid="encoding.input" className="ui-mono" value={text} onChange={(ev) => setText(ev.target.value)} />
        <textarea readOnly aria-label="Encoded output" data-testid="encoding.output" className="ui-mono" value={output} />
      </div>

      {hashes.sha256 ? (
        <div className="ui-mono ui-selectable-text" style={{ color: 'var(--ui-muted)', wordBreak: 'break-all' }}>
          <div>SHA-256: {hashes.sha256}</div>
          <div>SHA-512: {hashes.sha512}</div>
        </div>
      ) : null}
    </div>
  );
}

export function TextWordStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [tab, setTab] = useState<'transform' | 'diff' | 'cite'>('transform');
  const [text, setText] = useState<string>('Local software processes files cleanly.\nVerify every result.');
  const [secondText, setSecondText] = useState<string>('Local software processes files fast.\nVerify every result.');
  const [output, setOutput] = useState<string>('');
  const [stats, setStats] = useState<Record<string, unknown>>({});
  const [regexPat, setRegexPat] = useState<string>('');
  const [regexRep, setRegexRep] = useState<string>('');
  const [author, setAuthor] = useState<string>('Vance, J.');
  const [title, setTitle] = useState<string>('Local-First Engineering');
  const [citeStyle, setCiteStyle] = useState<string>('apa');

  useEffect(() => {
    void callApi('word_counter_analyze', { text }).then((res) => {
      if (res.ok) setStats(res);
    });
  }, [text]);

  const apply = async (method: string, params: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, params);
    if (!res.ok) {
      onStatus(String(res.error || `${label} failed`), true);
      return;
    }
    setOutput(String(res.result ?? res.unified ?? res.citation ?? JSON.stringify(res, null, 2)));
    onStatus(`${label} applied`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap ui-tabular">
        <span>Words: <strong>{String(stats.words ?? 0)}</strong></span>
        <span>Chars: <strong>{String(stats.characters ?? 0)}</strong></span>
        <span>Sentences: <strong>{String(stats.sentences ?? 0)}</strong></span>
        <span>Flesch Ease: <strong>{String(stats.flesch_ease ?? 100)}</strong></span>
        <span>Grade: <strong>{String(stats.flesch_grade ?? 0)}</strong></span>
        <span>Read: <strong>{String(stats.reading_minutes ?? 0)} min</strong></span>
      </div>

      <div className="foss-row-wrap">
        <button type="button" data-testid="text.tab.transform" className={tab === 'transform' ? 'ui-btn-primary' : ''} onClick={() => setTab('transform')}>Case, Lines & Regex</button>
        <button type="button" data-testid="text.tab.diff" className={tab === 'diff' ? 'ui-btn-primary' : ''} onClick={() => setTab('diff')}>Side-by-Side Diff</button>
        <button type="button" data-testid="text.tab.cite" className={tab === 'cite' ? 'ui-btn-primary' : ''} onClick={() => setTab('cite')}>Citations & Grammar</button>
      </div>

      {tab === 'transform' ? (
        <>
          <div className="foss-row-wrap">
            {(['upper', 'lower', 'title', 'snake', 'camel', 'kebab'] as const).map((mode) => (
              <button key={mode} type="button" data-testid={`text.case.${mode}`} onClick={() => void apply('text_tools_case', { text, mode }, mode)}>
                {mode}
              </button>
            ))}
            <MoreOptionsMenu label="Line & Regex ops">
              <div className="foss-row-wrap">
                {(['sort_natural', 'dedupe', 'reverse', 'trim', 'number', 'remove_blank'] as const).map((op) => (
                  <button key={op} type="button" data-testid={`text.line.${op}`} onClick={() => void apply('text_tools_lines', { text, op }, op)}>{op}</button>
                ))}
                <input type="text" data-testid="text.regex_pat" placeholder="Regex pattern" value={regexPat} onChange={(ev) => setRegexPat(ev.target.value)} />
                <input type="text" data-testid="text.regex_rep" placeholder="Replacement" value={regexRep} onChange={(ev) => setRegexRep(ev.target.value)} />
                <button type="button" data-testid="text.regex_btn" onClick={() => void apply('text_tools_regex_replace', { text, pattern: regexPat, replacement: regexRep }, 'Regex')}>Replace</button>
              </div>
            </MoreOptionsMenu>
          </div>
          <div className="foss-split-grid">
            <textarea aria-label="Source text" data-testid="text.input" value={text} onChange={(ev) => setText(ev.target.value)} />
            <textarea readOnly aria-label="Transformed text" data-testid="text.output" value={output} />
          </div>
        </>
      ) : null}

      {tab === 'diff' ? (
        <>
          <button type="button" data-testid="text.diff_btn" className="ui-btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => void apply('text_tools_diff', { left: text, right: secondText }, 'Diff')}>
            Compute Line Diff
          </button>
          <div className="foss-split-grid">
            <textarea aria-label="Left text" data-testid="text.diff_left" value={text} onChange={(ev) => setText(ev.target.value)} />
            <textarea aria-label="Right text" data-testid="text.diff_right" value={secondText} onChange={(ev) => setSecondText(ev.target.value)} />
          </div>
          <textarea readOnly data-testid="text.diff_output" aria-label="Unified diff" className="ui-mono" value={output} />
        </>
      ) : null}

      {tab === 'cite' ? (
        <div className="foss-row-wrap">
          <input type="text" data-testid="text.cite_author" aria-label="Author" value={author} onChange={(ev) => setAuthor(ev.target.value)} />
          <input type="text" data-testid="text.cite_title" aria-label="Title" value={title} onChange={(ev) => setTitle(ev.target.value)} />
          <select aria-label="Style" data-testid="text.cite_style" value={citeStyle} onChange={(ev) => setCiteStyle(ev.target.value)}>
            <option value="apa">APA</option>
            <option value="mla">MLA</option>
            <option value="chicago">Chicago</option>
            <option value="ieee">IEEE</option>
            <option value="bibtex">BibTeX</option>
          </select>
          <button type="button" data-testid="text.cite_btn" className="ui-btn-primary" onClick={() => void apply('data_generate_citation', { author, title, style: citeStyle }, 'Citation')}>Generate Citation</button>
          <button type="button" data-testid="text.grammar_btn" onClick={() => void apply('data_grammar_check', { text }, 'Grammar Lint')}>Check Grammar</button>
          <textarea readOnly data-testid="text.cite_output" aria-label="Citation or grammar output" value={output} />
        </div>
      ) : null}
    </div>
  );
}

export function UnitConverterStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [val, setVal] = useState<number>(100);
  const [fromU, setFromU] = useState<string>('km/h');
  const [toU, setToU] = useState<string>('m/s');
  const [expr, setExpr] = useState<string>('120 psi');
  const [exprTarget, setExprTarget] = useState<string>('kPa');
  const [resultText, setResultText] = useState<string>('');
  const [table, setTable] = useState<Array<{ unit: string; name: string; value: number }>>([]);

  const convert = async (): Promise<void> => {
    const res = await callApi('units_convert', { value: val, from_unit: fromU, to_unit: toU });
    if (!res.ok) {
      onStatus(String(res.error || 'Conversion failed'), true);
      return;
    }
    setResultText(`${val} ${fromU} = ${Number(res.value).toPrecision(7)} ${toU}`);
    const tbl = await callApi('units_compatible_table', { value: val, from_unit: fromU });
    if (tbl.ok && Array.isArray(tbl.rows)) {
      setTable(tbl.rows as Array<{ unit: string; name: string; value: number }>);
    }
    onStatus('Converted units');
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <WheelSafeNumberInput testId="units.value" ariaLabel="Value" value={val} onChange={setVal} />
        <input type="text" aria-label="From unit" data-testid="units.from" value={fromU} onChange={(ev) => setFromU(ev.target.value)} className="foss-input-short" />
        <input type="text" aria-label="To unit" data-testid="units.to" value={toU} onChange={(ev) => setToU(ev.target.value)} className="foss-input-short" />
        <button type="button" data-testid="units.convert_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void convert()}>Convert</button>
      </div>
      <div className="foss-row-wrap">
        <input type="text" data-testid="units.expr_input" aria-label="Dimensional expression" value={expr} onChange={(ev) => setExpr(ev.target.value)} />
        <input type="text" data-testid="units.expr_target" aria-label="Target expression unit" value={exprTarget} onChange={(ev) => setExprTarget(ev.target.value)} className="foss-input-short" />
        <button
          type="button"
          data-testid="units.expr_btn"
          onClick={async () => {
            const res = await callApi('units_expression', { expression: expr, to_unit: exprTarget });
            if (res.ok) {
              setResultText(`${expr} = ${Number(res.value ?? res.si_value).toPrecision(7)} ${exprTarget || 'SI'}`);
              onStatus('Evaluated expression');
            } else {
              onStatus(String(res.error || 'Expression error'), true);
            }
          }}
        >
          Solve Expression
        </button>
      </div>
      {resultText ? (
        <div className="ui-tabular ui-selectable-text" data-testid="units.result" style={{ fontWeight: 600 }}>
          {resultText}
        </div>
      ) : null}
      {table.length > 0 ? (
        <RubberBandScroll>
          <table className="foss-table ui-tabular">
            <thead>
              <tr>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Unit</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Name</th>
                <th className="foss-cell foss-cell-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {table.map((row) => (
                <tr key={row.unit}>
                  <td className="foss-cell">{row.unit}</td>
                  <td className="foss-cell">{row.name}</td>
                  <td className="foss-cell foss-cell-right">{Number(row.value).toPrecision(7)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </RubberBandScroll>
      ) : null}
    </div>
  );
}
