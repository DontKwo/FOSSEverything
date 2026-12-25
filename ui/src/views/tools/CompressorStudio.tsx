import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { createZipFromFiles } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { compressPdfBytes } from '../../lib/browser/pdfEngine';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface CompressedResult {
  name: string;
  outName: string;
  origBytes: number;
  newBytes: number;
  data: Uint8Array;
  mime: string;
}

export default function CompressorStudio(): React.ReactElement {
  const [profile, setProfile] = useState<'light' | 'balanced' | 'aggressive'>('balanced');
  const [items, setItems] = useState<CompressedResult[]>([]);
  const [status, setStatus] = useState<string>('Drop images, PDFs, SVG, JSON, or general files to compress directly in browser.');

  const compressOne = async (file: File): Promise<void> => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const base = file.name.replace(/\.[^.]+$/, '');
    const orig = new Uint8Array(await file.arrayBuffer());
    let outBytes: Uint8Array = orig;
    let outName = `${base}_compressed.${ext || 'bin'}`;
    let mime = file.type || 'application/octet-stream';

    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      const img = await loadImageElement(file);
      const maxDim = profile === 'aggressive' ? 1280 : profile === 'balanced' ? 1920 : 4096;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const q = profile === 'aggressive' ? 0.62 : profile === 'balanced' ? 0.8 : 0.92;
      const targetMime = ext === 'png' && profile !== 'light' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/webp';
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, targetMime, q));
      if (blob) {
        outBytes = new Uint8Array(await blob.arrayBuffer());
        outName = `${base}_compressed.${targetMime === 'image/webp' ? 'webp' : ext}`;
        mime = targetMime;
      }
    } else if (ext === 'pdf') {
      outBytes = await compressPdfBytes(orig, true);
      outName = `${base}_compressed.pdf`;
      mime = 'application/pdf';
    } else if (ext === 'svg' || ext === 'json' || ext === 'xml') {
      const raw = new TextDecoder().decode(orig);
      const min = ext === 'json' ? JSON.stringify(JSON.parse(raw)) : raw.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
      outBytes = new TextEncoder().encode(min);
    } else {
      const z = await createZipFromFiles([{ name: file.name, bytes: orig }], 9);
      outBytes = z.bytes;
      outName = `${file.name}.zip`;
      mime = 'application/zip';
    }

    setItems((prev) => [{ name: file.name, outName, origBytes: orig.byteLength, newBytes: outBytes.byteLength, data: outBytes, mime }, ...prev]);
    const pct = (((orig.byteLength - outBytes.byteLength) / Math.max(1, orig.byteLength)) * 100).toFixed(1);
    setStatus(`Compressed ${file.name}: ${formatBytes(orig.byteLength)} -> ${formatBytes(outBytes.byteLength)} (${pct}% saved).`);
  };

  return (
    <ToolWorkspace toolId="compressor">
      <div {...stylex.props(fossStyles.rowBetween)}>
        <select value={profile} onChange={(e) => setProfile(e.target.value as 'light' | 'balanced' | 'aggressive')} aria-label="Compression strength" {...stylex.props(fossStyles.input)} data-testid="compressor.profile">
          <option value="light">Light (High Quality)</option>
          <option value="balanced">Balanced (Recommended)</option>
          <option value="aggressive">Aggressive (Smallest File)</option>
        </select>
        <span {...stylex.props(fossStyles.muted)} data-testid="compressor.status">{status}</span>
      </div>

      <StyledDropzone label="Drop Image, PDF, SVG, JSON, or general file to shrink instantly" onSelectFile={(f) => void compressOne(f)} />

      {items.length > 0 ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          {items.map((it, i) => {
            const pct = (((it.origBytes - it.newBytes) / Math.max(1, it.origBytes)) * 100).toFixed(1);
            return (
              <div key={`${it.outName}-${i}`} {...stylex.props(fossStyles.rowBetween)}>
                <span><strong>{it.outName}</strong>: {formatBytes(it.origBytes)} -&gt; {formatBytes(it.newBytes)} ({pct}% saved)</span>
                <button type="button" data-testid={`compressor.download_${i}`} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => downloadBytes(it.data, it.outName, it.mime)}>Download</button>
              </div>
            );
          })}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
