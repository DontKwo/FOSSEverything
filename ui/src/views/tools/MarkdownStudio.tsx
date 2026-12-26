import React, { useEffect, useState } from 'react';
import { FossIcon } from '../../components/FossIcon';
import { SplitEditorTemplate, ToolPageTemplate } from '../../templates';
import { callApi, downloadText } from '../../lib/fossBridge';

function renderSafeMarkdownNodes(markdown: string): React.ReactNode[] {
  const lines = markdown.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let inCode = false;
  let codeBuf: string[] = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        nodes.push(<pre key={`code-${idx}`}><code>{codeBuf.join('\n')}</code></pre>);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) continue;
    const hMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      if (level === 1) nodes.push(<h1 key={`h-${idx}`}>{hMatch[2]}</h1>);
      else if (level === 2) nodes.push(<h2 key={`h-${idx}`}>{hMatch[2]}</h2>);
      else if (level === 3) nodes.push(<h3 key={`h-${idx}`}>{hMatch[2]}</h3>);
      else nodes.push(<h4 key={`h-${idx}`}>{hMatch[2]}</h4>);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      nodes.push(<blockquote key={`q-${idx}`}>{trimmed.slice(2)}</blockquote>);
      continue;
    }
    const taskMatch = /^[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      nodes.push(
        <div key={`task-${idx}`} className="topbar-left">
          <span className={`badge${checked ? ' badge-ok' : ''}`} aria-label={taskMatch[2]}>{checked ? '[x]' : '[ ]'}</span>
          <span>{taskMatch[2]}</span>
        </div>,
      );
      continue;
    }
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tableRows: string[][] = [];
      let cursor = idx;
      while (cursor < lines.length && lines[cursor].trim().startsWith('|') && lines[cursor].trim().endsWith('|')) {
        const rawRow = lines[cursor].trim();
        const isSep = /^\|[\s:|-]+\|$/.test(rawRow);
        if (!isSep) {
          tableRows.push(rawRow.slice(1, -1).split('|').map((c) => c.trim()));
        }
        cursor += 1;
      }
      idx = cursor - 1;
      if (tableRows.length > 0) {
        nodes.push(
          <table key={`tbl-${idx}`} className="table-full-width">
            <thead>
              <tr>
                {tableRows[0].map((cell, ci) => <th key={ci} className="data-table-cell-hdr">{cell}</th>)}
              </tr>
            </thead>
            <tbody>
              {tableRows.slice(1).map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => <td key={ci} className="data-table-cell-body">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>,
        );
      }
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      nodes.push(<div key={`li-${idx}`}>- {trimmed.replace(/^[-*+]\s+/, '')}</div>);
      continue;
    }
    nodes.push(<p key={`p-${idx}`}>{trimmed}</p>);
  }
  return nodes;
}

export default function MarkdownStudio(): React.ReactElement {
  const [flavor, setFlavor] = useState<string>('gfm');
  const [md, setMd] = useState<string>(
    '# Project Specification\n\n- [x] Instant browser preview\n- [ ] Export clean HTML or Print PDF\n\n| Module | Runtime | Status |\n| --- | --- | --- |\n| Markdown | Browser | Ready |\n| PDF | Browser | Ready |\n\n> Edit on the left to update formatted HTML live.',
  );
  const [html, setHtml] = useState<string>('');
  const [toc, setToc] = useState<{ level: number; text: string }[]>([]);

  useEffect(() => {
    void callApi('markdown_to_html', { markdown: md, flavor }).then((res) => {
      if (res.ok) {
        setHtml(String(res.html || ''));
        setToc(Array.isArray(res.toc) ? (res.toc as { level: number; text: string }[]) : []);
      }
    });
  }, [md, flavor]);

  const insertSnippet = (snippet: string): void => setMd((prev) => `${prev}\n${snippet}`);
  const wordCount = md.trim() ? md.trim().split(/\s+/).length : 0;
  const lineCount = md ? md.split(/\r?\n/).length : 0;

  return (
    <ToolPageTemplate toolId="markdown">
      <div className="editor-pane-header toolbar-bar">
        <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
          <select value={flavor} onChange={(e) => setFlavor(e.target.value)} aria-label="Markdown flavor" className="select select-sm" data-testid="markdown.flavor">
            <option value="gfm">GitHub GFM</option>
            <option value="commonmark">CommonMark</option>
          </select>
          <button type="button" className="btn btn-sm" data-testid="markdown.snip_heading" onClick={() => insertSnippet('## Section Heading')}>+ Heading</button>
          <button type="button" className="btn btn-sm" data-testid="markdown.snip_table" onClick={() => insertSnippet('\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |')}>+ Table</button>
          <button type="button" className="btn btn-sm" data-testid="markdown.snip_code" onClick={() => insertSnippet('```ts\nconsole.log("hello");\n```')}>+ Code</button>
          <span className="badge">{wordCount} words / {lineCount} lines</span>
        </div>

        <div className="topbar-right">
          <button type="button" className="btn btn-sm" data-testid="markdown.copy_html" onClick={() => void callApi('copy_to_clipboard', { text: html })}>
            <FossIcon name="copy" size={13} />
            <span>Copy HTML</span>
          </button>
          <button type="button" className="btn btn-sm" data-testid="markdown.dl_md" onClick={() => downloadText(md, 'document.md', 'text/markdown;charset=utf-8')}>
            Download .md
          </button>
          <button type="button" className="btn btn-primary btn-sm" data-testid="markdown.export_html" onClick={() => downloadText(`<!DOCTYPE html><html><body>${html}</body></html>`, 'document.html', 'text/html;charset=utf-8')}>
            Export .html
          </button>
        </div>
      </div>

      {toc.length > 0 ? (
        <div className="home-filters-row">
          <span className="tile-desc">Outline:</span>
          {toc.map((h, i) => (
            <span key={`${h.text}-${i}`} className="badge">H{h.level}: {h.text}</span>
          ))}
        </div>
      ) : null}

      <SplitEditorTemplate
        leftLabel="Markdown Source"
        rightLabel="Live Rendered Preview"
        onCopyLeft={() => void callApi('copy_to_clipboard', { text: md })}
        onClearLeft={() => setMd('')}
        onCopyRight={() => void callApi('copy_to_clipboard', { text: html })}
        leftTestIdPrefix="markdown.src"
        rightTestIdPrefix="markdown.out"
        leftContent={
          <textarea value={md} onChange={(e) => setMd(e.target.value)} className="foss-textarea" aria-label="Markdown source" data-testid="markdown.input" />
        }
        rightContent={
          <div className="card" style={{ minHeight: '18rem' }} data-testid="markdown.preview">
            {renderSafeMarkdownNodes(md)}
          </div>
        }
      />
    </ToolPageTemplate>
  );
}
