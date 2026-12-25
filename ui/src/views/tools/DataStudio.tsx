import React, { useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { MoreOptionsMenu } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { parseCsvRows } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { callApi, downloadText, isTauriDesktop } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'format', label: 'Format & Convert' },
  { id: 'tables', label: 'CSV / Tables' },
  { id: 'query', label: 'JSONPath & Schema' },
  { id: 'hdf5', label: 'HDF5 (Desktop)' },
  { id: 'utils', label: 'Cron & ICS' },
];

export default function DataStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('format');
  const [setupOpen, setSetupOpen] = useState<boolean>(true);
  const [sourceFmt, setSourceFmt] = useState<string>('json');
  const [targetFmt, setTargetFmt] = useState<string>('yaml');
  const [indent, setIndent] = useState<number>(2);
  const [input, setInput] = useState<string>('{\n  "name": "FOSSEverything",\n  "tools": ["pdf", "images", "data"],\n  "active": true\n}');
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
    <ToolWorkspace toolId="data" tabs={TABS} activeTab={tab} onTabChange={setTab} setupExpanded={setupOpen} onToggleSetup={() => setSetupOpen((v) => !v)}>
      {tab === 'format' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          {setupOpen ? (
            <div {...stylex.props(fossStyles.rowBetween)} data-testid="data.toolbar">
              <div {...stylex.props(fossStyles.rowWrap)}>
                <select value={sourceFmt} aria-label="Source format" {...stylex.props(fossStyles.input)} data-testid="data.source_format" onChange={(e) => setSourceFmt(e.target.value)}>
                  <option value="json">JSON</option>
                  <option value="yaml">YAML</option>
                  <option value="toml">TOML</option>
                  <option value="csv">CSV</option>
                  <option value="xml">XML</option>
                </select>
                <select value={targetFmt} aria-label="Target format" {...stylex.props(fossStyles.input)} data-testid="data.target_format" onChange={(e) => setTargetFmt(e.target.value)}>
                  <option value="yaml">To YAML</option>
                  <option value="json">To JSON</option>
                  <option value="toml">To TOML</option>
                  <option value="csv">To CSV</option>
                  <option value="xml">To XML</option>
                </select>
                <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="data.format_btn" onClick={() => void runAction('data_format_code', { content: input, language: sourceFmt, indent }, `Formatted ${sourceFmt.toUpperCase()}`)}>
                  Format
                </button>
                <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.convert_btn" onClick={() => void runAction('data_convert_format', { content: input, source_format: sourceFmt, target_format: targetFmt, indent }, `Converted to ${targetFmt.toUpperCase()}`)}>
                  Convert
                </button>
                <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.validate_btn" onClick={async () => {
                  const res = await callApi('data_validate_syntax', { content: input, format: sourceFmt });
                  setStatus(res.valid ? `Valid ${sourceFmt.toUpperCase()}` : `Invalid: ${res.error}`);
                }}>
                  Validate
                </button>
                <MoreOptionsMenu label="More options">
                  <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.minify_btn" onClick={() => void runAction('data_minify_code', { content: input, language: sourceFmt }, 'Minified')}>Minify</button>
                  <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.indent_btn" onClick={() => setIndent((n) => (n === 2 ? 4 : 2))}>Indent: {indent} spaces</button>
                  <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data.download_btn" onClick={() => downloadText(output || input, `data.${targetFmt}`)}>Download Result</button>
                </MoreOptionsMenu>
              </div>
              <span {...stylex.props(fossStyles.muted)} data-testid="data.status">{status}</span>
            </div>
          ) : null}
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Structured input" data-testid="data.input" />
            <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Structured output" data-testid="data.output" />
          </div>
        </div>
      ) : null}

      {tab === 'tables' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="data.filter_input" value={tableFilter} onChange={(e) => setTableFilter(e.target.value)} placeholder="Filter rows..." aria-label="Filter CSV rows" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <button type="button" data-testid="data.dedup_btn" {...stylex.props(fossStyles.btn)} onClick={() => void callApi('data_dedup_table', { content: csvText }).then((r) => { if (r.ok && r.result) setCsvText(String(r.result)); })}>Deduplicate</button>
            <button type="button" data-testid="data.transpose_btn" {...stylex.props(fossStyles.btn)} onClick={() => void callApi('data_transpose_table', { content: csvText }).then((r) => { if (r.ok && r.result) setCsvText(String(r.result)); })}>Transpose</button>
          </div>
          <textarea data-testid="data.csv_input" value={csvText} onChange={(e) => setCsvText(e.target.value)} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="CSV table source" />
          {tableData.headers.length > 0 ? (
            <div {...stylex.props(fossStyles.surfaceCard)} className="table-scroll-wrap ui-rubber-scroll">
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
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="data.jsonpath_input" value={jsonPathExpr} onChange={(e) => setJsonPathExpr(e.target.value)} aria-label="JSONPath expression" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <button type="button" data-testid="data.jsonpath_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void runAction('data_query_jsonpath', { content: input, expression: jsonPathExpr }, 'Evaluated JSONPath')}>
              Evaluate JSONPath
            </button>
          </div>
          <textarea readOnly data-testid="data.jsonpath_output" value={output} {...stylex.props(fossStyles.codeArea)} aria-label="JSONPath result" />
        </div>
      ) : null}

      {tab === 'hdf5' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <span {...stylex.props(fossStyles.muted)}>
            {isTauriDesktop() ? 'Desktop HDF5 engine ready for .h5 / .hdf5 dataset inspection.' : 'Scientific binary HDF5 arrays run in the native Desktop build; JSON/YAML/TOML/CSV/XML & SQL tables run directly here in browser.'}
          </span>
        </div>
      ) : null}

      {tab === 'utils' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="data.cron_input" value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} aria-label="Cron expression" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <button type="button" data-testid="data.cron_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void runAction('data_cron_describe', { expression: cronExpr }, 'Described Cron')}>
              Explain Cron
            </button>
          </div>
          {output ? <textarea readOnly data-testid="data.cron_output" value={output} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Cron description" /> : null}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
