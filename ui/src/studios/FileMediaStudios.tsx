import React, { useEffect, useState } from 'react';
import { ConfirmDialog, LabeledField, RubberBandScroll, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { ActionGlyph } from '../components/ToolIcons';
import { callApi, copyTextSafe, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';

export function MediaStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isVideo, setIsVideo] = useState<boolean>(true);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(10);
  const [speed, setSpeed] = useState<number>(1.0);
  const [targetFmt, setTargetFmt] = useState<string>('mp3');
  const [framePreview, setFramePreview] = useState<string>('');
  const [outputLog, setOutputLog] = useState<string>('');

  const previewUrlRef = React.useRef<string>('');
  previewUrlRef.current = previewUrl;
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const handleFile = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFileName(picked.name);
    setIsVideo(!picked.type.startsWith('audio/'));
    setPreviewUrl(URL.createObjectURL(picked));
    setFramePreview('');
    setFileB64(await fileToBase64(picked));
    onStatus(`Loaded ${picked.name} (${picked.size} bytes)`);
  };

  const fileExt = fileName.includes('.') ? (fileName.split('.').pop() || 'mp4') : 'mp4';

  const runMedia = async (method: string, extra: Record<string, unknown>, label: string, outExt: string): Promise<void> => {
    if (!fileB64) {
      onStatus('Load an audio or video file first.', true);
      return;
    }
    const res = await callApi(method, {
      bytes_b64: fileB64,
      filename: fileName,
      start: startSec,
      end: endSec,
      start_time: startSec,
      end_time: endSec,
      timestamp: startSec,
      speed_factor: speed,
      speed,
      output_ext: outExt,
      ...extra,
    });
    const mediaStatus = String(res.status || '');
    const failedBackend = !res.ok || mediaStatus === 'not_available' || mediaStatus === 'error';
    if (!failedBackend && typeof res.data_url === 'string') {
      setFramePreview(res.data_url);
    }
    if (!failedBackend && typeof res.bytes_b64 === 'string' && res.bytes_b64.length > 0) {
      downloadBase64File(deriveOutputName(fileName, label.toLowerCase().replace(/\s+/g, '_'), outExt), res.bytes_b64);
    }
    const transcriptText = typeof res.transcript === 'string' ? res.transcript : typeof res.text === 'string' ? res.text : '';
    setOutputLog(transcriptText || JSON.stringify(res, null, 2));
    if (failedBackend) {
      onStatus(String(res.warning || res.error || 'FFmpeg / Whisper desktop worker required'), true);
    } else {
      onStatus(`${label} finished`);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept="video/*,audio/*" label="Drop MP4, MKV, WebM, MOV, MP3, WAV, or FLAC media" fileName={fileName} onSelectFiles={(files) => void handleFile(files)} />
      {previewUrl ? (
        isVideo ? (
          <video controls src={previewUrl} className="foss-preview-surface" style={{ width: '100%' }} />
        ) : (
          <audio controls src={previewUrl} style={{ width: '100%' }} />
        )
      ) : (
        <div className="foss-empty-state">Load a video or audio file to preview, trim, extract frames or audio, convert, or transcribe locally.</div>
      )}
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Start (sec)"><WheelSafeNumberInput ariaLabel="Start second" value={startSec} min={0} step={1} onChange={setStartSec} /></LabeledField>
        <LabeledField label="End (sec)"><WheelSafeNumberInput ariaLabel="End second" value={endSec} min={1} step={1} onChange={setEndSec} /></LabeledField>
        <LabeledField label="Speed"><WheelSafeNumberInput ariaLabel="Playback speed" value={speed} min={0.25} max={4} step={0.25} onChange={setSpeed} /></LabeledField>
        <LabeledField label="Target Format">
          <select aria-label="Target media format" data-testid="media.target_fmt" value={targetFmt} onChange={(ev) => setTargetFmt(ev.target.value)}>
            <option value="mp3">MP3</option>
            <option value="wav">WAV</option>
            <option value="mp4">MP4</option>
            <option value="webm">WebM</option>
            <option value="gif">GIF</option>
          </select>
        </LabeledField>
        <button type="button" data-testid="media.trim_btn" className="ui-btn-primary" onClick={() => void runMedia('media_trim', {}, 'Trim', fileExt)}>Trim</button>
        <button type="button" data-testid="media.speed_btn" onClick={() => void runMedia('media_speed_reverse', {}, 'Apply Speed', fileExt)}>Apply Speed</button>
        <button type="button" data-testid="media.audio_btn" onClick={() => {
          const audioFmt = targetFmt === 'wav' ? 'wav' : 'mp3';
          void runMedia('media_extract_audio', { audio_format: audioFmt }, 'Extract Audio', audioFmt);
        }}>Extract Audio</button>
        <button type="button" data-testid="media.frame_btn" onClick={() => void runMedia('media_extract_frame', {}, 'Extract Frame', 'jpg')}>Capture Frame</button>
        <button type="button" data-testid="media.mute_btn" onClick={() => void runMedia('media_mute_video', {}, 'Mute Video', fileExt)}>Mute</button>
        <button type="button" data-testid="media.gif_btn" onClick={() => void runMedia('media_video_to_gif', {}, 'Video to GIF', 'gif')}>To GIF</button>
        <button type="button" data-testid="media.compress_btn" onClick={() => void runMedia('media_compress', {}, 'Compress Media', fileExt)}>Compress</button>
        <button type="button" data-testid="media.convert_btn" onClick={() => void runMedia('media_convert', { format: targetFmt }, 'Convert Media', targetFmt)}>Convert</button>
        <button type="button" data-testid="media.transcribe_btn" onClick={() => void runMedia('media_transcribe', { subtitle_format: 'txt' }, 'Whisper Transcribe', 'txt')}>Transcribe</button>
      </div>
      {framePreview ? (
        <div className="foss-preview-surface">
          <img src={framePreview} alt="Captured video frame" style={{ maxWidth: '100%', maxHeight: 320 }} />
        </div>
      ) : null}
      {outputLog ? <textarea readOnly data-testid="media.output" aria-label="Media job output" className="ui-mono" value={outputLog} /> : null}
    </div>
  );
}

