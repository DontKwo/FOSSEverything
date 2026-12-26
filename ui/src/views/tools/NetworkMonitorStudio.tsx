import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from '@dontkwo/astryx-ui';
import { ToolPageTemplate, type TemplateTab } from '../../templates';
import { callApi, formatBytes, isTauriDesktop } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'live', label: 'Telemetry & Sockets' },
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
    <ToolPageTemplate toolId="network_monitor" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="editor-pane-header toolbar-bar">
        <div className="topbar-left">
          <span className="badge">Status: {typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}</span>
          {navConn?.effectiveType ? <span className="badge">Link: {navConn.effectiveType} (~{navConn.downlink ?? '?'} Mbps, RTT {navConn.rtt ?? '?'} ms)</span> : null}
        </div>
        <div className="topbar-right">
          <button type="button" data-testid="network.refresh_btn" className="btn btn-sm" onClick={refreshTimings}>Refresh Timings</button>
          {isTauriDesktop() ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="desktop.probe_btn"
              onClick={async () => {
                const r = await callApi('network_stats', {});
                setDesktopConns(JSON.stringify(r, null, 2));
              }}
            >
              Poll Desktop OS Sockets
            </button>
          ) : null}
        </div>
      </div>

      {tab === 'live' ? (
        <div className="card">
          <strong>Browser Resource Timing Waterfall ({resources.length} entries)</strong>
          {resources.length === 0 ? (
            <span className="tile-desc">No external resource requests recorded on this offline workspace.</span>
          ) : (
            resources.map((r, i) => (
              <div key={`${r.name}-${i}`} className="editor-pane-header">
                <span>[{r.type}] {r.name}</span>
                <span className="font-mono">{r.durationMs} ms ({formatBytes(r.size)})</span>
              </div>
            ))
          )}
          {desktopConns ? <textarea readOnly data-testid="network.desktop_sockets" value={desktopConns} className="foss-textarea" aria-label="Desktop socket table" /> : null}
        </div>
      ) : (
        <div className="card">
          <div className="topbar-left" style={{ width: '100%' }}>
            <input type="text" data-testid="network.ping_input" value={pingUrl} onChange={(e) => setPingUrl(e.target.value)} aria-label="Endpoint URL" className="input input-sm" style={{ flex: 1 }} />
            <button type="button" disabled={loading} data-testid="network.ping_btn" className="btn btn-primary btn-sm" onClick={() => setConfirmKind('ping')}>{loading ? 'Running...' : 'Test HTTPS Latency (Uses Network)'}</button>
          </div>
          <div className="topbar-left" style={{ width: '100%' }}>
            <input type="text" data-testid="network.dns_input" value={dnsDomain} onChange={(e) => setDnsDomain(e.target.value)} aria-label="Domain for DNS query" className="input input-sm" style={{ flex: 1 }} />
            <button type="button" disabled={loading} data-testid="network.dns_btn" className="btn btn-sm" onClick={() => setConfirmKind('dns')}>{loading ? 'Running...' : 'DoH DNS Lookup (Uses Network)'}</button>
          </div>
          {probeOutput ? <textarea readOnly data-testid="network.probe_output" value={probeOutput} className="foss-textarea" aria-label="Network probe output" /> : null}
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
    </ToolPageTemplate>
  );
}
