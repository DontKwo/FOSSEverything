import React, { useEffect, useState } from 'react';
import { ConfirmDialog, RubberBandScroll, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { callApi, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';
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
    }
  };

  const stripAndSave = async (): Promise<void> => {
    if (!fileB64) {
      onStatus('Load a file first.', true);
      return;
    }
    const res = await callApi('metadata_strip', { bytes_b64: fileB64, filename: fileName });
    if (res.ok && typeof res.bytes_b64 === 'string') {
      const ext = fileName.split('.').pop() || 'bin';
      downloadBase64File(deriveOutputName(fileName, 'sanitized', ext), res.bytes_b64);
      onStatus(`Stripped metadata (${String(res.before_bytes)} -> ${String(res.after_bytes)} bytes)`);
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
          <button type="button" data-testid="metadata.export_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, 'metadata', 'json'), JSON.stringify(tags, null, 2), 'application/json')}>
            Export Sidecar JSON
          </button>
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
  const [summary, setSummary] = useState<{ total_brokers?: number; email_brokers?: number; major_brokers?: number }>({});
  const [brokers, setBrokers] = useState<Array<{ id: string; name: string; email: string; tier: string; rights_url: string }>>([]);
  const [query, setQuery] = useState<string>('');
  const [jurisdiction, setJurisdiction] = useState<string>('ccpa');
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [drafts, setDrafts] = useState<Array<{ broker_name: string; to: string; body: string; eml: string }>>([]);

  useEffect(() => {
    void callApi('data_brokers_summary', {}).then((res) => {
      if (res.ok) setSummary(res as { total_brokers?: number; email_brokers?: number; major_brokers?: number });
    });
    void callApi('data_brokers_list_brokers', { query, limit: 40 }).then((res) => {
      if (res.ok && Array.isArray(res.items)) {
        setBrokers(res.items as Array<{ id: string; name: string; email: string; tier: string; rights_url: string }>);
      }
    });
  }, [query]);

  const generateDrafts = async (): Promise<void> => {
    const res = await callApi('data_brokers_generate_letters', {
      jurisdiction,
      name: fullName,
      email,
      address,
      broker_ids: brokers.slice(0, 10).map((item) => item.id),
    });
    if (!res.ok) {
      onStatus(String(res.error || 'Could not generate deletion notices'), true);
      return;
    }
    setDrafts((res.drafts as Array<{ broker_name: string; to: string; body: string; eml: string }>) || []);
    onStatus(`Generated ${String(res.count)} statutory deletion notice(s)`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap ui-tabular">
        <span>Total Brokers: <strong>{summary.total_brokers ?? 0}</strong></span>
        <span>Direct Email: <strong>{summary.email_brokers ?? 0}</strong></span>
        <span>Major Tier: <strong>{summary.major_brokers ?? 0}</strong></span>
      </div>
      <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
        Drafts statutory opt-out notices from bundled public contacts. Not legal advice; removal results are not guaranteed.
      </p>

      <div className="foss-form-grid">
        <select aria-label="Jurisdiction" data-testid="data_brokers.place_select" value={jurisdiction} onChange={(ev) => setJurisdiction(ev.target.value)}>
          <option value="ccpa">California (CCPA / Delete Act)</option>
          <option value="cpa">Colorado (CPA)</option>
          <option value="ctdpa">Connecticut (CTDPA)</option>
          <option value="vcdpa">Virginia (VCDPA)</option>
          <option value="gdpr">EU / UK (GDPR Art. 17)</option>
        </select>
        <input type="text" data-testid="data_brokers.name" aria-label="Your full legal name" placeholder="Full legal name" value={fullName} onChange={(ev) => setFullName(ev.target.value)} />
        <input type="email" data-testid="data_brokers.email" aria-label="Your email" placeholder="Email address" value={email} onChange={(ev) => setEmail(ev.target.value)} />
        <input type="text" data-testid="data_brokers.address" aria-label="Your city and state" placeholder="City, State / Region" value={address} onChange={(ev) => setAddress(ev.target.value)} />
      </div>

      <div className="foss-row-wrap">
        <input type="text" data-testid="data_brokers.search" aria-label="Filter brokers" placeholder="Search 600+ brokers..." value={query} onChange={(ev) => setQuery(ev.target.value)} className="foss-input-grow" />
        <button type="button" data-testid="data_brokers.generate_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void generateDrafts()}>
          Generate Deletion Drafts
        </button>
      </div>

      {drafts.length > 0 ? (
        <div className="foss-col-stack">
          {drafts.slice(0, 5).map((draft, idx) => (
            <div key={draft.broker_name} className="foss-card">
              <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
                <strong>{draft.broker_name}</strong>
                <button type="button" data-testid={`data_brokers.eml.${idx}`} onClick={() => downloadTextFile(`${draft.broker_name.replace(/\W+/g, '_')}.eml`, draft.eml, 'message/rfc822')}>
                  Download EML
                </button>
              </div>
              <pre className="ui-selectable-text" style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--ui-muted)' }}>{draft.body}</pre>
            </div>
          ))}
        </div>
      ) : (
        <RubberBandScroll>
          <table className="foss-table">
            <thead>
              <tr>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Broker</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Tier</th>
                <th className="foss-cell" style={{ textAlign: 'left' }}>Privacy Contact</th>
              </tr>
            </thead>
            <tbody>
              {brokers.slice(0, 20).map((broker) => (
                <tr key={broker.id}>
                  <td className="foss-cell">{broker.name}</td>
                  <td className="foss-cell">{broker.tier}</td>
                  <td className="foss-cell ui-mono">{broker.email || broker.rights_url}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </RubberBandScroll>
      )}
    </div>
  );
}

export function NetworkMonitorStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [connections, setConnections] = useState<Array<{ protocol: string; local_addr: string; remote_ip: string; remote_port: number; status: string; pid: string }>>([]);
  const [history, setHistory] = useState<Array<{ timestamp: string; remote_ip: string; remote_port: number; process_name: string; status: string }>>([]);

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
    const hist = await callApi('network_history', {});
    if (hist.ok && Array.isArray(hist.history)) {
      setHistory(hist.history as Array<{ timestamp: string; remote_ip: string; remote_port: number; process_name: string; status: string }>);
    }
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <button type="button" data-testid="network.scan_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void refresh()}>Scan Active Sockets</button>
        <button type="button" data-testid="network.export_btn" disabled={connections.length === 0} onClick={() => downloadTextFile('network_connections.json', JSON.stringify(connections, null, 2), 'application/json')}>
          Export Snapshot JSON
        </button>
      </div>
      {connections.length > 0 ? (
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
              {connections.slice(0, 40).map((conn, idx) => (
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
      ) : null}
      {history.length > 0 ? (
        <div className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
          SQLite History Entries Logged: {history.length}
        </div>
      ) : null}
    </div>
  );
}

export function SherlockStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [username, setUsername] = useState<string>('');
  const [siteCount, setSiteCount] = useState<number>(0);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [results, setResults] = useState<Array<{ site: string; url: string; status: number }>>([]);

  useEffect(() => {
    void callApi('sherlock_get_sites', {}).then((res) => {
      if (res.ok && typeof res.total === 'number') setSiteCount(res.total);
    });
  }, []);

  const runSearch = async (): Promise<void> => {
    setConfirmOpen(false);
    const res = await callApi('sherlock_search', { username, limit: 30 });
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
      <div className="ui-tabular">Bundled Public Site Rules: <strong>{siteCount}</strong></div>
      <div className="foss-row-wrap">
        <input type="text" data-testid="sherlock.username" aria-label="Target username" placeholder="Username to check..." value={username} onChange={(ev) => setUsername(ev.target.value)} className="foss-input-grow" />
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
        message={`Send public HTTP HEAD probes for username "${username}" across bundled sites?`}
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
      ) : null}
    </div>
  );
}

export function QrStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [kind, setKind] = useState<string>('text');
  const [text, setText] = useState<string>('https://dontkwo.github.io/FOSSEverything/');
  const [ssid, setSsid] = useState<string>('LocalNet');
  const [wifiPass, setWifiPass] = useState<string>('');
  const defaultLight = THEME_PRESETS[1].tokens;
  const [fg, setFg] = useState<string>(defaultLight.text);
  const [bg, setBg] = useState<string>(defaultLight.surface);
  const [size, setSize] = useState<number>(240);
  const [svg, setSvg] = useState<string>('');
  const [barcodeSvg, setBarcodeSvg] = useState<string>('');
  const [decoded, setDecoded] = useState<string[]>([]);

  const generate = async (): Promise<void> => {
    const payloadRes = await callApi('qr_build_payload', { kind, text, ssid, password: wifiPass });
    const payload = typeof payloadRes.payload === 'string' ? payloadRes.payload : text;
    const res = await callApi('qr_generate_svg', { text: payload, foreground: fg, background: bg, size });
    if (res.ok && typeof res.svg === 'string') setSvg(res.svg);
    const barcodeRes = await callApi('qr_generate_barcode', { text: text.slice(0, 24) || 'FOSS2026', foreground: fg, background: bg });
    if (barcodeRes.ok && typeof barcodeRes.svg === 'string') setBarcodeSvg(barcodeRes.svg);
    onStatus('Generated QR and 1D barcode SVGs');
  };

  useEffect(() => {
    void generate();
  }, []);

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <select aria-label="Payload type" data-testid="qr.kind" value={kind} onChange={(ev) => setKind(ev.target.value)}>
          <option value="text">URL / Plain Text</option>
          <option value="wifi">Wi-Fi Network</option>
          <option value="vcard">vCard Contact</option>
          <option value="email">Email</option>
          <option value="ics">Calendar Event</option>
        </select>
        {kind === 'wifi' ? (
          <>
            <input type="text" data-testid="qr.ssid" aria-label="Wi-Fi SSID" value={ssid} onChange={(ev) => setSsid(ev.target.value)} />
            <input type="text" data-testid="qr.wifi_pass" aria-label="Wi-Fi Password" placeholder="Password" value={wifiPass} onChange={(ev) => setWifiPass(ev.target.value)} />
          </>
        ) : (
          <input type="text" data-testid="qr.payload" aria-label="QR payload" value={text} onChange={(ev) => setText(ev.target.value)} className="foss-input-grow" />
        )}
        <input type="color" data-testid="qr.fg_color" aria-label="Foreground" value={fg} onChange={(ev) => setFg(ev.target.value)} />
        <input type="color" data-testid="qr.bg_color" aria-label="Background" value={bg} onChange={(ev) => setBg(ev.target.value)} />
        <WheelSafeNumberInput ariaLabel="QR Size px" value={size} min={120} max={512} step={16} onChange={setSize} />
        <button type="button" data-testid="qr.generate_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void generate()}>Generate</button>
        {svg ? <button type="button" data-testid="qr.save_svg_btn" onClick={() => downloadTextFile('qr_code.svg', svg, 'image/svg+xml')}>Save SVG</button> : null}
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