export function ConverterStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fromFmt, setFromFmt] = useState<string>('m3u8');
  const [toFmt, setToFmt] = useState<string>('xspf');
  const [inputText, setInputText] = useState<string>('#EXTM3U\n#EXTINF:210,Local Track\nhttps://example.org/track.mp3\n');
  const [noteTitle, setNoteTitle] = useState<string>('Project Meeting Note');
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [outputText, setOutputText] = useState<string>('');

  const convert = async (): Promise<void> => {
    if (['png', 'jpeg', 'webp', 'bmp', 'gif'].includes(fromFmt) && fileB64) {
      const res = await callApi('images_compress', { bytes_b64: fileB64, format: toFmt, quality: 90 });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File(deriveOutputName(fileName, toFmt, toFmt), res.bytes_b64);
        onStatus(`Converted image to ${toFmt.toUpperCase()}`);
      } else {
        onStatus(String(res.error || 'Image conversion failed'), true);
      }
      return;
    }
    if (toFmt === 'enex') {
      const res = await callApi('converter_export_enex', { title: noteTitle, text: inputText });
      if (res.ok && typeof res.enex === 'string') {
        setOutputText(res.enex);
        onStatus('Exported Evernote ENEX note');
      } else {
        onStatus(String(res.error || 'ENEX export failed'), true);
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
        label="Drop playlist, data, note, or image file to auto-detect and convert"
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
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Source Format">
          <select aria-label="From format" data-testid="converter.from_fmt" value={fromFmt} onChange={(ev) => setFromFmt(ev.target.value)}>
            {['m3u8', 'pls', 'xspf', 'json', 'yaml', 'toml', 'csv', 'xml', 'txt', 'png', 'jpeg', 'webp'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
          </select>
        </LabeledField>
        <LabeledField label="Target Format">
          <select aria-label="To format" data-testid="converter.to_fmt" value={toFmt} onChange={(ev) => setToFmt(ev.target.value)}>
            {['xspf', 'pls', 'm3u8', 'csv', 'json', 'yaml', 'toml', 'xml', 'enex', 'png', 'jpeg', 'webp'].map((fmt) => <option key={fmt} value={fmt}>{fmt.toUpperCase()}</option>)}
          </select>
        </LabeledField>
        {toFmt === 'enex' ? (
          <LabeledField label="ENEX Title">
            <input type="text" aria-label="ENEX note title" data-testid="converter.enex_title" value={noteTitle} onChange={(ev) => setNoteTitle(ev.target.value)} />
          </LabeledField>
        ) : null}
        <button type="button" data-testid="converter.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void convert()}>Convert</button>
        {outputText ? (
          <>
            <button type="button" data-testid="converter.copy_btn" onClick={() => { void copyTextSafe(outputText); onStatus('Copied converted output'); }}>Copy</button>
            <button type="button" data-testid="converter.save_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, toFmt, toFmt), outputText)}>Save Output</button>
          </>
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
  const [staged, setStaged] = useState<Array<{ name: string; bytes_b64: string; size: number }>>([]);
  const [quality, setQuality] = useState<number>(72);
  const [estimates, setEstimates] = useState<Array<{ name: string; before_bytes: number; after_bytes: number; saved_pct: number; bytes_b64?: string }>>([]);

  const pick = async (files: File[]): Promise<void> => {
    const added: Array<{ name: string; bytes_b64: string; size: number }> = [];
    for (const f of files) {
      added.push({ name: f.name, bytes_b64: await fileToBase64(f), size: f.size });
    }
    const combined = [...staged, ...added];
    setStaged(combined);
    const est = await callApi('compressor_estimate_savings', { files: combined, quality });
    if (est.ok && Array.isArray(est.items)) {
      setEstimates(est.items as Array<{ name: string; before_bytes: number; after_bytes: number; saved_pct: number }>);
      onStatus(`Estimated ${String(est.total_saved ?? 0)} bytes saved across ${combined.length} file(s)`);
    }
  };

  const compressAll = async (): Promise<void> => {
    if (staged.length === 0) {
      onStatus('Load one or more PDF, image, or document files first.', true);
      return;
    }
    const res = await callApi('compressor_compress_items', { files: staged, quality });
    if (res.ok && Array.isArray(res.items)) {
      const items = res.items as Array<{ name: string; before_bytes: number; after_bytes: number; saved_pct: number; bytes_b64?: string }>;
      setEstimates(items);
      for (const it of items) {
        if (typeof it.bytes_b64 === 'string') {
          const origExt = it.name.includes('.') ? (it.name.split('.').pop() || 'bin') : 'bin';
          const ext = it.after_bytes < it.before_bytes
            ? (it.name.toLowerCase().endsWith('.pdf') ? 'pdf' : /\.(png|jpe?g|webp|bmp)$/i.test(it.name) ? 'jpg' : 'zip')
            : origExt;
          downloadBase64File(deriveOutputName(it.name, 'compressed', ext), it.bytes_b64);
        }
      }
      onStatus(`Compressed ${items.length} file(s), saved ${String(res.total_saved ?? 0)} bytes`);
    } else {
      onStatus(String(res.error || 'Compression failed'), true);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker multiple label="Drop PDFs, PNG/JPEG/WebP images, or documents for lossless/quality compression" onSelectFiles={(files) => void pick(files)} />
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Image Quality"><WheelSafeNumberInput ariaLabel="Image quality" value={quality} min={20} max={95} step={5} onChange={setQuality} /></LabeledField>
        <button type="button" data-testid="compressor.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void compressAll()}>Compress & Save ({staged.length})</button>
        {staged.length > 0 ? <button type="button" data-testid="compressor.clear_btn" onClick={() => { setStaged([]); setEstimates([]); }}>Clear Queue</button> : null}
      </div>
      {estimates.length > 0 ? (
        <table className="foss-table ui-tabular">
          <thead>
            <tr>
              <th className="foss-cell" style={{ textAlign: 'left' }}>File</th>
              <th className="foss-cell foss-cell-right">Original</th>
              <th className="foss-cell foss-cell-right">Compressed</th>
              <th className="foss-cell foss-cell-right">Saved</th>
            </tr>
          </thead>
          <tbody>
            {estimates.map((row, idx) => (
              <tr key={`${row.name}-${idx}`}>
                <td className="foss-cell">{row.name}</td>
                <td className="foss-cell foss-cell-right">{row.before_bytes} B</td>
                <td className="foss-cell foss-cell-right">{row.after_bytes} B</td>
                <td className="foss-cell foss-cell-right">{row.saved_pct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

export function ArchiveStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [staged, setStaged] = useState<Array<{ name: string; bytes_b64: string; size: number }>>([]);
  const [format, setFormat] = useState<'zip' | 'tar.gz' | 'fossbundle'>('zip');
  const [password, setPassword] = useState<string>('');
  const [archiveB64, setArchiveB64] = useState<string>('');
  const [loadedFmt, setLoadedFmt] = useState<'zip' | 'tar.gz' | 'fossbundle'>('zip');
  const [expectedHash, setExpectedHash] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [entries, setEntries] = useState<Array<{ name: string; size: number; sha256: string; bytes_b64: string }>>([]);

  const inspectLoadedArchive = async (b64: string, fmtKind: 'zip' | 'tar.gz' | 'fossbundle', name: string): Promise<void> => {
    const method = fmtKind === 'fossbundle' ? 'archive_unprotect' : 'archive_list';
    const res = await callApi(method, { bytes_b64: b64, password });
    if (res.ok && Array.isArray(res.entries)) {
      setEntries(res.entries as Array<{ name: string; size: number; sha256: string; bytes_b64: string }>);
      if (typeof res.archive_sha256 === 'string') setExpectedHash(res.archive_sha256);
      onStatus(`Inspected ${name} (${res.entries.length} entries)`);
    } else {
      onStatus(String(res.error || 'Archive inspection failed'), true);
    }
  };

  const addInputs = async (files: File[]): Promise<void> => {
    const first = files[0];
    if (files.length === 1 && first && /\.(zip|gz|tgz|fossbundle)$/i.test(first.name)) {
      const b64 = await fileToBase64(first);
      const detected: 'zip' | 'tar.gz' | 'fossbundle' = first.name.toLowerCase().endsWith('.fossbundle')
        ? 'fossbundle'
        : /\.(gz|tgz)$/i.test(first.name)
          ? 'tar.gz'
          : 'zip';
      setArchiveB64(b64);
      setLoadedFmt(detected);
      await inspectLoadedArchive(b64, detected, first.name);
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
        onStatus('Enter a password for AES-256-GCM .fossbundle encryption.', true);
        return;
      }
      const res = await callApi('archive_protect', { files: staged, password });
      if (res.ok && typeof res.bytes_b64 === 'string') {
        downloadBase64File('bundle.fossbundle', res.bytes_b64);
        onStatus(`Built AES-256-GCM .fossbundle (${String(res.size)} bytes)`);
      } else {
        onStatus(String(res.error || 'Failed to build encrypted bundle'), true);
      }
      return;
    }
    const res = await callApi('archive_create', { format, files: staged });
    if (res.ok && typeof res.bytes_b64 === 'string') {
      downloadBase64File(`archive.${format}`, res.bytes_b64);
      onStatus(`Built ${format.toUpperCase()} (${String(res.size)} bytes, SHA-256: ${String(res.sha256 || '').slice(0, 12)})`);
    } else {
      onStatus(String(res.error || 'Archive creation failed'), true);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker multiple label="Drop files to pack OR drop .zip / .tar.gz / .fossbundle to inspect, verify, convert & extract" onSelectFiles={(files) => void addInputs(files)} />
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Format">
          <select aria-label="Archive format" data-testid="archive.format" value={format} onChange={(ev) => setFormat(ev.target.value as 'zip' | 'tar.gz' | 'fossbundle')}>
            <option value="zip">ZIP (Deflate)</option>
            <option value="tar.gz">TAR.GZ</option>
            <option value="fossbundle">Encrypted .fossbundle (AES-256-GCM)</option>
          </select>
        </LabeledField>
        {format === 'fossbundle' || archiveB64 ? (
          <LabeledField label="Password">
            <input type="password" data-testid="archive.password" aria-label="Archive password" placeholder="Passphrase" value={password} onChange={(ev) => setPassword(ev.target.value)} />
          </LabeledField>
        ) : null}
        <button type="button" data-testid="archive.build_btn" className="ui-btn-primary" onClick={() => void buildArchive()}>Build Archive ({staged.length})</button>
        {archiveB64 ? (
          <>
            {loadedFmt === 'fossbundle' ? (
              <button type="button" data-testid="archive.unlock_btn" onClick={() => void inspectLoadedArchive(archiveB64, 'fossbundle', 'bundle.fossbundle')}>Unlock Bundle</button>
            ) : (
              <button type="button" data-testid="archive.convert_btn" onClick={async () => {
                const target = loadedFmt === 'tar.gz' ? 'zip' : 'tar.gz';
                const res = await callApi('archive_convert', { bytes_b64: archiveB64, to_format: target });
                if (res.ok && typeof res.bytes_b64 === 'string') {
                  downloadBase64File(`repacked.${target}`, res.bytes_b64);
                  onStatus(`Converted archive to ${target.toUpperCase()}`);
                } else {
                  onStatus(String(res.error || 'Archive conversion failed'), true);
                }
              }}>Convert to {loadedFmt === 'tar.gz' ? 'ZIP' : 'TAR.GZ'}</button>
            )}
            <LabeledField label="Expected SHA-256">
              <input type="text" data-testid="archive.expected_hash" aria-label="Expected SHA-256" placeholder="Paste SHA-256..." value={expectedHash} onChange={(ev) => setExpectedHash(ev.target.value)} className="ui-mono" />
            </LabeledField>
            <button type="button" data-testid="archive.verify_btn" onClick={async () => {
              const res = await callApi('archive_verify_sha256', { bytes_b64: archiveB64, expected_sha256: expectedHash });
              if (res.ok) onStatus(`SHA-256 ${res.matches ? 'verified matching' : 'mismatch'}: ${String(res.actual).slice(0, 16)}`);
              else onStatus(String(res.error || 'Checksum verification failed'), true);
            }}>Verify SHA-256</button>
          </>
        ) : null}
        {staged.length > 0 ? <button type="button" data-testid="archive.reset_btn" onClick={(): void => setConfirmClear(true)}>Clear Staged</button> : null} {/* noqa: 67 */}
      </div>
      {staged.length > 0 ? (
        <div className="foss-panel-section">
          <span className="foss-section-title">Staged Files ({staged.length})</span>
          <div className="foss-row-wrap">
            {staged.map((item, idx) => (
              <span key={`${item.name}-${idx}`} className="foss-badge ui-tabular">{item.name} ({item.size} B)</span>
            ))}
          </div>
        </div>
      ) : null}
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
  const [undoFilesText, setUndoFilesText] = useState<string>('');
  const [prefix, setPrefix] = useState<string>('');
  const [suffix, setSuffix] = useState<string>('');
  const [findStr, setFindStr] = useState<string>('');
  const [replaceStr, setReplaceStr] = useState<string>('');
  const [regexMode, setRegexMode] = useState<boolean>(false);
  const [caseMode, setCaseMode] = useState<string>('snake');
  const [numbered, setNumbered] = useState<boolean>(true);
  const [extOverride, setExtOverride] = useState<string>('');
  const [preview, setPreview] = useState<Array<{ original: string; target: string; collision: boolean }>>([]);
  const [collisions, setCollisions] = useState<number>(0);

  const buildSteps = (): Array<Record<string, unknown>> => {
    const steps: Array<Record<string, unknown>> = [];
    if (findStr) steps.push(regexMode ? { kind: 'regex', pattern: findStr, replace: replaceStr } : { kind: 'replace', find: findStr, replace: replaceStr });
    if (caseMode !== 'none') steps.push({ kind: 'case', mode: caseMode });
    if (prefix) steps.push({ kind: 'prefix', value: prefix });
    if (suffix) steps.push({ kind: 'suffix', value: suffix });
    if (extOverride.trim()) steps.push({ kind: 'extension', value: extOverride.trim() });
    if (numbered) steps.push({ kind: 'number', start: 1, pad: 2, position: 'prefix' });
    return steps;
  };

  const runPreview = async (): Promise<void> => {
    const files = filesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const res = await callApi('renamer_preview', { files, steps: buildSteps() });
    if (res.ok && Array.isArray(res.items)) {
      setPreview(res.items as Array<{ original: string; target: string; collision: boolean }>);
      setCollisions(Number(res.collisions ?? 0));
      onStatus(`Previewed ${res.items.length} filename(s), collisions: ${String(res.collisions ?? 0)}`);
    } else if (!res.ok) {
      onStatus(String(res.error || 'Rename preview error'), true);
    }
  };

  useEffect(() => {
    void runPreview();
  }, [filesText, prefix, suffix, findStr, replaceStr, regexMode, caseMode, numbered, extOverride]);

  const applyAndExport = async (scriptKind: 'sh' | 'ps1'): Promise<void> => {
    const files = filesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const res = await callApi('renamer_execute', { files, steps: buildSteps() });
    if (!res.ok) {
      onStatus(String(res.error || 'Execution blocked'), true);
      return;
    }
    setUndoFilesText(filesText);
    const items = (res.items as Array<{ target: string }>) || [];
    setFilesText(items.map((it) => it.target).join('\n'));
    const body = String(scriptKind === 'ps1' ? res.powershell_script : res.shell_script);
    downloadTextFile(`batch_rename.${scriptKind}`, body);
    onStatus(`Exported batch_rename.${scriptKind} and updated queue`);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        multiple
        label="Drop files to populate batch rename queue (or edit list below)"
        onSelectFiles={(files) => setFilesText(files.map((item) => item.name).join('\n'))}
      />
      <div className="foss-form-grid">
        <LabeledField label="Preset">
          <select aria-label="Rename preset" data-testid="renamer.preset" defaultValue="" onChange={(ev) => {
            if (ev.target.value === 'clean_snake') { setCaseMode('snake'); setNumbered(false); setPrefix(''); }
            if (ev.target.value === 'sequential') { setCaseMode('lower'); setNumbered(true); setPrefix(''); }
            if (ev.target.value === 'date_prefix') { setPrefix('2026-12-30_'); setNumbered(false); }
          }}>
            <option value="">Custom Pipeline</option>
            <option value="clean_snake">Clean Snake Case</option>
            <option value="sequential">Numbered Sequence</option>
            <option value="date_prefix">Dated Prefix</option>
          </select>
        </LabeledField>
        <LabeledField label="Prefix"><input type="text" data-testid="renamer.prefix" placeholder="Prefix" value={prefix} onChange={(ev) => setPrefix(ev.target.value)} /></LabeledField>
        <LabeledField label="Suffix"><input type="text" data-testid="renamer.suffix" placeholder="Suffix" value={suffix} onChange={(ev) => setSuffix(ev.target.value)} /></LabeledField>
        <LabeledField label="Find"><input type="text" data-testid="renamer.find" placeholder="Find / regex" value={findStr} onChange={(ev) => setFindStr(ev.target.value)} /></LabeledField>
        <LabeledField label="Replace"><input type="text" data-testid="renamer.replace" placeholder="Replacement" value={replaceStr} onChange={(ev) => setReplaceStr(ev.target.value)} /></LabeledField>
        <LabeledField label="Extension"><input type="text" data-testid="renamer.ext" placeholder=".ext" value={extOverride} onChange={(ev) => setExtOverride(ev.target.value)} /></LabeledField>
        <LabeledField label="Case">
          <select aria-label="Case transform" data-testid="renamer.case" value={caseMode} onChange={(ev) => setCaseMode(ev.target.value)}>
            <option value="none">Keep Case</option>
            <option value="snake">snake_case</option>
            <option value="kebab">kebab-case</option>
            <option value="lower">lowercase</option>
            <option value="upper">UPPERCASE</option>
          </select>
        </LabeledField>
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <label className="foss-row-wrap" style={{ minHeight: 'var(--ctl-min)' }}>
            <input type="checkbox" data-testid="renamer.regex_mode" checked={regexMode} onChange={(ev) => setRegexMode(ev.target.checked)} />
            <span>Regex</span>
          </label>
          <label className="foss-row-wrap" style={{ minHeight: 'var(--ctl-min)' }}>
            <input type="checkbox" data-testid="renamer.numbered" checked={numbered} onChange={(ev) => setNumbered(ev.target.checked)} />
            <span>Numbering</span>
          </label>
        </div>
      </div>
      <div className="foss-row-wrap">
        <button type="button" data-testid="renamer.exec_ps1_btn" className="ui-btn-primary" disabled={collisions > 0} onClick={() => void applyAndExport('ps1')}>
          <ActionGlyph name="download" size={14} /><span>Execute & Export PS1</span>
        </button>
        <button type="button" data-testid="renamer.exec_sh_btn" disabled={collisions > 0} onClick={() => void applyAndExport('sh')}>Export Shell Script (.sh)</button>
        <button type="button" data-testid="renamer.sort_btn" onClick={async () => {
          const res = await callApi('renamer_sort_timeline', { files: filesText.split(/\r?\n/).filter(Boolean) });
          if (res.ok && Array.isArray(res.files)) setFilesText((res.files as string[]).join('\n'));
        }}>Sort A-Z</button>
        {undoFilesText ? (
          <button type="button" data-testid="renamer.undo_btn" onClick={() => { setFilesText(undoFilesText); setUndoFilesText(''); onStatus('Reverted batch rename list'); }}>
            Undo Queue
          </button>
        ) : null}
      </div>
      <div className="foss-split-grid">
        <textarea data-testid="renamer.input" aria-label="Original filenames" className="ui-mono" value={filesText} onChange={(ev) => setFilesText(ev.target.value)} />
        <div className="foss-panel" style={{ border: 'var(--ui-border-w) solid var(--ui-border)', borderRadius: 'var(--ui-radius-lg)', overflow: 'hidden', background: 'var(--ui-surface)' }}>
          <table className="foss-table ui-mono">
            <thead>
              <tr>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Original</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Result</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((row, idx) => (
                <tr key={`${row.original}-${idx}`} style={{ color: row.collision ? 'var(--ui-danger)' : undefined }}>
                  <td className="foss-cell">{row.original}</td>
                  <td className="foss-cell">{row.target}{row.collision ? ' (COLLISION)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
