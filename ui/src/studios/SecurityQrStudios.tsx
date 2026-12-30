import React, { useEffect, useState } from 'react';
import { ConfirmDialog, LabeledField, RubberBandScroll, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { callApi, copyTextSafe, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';
import { THEME_PRESETS } from '../lib/themes';

export function MetadataStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [tags, setTags] = useState<Record<string, string>>({});

  const inspectFile = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    setFileName(picked.name);
    const b64 = await fileToBase64(picked);
    setFileB64(b64);
    const res = await callApi('metadata_inspect', { bytes_b64: b64, filename: picked.name });
    if (res.ok && res.tags && typeof res.tags === 'object') {
      setTags(res.tags as Record<string, string>);
      onStatus(`Inspected metadata for ${picked.name}`);
    } else {
      setTags({});
      onStatus(String(res.error || 'Metadata inspection failed'), true);
    }
  };

  const stripAndSave = async (): Promise<void> => {
    if (!fileB64) {
      onStatus('Load a file first.', true);
      return;
    }
    const res = await callApi('metadata_strip', { bytes_b64: fileB64, filename: fileName });
    if (res.ok && typeof res.bytes_b64 === 'string') {
      const ext = typeof res.ext === 'string' ? res.ext : fileName.split('.').pop() || 'bin';
      downloadBase64File(deriveOutputName(fileName, 'sanitized', ext), res.bytes_b64);
      onStatus(`Stripped metadata (${String(res.before_bytes)} to ${String(res.after_bytes)} bytes)`);
    } else {
      onStatus(String(res.error || 'Metadata strip failed'), true);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker label="Drop image, PDF, or Office file to inspect and strip identifying metadata" fileName={fileName} onSelectFiles={(files) => void inspectFile(files)} />
      <div className="foss-row-wrap">
        <button type="button" data-testid="metadata.strip_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void stripAndSave()}>Strip Metadata & Save Copy</button>
        {Object.keys(tags).length > 0 ? (
          <>
            <button type="button" data-testid="metadata.copy_btn" onClick={() => { void copyTextSafe(JSON.stringify(tags, null, 2)); onStatus('Copied metadata tags JSON'); }}>Copy JSON</button>
            <button type="button" data-testid="metadata.export_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, 'metadata', 'json'), JSON.stringify(tags, null, 2), 'application/json')}>Export Sidecar JSON</button>
          </>
        ) : null}
      </div>
      {Object.keys(tags).length > 0 ? (
        <table className="foss-table ui-mono">
          <tbody>
            {Object.entries(tags).map(([key, val]) => (
              <tr key={key}>
                <td className="foss-cell" style={{ color: 'var(--ui-muted)' }}>{key}</td>
                <td className="foss-cell ui-selectable-text" style={{ wordBreak: 'break-all' }}>{val}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

export function DataBrokersStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [summary, setSummary] = useState<{ total_brokers?: number; email_brokers?: number; major_brokers?: number; laws?: Array<{ id: string; label: string }> }>({});
  const [brokers, setBrokers] = useState<Array<{ id: string; name: string; email: string; tier: string; rights_url: string }>>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [tierFilter, setTierFilter] = useState<'all' | 'Major' | 'Standard'>('all');
  const [includeBusiness, setIncludeBusiness] = useState<boolean>(false);
  const [showAllDrafts, setShowAllDrafts] = useState<boolean>(false);
  const [query, setQuery] = useState<string>('');
  const [jurisdiction, setJurisdiction] = useState<string>('ccpa');
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [drafts, setDrafts] = useState<Array<{ broker_id: string; broker_name: string; to: string; rights_url?: string; body: string; eml: string }>>([]);

  useEffect(() => {
    void callApi('data_brokers_summary', {}).then((res) => {
      if (res.ok) setSummary(res as { total_brokers?: number; email_brokers?: number; major_brokers?: number; laws?: Array<{ id: string; label: string }> });
    });
  }, []);

  useEffect(() => {
    void callApi('data_brokers_list_brokers', { query, limit: tierFilter === 'all' ? 250 : 2000, include_business: includeBusiness }).then((res) => {
      if (res.ok && Array.isArray(res.items)) {
        setBrokers(res.items as Array<{ id: string; name: string; email: string; tier: string; rights_url: string }>);
      }
    });
  }, [query, tierFilter, includeBusiness]);

  const visibleBrokers = brokers.filter((b) => tierFilter === 'all' || b.tier === tierFilter);

  const toggleBroker = (id: string): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const generateDrafts = async (): Promise<void> => {
    const targetIds = selectedIds.length > 0 ? selectedIds : visibleBrokers.slice(0, 10).map((item) => item.id);
    const res = await callApi('data_brokers_generate_letters', {
      jurisdiction,
      name: fullName,
      email,
      address,
      broker_ids: targetIds,
    });
    if (!res.ok) {
      onStatus(String(res.error || 'Could not generate deletion notices'), true);
      return;
    }
    setDrafts((res.drafts as Array<{ broker_id: string; broker_name: string; to: string; rights_url?: string; body: string; eml: string }>) || []);
    setShowAllDrafts(false);
    onStatus(`Generated ${String(res.count)} statutory deletion notice(s)`);
  };

  const lawOptions = Array.isArray(summary.laws) && summary.laws.length > 0
    ? summary.laws
    : [
        { id: 'ccpa', label: 'California (CCPA / Delete Act)' },
        { id: 'cpa', label: 'Colorado (CPA)' },
        { id: 'ctdpa', label: 'Connecticut (CTDPA)' },
        { id: 'vcdpa', label: 'Virginia (VCDPA)' },
        { id: 'gdpr', label: 'EU / UK (GDPR Art. 17)' },
      ];

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap ui-tabular">
        <span className="foss-badge">Total Brokers: <strong>{summary.total_brokers ?? 0}</strong></span>
        <span className="foss-badge">Direct Email: <strong>{summary.email_brokers ?? 0}</strong></span>
        <span className="foss-badge">Major Tier: <strong>{summary.major_brokers ?? 0}</strong></span>
        <span className="foss-badge">Selected: <strong>{selectedIds.length}</strong></span>
        <span className="foss-badge">Marked Sent: <strong>{sentIds.length}</strong></span>
      </div>
      <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)', fontSize: '0.88rem' }}>
        Drafts statutory opt-out notices from bundled public contacts. Not legal advice; removal results are not guaranteed.
      </p>

      <div className="foss-form-grid">
        <LabeledField label="Jurisdiction">
          <select aria-label="Jurisdiction" data-testid="data_brokers.place_select" value={jurisdiction} onChange={(ev) => setJurisdiction(ev.target.value)}>
            {lawOptions.map((law) => (
              <option key={law.id} value={law.id}>{law.label}</option>
            ))}
          </select>
        </LabeledField>
        <LabeledField label="Full Legal Name">
          <input type="text" data-testid="data_brokers.name" placeholder="Full legal name" value={fullName} onChange={(ev) => setFullName(ev.target.value)} />
        </LabeledField>
        <LabeledField label="Contact Email">
          <input type="email" data-testid="data_brokers.email" placeholder="Email address" value={email} onChange={(ev) => setEmail(ev.target.value)} />
        </LabeledField>
        <LabeledField label="City & State / Region">
          <input type="text" data-testid="data_brokers.address" placeholder="City, State / Region" value={address} onChange={(ev) => setAddress(ev.target.value)} />
        </LabeledField>
      </div>

      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <input type="text" data-testid="data_brokers.search" aria-label="Filter brokers" placeholder="Search 1,400+ brokers..." value={query} onChange={(ev) => setQuery(ev.target.value)} className="foss-input-grow" />
        <LabeledField label="Tier">
          <select aria-label="Broker tier filter" data-testid="data_brokers.tier_filter" value={tierFilter} onChange={(ev) => setTierFilter(ev.target.value as 'all' | 'Major' | 'Standard')}>
            <option value="all">All Tiers</option>
            <option value="Major">Major Only</option>
            <option value="Standard">Standard Only</option>
          </select>
        </LabeledField>
        <label className="foss-row-wrap" style={{ minHeight: 'var(--ctl-min)' }}>
          <input type="checkbox" data-testid="data_brokers.include_business" checked={includeBusiness} onChange={(ev) => setIncludeBusiness(ev.target.checked)} />
          <span>B2B Brokers</span>
        </label>
        <button type="button" data-testid="data_brokers.select_top_btn" onClick={() => setSelectedIds(visibleBrokers.slice(0, 15).map((b) => b.id))}>Select Top 15</button>
        <button type="button" data-testid="data_brokers.generate_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void generateDrafts()}>
          Generate Deletion Drafts
        </button>
        {drafts.length > 0 ? <button type="button" data-testid="data_brokers.back_list_btn" onClick={() => setDrafts([])}>Back to Directory</button> : null}
      </div>

      {drafts.length > 0 ? (
        <div className="foss-col-stack">
          {(showAllDrafts ? drafts : drafts.slice(0, 8)).map((draft, idx) => (
            <div key={draft.broker_id || `${draft.broker_name}-${idx}`} className="foss-card">
              <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{draft.broker_name}</strong>
                  {draft.rights_url ? <div className="foss-hint-text" style={{ margin: 0 }}>Opt-out Portal: {draft.rights_url}</div> : null}
                </div>
                <div className="foss-row-wrap">
                  <button type="button" data-testid={`data_brokers.sent.${idx}`} onClick={() => {
                    setSentIds((prev) => (prev.includes(draft.broker_id) ? prev : [...prev, draft.broker_id]));
                    onStatus(`Marked ${draft.broker_name} as sent`);
                  }}>{sentIds.includes(draft.broker_id) ? 'Sent' : 'Mark Sent'}</button>
                  <button type="button" data-testid={`data_brokers.eml.${idx}`} onClick={() => downloadTextFile(`${draft.broker_name.replace(/\W+/g, '_')}.eml`, draft.eml, 'message/rfc822')}>
                    Download EML
                  </button>
                </div>
              </div>
              <pre className="ui-selectable-text" style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--ui-muted)' }}>{draft.body}</pre>
            </div>
          ))}
          {drafts.length > 8 ? (
            <button type="button" data-testid="data_brokers.show_all" onClick={() => setShowAllDrafts((v) => !v)}>
              {showAllDrafts ? 'Show Fewer Drafts' : `Show All ${drafts.length} Drafts`}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="foss-scroll-table-wrap">
          <RubberBandScroll>
            <table className="foss-table">
              <thead>
                <tr>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Pick</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Broker</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Tier</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Privacy Contact</th>
                </tr>
              </thead>
              <tbody>
                {visibleBrokers.slice(0, 60).map((broker, idx) => (
                  <tr key={broker.id}>
                    <td className="foss-cell">
                      <input type="checkbox" data-testid={`data_brokers.pick.${idx}`} aria-label={`Select ${broker.name}`} checked={selectedIds.includes(broker.id)} onChange={() => toggleBroker(broker.id)} />
                    </td>
                    <td className="foss-cell">{broker.name}</td>
                    <td className="foss-cell">{broker.tier}</td>
                    <td className="foss-cell ui-mono">{broker.email || broker.rights_url}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RubberBandScroll>
        </div>
      )}
    </div>
  );
}

export function NetworkMonitorStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [connections, setConnections] = useState<Array<{ protocol: string; local_addr: string; remote_ip: string; remote_port: number; status: string; pid: string }>>([]);
  const [stats, setStats] = useState<{ total_logs?: number; trusted_destinations?: number; untrusted_destinations?: number }>({});
  const [filterText, setFilterText] = useState<string>('');
  const [trustIp, setTrustIp] = useState<string>('127.0.0.1');

  const loadStats = async (): Promise<void> => {
    const statRes = await callApi('network_stats', {});
    if (statRes.ok) {
      setStats(statRes as { total_logs?: number; trusted_destinations?: number; untrusted_destinations?: number });
    }
  };

  const refresh = async (): Promise<void> => {
    const res = await callApi('network_get_connections', {});
    if (res.ok && Array.isArray(res.connections)) {
      const normalized = (res.connections as Array<Record<string, unknown>>).map((row) => ({
        protocol: String(row.protocol ?? ''),
        local_addr: String(row.local_addr ?? ''),
        remote_ip: String(row.remote_ip ?? ''),
        remote_port: Number(row.remote_port ?? 0),
        status: String(row.status ?? ''),
        pid: String(row.pid ?? ''),
      }));
      setConnections(normalized);
      onStatus(`Captured ${normalized.length} host socket(s)`);
    } else {
      onStatus(String(res.error || 'OS socket audit requires the native desktop runtime'), true);
    }
    await loadStats();
  };

  const setTrustState = async (known: boolean): Promise<void> => {
    const r = await callApi('network_set_process_trust', { ip: trustIp, known });
    onStatus(r.ok ? `${known ? 'Trusted' : 'Untrusted'} ${trustIp}` : String(r.error || 'Desktop runtime required'), !r.ok);
    await loadStats();
  };

  const filtered = connections.filter((c) => !filterText.trim() || `${c.remote_ip}:${c.remote_port} ${c.status} ${c.pid}`.toLowerCase().includes(filterText.toLowerCase()));

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <button type="button" data-testid="network.scan_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void refresh()}>Scan Active Sockets</button>
        <input type="text" data-testid="network.filter" aria-label="Filter sockets" placeholder="Filter IP, state, or PID..." value={filterText} onChange={(ev) => setFilterText(ev.target.value)} className="foss-input-grow" />
        <input type="text" data-testid="network.trust_ip" aria-label="Trusted destination IP" placeholder="IP to mark trusted" value={trustIp} onChange={(ev) => setTrustIp(ev.target.value)} className="foss-input-short" />
        <button type="button" data-testid="network.trust_btn" onClick={() => void setTrustState(true)}>Mark Trusted</button>
        <button type="button" data-testid="network.untrust_btn" onClick={() => void setTrustState(false)}>Untrust</button>
        <button type="button" data-testid="network.export_btn" disabled={connections.length === 0} onClick={() => downloadTextFile('network_connections.json', JSON.stringify(connections, null, 2), 'application/json')}>
          Export Snapshot JSON
        </button>
      </div>
      {typeof stats.total_logs === 'number' ? (
        <div className="foss-row-wrap ui-tabular">
          <span className="foss-badge">Logged Events: {stats.total_logs}</span>
          <span className="foss-badge">Trusted IPs: {stats.trusted_destinations ?? 0}</span>
          <span className="foss-badge">Review Queue: {stats.untrusted_destinations ?? 0}</span>
        </div>
      ) : null}
      {filtered.length > 0 ? (
        <div className="foss-scroll-table-wrap">
          <RubberBandScroll>
            <table className="foss-table ui-mono">
              <thead>
                <tr>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Proto</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Local</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>Remote IP</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>State</th>
                  <th className="foss-cell" style={{ textAlign: 'left' }}>PID</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 50).map((conn, idx) => (
                  <tr key={`${conn.local_addr}-${idx}`}>
                    <td className="foss-cell">{conn.protocol}</td>
                    <td className="foss-cell">{conn.local_addr}</td>
                    <td className="foss-cell">{conn.remote_ip}:{conn.remote_port}</td>
                    <td className="foss-cell">{conn.status}</td>
                    <td className="foss-cell">{conn.pid}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RubberBandScroll>
        </div>
      ) : (
        <div className="foss-empty-state">Click Scan Active Sockets to inspect host TCP and UDP endpoints using the native desktop core.</div>
      )}
    </div>
  );
}

export function SherlockStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [username, setUsername] = useState<string>('');
  const [limit, setLimit] = useState<number>(40);
  const [siteCount, setSiteCount] = useState<number>(0);
  const [sites, setSites] = useState<Array<{ name: string; url_main: string }>>([]);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [results, setResults] = useState<Array<{ site: string; url: string; status: number }>>([]);

  useEffect(() => {
    void callApi('sherlock_get_sites', {}).then((res) => {
      if (res.ok && typeof res.total === 'number') setSiteCount(res.total);
      if (res.ok && Array.isArray(res.sites)) setSites((res.sites as Array<{ name: string; url_main: string }>).slice(0, 30));
    });
  }, []);

  const runSearch = async (): Promise<void> => {
    setConfirmOpen(false);
    const res = await callApi('sherlock_search', { username, limit });
    if (!res.ok) {
      onStatus(String(res.error || 'Online username probes require the desktop runtime'), true);
      return;
    }
    const found = (res.found as Array<{ site: string; url: string; status: number }>) || [];
    setResults(found);
    onStatus(`Checked ${String(res.checked)} sites, matched ${found.length}`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap ui-tabular">
        <span className="foss-badge">Bundled Public Site Rules: <strong>{siteCount}</strong></span>
        <button type="button" data-testid="sherlock.export_btn" disabled={results.length === 0} onClick={() => downloadTextFile(`${username || 'sherlock'}_results.json`, JSON.stringify(results, null, 2), 'application/json')}>
          Export Results JSON
        </button>
      </div>
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <input type="text" data-testid="sherlock.username" aria-label="Target username" placeholder="Username to check..." value={username} onChange={(ev) => setUsername(ev.target.value)} className="foss-input-grow" />
        <LabeledField label="Site Limit"><WheelSafeNumberInput ariaLabel="Check limit" value={limit} min={5} max={100} step={10} onChange={setLimit} /></LabeledField>
        <button
          type="button"
          data-testid="sherlock.search_btn"
          className="ui-btn-primary"
          disabled={!username.trim()}
          onClick={() => setConfirmOpen(true)}
        >
          Search Public Profiles
        </button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Outbound Network Check"
        message={`Send public HTTP HEAD probes for username "${username}" across up to ${limit} bundled sites?`}
        confirmLabel="Start Scan"
        onConfirm={() => void runSearch()}
        onCancel={() => setConfirmOpen(false)}
      />
      {results.length > 0 ? (
        <div className="foss-col-stack">
          {results.map((item) => (
            <div key={item.url} className="ui-selectable-text foss-card">
              <strong>{item.site}</strong>: {item.url} (HTTP {item.status})
            </div>
          ))}
        </div>
      ) : sites.length > 0 ? (
        <div className="foss-row-wrap">
          {sites.slice(0, 12).map((s) => (
            <span key={s.name} className="foss-badge">{s.name}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function QrStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [kind, setKind] = useState<string>('text');
  const [text, setText] = useState<string>('https://dontkwo.github.io/FOSSEverything/');
  const [ssid, setSsid] = useState<string>('LocalNet');
  const [wifiPass, setWifiPass] = useState<string>('');
  const [vcardName, setVcardName] = useState<string>('Alex Rivera');
  const [vcardEmail, setVcardEmail] = useState<string>('alex@example.org');
  const [vcardPhone, setVcardPhone] = useState<string>('+15125550199');
  const [icsSummary, setIcsSummary] = useState<string>('Local Engineering Sync');
  const [ecLevel, setEcLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const defaultLight = THEME_PRESETS[1].tokens;
  const [fg, setFg] = useState<string>(defaultLight.text);
  const [bg, setBg] = useState<string>(defaultLight.surface);
  const [size, setSize] = useState<number>(240);
  const [svg, setSvg] = useState<string>('');
  const [barcodeSvg, setBarcodeSvg] = useState<string>('');
  const [decoded, setDecoded] = useState<string[]>([]);

  const buildParams = (): Record<string, unknown> => ({
    kind,
    text,
    ssid,
    password: wifiPass,
    name: vcardName,
    email: kind === 'email' ? text : vcardEmail,
    phone: vcardPhone,
    summary: icsSummary,
  });

  const generate = async (): Promise<void> => {
    const payloadRes = await callApi('qr_build_payload', buildParams());
    const payload = typeof payloadRes.payload === 'string' ? payloadRes.payload : text;
    const res = await callApi('qr_generate_svg', { text: payload, foreground: fg, background: bg, error_correction: ecLevel, size });
    if (!res.ok) {
      onStatus(String(res.error || 'QR generation failed'), true);
      return;
    }
    if (typeof res.svg === 'string') setSvg(res.svg);
    const barcodeRes = await callApi('qr_generate_barcode', { text: payload.slice(0, 24) || 'FOSS2026', foreground: fg, background: bg });
    if (barcodeRes.ok && typeof barcodeRes.svg === 'string') setBarcodeSvg(barcodeRes.svg);
    onStatus('Generated QR and Code 39 barcode SVGs');
  };

  useEffect(() => {
    void generate();
  }, []);

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Payload Type">
          <select aria-label="Payload type" data-testid="qr.kind" value={kind} onChange={(ev) => setKind(ev.target.value)}>
            <option value="text">URL / Plain Text</option>
            <option value="wifi">Wi-Fi Network</option>
            <option value="vcard">vCard Contact</option>
            <option value="email">Email</option>
            <option value="ics">Calendar Event</option>
          </select>
        </LabeledField>
        {kind === 'wifi' ? (
          <>
            <LabeledField label="Wi-Fi SSID"><input type="text" aria-label="Wi-Fi SSID" data-testid="qr.ssid" value={ssid} onChange={(ev) => setSsid(ev.target.value)} /></LabeledField>
            <LabeledField label="Password"><input type="text" aria-label="Wi-Fi password" data-testid="qr.wifi_pass" value={wifiPass} onChange={(ev) => setWifiPass(ev.target.value)} /></LabeledField>
          </>
        ) : kind === 'vcard' ? (
          <>
            <LabeledField label="Name"><input type="text" aria-label="Contact name" data-testid="qr.vcard_name" value={vcardName} onChange={(ev) => setVcardName(ev.target.value)} /></LabeledField>
            <LabeledField label="Email"><input type="text" aria-label="Contact email" data-testid="qr.vcard_email" value={vcardEmail} onChange={(ev) => setVcardEmail(ev.target.value)} /></LabeledField>
            <LabeledField label="Phone"><input type="text" aria-label="Contact phone" data-testid="qr.vcard_phone" value={vcardPhone} onChange={(ev) => setVcardPhone(ev.target.value)} /></LabeledField>
          </>
        ) : kind === 'ics' ? (
          <LabeledField label="Event Summary"><input type="text" aria-label="Calendar event summary" data-testid="qr.ics_summary" value={icsSummary} onChange={(ev) => setIcsSummary(ev.target.value)} /></LabeledField>
        ) : (
          <LabeledField label="Content"><input type="text" aria-label="QR payload content" data-testid="qr.payload" value={text} onChange={(ev) => setText(ev.target.value)} className="foss-input-grow" /></LabeledField>
        )}
        <LabeledField label="EC Level">
          <select aria-label="Error correction" data-testid="qr.ec" value={ecLevel} onChange={(ev) => setEcLevel(ev.target.value as 'L' | 'M' | 'Q' | 'H')}>
            <option value="L">L (7%)</option>
            <option value="M">M (15%)</option>
            <option value="Q">Q (25%)</option>
            <option value="H">H (30%)</option>
          </select>
        </LabeledField>
        <LabeledField label="Foreground"><input type="color" aria-label="QR foreground color" data-testid="qr.fg_color" value={fg} onChange={(ev) => setFg(ev.target.value)} /></LabeledField>
        <LabeledField label="Background"><input type="color" aria-label="QR background color" data-testid="qr.bg_color" value={bg} onChange={(ev) => setBg(ev.target.value)} /></LabeledField>
        <LabeledField label="Size (px)"><WheelSafeNumberInput ariaLabel="QR Size px" value={size} min={120} max={512} step={16} onChange={setSize} /></LabeledField>
        <button type="button" data-testid="qr.generate_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void generate()}>Generate</button>
        {svg ? <button type="button" data-testid="qr.save_svg_btn" onClick={() => downloadTextFile('qr_code.svg', svg, 'image/svg+xml')}>Save SVG</button> : null}
        <button type="button" data-testid="qr.labels_btn" onClick={async () => {
          const payloadRes = await callApi('qr_build_payload', buildParams());
          const payload = typeof payloadRes.payload === 'string' ? payloadRes.payload : text;
          const res = await callApi('qr_label_sheet', {
            text: payload,
            label: payload.slice(0, 28),
            foreground: fg,
            background: bg,
            error_correction: ecLevel,
            cols: 3,
            rows: 4,
          });
          if (res.ok && typeof res.html === 'string') {
            downloadTextFile('qr_label_sheet.html', res.html, 'text/html');
            onStatus('Exported printable 3x4 QR label sheet');
          } else {
            onStatus(String(res.error || 'Label sheet export failed'), true);
          }
        }}>Export Label Sheet</button>
      </div>

      <StyledFilePicker
        accept="image/*"
        label="Drop a QR image to decode its embedded payload offline"
        onSelectFiles={async (files) => {
          const picked = files[0];
          if (!picked) return;
          const b64 = await fileToBase64(picked);
          const res = await callApi('qr_decode', { bytes_b64: b64 });
          if (res.ok && Array.isArray(res.decoded)) {
            setDecoded(res.decoded as string[]);
            onStatus(`Decoded ${res.decoded.length} QR code(s)`);
          } else {
            onStatus(String(res.error || 'Decode failed'), true);
          }
        }}
      />

      <div className="foss-split-grid">
        <div className="foss-preview-surface">
          {svg ? <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt="Generated QR code" /> : null}
        </div>
        <div className="foss-col-stack">
          <div className="foss-preview-surface">
            {barcodeSvg ? <img src={`data:image/svg+xml;utf8,${encodeURIComponent(barcodeSvg)}`} alt="Generated barcode" /> : null}
          </div>
          {decoded.length > 0 ? <pre className="ui-mono ui-selectable-text">{decoded.join('\n')}</pre> : null}
        </div>
      </div>
    </div>
  );
}
