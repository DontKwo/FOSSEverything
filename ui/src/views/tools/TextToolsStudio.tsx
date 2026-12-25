import React, { useEffect, useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { computeLineDiff } from '../../lib/browser/textEncodingUnits';
import { callApi } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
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
    <ToolWorkspace toolId="text_tools" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowWrap)} data-testid="text_tools.stats_row">
        <span {...stylex.props(fossStyles.badge)}>Words: {String(stats.words ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Chars: {String(stats.characters ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Lines: {String(stats.lines ?? 0)}</span>
        <span {...stylex.props(fossStyles.badge)}>Reading: {String(stats.reading_minutes ?? 0)} min</span>
        <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Flesch Grade: {String(stats.flesch_kincaid_grade ?? 0)}</span>
      </div>

      {tab === 'transform' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            {['upper', 'lower', 'title', 'sentence', 'snake', 'kebab', 'camel', 'pascal', 'invert'].map((mode) => (
              <button key={mode} type="button" {...stylex.props(fossStyles.btn)} data-testid={`text_tools.case.${mode}`} onClick={() => void runCase(mode)}>
                {mode}
              </button>
            ))}
            {['sort', 'reverse', 'dedupe', 'trim_empty', 'number', 'strip_ws'].map((op) => (
              <button key={op} type="button" data-testid={`text_tools.op.${op}`} {...stylex.props(fossStyles.btn)} onClick={() => void runLineOp(op)}>
                {op}
              </button>
            ))}
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="text_tools.regex_pat" value={regexPat} onChange={(e) => setRegexPat(e.target.value)} placeholder="Regex pattern" aria-label="Regex pattern" {...stylex.props(fossStyles.input)} />
            <input type="text" data-testid="text_tools.regex_rep" value={regexRep} onChange={(e) => setRegexRep(e.target.value)} placeholder="Replacement" aria-label="Regex replacement" {...stylex.props(fossStyles.input)} />
            <button type="button" data-testid="text_tools.regex_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void runRegex()}>Regex Replace</button>
          </div>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Source text" data-testid="text_tools.input" />
            <textarea readOnly value={result} {...stylex.props(fossStyles.codeArea)} aria-label="Transformed text" data-testid="text_tools.output" />
          </div>
        </div>
      ) : null}

      {tab === 'diff' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <label><input type="checkbox" data-testid="text_tools.diff_ignore_case" checked={ignoreCaseDiff} onChange={(e) => setIgnoreCaseDiff(e.target.checked)} /> Ignore Case</label>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea data-testid="text_tools.diff_orig" value={text} onChange={(e) => setText(e.target.value)} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Original text" />
            <textarea data-testid="text_tools.diff_mod" value={secondText} onChange={(e) => setSecondText(e.target.value)} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Modified text" />
          </div>
          <div {...stylex.props(fossStyles.surfaceCard, fossStyles.mono)}>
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
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Citation Formatter (APA / IEEE / BibTeX)</strong>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="text_tools.cite_author" value={citeAuthor} onChange={(e) => setCiteAuthor(e.target.value)} placeholder="Author" aria-label="Citation Author" {...stylex.props(fossStyles.input)} />
            <input type="text" data-testid="text_tools.cite_title" value={citeTitle} onChange={(e) => setCiteTitle(e.target.value)} placeholder="Title" aria-label="Citation Title" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <input type="text" data-testid="text_tools.cite_year" value={citeYear} onChange={(e) => setCiteYear(e.target.value)} placeholder="Year" aria-label="Citation Year" {...stylex.props(fossStyles.input)} />
          </div>
          <textarea
            readOnly
            data-testid="text_tools.cite_output"
            value={`APA:\n${citeAuthor} (${citeYear}). ${citeTitle}.\n\nIEEE:\n${citeAuthor}, "${citeTitle}," ${citeYear}.\n\nBibTeX:\n@misc{ref_${citeYear},\n  author = {${citeAuthor}},\n  title = {${citeTitle}},\n  year = {${citeYear}}\n}`}
            {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)}
            aria-label="Formatted citations"
          />
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
