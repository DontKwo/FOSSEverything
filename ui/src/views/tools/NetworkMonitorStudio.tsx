import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { callApi, formatBytes, isTauriDesktop } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'live', label: 'Browser Telemetry & Timing' },
  { id: 'probe', label: 'HTTP Latency & DoH DNS' },
];

export default function NetworkMonitorStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('live');
  const [resources, setResources] = useState<Array<{ name: string; durationMs: number; size: number; type: string }>>([]);
  const [pingUrl, setPingUrl] = useState<string>('https://api.github.com/zen');
  const [dnsDomain, setDnsDomain] = useState<string>('example.org');
  const [probeOutput, setProbeOutput] = useState<string>('');
  const [desktopConns, setDesktopConns] = useState<string>('');
  const [confirmKind, setConfirmKind] = useState<'ping' | 'dns' | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshTimings = (): void => {
    if (typeof performance === 'undefined') return;
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    setResources(
      entries.slice(-30).map((e) => ({
        name: e.name.split('/').slice(-2).join('/') || e.name,
        durationMs: Math.round(e.duration),
        size: e.transferSize || e.encodedBodySize || 0,
        type: e.initiatorType || 'other',
      })),
    );
  };

  useEffect(() => {
    refreshTimings();
  }, []);

  const navConn = typeof navigator !== 'undefined' ? (navigator as unknown as { connection?: { effectiveType?: string; downlink?: number; rtt?: number } }).connection : undefined;

  const runNetworkProbe = async (): Promise<void> => {
    const kind = confirmKind;
    setConfirmKind(null);
    setLoading(true);
    setProbeOutput('Sending network request...');
    const t0 = performance.now();
    try {
      if (kind === 'ping') {
        const res = await fetch(pingUrl, { method: 'GET' });
        const dt = Math.round(performance.now() - t0);
        setProbeOutput(`GET ${pingUrl}\nStatus: ${res.status} ${res.statusText}\nRound-trip latency: ${dt} ms`);
      } else if (kind === 'dns') {
        const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(dnsDomain)}&type=A`, {
          headers: { accept: 'application/dns-json' },
        });
        const data = await res.json();
        setProbeOutput(JSON.stringify(data, null, 2));
      }
    } catch (err) {
      setProbeOutput(`Request failed (or blocked by target CORS): ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ToolWorkspace toolId="network_monitor" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowWrap)}>
        <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Status: {typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}</span>
        {navConn?.effectiveType ? <span {...stylex.props(fossStyles.badge)}>Link: {navConn.effectiveType} (~{navConn.downlink ?? '?'} Mbps, RTT {navConn.rtt ?? '?'} ms)</span> : null}
        <button type="button" data-testid="network.refresh_btn" {...stylex.props(fossStyles.btn)} onClick={refreshTimings}>Refresh Timings</button>
        {isTauriDesktop() ? (
          <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="desktop.probe_btn" onClick={async () => {
            const r = await callApi('network_stats', {});
            setDesktopConns(JSON.stringify(r, null, 2));
          }}>
            Poll Desktop OS Sockets
          </button>
        ) : null}
      </div>

      {tab === 'live' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Browser Resource Timing Waterfall ({resources.length} entries)</strong>
          {resources.length === 0 ? (
            <span {...stylex.props(fossStyles.muted)}>No external resource requests recorded on this single-file page.</span>
          ) : (
            resources.map((r, i) => (
              <div key={`${r.name}-${i}`} {...stylex.props(fossStyles.rowBetween)}>
                <span>[{r.type}] {r.name}</span>
                <span {...stylex.props(fossStyles.mono)}>{r.durationMs} ms ({formatBytes(r.size)})</span>
              </div>
            ))
          )}
          {desktopConns ? <textarea readOnly data-testid="network.desktop_sockets" value={desktopConns} {...stylex.props(fossStyles.codeArea)} aria-label="Desktop socket table" /> : null}
        </div>
      ) : (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="network.ping_input" value={pingUrl} onChange={(e) => setPingUrl(e.target.value)} aria-label="Endpoint URL" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <button type="button" disabled={loading} data-testid="network.ping_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => setConfirmKind('ping')}>{loading ? 'Running...' : 'Test HTTPS Latency (Uses Network)'}</button>
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="network.dns_input" value={dnsDomain} onChange={(e) => setDnsDomain(e.target.value)} aria-label="Domain for DNS query" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
            <button type="button" disabled={loading} data-testid="network.dns_btn" {...stylex.props(fossStyles.btn)} onClick={() => setConfirmKind('dns')}>{loading ? 'Running...' : 'DoH DNS Lookup (Uses Network)'}</button>
          </div>
          {probeOutput ? <textarea readOnly data-testid="network.probe_output" value={probeOutput} {...stylex.props(fossStyles.codeArea)} aria-label="Network probe output" /> : null}
        </div>
      )}

      {confirmKind ? (
        <ConfirmDialog
          open={true}
          title="Confirm External Network Request"
          message={confirmKind === 'ping' ? `Send GET latency probe to ${pingUrl}?` : `Query Cloudflare DoH A record for ${dnsDomain}?`}
          confirmLabel="Send Request"
          onConfirm={() => void runNetworkProbe()}
          onCancel={() => setConfirmKind(null)}
        />
      ) : null}
    </ToolWorkspace>
  );
}
