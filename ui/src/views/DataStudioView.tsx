import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { MoreOptionsMenu } from '@dontkwo/astryx-ui';
import { callApi, downloadBytes } from '../lib/fossBridge';
import { ToolWorkspace, type WorkspaceTab } from '../components/ToolWorkspace';
import { fossStyles } from '../styles';

const DATA_TABS: readonly WorkspaceTab[] = [
  { id: 'format', label: 'Format & Convert' },
  { id: 'tables', label: 'Tables' },
  { id: 'query', label: 'JSONPath & Schema' },
  { id: 'hdf5', label: 'HDF5 (Desktop)' },
  { id: 'utils', label: 'Cron & ICS' },
];

export function DataStudioView(): React.ReactElement {
  const [tab, setTab] = useState<string>('format');
  const [setupOpen, setSetupOpen] = useState<boolean>(true);
  const [sourceFmt, setSourceFmt] = useState<string>('json');
  const [targetFmt, setTargetFmt] = useState<string>('yaml');
  const [indent, setIndent] = useState<number>(2);
  const [input, setInput] = useState<string>('{\n  "name": "FOSSEverything",\n  "tools": ["pdf", "image", "data"],\n  "active": true\n}');
  const [output, setOutput] = useState<string>('');
  const [status, setStatus] = useState<string>('Ready');
  const [jsonPathExpr, setJsonPathExpr] = useState<string>('$.tools[0]');
  const [cronExpr, setCronExpr] = useState<string>('15 2 * * 1-5');

  const runAction = async (method: string, params: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, params);
    if (!res.ok) {
      setStatus(`Error: ${res.error || 'Operation failed'}`);
      return;
    }
    const text =
      (typeof res.result === 'string' && res.result) ||
      (typeof res.description === 'string' && res.description) ||
      JSON.stringify(res, null, 2);
    setOutput(text);
    setStatus(label);
  };

  return (
    <ToolWorkspace
      toolId="data"
      tabs={DATA_TABS}
      activeTab={tab}
      onTabChange={setTab}
      setupExpanded={setupOpen}
      onToggleSetup={() => setSetupOpen((v) => !v)}
    >
      {tab === 'format' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          {setupOpen ? (
            <div {...stylex.props(fossStyles.rowBetween)} data-testid="data.toolbar">
              <div {...stylex.props(fossStyles.rowWrap)}>
                <select
                  value={sourceFmt}
                  aria-label="Source data format"
                  {...stylex.props(fossStyles.input)}
                  data-testid="data.source_format"
                  onChange={(e) => setSourceFmt(e.target.value)}
                >
                  <option value="json">JSON</option>
                  <option value="yaml">YAML</option>
                  <option value="toml">TOML</option>
                  <option value="csv">CSV</option>
                  <option value="xml">XML</option>
                  <option value="sql">SQL</option>
                </select>

                <select
                  value={targetFmt}
                  aria-label="Convert target format"
                  {...stylex.props(fossStyles.input)}
                  data-testid="data.target_format"
                  onChange={(e) => setTargetFmt(e.target.value)}
                >
                  <option value="yaml">To YAML</option>
                  <option value="json">To JSON</option>
                  <option value="toml">To TOML</option>
                  <option value="csv">To CSV</option>
                  <option value="xml">To XML</option>
                </select>

                <button
                  type="button"
                  {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  data-testid="data.format_btn"
                  onClick={() => void runAction('data_format_code', { content: input, language: sourceFmt, indent }, `Formatted ${sourceFmt.toUpperCase()}`)}
                >
                  Format
                </button>
                <button
                  type="button"
                  {...stylex.props(fossStyles.btn)}
                  data-testid="data.convert_btn"
                  onClick={() => void runAction('data_convert_format', { content: input, source_format: sourceFmt, target_format: targetFmt }, `Converted ${sourceFmt.toUpperCase()} -> ${targetFmt.toUpperCase()}`)}
                >
                  Convert
                </button>
                <button
                  type="button"
                  {...stylex.props(fossStyles.btn)}
                  data-testid="data.validate_btn"
                  onClick={async () => {
                    const res = await callApi('data_validate_syntax', { content: input, format: sourceFmt });
                    setStatus(res.valid ? `Valid ${sourceFmt.toUpperCase()}` : `Invalid: ${res.error}`);
                  }}
                >
                  Validate
                </button>

                <MoreOptionsMenu label="More options">
                  <button
                    type="button"
                    {...stylex.props(fossStyles.btn)}
                    data-testid="data.minify_btn"
                    onClick={() => void runAction('data_minify_code', { content: input, language: sourceFmt }, 'Minified')}
                  >
                    Minify
                  </button>
                  <button
                    type="button"
                    className="ui-pulse-confirm"
                    aria-label="Toggle JSON indentation spaces"
                    {...stylex.props(fossStyles.btn)}
                    data-testid="data.indent_toggle"
                    onClick={() => setIndent((prevIndent) => (prevIndent === 2 ? 4 : 2))}
                  >
                    Indent: {indent} spaces
                  </button>
                  <button
                    type="button"
                    {...stylex.props(fossStyles.btn)}
                    data-testid="data.inspect_tree"
                    onClick={() => void runAction('data_inspect_structure', { content: input }, 'Inspected tree')}
                  >
                    Inspect Tree
                  </button>
                  <button
                    type="button"
                    {...stylex.props(fossStyles.btn)}
                    data-testid="data.save_output"
                    onClick={() => {
                      const content = output || input;
                      downloadBytes(new TextEncoder().encode(content), `fosseverything-data.${targetFmt}`, 'text/plain;charset=utf-8');
                    }}
                  >
                    Save File
                  </button>
                </MoreOptionsMenu>
              </div>
              <span {...stylex.props(fossStyles.muted)} data-testid="data.status">{status}</span>
            </div>
          ) : null}

          <div {...stylex.props(fossStyles.twoColGrid)}>
            <div {...stylex.props(fossStyles.sectionStack)}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <strong>Input Source</strong>
                <button type="button" {...stylex.props(fossStyles.btn)} onClick={() => setInput('')} data-testid="data.clear_btn">
                  Clear
                </button>
              </div>
              <textarea
                value={input}
                aria-label="Structured data input"
                {...stylex.props(fossStyles.codeArea)}
                data-testid="data.input"
                onChange={(ev) => setInput(ev.target.value)}
              />
            </div>

            <div {...stylex.props(fossStyles.sectionStack)}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <strong>Formatted / Converted Result</strong>
                <button
                  type="button"
                  {...stylex.props(fossStyles.btn)}
                  data-testid="data.copy_btn"
                  onClick={() => {
                    void navigator.clipboard?.writeText(output).then(
                      (): void => setStatus('Copied result to clipboard'),
                      (): void => {
                        void callApi('copy_to_clipboard', { text: output });
                        setStatus('Clipboard write unavailable in headless context');
                      },
                    );
                  }}
                >
                  Copy
                </button>
              </div>
              <textarea
                readOnly
                value={output}
                placeholder="Result will appear here..."
                aria-label="Formatted or converted output"
                {...stylex.props(fossStyles.codeArea)}
                data-testid="data.output"
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'tables' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="data.csv_to_md" onClick={() => void runAction('data_csv_to_table', { content: input }, 'CSV converted to Markdown table')}>CSV to Markdown</button>
            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.md_to_csv" onClick={() => void runAction('data_table_to_csv', { content: input }, 'Markdown table converted to CSV')}>Markdown to CSV</button>
            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.transpose" onClick={() => void runAction('data_transpose_table', { content: input }, 'Transposed table')}>Transpose</button>
            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.dedup" onClick={() => void runAction('data_dedup_table', { content: input }, 'Removed duplicate rows')}>Deduplicate Rows</button>
            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.clean_tbl" onClick={() => void runAction('data_clean_table', { content: input }, 'Normalized whitespace')}>Clean Table</button>
          </div>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={input} {...stylex.props(fossStyles.codeArea)} onChange={(ev) => setInput(ev.target.value)} aria-label="Table input" data-testid="data.table_input" />
            <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Table result" data-testid="data.table_output" />
          </div>
        </div>
      ) : null}

      {tab === 'query' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" value={jsonPathExpr} onChange={(ev) => setJsonPathExpr(ev.target.value)} {...stylex.props(fossStyles.input, fossStyles.inputGrow)} data-testid="data.jsonpath_input" aria-label="JSONPath expression" />
            <button type="button" className="ui-pulse-confirm" aria-label="Execute JSONPath query" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="data.jsonpath_run" onClick={() => void runAction('data_query_jsonpath', { content: input, path: jsonPathExpr }, 'Executed JSONPath')}>Run JSONPath</button>
            <button type="button" className="ui-pulse-confirm" aria-label="Infer JSON Schema" {...stylex.props(fossStyles.btn)} data-testid="data.infer_schema_btn" onClick={() => void runAction('data_infer_schema', { content: input }, 'Inferred JSON Schema')}>Infer Schema</button>
          </div>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={input} {...stylex.props(fossStyles.codeArea)} onChange={(ev) => setInput(ev.target.value)} aria-label="JSON input" data-testid="data.query_input" />
            <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Query output" data-testid="data.query_output" />
          </div>
        </div>
      ) : null}

      {tab === 'hdf5' ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="data.hdf5_panel">
          <strong>HDF5 Scientific Array Explorer</strong>
          <p {...stylex.props(fossStyles.muted)}>
            Browse groups, slice 2D/3D numeric arrays, and export slices in the Desktop app (`h5py` native worker).
          </p>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Check HDF5 Desktop Worker"
            {...stylex.props(fossStyles.btn)}
            data-testid="data.hdf5_probe"
            onClick={() => void runAction('data_hdf5_open', { file_path: '' }, 'Checked HDF5 backend')}
          >
            Check HDF5 Worker
          </button>
        </div>
      ) : null}

      {tab === 'utils' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" value={cronExpr} onChange={(ev) => setCronExpr(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Cron 5-field expression" data-testid="data.cron_input" />
            <button type="button" className="ui-pulse-confirm" aria-label="Describe cron schedule" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="data.cron_btn" onClick={() => void runAction('data_cron_describe', { expression: cronExpr }, 'Described cron schedule')}>Describe Cron</button>
            <button type="button" className="ui-pulse-confirm" aria-label="Generate sample ICS calendar" {...stylex.props(fossStyles.btn)} data-testid="data.ics_btn" onClick={() => void runAction('data_ics_generate', { summary: 'Review', start: '20260601T090000Z', end: '20260601T100000Z' }, 'Generated ICS')}>Sample ICS</button>
          </div>
          <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Utility output" data-testid="data.utils_output" />
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
