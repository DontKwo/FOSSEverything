import React, { useRef, useState } from 'react';
import { FossIcon } from '../../components/FossIcon';
import { FileDropTemplate, ToolPageTemplate } from '../../templates';
import { convertStructuredData, createZipFromFiles } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { loadImageElement, vectorizeImageToSvg } from '../../lib/browser/mediaPlaylistPdfSvg';
import { exportBinaryStl, exportObjText, parseMeshBytes } from '../../lib/browser/model3dEngine';
import { imagesToPdfBytes } from '../../lib/browser/pdfEngine';
import { renderMarkdownHtml } from '../../lib/browser/textEncodingUnits';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';

interface ConvertedItem {
  name: string;
  outName: string;
  bytes: Uint8Array;
  mime: string;
}

export default function ConverterStudio(): React.ReactElement {
  const [files, setFiles] = useState<File[]>([]);
  const [target, setTarget] = useState<string>('webp');
  const [results, setResults] = useState<ConvertedItem[]>([]);
  const [status, setStatus] = useState<string>('Queue idle: 0 items Ready');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const convertAll = async (): Promise<void> => {
    if (files.length === 0) return;
    setStatus('Converting files...');
    const out: ConvertedItem[] = [];
    for (const file of files) {
      const base = file.name.replace(/\.[^.]+$/, '');
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) {
        if (target === 'pdf') {
          const pdfBytes = await imagesToPdfBytes([file]);
          out.push({ name: file.name, outName: `${base}.pdf`, bytes: pdfBytes, mime: 'application/pdf' });
          continue;
        }
        const img = await loadImageElement(file);
        if (target === 'svg') {
          const vec = vectorizeImageToSvg(img, { autoTune: true, mode: 'color', numColors: 8, minRegionPx: 4, smoothness: 1.5, ignoreBg: false });
          out.push({ name: file.name, outName: `${base}.svg`, bytes: new TextEncoder().encode(vec.svg), mime: 'image/svg+xml' });
          continue;
        }
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        const mime = target === 'jpeg' ? 'image/jpeg' : target === 'png' ? 'image/png' : 'image/webp';
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, mime, 0.92));
        if (blob) out.push({ name: file.name, outName: `${base}.${target}`, bytes: new Uint8Array(await blob.arrayBuffer()), mime });
      } else if (['json', 'yaml', 'yml', 'toml', 'csv', 'xml'].includes(ext)) {
        const res = convertStructuredData(await file.text(), ext, target);
        if (res.ok && typeof res.result === 'string') {
          out.push({ name: file.name, outName: `${base}.${target}`, bytes: new TextEncoder().encode(res.result), mime: 'text/plain' });
        }
      } else if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
        const txt = await file.text();
        const html = target === 'html' ? `<!DOCTYPE html><html><body>${renderMarkdownHtml(txt).html}</body></html>` : txt;
        out.push({ name: file.name, outName: `${base}.${target === 'txt' ? 'txt' : 'html'}`, bytes: new TextEncoder().encode(html), mime: 'text/html' });
      } else if (ext === 'stl' || ext === 'obj' || ext === 'ply') {
        const mesh = parseMeshBytes(new Uint8Array(await file.arrayBuffer()), file.name);
        if (target === 'obj') {
          out.push({ name: file.name, outName: `${base}.obj`, bytes: new TextEncoder().encode(exportObjText(mesh)), mime: 'text/plain' });
        } else {
          out.push({ name: file.name, outName: `${base}.stl`, bytes: exportBinaryStl(mesh), mime: 'application/octet-stream' });
        }
      }
    }
    setResults(out);
    setStatus(`Converted ${out.length} file(s).`);
  };

  return (
    <ToolPageTemplate toolId="converter">
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Add files to convert"
        data-testid="converter.file_input"
        multiple
        hidden
        onChange={(ev) => {
          if (ev.target.files) {
            const incoming = Array.from(ev.target.files);
            setFiles((p) => [...p, ...incoming]);
            setStatus(`Queued ${files.length + incoming.length} item(s).`);
            ev.target.value = '';
          }
        }}
      />

      <div className="editor-pane-header toolbar-bar">
        <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" data-testid="converter.add_btn" onClick={() => fileInputRef.current?.click()}>
            <FossIcon name="plus" size={14} />
            <span>Add Files...</span>
          </button>
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target format" className="select select-sm" data-testid="converter.target">
            <option value="webp">Image to WebP</option>
            <option value="png">Image to PNG</option>
            <option value="jpeg">Image to JPEG</option>
            <option value="svg">Raster to Pure Vector SVG</option>
            <option value="pdf">Image to PDF</option>
            <option value="yaml">Data to YAML</option>
            <option value="json">Data to JSON</option>
            <option value="toml">Data to TOML</option>
            <option value="csv">Data to CSV</option>
            <option value="xml">Data to XML</option>
            <option value="html">Markdown/Text to HTML</option>
            <option value="stl">3D Mesh to Binary STL</option>
            <option value="obj">3D Mesh to OBJ</option>
          </select>
          <button type="button" disabled={files.length === 0} className="btn btn-primary btn-sm" data-testid="converter.run_btn" onClick={() => void convertAll()}>
            <FossIcon name="refresh" size={13} />
            <span>Convert</span>
          </button>
          <button type="button" disabled={files.length === 0 && results.length === 0} className="btn btn-sm" data-testid="converter.clear_btn" onClick={() => { setFiles([]); setResults([]); setStatus('Queue idle: 0 items Ready'); }}>
            Clear
          </button>
          <button
            type="button"
            disabled={results.length < 2}
            data-testid="converter.bundle_btn"
            className="btn btn-sm"
            onClick={async () => {
              const z = await createZipFromFiles(results.map((r) => ({ name: r.outName, bytes: r.bytes })), 6);
              downloadBytes(z.bytes, 'converted_bundle.zip', 'application/zip');
            }}
          >
            Download ZIP ({results.length})
          </button>
        </div>
        <span className="tile-desc" data-testid="converter.status">{status}</span>
      </div>

      <FileDropTemplate
        title="Add 1 or 1000+ files to convert"
        subtitle="Supports images, data configs (JSON/YAML/TOML/CSV/XML), Markdown, and 3D STL/OBJ meshes locally."
        compact={files.length > 0}
        multiple={true}
        testId="converter.dropzone"
        onFiles={(fl) => {
          const incoming = Array.from(fl);
          setFiles((p) => [...p, ...incoming]);
          setStatus(`Queued ${files.length + incoming.length} item(s).`);
        }}
      />

      {results.length > 0 ? (
        <div className="card">
          {results.map((r, i) => (
            <div key={`${r.outName}-${i}`} className="editor-pane-header">
              <span>{r.name} to <strong>{r.outName}</strong> ({formatBytes(r.bytes.byteLength)})</span>
              <button type="button" data-testid={`converter.dl_${i}`} className="btn btn-primary btn-sm" onClick={() => downloadBytes(r.bytes, r.outName, r.mime)}>
                Download
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </ToolPageTemplate>
  );
}
