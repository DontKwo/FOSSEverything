import React, { useMemo, useState } from 'react';
import { MoreOptionsMenu } from '@dontkwo/astryx-ui';
import { FossIcon } from '../../components/FossIcon';
import { SplitEditorTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { parseCsvRows } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { callApi, downloadText, isTauriDesktop } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'format', label: 'Format & Convert' },
  { id: 'hdf5', label: 'HDF5' },
  { id: 'tables', label: 'Tables' },
  { id: 'query', label: 'JSONPath & Schema' },
  { id: 'utils', label: 'Utilities' },
];

export default function DataStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('format');
  const [setupOpen, setSetupOpen] = useState<boolean>(true);
  const [sourceFmt, setSourceFmt] = useState<string>('json');
  const [targetFmt, setTargetFmt] = useState<string>('yaml');
  const [indent, setIndent] = useState<number>(2);
  const [input, setInput] = useState<string>('{\n  "name": "FOSSEverything",\n  "tools": ["pdf", "image", "data"],\n  "active": true\n}');
  const [output, setOutput] = useState<string>('');
  const [csvText, setCsvText] = useState<string>('tool,category,offline\npdf,Documents,true\nimages,Visuals,true\ndata_brokers,Security,true');
  const [tableFilter, setTableFilter] = useState<string>('');
  const [jsonPathExpr, setJsonPathExpr] = useState<string>('$.tools[0]');
  const [cronExpr, setCronExpr] = useState<string>('15 2 * * 1-5');
  const [status, setStatus] = useState<string>('Ready');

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

  const tableData = useMemo(() => {
    const rows = parseCsvRows(csvText, ',');
    const headers = rows[0] || [];
    const q = tableFilter.trim().toLowerCase();
    const body = rows.slice(1).filter((r) => !q || r.some((c) => c.toLowerCase().includes(q)));
    return { headers, body };
  }, [csvText, tableFilter]);

  return (
    <ToolPageTemplate toolId="data" tabs={TABS} activeTab={tab} onTabChange={setTab} setupExpanded={setupOpen} onToggleSetup={() => setSetupOpen((v) => !v)}>
      {tab === 'format' ? (
        <div className="workbench-body">
          {setupOpen ? (
            <div className="editor-pane-header toolbar-bar" data-testid="data.toolbar">
              <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
                <select value={sourceFmt} aria-label="Source format" className="select select-sm" data-testid="data.source_format" onChange={(e) => setSourceFmt(e.target.value)}>
                  <option value="json">JSON</option>
                  <option value="yaml">YAML</option>
                  <option value="toml">TOML</option>
                  <option value="csv">CSV</option>
                  <option value="xml">XML</option>
                </select>
                <button type="button" className="btn btn-sm" data-testid="data.indent_btn" onClick={() => setIndent((n) => (n === 2 ? 4 : 2))}>
                  {indent} Spaces
                </button>
                <button type="button" className="btn btn-primary btn-sm" data-testid="data.format_btn" onClick={() => void runAction('data_format_code', { content: input, language: sourceFmt, indent }, `Formatted ${sourceFmt.toUpperCase()}`)}>
                  Format
                </button>
                <button type="button" className="btn btn-sm" data-testid="data.minify_btn" onClick={() => void runAction('data_minify_code', { content: input, language: sourceFmt }, 'Minified')}>
                  Minify
                </button>
                <button type="button" className="btn btn-sm" data-testid="data.validate_btn" onClick={async () => {
                  const res = await callApi('data_validate_syntax', { content: input, format: sourceFmt });
                  setStatus(res.valid ? `Valid ${sourceFmt.toUpperCase()}` : `Invalid: ${res.error}`);
                }}>
                  Validate
                </button>
                <select value={targetFmt} aria-label="Target format" className="select select-sm" data-testid="data.target_format" onChange={(e) => setTargetFmt(e.target.value)}>
                  <option value="yaml">Convert to YAML</option>
                  <option value="json">Convert to JSON</option>
                  <option value="toml">Convert to TOML</option>
                  <option value="csv">Convert to CSV</option>
                  <option value="xml">Convert to XML</option>
                </select>
                <button type="button" className="btn btn-sm" data-testid="data.convert_btn" onClick={() => void runAction('data_convert_format', { content: input, source_format: sourceFmt, target_format: targetFmt, indent }, `Converted to ${targetFmt.toUpperCase()}`)}>
                  Convert
                </button>
                <button type="button" className="btn btn-primary btn-sm" data-testid="data.download_btn" onClick={() => downloadText(output || input, `data.${targetFmt}`)}>
                  <FossIcon name="save" size={13} />
                  <span>Save File</span>
                </button>
                <button type="button" className="btn btn-sm" data-testid="data.copy_output_btn" onClick={() => void callApi('copy_to_clipboard', { text: output || input })}>
                  <FossIcon name="copy" size={13} />
                  <span>Copy Output</span>
                </button>
                <MoreOptionsMenu label="More options">
                  <span className="tile-desc" data-testid="data.status">{status}</span>
                </MoreOptionsMenu>
              </div>
              <span className="tile-desc">{status}</span>
            </div>
          ) : null}

          <SplitEditorTemplate
            leftLabel="Input Source Code"
            rightLabel="Formatted / Converted Result"
            onCopyLeft={() => void callApi('copy_to_clipboard', { text: input })}
            onClearLeft={() => setInput('')}
            onCopyRight={() => void callApi('copy_to_clipboard', { text: output })}
            onClearRight={() => setOutput('')}
            leftTestIdPrefix="data.src"
            rightTestIdPrefix="data.out"
            leftContent={
              <textarea value={input} onChange={(e) => setInput(e.target.value)} className="foss-textarea" style={{ minHeight: '26rem' }} aria-label="Structured input" data-testid="data.input" />
            }
            rightContent={
              <textarea readOnly value={output} placeholder="Result will appear here..." className="foss-textarea" style={{ minHeight: '26rem' }} aria-label="Structured output" data-testid="data.output" />
            }
          />
        </div>
      ) : null}

      {tab === 'tables' ? (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <input type="text" data-testid="data.filter_input" value={tableFilter} onChange={(e) => setTableFilter(e.target.value)} placeholder="Filter rows..." aria-label="Filter CSV rows" className="input input-sm" style={{ flex: 1 }} />
            <button type="button" data-testid="data.dedup_btn" className="btn btn-sm" onClick={() => void callApi('data_dedup_table', { content: csvText }).then((r) => { if (r.ok && r.result) setCsvText(String(r.result)); })}>Deduplicate</button>
            <button type="button" data-testid="data.transpose_btn" className="btn btn-sm" onClick={() => void callApi('data_transpose_table', { content: csvText }).then((r) => { if (r.ok && r.result) setCsvText(String(r.result)); })}>Transpose</button>
          </div>
          <textarea data-testid="data.csv_input" value={csvText} onChange={(e) => setCsvText(e.target.value)} className="foss-textarea" style={{ minHeight: '7rem' }} aria-label="CSV table source" />
          {tableData.headers.length > 0 ? (
            <div className="editor-pane table-scroll-wrap ui-rubber-scroll">
              <table className="table-full-width">
                <thead>
                  <tr>{tableData.headers.map((h, i) => <th key={`${h}-${i}`} className="data-table-cell-hdr">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {tableData.body.slice(0, 50).map((row, rIdx) => (
                    <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx} className="data-table-cell-body">{cell}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'query' ? (
        <div className="editor-pane">
          <div className="topbar-left" style={{ width: '100%' }}>
            <input type="text" data-testid="data.jsonpath_input" value={jsonPathExpr} onChange={(e) => setJsonPathExpr(e.target.value)} aria-label="JSONPath expression" className="input input-sm" style={{ flex: 1 }} />
            <button type="button" data-testid="data.jsonpath_btn" className="btn btn-primary btn-sm" onClick={() => void runAction('data_query_jsonpath', { content: input, expression: jsonPathExpr }, 'Evaluated JSONPath')}>
              Evaluate JSONPath
            </button>
          </div>
          <textarea readOnly data-testid="data.jsonpath_output" value={output} className="foss-textarea" aria-label="JSONPath result" />
        </div>
      ) : null}

      {tab === 'hdf5' ? (
        <div className="editor-pane">
          <span className="tile-desc">
            {isTauriDesktop() ? 'Desktop HDF5 engine ready for .h5 / .hdf5 dataset inspection and slicing.' : 'Scientific binary HDF5 arrays run in the native Desktop build; JSON/YAML/TOML/CSV/XML & tables run directly here in browser.'}
          </span>
        </div>
      ) : null}

      {tab === 'utils' ? (
        <div className="editor-pane">
          <div className="topbar-left" style={{ width: '100%' }}>
            <input type="text" data-testid="data.cron_input" value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} aria-label="Cron expression" className="input input-sm" style={{ flex: 1 }} />
            <button type="button" data-testid="data.cron_btn" className="btn btn-primary btn-sm" onClick={() => void runAction('data_cron_describe', { expression: cronExpr }, 'Described Cron')}>
              Explain Cron
            </button>
          </div>
          {output ? <textarea readOnly data-testid="data.cron_output" value={output} className="foss-textarea" style={{ minHeight: '8rem' }} aria-label="Cron description" /> : null}
        </div>
      ) : null}
    </ToolPageTemplate>
  );
}
