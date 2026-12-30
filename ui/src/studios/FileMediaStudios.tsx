import React, { useEffect, useState } from 'react';
import { ConfirmDialog, RubberBandScroll, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { callApi, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';

export function MediaStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isVideo, setIsVideo] = useState<boolean>(true);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(10);
  const [speed, setSpeed] = useState<number>(1.0);
  const [outputLog, setOutputLog] = useState<string>('');

  const handleFile = (files: File[]): void => {
    const picked = files[0];
    if (!picked) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFileName(picked.name);
    setIsVideo(!picked.type.startsWith('audio/'));
    setPreviewUrl(URL.createObjectURL(picked));
    onStatus(`Loaded ${picked.name} for preview and media operations`);
  };

  const runMedia = async (method: string, extra: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, { filename: fileName, start: startSec, end: endSec, speed, ...extra });
    setOutputLog(JSON.stringify(res, null, 2));
    onStatus(res.ok ? `${label} finished` : String(res.error || 'Media worker required for transcoding'), !res.ok);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept="video/*,audio/*" label="Drop MP4, MKV, WebM, MOV, MP3, WAV, or FLAC media" fileName={fileName} onSelectFiles={handleFile} />
      {previewUrl ? (
        isVideo ? (
          <video controls src={previewUrl} className="foss-preview-surface" style={{ width: '100%' }} />
        ) : (
          <audio controls src={previewUrl} style={{ width: '100%' }} />
        )
      ) : null}
      <div className="foss-row-wrap">
        <WheelSafeNumberInput ariaLabel="Start second" value={startSec} min={0} step={1} onChange={setStartSec} />
        <WheelSafeNumberInput ariaLabel="End second" value={endSec} min={1} step={1} onChange={setEndSec} />
        <WheelSafeNumberInput ariaLabel="Playback speed" value={speed} min={0.25} max={4} step={0.25} onChange={setSpeed} />
        <button type="button" data-testid="media.trim_btn" className="ui-btn-primary" onClick={() => void runMedia('media_trim', {}, 'Trim')}>Trim</button>
        <button type="button" data-testid="media.audio_btn" onClick={() => void runMedia('media_extract_audio', {}, 'Extract Audio')}>Extract Audio</button>
        <button type="button" data-testid="media.mute_btn" onClick={() => void runMedia('media_mute_video', {}, 'Mute Video')}>Mute</button>
        <button type="button" data-testid="media.gif_btn" onClick={() => void runMedia('media_video_to_gif', {}, 'Video to GIF')}>To GIF</button>
        <button type="button" data-testid="media.transcribe_btn" onClick={() => void runMedia('media_transcribe', {}, 'Whisper Transcribe')}>Transcribe</button>
      </div>
      {outputLog ? <textarea readOnly data-testid="media.output" aria-label="Media job output" className="ui-mono" value={outputLog} /> : null}
    </div>
  );
}

