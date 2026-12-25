import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { auditResumeAts, renderResumeHtmlDoc, type ResumeData } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { RESUME_IFRAME_TITLE } from '../../lib/catalog';
import { downloadBytes, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'editor', label: 'Bio, Experience & Skills' },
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
    <ToolWorkspace toolId="resume" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)} data-testid="resume.ats_badge">
          ATS Readiness Score: {audit.score} / 100
        </span>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="resume.ats_btn" onClick={runAudit}>
            Audit ATS Score
          </button>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="resume.export_html" onClick={() => downloadText(htmlDoc, 'resume.html', 'text/html;charset=utf-8')}>
            Export HTML / Print PDF
          </button>
          <button type="button" {...stylex.props(fossStyles.btn)} data-testid="resume.export_json" onClick={() => downloadBytes(new TextEncoder().encode(JSON.stringify(resume, null, 2)), 'resume.json', 'application/json')}>
            Export JSON
          </button>
        </div>
      </div>

      {tab === 'editor' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" value={resume.name} onChange={(e) => setResume({ ...resume, name: e.target.value })} placeholder="Full Name" aria-label="Full Name" {...stylex.props(fossStyles.input)} data-testid="resume.name" />
            <input type="text" data-testid="resume.contact" value={resume.contact} onChange={(e) => setResume({ ...resume, contact: e.target.value })} placeholder="Contact Line" aria-label="Contact Details" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
          </div>
          <textarea value={resume.summary} onChange={(e) => setResume({ ...resume, summary: e.target.value })} placeholder="Summary" aria-label="Professional Summary" {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} data-testid="resume.summary" />
          <input type="text" value={resume.skills} onChange={(e) => setResume({ ...resume, skills: e.target.value })} placeholder="Comma-separated skills" aria-label="Skills" {...stylex.props(fossStyles.input, fossStyles.inputFull)} data-testid="resume.skills" />
          <textarea data-testid="resume.experience" value={resume.experience} onChange={(e) => setResume({ ...resume, experience: e.target.value })} placeholder="Experience bullets" aria-label="Experience" {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} />
          <input type="text" data-testid="resume.education" value={resume.education} onChange={(e) => setResume({ ...resume, education: e.target.value })} placeholder="Education" aria-label="Education" {...stylex.props(fossStyles.input, fossStyles.inputFull)} />
        </div>
      ) : null}

      {tab === 'ats' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Paste Target Job Description for Keyword Match</strong>
          <textarea data-testid="resume.target_jd" value={resume.targetJobDescription || ''} onChange={(e) => setResume({ ...resume, targetJobDescription: e.target.value })} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Target job description" />
          <div {...stylex.props(fossStyles.rowWrap)}>
            {audit.matchedKeywords.map((kw) => (
              <span key={kw} {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Matched: {kw}</span>
            ))}
            {audit.missingKeywords.map((kw) => (
              <span key={kw} {...stylex.props(fossStyles.badge, fossStyles.badgeWarn)}>Missing: {kw}</span>
            ))}
          </div>
          {audit.hints.length > 0 ? (
            <ul {...stylex.props(fossStyles.docList)}>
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
    </ToolWorkspace>
  );
}
