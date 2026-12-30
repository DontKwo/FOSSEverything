import React, { useEffect, useState } from 'react';
import { ConfirmDialog, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { callApi, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';

export function PdfStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [pdfs, setPdfs] = useState<Array<{ name: string; b64: string; pages: number }>>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [pageNum, setPageNum] = useState<number>(1);
  const [extractedText, setExtractedText] = useState<string>('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);

  const addFiles = async (files: File[]): Promise<void> => {
    const loaded: Array<{ name: string; b64: string; pages: number }> = [];
    for (const file of files) {
      const b64 = await fileToBase64(file);
      const info = await callApi('pdf_open_doc', { bytes_b64: b64 });
      loaded.push({ name: file.name, b64, pages: Number(info.pages ?? 1) });
    }
    setPdfs((prev) => [...prev, ...loaded]);
    onStatus(`Loaded ${loaded.length} PDF file(s)`);
  };

  const active = pdfs[selectedIdx];

  const runSingle = async (method: string, extra: Record<string, unknown>, suffix: string): Promise<void> => {
    if (!active) {
      onStatus('Load a PDF file first.', true);
      return;
    }
    const res = await callApi(method, { bytes_b64: active.b64, ...extra });
    if (!res.ok) {
      onStatus(String(res.error || 'PDF operation failed'), true);
      return;
    }
    if (typeof res.text === 'string') {
      setExtractedText(res.text);
      onStatus(`Extracted text from ${active.name}`);
      return;
    }
    if (typeof res.bytes_b64 === 'string') {
      downloadBase64File(deriveOutputName(active.name, suffix, 'pdf'), res.bytes_b64, 'application/pdf');
      onStatus(`Saved ${deriveOutputName(active.name, suffix, 'pdf')}`);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept=".pdf" multiple label="Drop one or more PDF files to inspect, merge, split, rotate, compress, or extract text" onSelectFiles={(files) => void addFiles(files)} />

      {pdfs.length > 0 ? (
        <div className="foss-row-wrap">
          {pdfs.map((doc, idx) => (
            <button
              key={`${doc.name}-${idx}`}
              type="button"
              data-testid={`pdf.doc.${idx}`}
              className={idx === selectedIdx ? 'ui-btn-primary' : ''}
              onClick={() => setSelectedIdx(idx)}
            >
              {doc.name} ({doc.pages}p)
            </button>
          ))}
        </div>
      ) : null}

      <div className="foss-row-wrap">
        <WheelSafeNumberInput ariaLabel="Target page" value={pageNum} min={1} max={9999} step={1} onChange={setPageNum} />
        <button type="button" data-testid="pdf.extract_text_btn" className="ui-btn-primary" onClick={() => void runSingle('pdf_extract_text', {}, 'text')}>Extract Text</button>
        <button type="button" data-testid="pdf.rotate_btn" onClick={() => void runSingle('pdf_rotate_page', { page: pageNum, degrees: 90 }, 'rotated')}>Rotate 90</button>
        <button type="button" data-testid="pdf.extract_page_btn" onClick={() => void runSingle('pdf_extract_single_page', { page: pageNum }, `p${pageNum}`)}>Extract Page</button>
        <button type="button" data-testid="pdf.remove_page_btn" className="ui-btn-danger" onClick={(): void => setConfirmDeleteOpen(true)}>Remove Page</button> {/* noqa: 67 */}
        <button type="button" data-testid="pdf.compress_btn" onClick={() => void runSingle('pdf_compress', {}, 'compressed')}>Compress</button>
        <button
          type="button"
          data-testid="pdf.merge_btn"
          onClick={async () => {
            if (pdfs.length < 2) {
              onStatus('Load at least 2 PDFs to merge.', true);
              return;
            }
            const res = await callApi('pdf_merge', { files: pdfs.map((doc) => ({ bytes_b64: doc.b64 })) });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(pdfs[0].name, 'merged', 'pdf'), res.bytes_b64, 'application/pdf');
              onStatus(`Merged ${pdfs.length} PDFs`);
            } else {
              onStatus(String(res.error || 'Merge failed'), true);
            }
          }}
        >
          Merge All ({pdfs.length})
        </button>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Confirm Page Deletion"
        message={`Remove page ${pageNum} and save a trimmed copy?`}
        confirmLabel="Remove Page"
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          void runSingle('pdf_delete_page', { page: pageNum }, 'trimmed');
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      {extractedText ? <textarea readOnly data-testid="pdf.extracted_text" aria-label="Extracted PDF text" value={extractedText} /> : null}
    </div>
  );
}

export function OcrStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [lang, setLang] = useState<string>('eng');
  const [text, setText] = useState<string>('');

  const handlePick = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    setFileName(picked.name);
    setFileB64(await fileToBase64(picked));
    onStatus(`Staged ${picked.name} for OCR`);
  };

  const recognize = async (): Promise<void> => {
    if (!fileB64) {
      onStatus('Select an image or scanned PDF first.', true);
      return;
    }
    const res = await callApi('ocr_recognize_image', { bytes_b64: fileB64, language: lang });
    if (!res.ok) {
      onStatus(String(res.error || 'OCR requires desktop Tesseract runtime'), true);
      return;
    }
    setText(String(res.text || ''));
    onStatus(`OCR completed (${String(res.engine || 'tesseract')})`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <select aria-label="OCR language" data-testid="ocr.lang" value={lang} onChange={(ev) => setLang(ev.target.value)}>
          <option value="eng">English (eng)</option>
          <option value="spa">Spanish (spa)</option>
          <option value="fra">French (fra)</option>
          <option value="deu">German (deu)</option>
          <option value="jpn">Japanese (jpn)</option>
        </select>
        <button type="button" data-testid="ocr.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void recognize()}>
          Run OCR
        </button>
        <button type="button" data-testid="ocr.save_btn" disabled={!text} onClick={() => downloadTextFile(deriveOutputName(fileName, 'ocr', 'txt'), text)}>
          Save Text
        </button>
      </div>
      <StyledFilePicker accept="image/*,.pdf" label="Drop scanned PNG, JPEG, TIFF, or PDF" fileName={fileName} onSelectFiles={(files) => void handlePick(files)} />
      <textarea data-testid="ocr.output_text" aria-label="Recognized OCR text" value={text} onChange={(ev) => setText(ev.target.value)} placeholder="Recognized text appears here..." />
    </div>
  );
}

