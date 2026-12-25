import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { callApi, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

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

  return (
    <ToolWorkspace toolId="markdown">
      <div {...stylex.props(fossStyles.rowBetween)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <select value={flavor} onChange={(e) => setFlavor(e.target.value)} aria-label="Markdown flavor" {...stylex.props(fossStyles.input)} data-testid="markdown.flavor">
            <option value="gfm">GitHub GFM</option>
            <option value="commonmark">CommonMark</option>
          </select>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="markdown.snip_heading" onClick={() => insertSnippet('## Section Heading')}>+ Heading</button>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="markdown.snip_table" onClick={() => insertSnippet('\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |')}>+ Table</button>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="markdown.snip_code" onClick={() => insertSnippet('```ts\nconsole.log("hello");\n```')}>+ Code</button>
        </div>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="markdown.copy_html" onClick={() => void callApi('copy_to_clipboard', { text: html })}>Copy HTML</button>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="markdown.dl_md" onClick={() => downloadText(md, 'document.md', 'text/markdown;charset=utf-8')}>Download .md</button>
          <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="markdown.export_html" onClick={() => downloadText(`<!DOCTYPE html><html><body>${html}</body></html>`, 'document.html', 'text/html;charset=utf-8')}>
            Export .html
          </button>
        </div>
      </div>

      {toc.length > 0 ? (
        <div {...stylex.props(fossStyles.rowWrap)}>
          <span {...stylex.props(fossStyles.muted)}>Outline:</span>
          {toc.map((h, i) => (
            <span key={`${h.text}-${i}`} {...stylex.props(fossStyles.badge)}>H{h.level}: {h.text}</span>
          ))}
        </div>
      ) : null}

      <div {...stylex.props(fossStyles.twoColGrid)}>
        <textarea value={md} onChange={(e) => setMd(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Markdown source" data-testid="markdown.input" />
        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.previewPanel)} data-testid="markdown.preview">
          {renderSafeMarkdownNodes(md)}
        </div>
      </div>
    </ToolWorkspace>
  );
}
