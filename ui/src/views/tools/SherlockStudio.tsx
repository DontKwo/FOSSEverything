import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { callApi, downloadText, isTauriDesktop } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface SiteTarget {
  site: string;
  profileUrl: (user: string) => string;
  apiCheckUrl?: (user: string) => string;
}

const PUBLIC_PLATFORMS: readonly SiteTarget[] = [
  { site: 'GitHub', profileUrl: (u) => `https://github.com/${u}`, apiCheckUrl: (u) => `https://api.github.com/users/${encodeURIComponent(u)}` },
  { site: 'Reddit', profileUrl: (u) => `https://www.reddit.com/user/${u}`, apiCheckUrl: (u) => `https://www.reddit.com/user/${encodeURIComponent(u)}/about.json` },
  { site: 'GitLab', profileUrl: (u) => `https://gitlab.com/${u}`, apiCheckUrl: (u) => `https://gitlab.com/api/v4/users?username=${encodeURIComponent(u)}` },
  { site: 'Dev.to', profileUrl: (u) => `https://dev.to/${u}`, apiCheckUrl: (u) => `https://dev.to/api/users/by_username?url=${encodeURIComponent(u)}` },
  { site: 'PyPI', profileUrl: (u) => `https://pypi.org/user/${u}/` },
  { site: 'npm', profileUrl: (u) => `https://www.npmjs.com/~${u}` },
  { site: 'HackerNews', profileUrl: (u) => `https://news.ycombinator.com/user?id=${u}`, apiCheckUrl: (u) => `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(u)}.json` },
  { site: 'Lichess', profileUrl: (u) => `https://lichess.org/@/${u}`, apiCheckUrl: (u) => `https://lichess.org/api/user/${encodeURIComponent(u)}` },
  { site: 'Chess.com', profileUrl: (u) => `https://www.chess.com/member/${u}`, apiCheckUrl: (u) => `https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}` },
  { site: 'Mastodon.social', profileUrl: (u) => `https://mastodon.social/@${u}` },
  { site: 'Keybase', profileUrl: (u) => `https://keybase.io/${u}` },
  { site: 'HuggingFace', profileUrl: (u) => `https://huggingface.co/${u}` },
];

interface CheckRow {
  site: string;
  url: string;
  status: 'taken' | 'available' | 'open_tab';
}

export default function SherlockStudio(): React.ReactElement {
  const [username, setUsername] = useState<string>('dontkwo');
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [rows, setRows] = useState<CheckRow[]>([]);
  const [status, setStatus] = useState<string>('Enter a username to check public APIs & profile links (network prompt before requests).');

  const runSearch = async (): Promise<void> => {
    setConfirmOpen(false);
    setBusy(true);
    setStatus(`Checking public endpoints for "${username}"...`);
    try {
      if (isTauriDesktop()) {
        const res = await callApi('sherlock_search', { username });
        if (res.ok && Array.isArray(res.results)) {
          setRows(res.results as CheckRow[]);
          setStatus(`Desktop Sherlock checked ${(res.results as CheckRow[]).length} platforms.`);
          return;
        }
      }
      const next: CheckRow[] = [];
      for (const plat of PUBLIC_PLATFORMS) {
        const url = plat.profileUrl(username);
        if (!plat.apiCheckUrl) {
          next.push({ site: plat.site, url, status: 'open_tab' });
          continue;
        }
        try {
          const resp = await fetch(plat.apiCheckUrl(username));
          if (resp.status === 404) {
            next.push({ site: plat.site, url, status: 'available' });
          } else if (resp.ok) {
            const txt = await resp.text();
            const isEmpty = txt === 'null' || txt === '[]';
            next.push({ site: plat.site, url, status: isEmpty ? 'available' : 'taken' });
          } else {
            next.push({ site: plat.site, url, status: 'open_tab' });
          }
        } catch {
          next.push({ site: plat.site, url, status: 'open_tab' });
        }
      }
      setRows(next);
      setStatus(`Checked ${next.length} public developer/community endpoints.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolWorkspace toolId="sherlock">
      <div {...stylex.props(fossStyles.rowWrap)}>
        <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" {...stylex.props(fossStyles.input)} data-testid="sherlock.username" />
        <button type="button" disabled={busy || !username.trim()} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="sherlock.search_btn" onClick={() => setConfirmOpen(true)}>
          {busy ? 'Checking...' : 'Check Public Availability'}
        </button>
        {rows.length > 0 ? (
          <button type="button" data-testid="sherlock.export_btn" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(JSON.stringify(rows, null, 2), `sherlock_${username}.json`, 'application/json')}>
            Export JSON
          </button>
        ) : null}
      </div>

      <span {...stylex.props(fossStyles.muted)}>{status}</span>

      {rows.length > 0 ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="sherlock.results">
          {rows.map((r) => (
            <div key={r.site} {...stylex.props(fossStyles.rowBetween)}>
              <span><strong>{r.site}</strong>: <a data-testid={`sherlock.link_${r.site.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`} href={r.url} target="_blank" rel="noopener noreferrer">{r.url}</a></span>
              <span {...stylex.props(fossStyles.badge, r.status === 'available' ? fossStyles.badgeAccent : r.status === 'taken' ? fossStyles.badgeWarn : undefined)}>
                {r.status === 'available' ? 'Available' : r.status === 'taken' ? 'Exists / Taken' : 'Open Profile Link'}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {confirmOpen ? (
        <ConfirmDialog
          open={true}
          title="Confirm Public Username Check"
          message={`Query public profile APIs for handle "${username}"?`}
          confirmLabel="Run Search"
          onConfirm={() => void runSearch()}
          onCancel={() => setConfirmOpen(false)}
        />
      ) : null}
    </ToolWorkspace>
  );
}