export function ConverterStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fromFmt, setFromFmt] = useState<string>('m3u8');
  const [toFmt, setToFmt] = useState<string>('xspf');
  const [inputText, setInputText] = useState<string>('#EXTM3U\n#EXTINF:210,Local Track\nhttps://example.org/track.mp3\n');
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [outputText, setOutputText] = useState<string>('');

  const convert = async (): Promise<void> => {
    if (['png', 'jpeg', 'webp', 'bmp', 'gif'].includes(fromFmt) && fileB64) {
      const res = await callApi('images_compress', { bytes_b64: fileB64, format: toFmt, quality: 90 });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File(deriveOutputName(fileName, 'converted', toFmt), res.bytes_b64);
        onStatus(`Converted image to ${toFmt.toUpperCase()}`);
      } else {
        onStatus(String(res.error || 'Image conversion failed'), true);
      }
      return;
    }
    const res = await callApi('converter_convert_file', { text: inputText, from_format: fromFmt, to_format: toFmt });
    if (!res.ok) {
      onStatus(String(res.error || 'Conversion failed'), true);
      return;
    }
    setOutputText(String(res.result || ''));
    onStatus(`Converted ${fromFmt.toUpperCase()} to ${toFmt.toUpperCase()}`);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        label="Drop data, playlist, or image file to auto-detect and convert"
        fileName={fileName}
        onSelectFiles={async (files) => {
          const picked = files[0];
          if (!picked) return;
          setFileName(picked.name);
          const ext = picked.name.split('.').pop()?.toLowerCase() || '';
          if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(ext)) {
            setFromFmt(ext === 'jpg' ? 'jpeg' : ext);
            setToFmt(ext === 'png' ? 'webp' : 'png');
            setFileB64(await fileToBase64(picked));
          } else {
            setFromFmt(ext || 'json');
            setInputText(await picked.text());
          }
          onStatus(`Loaded ${picked.name}`);
        }}
      />
      <div className="foss-row-wrap">
        <select aria-label="From format" data-testid="converter.from_fmt" value={fromFmt} onChange={(ev) => setFromFmt(ev.target.value)}>
          {['m3u8', 'json', 'yaml', 'toml', 'csv', 'xml', 'png', 'jpeg', 'webp'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
        </select>
        <select aria-label="To format" data-testid="converter.to_fmt" value={toFmt} onChange={(ev) => setToFmt(ev.target.value)}>
          {['xspf', 'pls', 'json', 'yaml', 'toml', 'csv', 'xml', 'png', 'jpeg', 'webp'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
        </select>
        <button type="button" data-testid="converter.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void convert()}>Convert</button>
        {outputText ? (
          <button type="button" data-testid="converter.save_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, 'converted', toFmt), outputText)}>
            Save Converted File
          </button>
        ) : null}
      </div>
      <div className="foss-split-grid">
        <textarea data-testid="converter.input" aria-label="Source content" className="ui-mono" value={inputText} onChange={(ev) => setInputText(ev.target.value)} />
        <textarea readOnly data-testid="converter.output" aria-label="Converted content" className="ui-mono" value={outputText} />
      </div>
    </div>
  );
}

export function CompressorStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [origBytes, setOrigBytes] = useState<number>(0);
  const [quality, setQuality] = useState<number>(72);

  const pick = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    setFileName(picked.name);
    setOrigBytes(picked.size);
    setFileB64(await fileToBase64(picked));
    onStatus(`Staged ${picked.name} (${picked.size} bytes)`);
  };

  const compress = async (): Promise<void> => {
    if (!fileB64) {
      onStatus('Load a PDF, image, or file first.', true);
      return;
    }
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.pdf')) {
      const res = await callApi('pdf_compress', { bytes_b64: fileB64 });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File(deriveOutputName(fileName, 'compressed', 'pdf'), res.bytes_b64, 'application/pdf');
        onStatus('Compressed PDF streams and saved copy');
      } else {
        onStatus(String(res.error || 'PDF compression failed'), true);
      }
      return;
    }
    if (/\.(png|jpe?g|webp|bmp)$/.test(lower)) {
      const res = await callApi('images_compress', { bytes_b64: fileB64, format: 'jpeg', quality });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File(deriveOutputName(fileName, 'compressed', 'jpg'), res.bytes_b64, 'image/jpeg');
        onStatus('Compressed image and saved copy');
      } else {
        onStatus(String(res.error || 'Image compression failed'), true);
      }
      return;
    }
    const zipRes = await callApi('archive_create', { format: 'zip', files: [{ name: fileName, bytes_b64: fileB64 }] });
    if (zipRes.ok && typeof zipRes.bytes_b64 === 'string') {
      downloadBase64File(deriveOutputName(fileName, 'compressed', 'zip'), zipRes.bytes_b64, 'application/zip');
      onStatus(`Compressed into ZIP (${String(zipRes.size)} bytes vs ${origBytes} bytes)`);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker label="Drop PDF, PNG, JPEG, WebP, or any file to compress safely" fileName={fileName} onSelectFiles={(files) => void pick(files)} />
      <div className="foss-row-wrap">
        <WheelSafeNumberInput ariaLabel="Image quality" value={quality} min={10} max={95} step={5} onChange={setQuality} />
        <button type="button" data-testid="compressor.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void compress()}>Compress & Save Copy</button>
      </div>
    </div>
  );
}

