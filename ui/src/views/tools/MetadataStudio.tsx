import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { createZipFromFiles, inspectAndScrubMetadata } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { compressPdfBytes, inspectPdfBytes } from '../../lib/browser/pdfEngine';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface ScrubbedItem {
  name: string;
  cleanName: string;
  cleanBytes: Uint8Array;
  removedCount: number;
  metadata: Record<string, string>;
}

export default function MetadataStudio(): React.ReactElement {
  const [items, setItems] = useState<ScrubbedItem[]>([]);
  const [status, setStatus] = useState<string>('Drop PNG, JPEG, PDF, or Office (DOCX/XLSX/PPTX) files to inspect & losslessly strip metadata.');

  const handleFile = async (file: File): Promise<void> => {
    const raw = new Uint8Array(await file.arrayBuffer());
    const dot = file.name.lastIndexOf('.');
    const cleanName = dot > 0 ? `${file.name.slice(0, dot)}_clean${file.name.slice(dot)}` : `${file.name}_clean`;

    if (file.name.toLowerCase().endsWith('.pdf')) {
      const info = await inspectPdfBytes(raw);
      const cleanBytes = await compressPdfBytes(raw, true);
      const fields = Object.entries(info).filter(([, v]) => Boolean(v));
      const metaObj = Object.fromEntries(fields.map(([k, v]) => [k, String(v)]));
      const next: ScrubbedItem = { name: file.name, cleanName, cleanBytes, removedCount: fields.length, metadata: metaObj };
      setItems((p) => [next, ...p]);
      setStatus(`Scrubbed PDF metadata from ${file.name}.`);
      return;
    }

    const res = inspectAndScrubMetadata(raw, file.name);
    setItems((p) => [{ name: file.name, cleanName, cleanBytes: res.cleanBytes, removedCount: res.removed, metadata: res.metadata }, ...p]);
    setStatus(`Inspected ${file.name}: stripped ${res.removed} embedded metadata segment(s) losslessly.`);
  };

  const downloadAllZip = async (): Promise<void> => {
    if (items.length === 0) return;
    const z = await createZipFromFiles(items.map((it) => ({ name: it.cleanName, bytes: it.cleanBytes })), 6);
    downloadBytes(z.bytes, 'scrubbed_files.zip', 'application/zip');
  };

  return (
    <ToolWorkspace toolId="metadata">
      <StyledDropzone accept=".png,.jpg,.jpeg,.pdf,.docx,.xlsx,.pptx" label="Drop PNG, JPEG, PDF, DOCX, XLSX, or PPTX to inspect & scrub hidden metadata offline" onSelectFile={(f) => void handleFile(f)} />
      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.muted)} data-testid="metadata.status">{status}</span>
        {items.length >= 2 ? (
          <button type="button" data-testid="metadata.download_all_zip" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void downloadAllZip()}>
            Download Clean ZIP ({items.length})
          </button>
        ) : null}
      </div>

      {items.map((item, idx) => (
        <div key={`${item.name}-${idx}`} {...stylex.props(fossStyles.surfaceCard)} data-testid={idx === 0 ? 'metadata.table' : undefined}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>{item.name} ({item.removedCount} segment(s) removed | {formatBytes(item.cleanBytes.byteLength)})</strong>
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid={`metadata.dl_${idx}`} onClick={() => downloadBytes(item.cleanBytes, item.cleanName)}>
              Download {item.cleanName}
            </button>
          </div>
          {Object.entries(item.metadata).map(([k, v]) => (
            <div key={k} {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.mono)}>{k}</span>
              <span {...stylex.props(fossStyles.muted)}>{v}</span>
            </div>
          ))}
        </div>
      ))}
    </ToolWorkspace>
  );
}
