import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { exportPlaylistText, parsePlaylistText, type PlaylistTrack } from '../../lib/browser/mediaPlaylistPdfSvg';
import { downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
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
    <ToolWorkspace toolId="playlist" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'import' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone
            accept=".m3u,.m3u8,.pls,.xspf,.csv,.json,.txt"
            label="Drop M3U, M3U8, PLS, XSPF, CSV, or JSON playlist file"
            onSelectFile={async (file) => {
              const txt = await file.text();
              setRawText(txt);
              handleParse(txt, file.name.split('.').pop() || 'm3u8');
            }}
          />
          <textarea value={rawText} onChange={(e) => setRawText(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Playlist source text" data-testid="playlist.input" />
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="playlist.parse_btn" onClick={() => handleParse()}>
              Parse Tracklist
            </button>
          </div>
        </div>
      ) : (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <span {...stylex.props(fossStyles.badge)}>{tracks.length} tracks</span>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" data-testid="playlist.dedupe_btn" {...stylex.props(fossStyles.btn)} onClick={dedupeTracks}>Deduplicate</button>
              <button type="button" data-testid="playlist.sort_btn" {...stylex.props(fossStyles.btn)} onClick={() => setTracks((p) => [...p].sort((a, b) => a.title.localeCompare(b.title)))}>Sort Title A-Z</button>
              {undoTracks ? <button type="button" data-testid="playlist.undo_btn" {...stylex.props(fossStyles.btn)} onClick={() => { setTracks(undoTracks); setUndoTracks(null); }}>Undo Remove</button> : null}
              <select data-testid="playlist.export_fmt" value={exportFmt} onChange={(e) => setExportFmt(e.target.value)} aria-label="Export playlist format" {...stylex.props(fossStyles.input)}>
                <option value="m3u8">M3U8</option>
                <option value="pls">PLS</option>
                <option value="xspf">XSPF XML</option>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
              <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="playlist.export_btn" onClick={() => downloadText(output, `playlist.${exportFmt}`)}>
                Download .{exportFmt}
              </button>
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            {tracks.map((tr, idx) => (
              <div key={`${tr.title}-${idx}`} {...stylex.props(fossStyles.rowBetween)}>
                <span>{idx + 1}. <strong>{tr.title}</strong> {tr.artist ? `- ${tr.artist}` : ''}</span>
                <button
                  type="button"
                  data-testid={`playlist.remove_${idx}`}
                  {...stylex.props(fossStyles.btn)}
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
    </ToolWorkspace>
  );
}
