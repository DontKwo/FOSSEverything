import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { MoreOptionsMenu, StyledDropzone } from '@dontkwo/astryx-ui';
import {
  base64ToUint8Array,
  callApi,
  downloadBytes,
  isTauriDesktop,
  readFileAsBase64,
} from '../lib/fossBridge';
import { ThreeViewport } from '../components/ThreeViewport';
import { ToolWorkspace } from '../components/ToolWorkspace';
import { fossStyles } from '../styles';

export function ArchiveStudioView(): React.ReactElement {
  const [tab, setTab] = useState<string>('inspect');
  const [entries, setEntries] = useState<Array<{ name: string; size: number; crc32?: string }>>([]);
  const [sha256, setSha256] = useState<string>('');
  const [packFmt, setPackFmt] = useState<string>('zip');
  const [packStatus, setPackStatus] = useState<string>('Drop files to pack a ZIP or TAR.GZ bundle.');

  const inspectArchive = async (file: File): Promise<void> => {
    const b64 = await readFileAsBase64(file);
    const res = await callApi('archive_list_bytes', { bytes_base64: b64, filename: file.name });
    if (res.ok && Array.isArray(res.entries)) {
      setEntries(res.entries as Array<{ name: string; size: number; crc32?: string }>);
      setSha256(String(res.sha256 || ''));
    } else {
      setPackStatus(String(res.error || 'Could not inspect archive'));
    }
  };

  const packFile = async (file: File): Promise<void> => {
    const items = [{ name: file.name, bytes_base64: await readFileAsBase64(file) }];
    const res = await callApi('archive_create_bytes', { entries: items, format: packFmt, compression_level: 6 });
    if (res.ok && typeof res.bytes_base64 === 'string') {
      const bytes = base64ToUint8Array(res.bytes_base64);
      downloadBytes(bytes, `fosseverything_bundle.${packFmt}`, 'application/octet-stream');
      setSha256(String(res.sha256 || ''));
      setPackStatus(`Created ${packFmt.toUpperCase()} (${res.size_bytes} bytes).`);
    } else {
      setPackStatus(String(res.error || 'Archive creation failed'));
    }
  };

  return (
    <ToolWorkspace
      toolId="archive"
      tabs={[
        { id: 'inspect', label: 'Inspect Archive' },
        { id: 'create', label: 'Create Bundle' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
    >
      {tab === 'inspect' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone accept=".zip,.tar,.tar.gz,.tgz" label="Drop ZIP or TAR.GZ archive to inspect members & SHA-256" onSelectFile={(file) => void inspectArchive(file)} />
          {sha256 ? <span {...stylex.props(fossStyles.badge, fossStyles.mono)} data-testid="archive.sha256">SHA-256: {sha256}</span> : null}
          {entries.length > 0 ? (
            <div {...stylex.props(fossStyles.surfaceCard)} data-testid="archive.entries">
              {entries.map((entry) => (
                <div key={entry.name} {...stylex.props(fossStyles.rowBetween)}>
                  <span>{entry.name}</span>
                  <span {...stylex.props(fossStyles.muted)}>{entry.size} B</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <select value={packFmt} onChange={(ev) => setPackFmt(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Archive format" data-testid="archive.format_select">
              <option value="zip">ZIP (.zip)</option>
              <option value="tar.gz">TAR.GZ (.tar.gz)</option>
            </select>
            <span {...stylex.props(fossStyles.muted)}>{packStatus}</span>
          </div>
          <StyledDropzone label="Drop a file to pack directly into a downloadable archive" onSelectFile={(file) => void packFile(file)} />
        </div>
      )}
    </ToolWorkspace>
  );
}

export function MetadataStudioView(): React.ReactElement {
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [lastClean, setLastClean] = useState<{ name: string; bytes: Uint8Array; removed: number } | null>(null);
  const [status, setStatus] = useState<string>('Drop PNG, JPEG, or Office file (DOCX/XLSX/PPTX) to inspect or scrub metadata.');

  const handleFile = async (file: File): Promise<void> => {
    const b64 = await readFileAsBase64(file);
    const inspectRes = await callApi('metadata_inspect_bytes', { bytes_base64: b64 });
    if (inspectRes.ok && inspectRes.metadata && typeof inspectRes.metadata === 'object') {
      setMeta(inspectRes.metadata as Record<string, string>);
    }
    const stripRes = await callApi('metadata_strip_bytes', { bytes_base64: b64 });
    if (stripRes.ok && typeof stripRes.bytes_base64 === 'string') {
      const cleanBytes = base64ToUint8Array(stripRes.bytes_base64);
      const dot = file.name.lastIndexOf('.');
      const cleanName = dot > 0 ? `${file.name.slice(0, dot)}_clean${file.name.slice(dot)}` : `${file.name}_clean`;
      setLastClean({ name: cleanName, bytes: cleanBytes, removed: Number(stripRes.removed_fields_count || 0) });
      setStatus(`Scrubbed ${stripRes.removed_fields_count} embedded metadata segments from ${file.name}.`);
    } else {
      setStatus(String(stripRes.error || 'Inspected file'));
    }
  };

  return (
    <ToolWorkspace toolId="metadata">
      <StyledDropzone accept=".png,.jpg,.jpeg,.docx,.xlsx,.pptx" label="Drop PNG, JPEG, or DOCX/XLSX/PPTX to inspect & scrub hidden metadata offline" onSelectFile={(file) => void handleFile(file)} />
      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.muted)} data-testid="metadata.status">{status}</span>
        {lastClean ? (
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label={`Download ${lastClean.name}`}
            {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
            data-testid="metadata.download_clean"
            onClick={() => downloadBytes(lastClean.bytes, lastClean.name)}
          >
            Download {lastClean.name}
          </button>
        ) : null}
      </div>
      {Object.keys(meta).length > 0 ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="metadata.table">
          {Object.entries(meta).map(([fieldKey, fieldVal]) => (
            <div key={fieldKey} {...stylex.props(fossStyles.rowBetween)}>
              <strong>{fieldKey}</strong>
              <span {...stylex.props(fossStyles.muted)}>{String(fieldVal)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}

export function RenamerStudioView(): React.ReactElement {
  const [rawNames, setRawNames] = useState<string>('IMG 001.jpg\nIMG 001.jpg\nDraft Report 2026.pdf');
  const [prefix, setPrefix] = useState<string>('clean_');
  const [caseMode, setCaseMode] = useState<string>('kebab');
  const [previewRows, setPreviewRows] = useState<Array<{ original_name: string; proposed_name: string; changed: boolean }>>([]);

  const runPreview = async (): Promise<void> => {
    const file_paths = rawNames.split(/\r?\n/).map((line: string): string => line.trim()).filter(Boolean);
    const steps: Array<Record<string, unknown>> = [];
    if (caseMode !== 'none') steps.push({ type: 'case', mode: caseMode });
    if (prefix.trim()) steps.push({ type: 'prefix', value: prefix });
    const res = await callApi('renamer_preview', { file_paths, steps });
    if (res.ok && Array.isArray(res.entries)) {
      setPreviewRows(res.entries as Array<{ original_name: string; proposed_name: string; changed: boolean }>);
    }
  };

  return (
    <ToolWorkspace toolId="renamer">
      <div {...stylex.props(fossStyles.rowWrap)}>
        <input type="text" value={prefix} onChange={(ev) => setPrefix(ev.target.value)} placeholder="Prefix" {...stylex.props(fossStyles.input)} aria-label="Rename prefix" data-testid="renamer.prefix" />
        <select value={caseMode} onChange={(ev) => setCaseMode(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Case rule" data-testid="renamer.case">
          <option value="kebab">kebab-case</option>
          <option value="snake">snake_case</option>
          <option value="lower">lowercase</option>
          <option value="none">Keep Case</option>
        </select>
        <button type="button" className="ui-pulse-confirm" aria-label="Preview conflict-resolved filenames" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="renamer.preview_btn" onClick={() => void runPreview()}>
          Preview Plan
        </button>
      </div>
      <div {...stylex.props(fossStyles.twoColGrid)}>
        <textarea value={rawNames} onChange={(ev) => setRawNames(ev.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Source filenames" data-testid="renamer.input" />
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="renamer.preview_list">
          <strong>Rename Preview (Conflict-Resolved)</strong>
          {previewRows.map((row, idx) => (
            <div key={`${row.original_name}-${idx}`} {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.muted)}>{row.original_name}</span>
              <strong>{row.proposed_name}</strong>
            </div>
          ))}
        </div>
      </div>
    </ToolWorkspace>
  );
}

export function Model3dStudioView(): React.ReactElement {
  const [setupOpen, setSetupOpen] = useState<boolean>(false);
  const [meshBytes, setMeshBytes] = useState<Uint8Array | null>(null);
  const [meshName, setMeshName] = useState<string>('default_box.stl');
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);

  const onMeshFile = async (file: File): Promise<void> => {
    const buf = new Uint8Array(await file.arrayBuffer());
    setMeshBytes(buf);
    setMeshName(file.name);
    const b64 = await readFileAsBase64(file);
    const res = await callApi('model3d_info_bytes', { bytes_base64: b64, filename: file.name });
    if (res.ok) {
      setMetrics(res);
    }
  };

  return (
    <ToolWorkspace
      toolId="model3d"
      setupExpanded={setupOpen}
      onToggleSetup={() => setSetupOpen((prevOpen) => !prevOpen)}
    >
      <StyledDropzone accept=".stl,.obj,.ply,.step,.stp,.iges,.igs" label="Drop STL / OBJ (WASM + Three.js) or STEP / IGES (Desktop BREP)" onSelectFile={(file) => void onMeshFile(file)} />

      {setupOpen ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="model3d.inspector_panel">
          <strong>Geometry Diagnostics ({meshName})</strong>
          {metrics ? (
            <div {...stylex.props(fossStyles.rowWrap)}>
              <span {...stylex.props(fossStyles.badge)}>Format: {String(metrics.format)}</span>
              <span {...stylex.props(fossStyles.badge)}>Faces: {String(metrics.faces)}</span>
              <span {...stylex.props(fossStyles.badge)}>Area: {String(metrics.surface_area)}</span>
              <span {...stylex.props(fossStyles.badge)}>Volume: {String(metrics.volume)}</span>
              <span {...stylex.props(fossStyles.badge)}>Watertight: {metrics.watertight ? 'Yes' : 'No'}</span>
            </div>
          ) : (
            <span {...stylex.props(fossStyles.muted)}>Drop an STL/OBJ file or inspect default cube bounds.</span>
          )}
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Check OpenCASCADE BREP availability"
            title={isTauriDesktop() ? 'Inspect native OpenCASCADE STEP/IGES backend' : 'OpenCASCADE STEP/IGES requires the Desktop App runtime'}
            disabled={!isTauriDesktop()}
            data-testid="model3d.cad_status_btn"
            {...stylex.props(fossStyles.btn)}
            onClick={() => void callApi('model3d_cad_status', {})}
          >
            {isTauriDesktop() ? 'Check OpenCASCADE BREP' : 'OpenCASCADE BREP (Desktop Only)'}
          </button>
        </div>
      ) : null}

      <ThreeViewport meshBytes={meshBytes} filename={meshName} />
    </ToolWorkspace>
  );
}

export function PdfStudioView(): React.ReactElement {
  const [tab, setTab] = useState<string>('merge');
  const [pdfReport, setPdfReport] = useState<Record<string, unknown> | null>(null);

  const inspectPdf = async (file: File): Promise<void> => {
    const b64 = await readFileAsBase64(file);
    const res = await callApi('pdf_inspect_bytes', { bytes_base64: b64 });
    if (res.ok) setPdfReport(res);
  };

  return (
    <ToolWorkspace
      toolId="pdf"
      tabs={[
        { id: 'merge', label: 'Combine & Organize' },
        { id: 'split', label: 'Split PDF' },
        { id: 'protect', label: 'Protect & Unlock' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
    >
      <div {...stylex.props(fossStyles.rowWrap)}>
        <button type="button" className="ui-pulse-confirm" aria-label="Run primary PDF action" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="pdf.export_btn" onClick={() => void callApi('pdf_open_doc', { file_path: '' })}>
          {tab === 'merge' ? 'Export Combined PDF' : tab === 'split' ? 'Export Split Pages' : 'Apply Encryption'}
        </button>
        <MoreOptionsMenu label="More options">
          <button type="button" aria-label="Rotate clockwise" {...stylex.props(fossStyles.btn)} data-testid="pdf.rotate_cw">Rotate Clockwise</button>
          <button type="button" aria-label="Add page numbers" {...stylex.props(fossStyles.btn)} data-testid="pdf.page_numbers">Add Page Numbers</button>
          <button type="button" aria-label="Export PDF to DOCX" {...stylex.props(fossStyles.btn)} data-testid="pdf.to_docx" onClick={() => void callApi('pdf_to_docx', {})}>Export PDF to DOCX (Desktop)</button>
        </MoreOptionsMenu>
      </div>

      <StyledDropzone accept=".pdf" label="Drop PDF files here to inspect pages or run local PDF operations" onSelectFile={(file) => void inspectPdf(file)} />

      {pdfReport ? (
        <div {...stylex.props(fossStyles.rowWrap)} data-testid="pdf.report_badges">
          <span {...stylex.props(fossStyles.badge)}>PDF {String(pdfReport.version)}</span>
          <span {...stylex.props(fossStyles.badge)}>Pages (est): {String(pdfReport.page_count_estimate)}</span>
          <span {...stylex.props(fossStyles.badge)}>Encrypted: {pdfReport.encrypted ? 'Yes' : 'No'}</span>
          <span {...stylex.props(fossStyles.badge)}>{String(pdfReport.size_bytes)} B</span>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}

export function ResumeStudioView(): React.ReactElement {
  const [name, setName] = useState<string>('Jordan Taylor');
  const [summary, setSummary] = useState<string>('Systems engineer focused on Rust, WebAssembly, CAD automation, and deterministic telemetry.');
  const [skillsText, setSkillsText] = useState<string>('Rust, Python, TypeScript, React, CMake, CAD');
  const [ats, setAts] = useState<{ ats_score?: number; hints?: string[] }>({});

  const checkAts = async (): Promise<void> => {
    const skills = skillsText.split(',').map((skillItem) => skillItem.trim()).filter(Boolean);
    const res = await callApi('resume_ats_score', {
      name,
      summary,
      skills,
      experience: [{ role: 'Engineer', bullets: ['Delivered unified cross-platform workspace.'] }],
      education: [{ school: 'Engineering University', degree: 'B.S.' }],
    });
    if (res.ok) setAts({ ats_score: Number(res.ats_score || 0), hints: (res.hints as string[]) || [] });
  };

  return (
    <ToolWorkspace toolId="resume">
      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="text" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Full name" {...stylex.props(fossStyles.input)} aria-label="Resume name" data-testid="resume.name" />
          <input type="text" value={skillsText} onChange={(ev) => setSkillsText(ev.target.value)} placeholder="Comma-separated skills" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} aria-label="Skills list" data-testid="resume.skills" />
          <button type="button" className="ui-pulse-confirm" aria-label="Audit resume ATS score" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="resume.ats_btn" onClick={() => void checkAts()}>
            Audit ATS Score
          </button>
          <button type="button" className="ui-pulse-confirm" aria-label="Export resume JSON" {...stylex.props(fossStyles.btn)} data-testid="resume.export_json" onClick={() => downloadBytes(new TextEncoder().encode(JSON.stringify({ name, summary, skills: skillsText.split(',').map((skillItem) => skillItem.trim()) }, null, 2)), 'resume.json', 'application/json')}>
            Export JSON
          </button>
        </div>
        <textarea value={summary} onChange={(ev) => setSummary(ev.target.value)} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Resume summary" data-testid="resume.summary" />
        {typeof ats.ats_score === 'number' ? (
          <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)} data-testid="resume.ats_badge">
            ATS Readiness Score: {ats.ats_score} / 100
          </span>
        ) : null}
      </div>
    </ToolWorkspace>
  );
}
