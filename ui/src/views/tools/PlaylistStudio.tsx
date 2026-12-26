import React, { useState } from 'react';
import { FileDropTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { exportPlaylistText, parsePlaylistText, type PlaylistTrack } from '../../lib/browser/mediaPlaylistPdfSvg';
import { downloadText } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'import', label: 'Import / Paste' },
  { id: 'tracks', label: 'Tracklist & Export' },
];

export default function PlaylistStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('import');
  const [rawText, setRawText] = useState<string>(
    '#EXTM3U\n#EXTINF:215,Kraftwerk - Autobahn\nhttps://example.org/autobahn.mp3\n#EXTINF:198,Wendy Carlos - Switched-On Bach\nhttps://example.org/bach.mp3\n',
  );
  const [tracks, setTracks] = useState<PlaylistTrack[]>(() => parsePlaylistText('#EXTM3U\n#EXTINF:215,Kraftwerk - Autobahn\n#EXTINF:198,Wendy Carlos - Switched-On Bach\n', 'm3u8'));
  const [undoTracks, setUndoTracks] = useState<PlaylistTrack[] | null>(null);
  const [exportFmt, setExportFmt] = useState<string>('m3u8');

  const handleParse = (text: string = rawText, hint: string = 'm3u8'): void => {
    setTracks(parsePlaylistText(text, hint));
    setTab('tracks');
  };

  const dedupeTracks = (): void => {
    const seen = new Set<string>();
    setTracks((prev) =>
      prev.filter((t) => {
        const key = `${t.artist.toLowerCase()}::${t.title.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    );
  };

  const output = exportPlaylistText(tracks, exportFmt);

  return (
    <ToolPageTemplate toolId="playlist" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'import' ? (
        <div className="workbench-body">
          <FileDropTemplate
            accept=".m3u,.m3u8,.pls,.xspf,.csv,.json,.txt"
            title="Drop M3U, M3U8, PLS, XSPF, CSV, or JSON playlist file"
            testId="playlist.dropzone"
            onFiles={async (fl) => {
              const file = fl[0];
              if (!file) return;
              const txt = await file.text();
              setRawText(txt);
              handleParse(txt, file.name.split('.').pop() || 'm3u8');
            }}
          />
          <textarea value={rawText} onChange={(e) => setRawText(e.target.value)} className="foss-textarea" aria-label="Playlist source text" data-testid="playlist.input" />
          <div>
            <button type="button" className="btn btn-primary btn-sm" data-testid="playlist.parse_btn" onClick={() => handleParse()}>
              Parse Tracklist
            </button>
          </div>
        </div>
      ) : (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <span className="badge">{tracks.length} tracks</span>
            <div className="topbar-right">
              <button type="button" data-testid="playlist.dedupe_btn" className="btn btn-sm" onClick={dedupeTracks}>Deduplicate</button>
              <button type="button" data-testid="playlist.sort_btn" className="btn btn-sm" onClick={() => setTracks((p) => [...p].sort((a, b) => a.title.localeCompare(b.title)))}>Sort A-Z</button>
              {undoTracks ? <button type="button" data-testid="playlist.undo_btn" className="btn btn-sm" onClick={() => { setTracks(undoTracks); setUndoTracks(null); }}>Undo Remove</button> : null}
              <select data-testid="playlist.export_fmt" value={exportFmt} onChange={(e) => setExportFmt(e.target.value)} aria-label="Export playlist format" className="select select-sm">
                <option value="m3u8">M3U8</option>
                <option value="pls">PLS</option>
                <option value="xspf">XSPF XML</option>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
              <button type="button" className="btn btn-primary btn-sm" data-testid="playlist.export_btn" onClick={() => downloadText(output, `playlist.${exportFmt}`)}>
                Download .{exportFmt}
              </button>
            </div>
          </div>

          <div className="card">
            {tracks.map((tr, idx) => (
              <div key={`${tr.title}-${idx}`} className="editor-pane-header">
                <span>{idx + 1}. <strong>{tr.title}</strong> {tr.artist ? `- ${tr.artist}` : ''}</span>
                <button
                  type="button"
                  data-testid={`playlist.remove_${idx}`}
                  className="btn btn-sm"
                  onClick={() => {
                    setUndoTracks(tracks);
                    setTracks((p) => p.filter((_, k) => k !== idx));
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </ToolPageTemplate>
  );
}
