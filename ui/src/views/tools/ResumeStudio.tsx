import React, { useState } from 'react';
import { ToolPageTemplate, type TemplateTab } from '../../templates';
import { auditResumeAts, renderResumeHtmlDoc, type ResumeData } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { RESUME_IFRAME_TITLE } from '../../lib/catalog';
import { downloadBytes, downloadText } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'editor', label: 'Contact & Bio' },
  { id: 'ats', label: 'Tailor & ATS Audit' },
  { id: 'preview', label: 'Preview & Export' },
];

export default function ResumeStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('editor');
  const [resume, setResume] = useState<ResumeData>({
    name: 'Jordan Taylor',
    contact: 'jordan@example.com | github.com/jordantaylor | Seattle, WA',
    summary: 'Systems engineer building cross-platform local-first desktop and WebAssembly applications with deterministic pipelines.',
    skills: 'Rust, TypeScript, React, Python, CMake, OpenGL, Linux, SQL',
    experience: 'Senior Systems Engineer (2023-2026)\n- Reduced desktop binary cold start latency by 65% across 140 tools.\n- Shipped browser-native PDF, 3D mesh, and canvas processing.',
    education: 'B.S. Computer Engineering, State University',
    targetJobDescription: 'Looking for systems engineer with Rust, TypeScript, React, performance optimization, and Linux experience.',
  });
  const [audit, setAudit] = useState(() => auditResumeAts(resume));

  const runAudit = (): void => {
    setAudit(auditResumeAts(resume));
    setTab('ats');
  };

  const htmlDoc = renderResumeHtmlDoc(resume);

  return (
    <ToolPageTemplate toolId="resume" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="editor-pane-header toolbar-bar">
        <span className="badge" data-testid="resume.ats_badge">
          ATS Readiness Score: {audit.score} / 100
        </span>
        <div className="topbar-right">
          <button type="button" className="btn btn-primary btn-sm" data-testid="resume.ats_btn" onClick={runAudit}>
            Audit ATS Score
          </button>
          <button type="button" className="btn btn-sm" data-testid="resume.export_html" onClick={() => downloadText(htmlDoc, 'resume.html', 'text/html;charset=utf-8')}>
            Export HTML / Print PDF
          </button>
          <button type="button" className="btn btn-sm" data-testid="resume.export_json" onClick={() => downloadBytes(new TextEncoder().encode(JSON.stringify(resume, null, 2)), 'resume.json', 'application/json')}>
            Export JSON
          </button>
        </div>
      </div>

      {tab === 'editor' ? (
        <div className="split-even">
          <div className="card">
            <div className="field">
              <span className="field-label">Full Name</span>
              <input type="text" value={resume.name} onChange={(e) => setResume({ ...resume, name: e.target.value })} placeholder="Full Name" aria-label="Full Name" className="input input-sm" data-testid="resume.name" />
            </div>
            <div className="field">
              <span className="field-label">Contact Line</span>
              <input type="text" data-testid="resume.contact" value={resume.contact} onChange={(e) => setResume({ ...resume, contact: e.target.value })} placeholder="Email | GitHub | City" aria-label="Contact Details" className="input input-sm" />
            </div>
            <div className="field">
              <span className="field-label">Education</span>
              <input type="text" data-testid="resume.education" value={resume.education} onChange={(e) => setResume({ ...resume, education: e.target.value })} placeholder="Education" aria-label="Education" className="input input-sm" />
            </div>
            <div className="field">
              <span className="field-label">Skills (comma-separated)</span>
              <input type="text" value={resume.skills} onChange={(e) => setResume({ ...resume, skills: e.target.value })} placeholder="Comma-separated skills" aria-label="Skills" className="input input-sm" data-testid="resume.skills" />
            </div>
          </div>

          <div className="card">
            <div className="field">
              <span className="field-label">Professional Summary</span>
              <textarea value={resume.summary} onChange={(e) => setResume({ ...resume, summary: e.target.value })} placeholder="Summary" aria-label="Professional Summary" className="foss-textarea" style={{ minHeight: '6rem' }} data-testid="resume.summary" />
            </div>
            <div className="field">
              <span className="field-label">Experience Bullets</span>
              <textarea data-testid="resume.experience" value={resume.experience} onChange={(e) => setResume({ ...resume, experience: e.target.value })} placeholder="Experience bullets" aria-label="Experience" className="foss-textarea" style={{ minHeight: '10rem' }} />
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'ats' ? (
        <div className="card">
          <strong>Paste Target Job Description for Keyword Match</strong>
          <textarea data-testid="resume.target_jd" value={resume.targetJobDescription || ''} onChange={(e) => setResume({ ...resume, targetJobDescription: e.target.value })} className="foss-textarea" style={{ minHeight: '8rem' }} aria-label="Target job description" />
          <div className="home-filters-row">
            {audit.matchedKeywords.map((kw) => (
              <span key={kw} className="badge">Matched: {kw}</span>
            ))}
            {audit.missingKeywords.map((kw) => (
              <span key={kw} className="badge badge-warn">Missing: {kw}</span>
            ))}
          </div>
          {audit.hints.length > 0 ? (
            <ul className="tool-guide-list">
              {audit.hints.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {tab === 'preview' ? (
        <iframe title={RESUME_IFRAME_TITLE} srcDoc={htmlDoc} className="iframe-resume-preview" data-testid="resume.preview_iframe" />
      ) : null}
    </ToolPageTemplate>
  );
}