export function MarkdownStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [md, setMd] = useState<string>('# Project Notes\n\n- [x] Pure Rust parser\n- [ ] Export styled HTML\n\n| Metric | Value |\n| :--- | ---: |\n| Speed | < 1 ms |\n');
  const [flavor, setFlavor] = useState<string>('gfm');
  const [html, setHtml] = useState<string>('');

  useEffect(() => {
    void callApi('markdown_to_html', { text: md, flavor }).then((res) => {
      if (res.ok && typeof res.html === 'string') setHtml(res.html);
    });
  }, [md, flavor]);

  const insertSnippet = async (kind: string): Promise<void> => {
    const res = await callApi('markdown_format_snippet', { kind });
    if (res.ok && typeof res.snippet === 'string') {
      setMd((prev) => `${prev}\n${res.snippet}`);
    }
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <select aria-label="Markdown flavor" data-testid="markdown.flavor" value={flavor} onChange={(ev) => setFlavor(ev.target.value)}>
          <option value="gfm">GitHub Flavored (GFM)</option>
          <option value="commonmark">CommonMark</option>
        </select>
        <button type="button" data-testid="markdown.table_btn" onClick={() => void insertSnippet('table')}>Insert Table</button>
        <button type="button" data-testid="markdown.task_btn" onClick={() => void insertSnippet('task')}>Insert Task</button>
        <button type="button" data-testid="markdown.code_btn" onClick={() => void insertSnippet('code')}>Insert Code</button>
        <button
          type="button"
          data-testid="markdown.export_html_btn"
          className="ui-btn-primary"
          onClick={async () => {
            const res = await callApi('markdown_export_html', { text: md, title: 'Markdown Export', theme: 'light' });
            if (res.ok && typeof res.html === 'string') {
              downloadTextFile('markdown_document.html', res.html, 'text/html');
              onStatus('Exported styled HTML document');
            }
          }}
        >
          Export HTML
        </button>
      </div>
      <div className="foss-split-grid">
        <textarea aria-label="Markdown source" data-testid="markdown.input" className="ui-mono" value={md} onChange={(ev) => setMd(ev.target.value)} />
        <div className="foss-preview-surface" data-testid="markdown.preview">
          <iframe aria-label="Markdown Preview" sandbox="" srcDoc={html} className="foss-preview-frame" />
        </div>
      </div>
    </div>
  );
}

