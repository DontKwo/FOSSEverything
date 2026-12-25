import React, { useEffect, useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { createZipFromFiles } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { callApi, downloadBytes, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface BrokerEntry {
  id: string;
  name: string;
  email?: string;
  form?: string;
  url?: string;
  regions?: string[];
  b2b?: boolean;
  notes?: string;
}

interface CatalogData {
  places: Record<string, [string, string]>;
  deadline_days: Record<string, number>;
  law_name: Record<string, string>;
  law_text: Record<string, string>;
  brokers: BrokerEntry[];
}

interface SavedState {
  name: string;
  email: string;
  city: string;
  region: string;
  country: string;
  place: string;
  sentIds: string[];
  skippedIds: string[];
}

const STORAGE_KEY = 'foss_data_brokers_web_state';
const TABS: readonly WorkspaceTab[] = [
  { id: 'profile', label: 'Profile & Law' },
  { id: 'directory', label: 'Brokers Directory' },
  { id: 'letters', label: 'Letters & Export' },
  { id: 'tracker', label: 'Tracker' },
];

export default function DataBrokersStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('profile');
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [search, setSearch] = useState<string>('');
  const [selectedBrokerId, setSelectedBrokerId] = useState<string>('');
  const [state, setState] = useState<SavedState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as SavedState;
    } catch {
      // ignore
    }
    return { name: '', email: '', city: '', region: '', country: 'United States', place: 'california', sentIds: [], skippedIds: [] };
  });

  useEffect(() => {
    void import('../../data/data_brokers_catalog.json').then((mod) => {
      const raw = mod.default as unknown as CatalogData & { brokers: BrokerEntry[] | Record<string, BrokerEntry> };
      const list: BrokerEntry[] = Array.isArray(raw.brokers)
        ? raw.brokers
        : Object.entries(raw.brokers as Record<string, BrokerEntry>).map(([id, val]) => ({ ...val, id }));
      setCatalog({ ...raw, brokers: list });
      if (list[0]) setSelectedBrokerId(list[0].id);
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const lawKey = catalog?.places[state.place]?.[1] || 'ccpa';
  const lawTitle = catalog?.law_name[lawKey] || 'Privacy deletion request';
  const lawBody = catalog?.law_text[lawKey] || '';
  const deadlineDays = catalog?.deadline_days[lawKey] || 45;

  const filteredBrokers = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    return catalog.brokers.filter((b) => !q || b.name.toLowerCase().includes(q) || (b.email || '').toLowerCase().includes(q));
  }, [catalog, search]);

  const activeBroker = useMemo(
    () => catalog?.brokers.find((b) => b.id === selectedBrokerId) ?? filteredBrokers[0] ?? null,
    [catalog, selectedBrokerId, filteredBrokers],
  );

  const buildLetter = (b: BrokerEntry): { subject: string; body: string } => {
    const sender = state.name || '[Your Name]';
    const ref = `FOSS-${b.id.toUpperCase().slice(0, 8)}`;
    const loc = [state.city, state.region, state.country].filter(Boolean).join(', ');
    const subject = `${lawTitle} from ${sender} [${ref}]`;
    const body = [
      `To the privacy contact at ${b.name},`,
      `I am ${sender}. This is my own request about my own personal information.`,
      lawBody,
      'Please locate only records matching me and the details below, delete matching personal information, and opt me out of sale or sharing.',
      `Details:\n  Full name: ${sender}\n  Email: ${state.email || '[your-email@example.com]'}${loc ? `\n  Location: ${loc}` : ''}`,
      `Please confirm completion within ${deadlineDays} days. Reference ${ref}.`,
      sender,
    ].join('\n\n');
    return { subject, body };
  };

  const downloadEmlBatch = async (): Promise<void> => {
    if (!catalog) return;
    const files = filteredBrokers
      .filter((b) => Boolean(b.email))
      .slice(0, 50)
      .map((b) => {
        const { subject, body } = buildLetter(b);
        const eml = `To: ${b.email}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`;
        return { name: `${b.id}.eml`, bytes: new TextEncoder().encode(eml) };
      });
    const z = await createZipFromFiles(files, 6);
    downloadBytes(z.bytes, 'data_broker_letters_eml.zip', 'application/zip');
  };

  const preview = activeBroker ? buildLetter(activeBroker) : null;

  return (
    <ToolWorkspace toolId="data_brokers" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowWrap)}>
        <span {...stylex.props(fossStyles.badge)}>Brokers Loaded: {catalog ? catalog.brokers.length : '...'}</span>
        <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Sent / Marked: {state.sentIds.length}</span>
        <span {...stylex.props(fossStyles.badge)}>Skipped: {state.skippedIds.length}</span>
        <span {...stylex.props(fossStyles.badge)}>Deadline: {deadlineDays} days</span>
      </div>

      {tab === 'profile' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="data_brokers.name_input" value={state.name} onChange={(e) => setState({ ...state, name: e.target.value })} placeholder="Full legal name" aria-label="Full Name" {...stylex.props(fossStyles.input)} />
            <input type="email" data-testid="data_brokers.email_input" value={state.email} onChange={(e) => setState({ ...state, email: e.target.value })} placeholder="Email to search / reply" aria-label="Email Address" {...stylex.props(fossStyles.input)} />
            <input type="text" data-testid="data_brokers.city_input" value={state.city} onChange={(e) => setState({ ...state, city: e.target.value })} placeholder="City (optional)" aria-label="City" {...stylex.props(fossStyles.input)} />
            <input type="text" data-testid="data_brokers.region_input" value={state.region} onChange={(e) => setState({ ...state, region: e.target.value })} placeholder="State / Region" aria-label="State or Region" {...stylex.props(fossStyles.input)} />
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <select value={state.place} onChange={(e) => setState({ ...state, place: e.target.value })} aria-label="Privacy jurisdiction" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} data-testid="data_brokers.place_select">
              {catalog
                ? Object.entries(catalog.places).map(([id, [label]]) => (
                    <option key={id} value={id}>{label}</option>
                  ))
                : null}
            </select>
          </div>
          <p {...stylex.props(fossStyles.muted)}>Local-only notice: Your profile never leaves this browser unless you open an email client or submit a form yourself. Not legal advice.</p>
          <textarea readOnly data-testid="data_brokers.law_preview" value={lawBody} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Exact statute text preview" />
        </div>
      ) : null}

      {tab === 'directory' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <input type="text" data-testid="data_brokers.search_input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${catalog?.brokers.length || 0} brokers by name or email...`} aria-label="Filter brokers" {...stylex.props(fossStyles.input, fossStyles.inputFull)} />
          <div {...stylex.props(fossStyles.surfaceCard)}>
            {filteredBrokers.slice(0, 60).map((b) => (
              <div key={b.id} {...stylex.props(fossStyles.rowBetween)}>
                <span><strong>{b.name}</strong> {b.email ? `(${b.email})` : b.form ? '[Web Form]' : ''}</span>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button type="button" data-testid={`data_brokers.draft_${b.id}`} {...stylex.props(fossStyles.btn)} onClick={() => { setSelectedBrokerId(b.id); setTab('letters'); }}>Draft Letter</button>
                  <button type="button" data-testid={`data_brokers.skip_${b.id}`} {...stylex.props(fossStyles.btn)} onClick={() => setState((s) => ({ ...s, skippedIds: Array.from(new Set([...s.skippedIds, b.id])) }))}>Skip</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'letters' && activeBroker && preview ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>To: {activeBroker.name} ({activeBroker.email || activeBroker.form || 'see URL'})</strong>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" data-testid="data_brokers.copy_btn" {...stylex.props(fossStyles.btn)} onClick={() => void callApi('copy_to_clipboard', { text: `${preview.subject}\n\n${preview.body}` })}>Copy Letter</button>
              {activeBroker.email ? (
                <a data-testid="data_brokers.mailto_link" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} href={`mailto:${encodeURIComponent(activeBroker.email)}?subject=${encodeURIComponent(preview.subject)}&body=${encodeURIComponent(preview.body)}`}>
                  Open in Email Client
                </a>
              ) : null}
              <button type="button" data-testid="data_brokers.mark_sent_btn" {...stylex.props(fossStyles.btn)} onClick={() => setState((s) => ({ ...s, sentIds: Array.from(new Set([...s.sentIds, activeBroker.id])) }))}>
                Mark Sent
              </button>
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="data_brokers.summary_btn" onClick={() => void downloadEmlBatch()}>
                Export First 50 .eml ZIP
              </button>
            </div>
          </div>
          <textarea readOnly value={`Subject: ${preview.subject}\n\n${preview.body}`} {...stylex.props(fossStyles.codeArea)} aria-label="Letter preview" data-testid="data_brokers.output" />
        </div>
      ) : null}

      {tab === 'tracker' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>Tracked Sent Requests ({state.sentIds.length})</strong>
            <button type="button" data-testid="data_brokers.backup_btn" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(JSON.stringify(state, null, 2), 'data_brokers_backup.json', 'application/json')}>Export Backup JSON</button>
          </div>
          {state.sentIds.length === 0 ? (
            <span {...stylex.props(fossStyles.muted)}>Mark drafted letters as Sent in Letters &amp; Export to track follow-up deadlines.</span>
          ) : (
            state.sentIds.map((id) => (
              <div key={id} {...stylex.props(fossStyles.rowBetween)}>
                <span>{catalog?.brokers.find((b) => b.id === id)?.name || id}</span>
                <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Waiting ({deadlineDays}d window)</span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
