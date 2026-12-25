import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { createZipFromFiles, inspectZipBytes } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'inspect', label: 'Inspect & Extract ZIP' },
  { id: 'create', label: 'Create ZIP Bundle' },
];

export default function ArchiveStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('inspect');
  const [entries, setEntries] = useState<Array<{ name: string; size: number }>>([]);
  const [rawMap, setRawMap] = useState<Record<string, Uint8Array>>({});
  const [sha256, setSha256] = useState<string>('');
  const [packFiles, setPackFiles] = useState<{ name: string; bytes: Uint8Array }[]>([]);
  const [undoFiles, setUndoFiles] = useState<{ name: string; bytes: Uint8Array }[] | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [level, setLevel] = useState<number>(6);
  const [status, setStatus] = useState<string>('Drop a ZIP archive to inspect & extract files, or pack files into a ZIP bundle locally.');

  const inspectFile = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await inspectZipBytes(bytes);
    if (res.ok && Array.isArray(res.entries)) {
      setEntries(res.entries as Array<{ name: string; size: number }>);
      setRawMap((res.rawEntries as Record<string, Uint8Array>) || {});
      setSha256(String(res.sha256 || ''));
      setStatus(`Loaded ${file.name} (${res.entries.length} member(s)).`);
    } else {
      setStatus(String(res.error || 'Could not inspect archive.'));
    }
  };

  const queuePackFile = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    setPackFiles((p) => [...p, { name: file.name, bytes }]);
    setStatus(`Queued ${file.name} (${formatBytes(bytes.byteLength)}).`);
  };

  const buildZip = async (): Promise<void> => {
    if (packFiles.length === 0) return;
    const { bytes, sha256: digest } = await createZipFromFiles(packFiles, level);
    setSha256(digest);
    downloadBytes(bytes, 'fosseverything_bundle.zip', 'application/zip');
    setStatus(`Created ZIP bundle (${formatBytes(bytes.byteLength)}) with Deflate level ${level}.`);
  };

  return (
    <ToolWorkspace toolId="archive" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <span {...stylex.props(fossStyles.muted)} data-testid="archive.status">{status}</span>
      {sha256 ? <span {...stylex.props(fossStyles.badge, fossStyles.mono)} data-testid="archive.sha256">SHA-256: {sha256}</span> : null}

      {tab === 'inspect' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone accept=".zip" label="Drop a ZIP archive to list entries, verify SHA-256 & extract files" onSelectFile={(f) => void inspectFile(f)} />
          {entries.length > 0 ? (
            <div {...stylex.props(fossStyles.surfaceCard)} data-testid="archive.entries">
              {entries.map((entry, entryIdx) => (
                <div key={entry.name} {...stylex.props(fossStyles.rowBetween)}>
                  <span>{entry.name} <span {...stylex.props(fossStyles.muted)}>({formatBytes(entry.size)})</span></span>
                  {!entry.name.endsWith('/') && rawMap[entry.name] ? (
                    <button type="button" data-testid={`archive.extract_${entryIdx}`} {...stylex.props(fossStyles.btn)} onClick={() => downloadBytes(rawMap[entry.name], entry.name.split('/').pop() || 'file.bin')}>
                      Extract
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone label="Drop files here to add them to your ZIP archive queue" onSelectFile={(f) => void queuePackFile(f)} />
          <div {...stylex.props(fossStyles.rowWrap)}>
            <NumericField id="archive.level" ariaLabel="Compression Level (0-9)" value={level} min={0} max={9} onChange={setLevel} />
            <button type="button" disabled={packFiles.length === 0} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="archive.create_btn" onClick={() => void buildZip()}>
              Pack {packFiles.length} File(s) into ZIP
            </button>
            {packFiles.length > 0 ? (
              <button type="button" data-testid="archive.clear_btn" {...stylex.props(fossStyles.btn)} onClick={() => setConfirmClear(true)}>Clear Queue</button>
            ) : null}
            {undoFiles ? (
              <button type="button" data-testid="archive.undo_btn" {...stylex.props(fossStyles.btn)} onClick={() => { setPackFiles(undoFiles); setUndoFiles(null); }}>Undo Restore</button>
            ) : null}
          </div>
          {packFiles.length > 0 ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              {packFiles.map((f, i) => (
                <div key={`${f.name}-${i}`} {...stylex.props(fossStyles.rowBetween)}>
                  <span>{f.name} ({formatBytes(f.bytes.byteLength)})</span>
                  <button
                    type="button"
                    data-testid={`archive.remove_${i}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => {
                      setUndoFiles(packFiles);
                      setPackFiles((p) => p.filter((_, k) => k !== i));
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <ConfirmDialog
            open={confirmClear}
            title="Clear Archive Queue"
            message={`Remove all ${packFiles.length} queued file(s) from the ZIP bundle list?`}
            confirmLabel="Clear Queue"
            onConfirm={() => {
              setUndoFiles(packFiles);
              setPackFiles([]);
              setConfirmClear(false);
            }}
            onCancel={() => setConfirmClear(false)}
          />
        </div>
      )}
    </ToolWorkspace>
  );
}