export function ResumeStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [name, setName] = useState<string>('Jordan Vance');
  const [contact, setContact] = useState<string>('Austin, TX | jordan.vance@example.org');
  const [summary, setSummary] = useState<string>('Systems engineer building fast local-first desktop and WebAssembly applications.');
  const [skills, setSkills] = useState<string>('Rust, TypeScript, React, Python, CFD, SQLite');
  const [jobDesc, setJobDesc] = useState<string>('Seeking Rust and TypeScript engineer for desktop systems and SQLite pipelines.');
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [atsScore, setAtsScore] = useState<number>(100);

  const payload = {
    name,
    contact,
    summary,
    skills,
    experience: [{ role: 'Senior Systems Engineer', company: 'Orbital Dynamics', dates: '2024 - Present', bullets: 'Built pure-Rust desktop tooling.' }],
  };

  useEffect(() => {
    void callApi('resume_render_html', { resume: payload }).then((res) => {
      if (res.ok && typeof res.html === 'string') setPreviewHtml(res.html);
    });
    void callApi('resume_analyze_ats', { resume: payload, job_description: jobDesc }).then((res) => {
      if (res.ok && typeof res.score === 'number') setAtsScore(res.score);
    });
  }, [name, contact, summary, skills, jobDesc]);

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <span className="ui-tabular" style={{ fontWeight: 600 }}>ATS Match: {atsScore}%</span>
        <button
          type="button"
          data-testid="resume.export_docx_btn"
          className="ui-btn-primary"
          onClick={async () => {
            const res = await callApi('resume_export_docx', { resume: payload });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(name.replace(/\s+/g, '_'), 'resume', 'docx'), res.bytes_b64);
              onStatus('Exported engineering resume DOCX');
            }
          }}
        >
          Export DOCX
        </button>
        <button
          type="button"
          data-testid="resume.export_md_btn"
          onClick={async () => {
            const res = await callApi('resume_export_markdown', { resume: payload });
            if (res.ok && typeof res.markdown === 'string') {
              downloadTextFile(deriveOutputName(name.replace(/\s+/g, '_'), 'resume', 'md'), res.markdown);
              onStatus('Exported Markdown resume');
            }
          }}
        >
          Export Markdown
        </button>
      </div>
      <div className="foss-split-grid">
        <div className="foss-col-stack">
          <input type="text" data-testid="resume.name" aria-label="Full Name" value={name} onChange={(ev) => setName(ev.target.value)} />
          <input type="text" data-testid="resume.contact" aria-label="Contact Line" value={contact} onChange={(ev) => setContact(ev.target.value)} />
          <textarea data-testid="resume.summary" aria-label="Summary" value={summary} onChange={(ev) => setSummary(ev.target.value)} />
          <input type="text" data-testid="resume.skills" aria-label="Skills" value={skills} onChange={(ev) => setSkills(ev.target.value)} />
          <textarea data-testid="resume.job_desc" aria-label="Target Job Description" value={jobDesc} onChange={(ev) => setJobDesc(ev.target.value)} />
        </div>
        <div className="foss-preview-surface" data-testid="resume.preview">
          <iframe aria-label="Resume Preview" sandbox="" srcDoc={previewHtml} className="foss-preview-frame" />
        </div>
      </div>
    </div>
  );
}
