import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { convertStructuredData, createZipFromFiles } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { loadImageElement, vectorizeImageToSvg } from '../../lib/browser/mediaPlaylistPdfSvg';
import { exportBinaryStl, exportObjText, parseMeshBytes } from '../../lib/browser/model3dEngine';
import { imagesToPdfBytes } from '../../lib/browser/pdfEngine';
import { renderMarkdownHtml } from '../../lib/browser/textEncodingUnits';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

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
  const [status, setStatus] = useState<string>('Drop images, Markdown, JSON/YAML/TOML/CSV/XML, or STL/OBJ files to convert cleanly in browser.');

  const convertAll = async (): Promise<void> => {
    if (files.length === 0) return;
    setStatus('Converting files in browser...');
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
    setStatus(`Converted ${out.length} file(s) successfully.`);
  };

  return (
    <ToolWorkspace toolId="converter">
      <StyledDropzone
        label="Queue images, data configs, Markdown, or STL/OBJ files for batch browser conversion"
        onSelectFile={(f) => setFiles((p) => [...p, f])}
      />
      <div {...stylex.props(fossStyles.rowBetween)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target format" {...stylex.props(fossStyles.input)} data-testid="converter.target">
            <option value="webp">Image -&gt; WebP</option>
            <option value="png">Image -&gt; PNG</option>
            <option value="jpeg">Image -&gt; JPEG</option>
            <option value="svg">Raster -&gt; Pure Vector SVG</option>
            <option value="pdf">Image -&gt; PDF</option>
            <option value="yaml">Data -&gt; YAML</option>
            <option value="json">Data -&gt; JSON</option>
            <option value="toml">Data -&gt; TOML</option>
            <option value="csv">Data -&gt; CSV</option>
            <option value="xml">Data -&gt; XML</option>
            <option value="html">Markdown/Text -&gt; HTML</option>
            <option value="stl">3D Mesh -&gt; Binary STL</option>
            <option value="obj">3D Mesh -&gt; OBJ</option>
          </select>
          <button type="button" disabled={files.length === 0} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="converter.run_btn" onClick={() => void convertAll()}>
            Convert {files.length} File(s)
          </button>
          <button type="button" disabled={results.length < 2} data-testid="converter.bundle_btn" {...stylex.props(fossStyles.btn)} onClick={async () => {
            const z = await createZipFromFiles(results.map((r) => ({ name: r.outName, bytes: r.bytes })), 6);
            downloadBytes(z.bytes, 'converted_bundle.zip', 'application/zip');
          }}>
            Download ZIP Bundle
          </button>
        </div>
        <span {...stylex.props(fossStyles.muted)} data-testid="converter.status">{status}</span>
      </div>

      {results.length > 0 ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          {results.map((r, i) => (
              <div key={`${r.outName}-${i}`} {...stylex.props(fossStyles.rowBetween)}>
                <span>{r.name} -&gt; <strong>{r.outName}</strong> ({formatBytes(r.bytes.byteLength)})</span>
                <button type="button" data-testid={`converter.dl_${i}`} {...stylex.props(fossStyles.btn)} onClick={() => downloadBytes(r.bytes, r.outName, r.mime)}>Download</button>
              </div>
          ))}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