export function ArchiveStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [staged, setStaged] = useState<Array<{ name: string; bytes_b64: string; size: number }>>([]);
  const [format, setFormat] = useState<'zip' | 'tar.gz' | 'fossbundle'>('zip');
  const [password, setPassword] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [entries, setEntries] = useState<Array<{ name: string; size: number; sha256: string; bytes_b64: string }>>([]);

  const addInputs = async (files: File[]): Promise<void> => {
    const first = files[0];
    if (files.length === 1 && first && /\.(zip|gz|tgz|fossbundle)$/i.test(first.name)) {
      const b64 = await fileToBase64(first);
      const method = first.name.endsWith('.fossbundle') ? 'archive_unprotect' : 'archive_list';
      const res = await callApi(method, { bytes_b64: b64, password });
      if (res.ok && Array.isArray(res.entries)) {
        setEntries(res.entries as Array<{ name: string; size: number; sha256: string; bytes_b64: string }>);
        onStatus(`Inspected ${first.name} (${res.entries.length} entries)`);
      } else {
        onStatus(String(res.error || 'Archive inspection failed'), true);
      }
      return;
    }
    const added: Array<{ name: string; bytes_b64: string; size: number }> = [];
    for (const file of files) {
      added.push({ name: file.name, bytes_b64: await fileToBase64(file), size: file.size });
    }
    setStaged((prev) => [...prev, ...added]);
    onStatus(`Staged ${added.length} file(s) for archiving`);
  };

  const buildArchive = async (): Promise<void> => {
    if (staged.length === 0) {
      onStatus('Drop files to pack into an archive first.', true);
      return;
    }
    if (format === 'fossbundle') {
      if (!password) {
        onStatus('Enter a password for encrypted .fossbundle archives.', true);
        return;
      }
      const res = await callApi('archive_protect', { files: staged, password });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File('bundle.fossbundle', res.bytes_b64);
        onStatus(`Built encrypted .fossbundle (${String(res.size)} bytes)`);
      }
      return;
    }
    const res = await callApi('archive_create', { format, files: staged });
    if (res.ok && typeof res.bytes_b64 === 'string') {
      downloadBase64File(`archive.${format}`, res.bytes_b64);
      onStatus(`Built ${format.toUpperCase()} (${String(res.size)} bytes)`);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker multiple label="Drop files to pack OR drop .zip / .tar.gz / .fossbundle to inspect & extract" onSelectFiles={(files) => void addInputs(files)} />
      <div className="foss-row-wrap">
        <select aria-label="Archive format" data-testid="archive.format" value={format} onChange={(ev) => setFormat(ev.target.value as 'zip' | 'tar.gz' | 'fossbundle')}>
          <option value="zip">ZIP</option>
          <option value="tar.gz">TAR.GZ</option>
          <option value="fossbundle">Encrypted .fossbundle</option>
        </select>
        {format === 'fossbundle' ? (
          <input type="password" data-testid="archive.password" aria-label="Archive password" placeholder="Bundle password" value={password} onChange={(ev) => setPassword(ev.target.value)} />
        ) : null}
        <button type="button" data-testid="archive.build_btn" className="ui-btn-primary" onClick={() => void buildArchive()}>Build Archive ({staged.length})</button>
        {staged.length > 0 ? <button type="button" data-testid="archive.reset_btn" onClick={(): void => setConfirmClear(true)}>Clear Staged</button> : null} {/* noqa: 67 */}
      </div>
      <ConfirmDialog
        open={confirmClear}
        title="Clear Staged Files"
        message={`Remove ${staged.length} staged file(s) from the archive queue?`}
        confirmLabel="Clear Queue"
        onConfirm={(): void => {
          setConfirmClear(false);
          setStaged([]);
        }}
        onCancel={(): void => setConfirmClear(false)}
      />
      {entries.length > 0 ? (
        <RubberBandScroll>
          <table className="foss-table ui-tabular">
            <thead>
              <tr>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Entry</th>
                <th className="foss-cell foss-cell-right">Bytes</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>SHA-256</th>
                <th className="foss-cell foss-cell-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => (
                <tr key={entry.name}>
                  <td className="foss-cell">{entry.name}</td>
                  <td className="foss-cell foss-cell-right">{entry.size}</td>
                  <td className="foss-cell ui-mono">{entry.sha256.slice(0, 16)}</td>
                  <td className="foss-cell foss-cell-right">
                    <button type="button" data-testid={`archive.extract.${idx}`} onClick={() => downloadBase64File(entry.name.split('/').pop() || 'entry.bin', entry.bytes_b64)}>Extract</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </RubberBandScroll>
      ) : null}
    </div>
  );
}

