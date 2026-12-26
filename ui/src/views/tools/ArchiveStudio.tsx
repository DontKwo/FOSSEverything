import React, { useState } from 'react';
import { ConfirmDialog, NumericField } from '@dontkwo/astryx-ui';
import { FileDropTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { createZipFromFiles, inspectZipBytes } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { downloadBytes, formatBytes } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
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
  const [status, setStatus] = useState<string>('Ready');

  const inspectFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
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

  const queuePackFiles = async (files: FileList): Promise<void> => {
    const nextItems: { name: string; bytes: Uint8Array }[] = [];
    for (const file of Array.from(files)) {
      nextItems.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    setPackFiles((p) => [...p, ...nextItems]);
    setStatus(`Queued ${nextItems.length} file(s).`);
  };

  const buildZip = async (): Promise<void> => {
    if (packFiles.length === 0) return;
    const { bytes, sha256: digest } = await createZipFromFiles(packFiles, level);
    setSha256(digest);
    downloadBytes(bytes, 'fosseverything_bundle.zip', 'application/zip');
    setStatus(`Created ZIP bundle (${formatBytes(bytes.byteLength)}) at Deflate level ${level}.`);
  };

  return (
    <ToolPageTemplate toolId="archive" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="editor-pane-header toolbar-bar">
        <span className="tile-desc" data-testid="archive.status">{status}</span>
        {sha256 ? <span className="badge font-mono" data-testid="archive.sha256">SHA-256: {sha256}</span> : null}
      </div>

      {tab === 'inspect' ? (
        <div className="workbench-body">
          <FileDropTemplate
            accept=".zip"
            title="Drop a ZIP archive to list entries, verify SHA-256 & extract files"
            compact={entries.length > 0}
            testId="archive.inspect_dropzone"
            onFiles={(fl) => void inspectFiles(fl)}
          />
          {entries.length > 0 ? (
            <div className="card" data-testid="archive.entries">
              {entries.map((entry, entryIdx) => (
                <div key={entry.name} className="editor-pane-header">
                  <span>{entry.name} <span className="tile-desc">({formatBytes(entry.size)})</span></span>
                  {!entry.name.endsWith('/') && rawMap[entry.name] ? (
                    <button type="button" data-testid={`archive.extract_${entryIdx}`} className="btn btn-sm" onClick={() => downloadBytes(rawMap[entry.name], entry.name.split('/').pop() || 'file.bin')}>
                      Extract
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <NumericField id="archive.level" ariaLabel="Compression Level (0-9)" value={level} min={0} max={9} onChange={setLevel} />
            <div className="topbar-right">
              <button type="button" disabled={packFiles.length === 0} className="btn btn-primary btn-sm" data-testid="archive.create_btn" onClick={() => void buildZip()}>
                Pack {packFiles.length} File(s) into ZIP
              </button>
              {packFiles.length > 0 ? (
                <button type="button" data-testid="archive.clear_btn" className="btn btn-sm" onClick={() => setConfirmClear(true)}>Clear Queue</button>
              ) : null}
              {undoFiles ? (
                <button type="button" data-testid="archive.undo_btn" className="btn btn-sm" onClick={() => { setPackFiles(undoFiles); setUndoFiles(null); }}>Undo Restore</button>
              ) : null}
            </div>
          </div>
          <FileDropTemplate
            title="Drop files here to add them to your ZIP archive queue"
            multiple={true}
            compact={packFiles.length > 0}
            testId="archive.pack_dropzone"
            onFiles={(fl) => void queuePackFiles(fl)}
          />
          {packFiles.length > 0 ? (
            <div className="card">
              {packFiles.map((f, i) => (
                <div key={`${f.name}-${i}`} className="editor-pane-header">
                  <span>{f.name} ({formatBytes(f.bytes.byteLength)})</span>
                  <button
                    type="button"
                    data-testid={`archive.remove_${i}`}
                    className="btn btn-sm"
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
    </ToolPageTemplate>
  );
}
