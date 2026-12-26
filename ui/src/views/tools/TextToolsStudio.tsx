import React, { useEffect, useMemo, useState } from 'react';
import { SplitEditorTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { computeLineDiff } from '../../lib/browser/textEncodingUnits';
import { callApi } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'transform', label: 'Transforms & Regex' },
  { id: 'diff', label: 'Side-by-Side Diff' },
  { id: 'writing', label: 'Readability & Citations' },
];

export default function TextToolsStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('transform');
  const [text, setText] = useState<string>('Fast local browser processing with deterministic output.\nLine cleanup and readability analytics run offline.');
  const [secondText, setSecondText] = useState<string>('Fast local browser processing.\nLine cleanup and readability analytics run offline.');
  const [ignoreCaseDiff, setIgnoreCaseDiff] = useState<boolean>(false);
  const [regexPat, setRegexPat] = useState<string>('\\b\\w+\\b');
  const [regexRep, setRegexRep] = useState<string>('');
  const [result, setResult] = useState<string>('');
  const [stats, setStats] = useState<Record<string, unknown>>({});
  const [citeAuthor, setCiteAuthor] = useState<string>('Doe, Jane');
  const [citeTitle, setCiteTitle] = useState<string>('Local-First Engineering Tools');
  const [citeYear, setCiteYear] = useState<string>('2026');

  useEffect(() => {
    void callApi('word_counter_analyze', { text }).then((r) => {
      if (r.ok) setStats(r);
    });
  }, [text]);

  const diffRows = useMemo(() => computeLineDiff(text, secondText, ignoreCaseDiff), [text, secondText, ignoreCaseDiff]);

  const runCase = async (mode: string): Promise<void> => {
    const r = await callApi('text_tools_case', { text, mode });
    if (r.ok) setResult(String(r.result ?? ''));
  };

  const runLineOp = async (operation: string): Promise<void> => {
    const r = await callApi('text_tools_lines', { text, operation });
    if (r.ok) setResult(String(r.result ?? ''));
  };

  const runRegex = async (): Promise<void> => {
    const r = await callApi('text_tools_regex_replace', { text, pattern: regexPat, replacement: regexRep });
    setResult(r.ok ? String(r.result ?? '') : `Regex Error: ${r.error}`);
  };

  return (
    <ToolPageTemplate toolId="text_tools" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="home-filters-row" data-testid="text_tools.stats_row">
        <span className="badge">Words: {String(stats.words ?? 0)}</span>
        <span className="badge">Chars: {String(stats.characters ?? 0)}</span>
        <span className="badge">Lines: {String(stats.lines ?? 0)}</span>
        <span className="badge">Reading: {String(stats.reading_minutes ?? 0)} min</span>
        <span className="badge">Flesch Grade: {String(stats.flesch_kincaid_grade ?? 0)}</span>
      </div>

      {tab === 'transform' ? (
        <div className="workbench-body">
          <div className="toolbar-bar">
            {['upper', 'lower', 'title', 'sentence', 'snake', 'kebab', 'camel', 'pascal', 'invert'].map((mode) => (
              <button key={mode} type="button" className="btn btn-sm" data-testid={`text_tools.case.${mode}`} onClick={() => void runCase(mode)}>
                {mode}
              </button>
            ))}
            {['sort', 'reverse', 'dedupe', 'trim_empty', 'number', 'strip_ws'].map((op) => (
              <button key={op} type="button" data-testid={`text_tools.op.${op}`} className="btn btn-sm" onClick={() => void runLineOp(op)}>
                {op}
              </button>
            ))}
          </div>

          <div className="editor-pane-header toolbar-bar">
            <div className="topbar-left" style={{ flex: 1 }}>
              <input type="text" data-testid="text_tools.regex_pat" value={regexPat} onChange={(e) => setRegexPat(e.target.value)} placeholder="Regex pattern" aria-label="Regex pattern" className="input input-sm" />
              <input type="text" data-testid="text_tools.regex_rep" value={regexRep} onChange={(e) => setRegexRep(e.target.value)} placeholder="Replacement" aria-label="Regex replacement" className="input input-sm" />
              <button type="button" data-testid="text_tools.regex_btn" className="btn btn-primary btn-sm" onClick={() => void runRegex()}>Regex Replace</button>
            </div>
          </div>

          <SplitEditorTemplate
            leftLabel="Source Text"
            rightLabel="Transformed Result"
            onCopyLeft={() => void callApi('copy_to_clipboard', { text })}
            onClearLeft={() => setText('')}
            onCopyRight={() => void callApi('copy_to_clipboard', { text: result })}
            onClearRight={() => setResult('')}
            leftTestIdPrefix="text_tools.src"
            rightTestIdPrefix="text_tools.out"
            leftContent={<textarea value={text} onChange={(e) => setText(e.target.value)} className="foss-textarea" aria-label="Source text" data-testid="text_tools.input" />}
            rightContent={<textarea readOnly value={result} className="foss-textarea" aria-label="Transformed text" data-testid="text_tools.output" />}
          />
        </div>
      ) : null}

      {tab === 'diff' ? (
        <div className="workbench-body">
          <label className="topbar-left" style={{ fontSize: '0.82rem' }}>
            <input type="checkbox" data-testid="text_tools.diff_ignore_case" checked={ignoreCaseDiff} onChange={(e) => setIgnoreCaseDiff(e.target.checked)} /> Ignore Case
          </label>
          <div className="split-even">
            <textarea data-testid="text_tools.diff_orig" value={text} onChange={(e) => setText(e.target.value)} className="foss-textarea" style={{ minHeight: '10rem' }} aria-label="Original text" />
            <textarea data-testid="text_tools.diff_mod" value={secondText} onChange={(e) => setSecondText(e.target.value)} className="foss-textarea" style={{ minHeight: '10rem' }} aria-label="Modified text" />
          </div>
          <div className="card font-mono">
            {diffRows.map((row, idx) => (
              <div
                key={idx}
                className={row.type === 'added' ? 'diff-row-added' : row.type === 'removed' ? 'diff-row-removed' : 'diff-row-same'}
              >
                {row.type === 'added' ? '+ ' : row.type === 'removed' ? '- ' : '  '}{row.text}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'writing' ? (
        <div className="card">
          <strong>Citation Formatter (APA / IEEE / BibTeX)</strong>
          <div className="home-filters-row">
            <input type="text" data-testid="text_tools.cite_author" value={citeAuthor} onChange={(e) => setCiteAuthor(e.target.value)} placeholder="Author" aria-label="Citation Author" className="input input-sm" />
            <input type="text" data-testid="text_tools.cite_title" value={citeTitle} onChange={(e) => setCiteTitle(e.target.value)} placeholder="Title" aria-label="Citation Title" className="input input-sm" style={{ flex: 1 }} />
            <input type="text" data-testid="text_tools.cite_year" value={citeYear} onChange={(e) => setCiteYear(e.target.value)} placeholder="Year" aria-label="Citation Year" className="input input-sm" />
          </div>
          <textarea
            readOnly
            data-testid="text_tools.cite_output"
            value={`APA:\n${citeAuthor} (${citeYear}). ${citeTitle}.\n\nIEEE:\n${citeAuthor}, "${citeTitle}," ${citeYear}.\n\nBibTeX:\n@misc{ref_${citeYear},\n  author = {${citeAuthor}},\n  title = {${citeTitle}},\n  year = {${citeYear}}\n}`}
            className="foss-textarea"
            aria-label="Formatted citations"
          />
        </div>
      ) : null}
    </ToolPageTemplate>
  );
}