export function RenamerStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [filesText, setFilesText] = useState<string>('Draft Report 2026.pdf\nIMG 0042.png\nMeeting Notes.txt');
  const [prefix, setPrefix] = useState<string>('');
  const [suffix, setSuffix] = useState<string>('');
  const [findStr, setFindStr] = useState<string>('');
  const [replaceStr, setReplaceStr] = useState<string>('');
  const [caseMode, setCaseMode] = useState<string>('snake');
  const [numbered, setNumbered] = useState<boolean>(true);
  const [preview, setPreview] = useState<Array<{ original: string; target: string; collision: boolean }>>([]);

  const runPreview = async (): Promise<void> => {
    const files = filesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const steps: Array<Record<string, unknown>> = [];
    if (findStr) steps.push({ kind: 'replace', find: findStr, replace: replaceStr });
    if (caseMode !== 'none') steps.push({ kind: 'case', mode: caseMode });
    if (prefix) steps.push({ kind: 'prefix', value: prefix });
    if (suffix) steps.push({ kind: 'suffix', value: suffix });
    if (numbered) steps.push({ kind: 'number', start: 1, pad: 2, position: 'prefix' });
    const res = await callApi('renamer_preview', { files, steps });
    if (res.ok && Array.isArray(res.items)) {
      setPreview(res.items as Array<{ original: string; target: string; collision: boolean }>);
      onStatus(`Previewed ${res.items.length} filename(s), collisions: ${String(res.collisions ?? 0)}`);
    }
  };

  useEffect(() => {
    void runPreview();
  }, [filesText, prefix, suffix, findStr, replaceStr, caseMode, numbered]);

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        multiple
        label="Drop files to populate batch rename queue (or edit list below)"
        onSelectFiles={(files) => setFilesText(files.map((item) => item.name).join('\n'))}
      />
      <div className="foss-row-wrap">
        <input type="text" data-testid="renamer.prefix" placeholder="Prefix" aria-label="Prefix" value={prefix} onChange={(ev) => setPrefix(ev.target.value)} className="foss-input-short" />
        <input type="text" data-testid="renamer.suffix" placeholder="Suffix" aria-label="Suffix" value={suffix} onChange={(ev) => setSuffix(ev.target.value)} className="foss-input-short" />
        <input type="text" data-testid="renamer.find" placeholder="Find text" aria-label="Find text" value={findStr} onChange={(ev) => setFindStr(ev.target.value)} className="foss-input-short" />
        <input type="text" data-testid="renamer.replace" placeholder="Replace with" aria-label="Replace with" value={replaceStr} onChange={(ev) => setReplaceStr(ev.target.value)} className="foss-input-short" />
        <select aria-label="Case transform" data-testid="renamer.case" value={caseMode} onChange={(ev) => setCaseMode(ev.target.value)}>
          <option value="none">Keep Case</option>
          <option value="snake">snake_case</option>
          <option value="kebab">kebab-case</option>
          <option value="lower">lowercase</option>
          <option value="upper">UPPERCASE</option>
        </select>
        <label className="foss-row-wrap">
          <input type="checkbox" data-testid="renamer.numbered" checked={numbered} onChange={(ev) => setNumbered(ev.target.checked)} />
          <span>Numbering</span>
        </label>
      </div>
      <div className="foss-split-grid">
        <textarea data-testid="renamer.input" aria-label="Original filenames" className="ui-mono" value={filesText} onChange={(ev) => setFilesText(ev.target.value)} />
        <div className="foss-card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="foss-table ui-mono">
            <thead>
              <tr>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Original</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Result</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((row) => (
                <tr key={row.original} style={{ color: row.collision ? 'var(--ui-danger)' : undefined }}>
                  <td className="foss-cell">{row.original}</td>
                  <td className="foss-cell">{row.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
