import React, { useState } from 'react';
import { FileDropTemplate, ToolPageTemplate } from '../../templates';
import { createZipFromFiles, inspectAndScrubMetadata } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { compressPdfBytes, inspectPdfBytes } from '../../lib/browser/pdfEngine';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';

interface ScrubbedItem {
  name: string;
  cleanName: string;
  cleanBytes: Uint8Array;
  removedCount: number;
  metadata: Record<string, string>;
}

export default function MetadataStudio(): React.ReactElement {
  const [items, setItems] = useState<ScrubbedItem[]>([]);
  const [status, setStatus] = useState<string>('Ready');

  const handleFiles = async (files: FileList): Promise<void> => {
    for (const file of Array.from(files)) {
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
        continue;
      }

      const res = inspectAndScrubMetadata(raw, file.name);
      setItems((p) => [{ name: file.name, cleanName, cleanBytes: res.cleanBytes, removedCount: res.removed, metadata: res.metadata }, ...p]);
      setStatus(`Inspected ${file.name}: stripped ${res.removed} embedded metadata segment(s) losslessly.`);
    }
  };

  const downloadAllZip = async (): Promise<void> => {
    if (items.length === 0) return;
    const z = await createZipFromFiles(items.map((it) => ({ name: it.cleanName, bytes: it.cleanBytes })), 6);
    downloadBytes(z.bytes, 'scrubbed_files.zip', 'application/zip');
  };

  return (
    <ToolPageTemplate toolId="metadata">
      <div className="editor-pane-header toolbar-bar">
        <span className="tile-desc" data-testid="metadata.status">{status}</span>
        {items.length >= 2 ? (
          <button type="button" data-testid="metadata.download_all_zip" className="btn btn-primary btn-sm" onClick={() => void downloadAllZip()}>
            Download Clean ZIP ({items.length})
          </button>
        ) : null}
      </div>

      <FileDropTemplate
        accept=".png,.jpg,.jpeg,.pdf,.docx,.xlsx,.pptx"
        multiple={true}
        title="Drop PNG, JPEG, PDF, DOCX, XLSX, or PPTX to inspect & scrub hidden metadata offline"
        testId="metadata.dropzone"
        onFiles={(fl) => void handleFiles(fl)}
      />

      {items.map((item, idx) => (
        <div key={`${item.name}-${idx}`} className="card" data-testid={idx === 0 ? 'metadata.table' : undefined}>
          <div className="editor-pane-header">
            <strong>{item.name} ({item.removedCount} segment(s) removed | {formatBytes(item.cleanBytes.byteLength)})</strong>
            <button type="button" className="btn btn-primary btn-sm" data-testid={`metadata.dl_${idx}`} onClick={() => downloadBytes(item.cleanBytes, item.cleanName)}>
              Download {item.cleanName}
            </button>
          </div>
          {Object.entries(item.metadata).map(([k, v]) => (
            <div key={k} className="editor-pane-header">
              <span className="font-mono">{k}</span>
              <span className="tile-desc">{v}</span>
            </div>
          ))}
        </div>
      ))}
    </ToolPageTemplate>
  );
}
