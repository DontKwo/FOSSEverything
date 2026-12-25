import React, { useEffect, useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { createZipFromFiles } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { callApi, downloadBytes, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface OfficialRegistryMeta {
  name: string;
  statute: string;
  url: string;
  registry_url?: string;
}

interface LawMetaEntry {
  place_key: string;
  place_label: string;
  jurisdiction_group?: string;
  effective_date: string | null;
  deletion_statute: string;
  opt_out_statute: string;
  deadline_days: number;
  who_may_exercise: string;
  regulator_name: string;
  complaint_route: string;
  official_registry?: OfficialRegistryMeta | null;
  source_url: string;
  last_verified: string;
}

interface BrokerEntry {
  id: string;
  name: string;
  email?: string;
  form?: string;
  url?: string;
  only?: string[];
  regions?: string[];
  b2b?: boolean;
  notes?: string;
}

interface CatalogData {
  places: Record<string, [string, string]>;
  deadline_days: Record<string, number>;
  law_name: Record<string, string>;
  law_text: Record<string, string>;
  law_metadata?: Record<string, LawMetaEntry>;
  us_places?: string[];
  registry_obligations?: Record<string, string>;
  regional_tips?: Record<string, string[]>;
  brokers: BrokerEntry[];
}

interface SavedState {
  stateVersion?: number;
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

const LEGACY_PLACE_ALIASES: Record<string, string> = {
  ca: 'california',
  va: 'virginia',
  co: 'colorado',
  ct: 'connecticut',
  ut: 'utah',
  tx: 'texas',
  or: 'oregon',
  fl: 'florida',
  mt: 'montana',
  de: 'delaware',
  ia: 'iowa',
  ne: 'nebraska',
  nh: 'new_hampshire',
  nj: 'new_jersey',
  tn: 'tennessee',
  mn: 'minnesota',
  md: 'maryland',
  in: 'indiana',
  ky: 'kentucky',
  ri: 'rhode_island',
};

function migrateSavedBrowserState(raw: Partial<SavedState> | null): SavedState {
  const base: SavedState = {
    stateVersion: 1,
    name: '',
    email: '',
    city: '',
    region: '',
    country: 'United States',
    place: 'us_other',
    sentIds: [],
    skippedIds: [],
  };
  if (!raw || typeof raw !== 'object') return base;
  const rawPlace = String(raw.place || 'us_other').trim().toLowerCase();
  return {
    stateVersion: Math.max(1, Number(raw.stateVersion || 0)),
    name: String(raw.name || ''),
    email: String(raw.email || ''),
    city: String(raw.city || ''),
    region: String(raw.region || ''),
    country: String(raw.country ?? 'United States'),
    place: LEGACY_PLACE_ALIASES[rawPlace] || rawPlace || 'us_other',
    sentIds: Array.isArray(raw.sentIds) ? raw.sentIds : [],
    skippedIds: Array.isArray(raw.skippedIds) ? raw.skippedIds : [],
  };
}

export default function DataBrokersStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('profile');
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [search, setSearch] = useState<string>('');
  const [selectedBrokerId, setSelectedBrokerId] = useState<string>('');
  const [state, setState] = useState<SavedState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return migrateSavedBrowserState(JSON.parse(raw) as Partial<SavedState>);
    } catch {
      // ignore malformed local storage
    }
    return migrateSavedBrowserState(null);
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

  const lawKey = catalog?.places[state.place]?.[1] || 'us_other';
  const lawTitle = catalog?.law_name[lawKey] || 'Privacy policy and broker registry deletion and opt-out request';
  const lawBody = catalog?.law_text[lawKey] || '';
  const lawMeta = catalog?.law_metadata?.[lawKey] || null;
  const deadlineDays = catalog?.deadline_days[lawKey] || 30;
  const regionalTips = catalog?.regional_tips?.[state.place] || [];
  const registryNote = catalog?.registry_obligations?.[lawKey] || '';

  const filteredBrokers = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    const usSet = new Set(catalog.us_places || ['california', 'us_other']);
    return catalog.brokers.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q) && !(b.email || '').toLowerCase().includes(q)) return false;
      if (b.only && b.only.length > 0) {
        const matchesPlace = b.only.includes(state.place) || (usSet.has(state.place) && b.only.includes('us_other'));
        if (!matchesPlace) return false;
      }
      return true;
    });
  }, [catalog, search, state.place]);

  const activeBroker = useMemo(
    () => catalog?.brokers.find((b) => b.id === selectedBrokerId) ?? filteredBrokers[0] ?? null,
    [catalog, selectedBrokerId, filteredBrokers],
  );

  const buildLetter = (b: BrokerEntry): { subject: string; body: string } => {
    const sender = state.name || '[Your Name]';
    const ref = `FOSS-${b.id.toUpperCase().slice(0, 8)}`;
    const loc = [state.city, state.region, state.country].filter(Boolean).join(', ');
    const subject = `${lawTitle} from ${sender} [${ref}]`;
    const isPlatform = b.id.startsWith('app-');
    const parts = [
      `To the privacy contact at ${b.name},`,
      `I am ${sender}. This is my own request about my own personal information.`,
      lawBody,
      ...(!isPlatform && registryNote ? [registryNote] : []),
      'Please locate only records matching me and the details below, delete matching personal information, and opt me out of sale or sharing.',
      `Details:\n  Full name: ${sender}\n  Email: ${state.email || '[your-email@example.com]'}${loc ? `\n  Location: ${loc}` : ''}`,
      `Please confirm completion within ${deadlineDays} days. Reference ${ref}.`,
      sender,
    ];
    return { subject, body: parts.join('\n\n') };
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
        <div {...stylex.props(fossStyles.sectionStack)}>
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
          </div>

          {lawMeta ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <strong>{lawTitle}</strong>
                <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Verified {lawMeta.last_verified}</span>
              </div>
              <span {...stylex.props(fossStyles.muted)}><strong>Deletion statute:</strong> {lawMeta.deletion_statute}</span>
              <span {...stylex.props(fossStyles.muted)}><strong>Opt-out of sale / sharing:</strong> {lawMeta.opt_out_statute}</span>
              <span {...stylex.props(fossStyles.muted)}><strong>Response deadline:</strong> {lawMeta.deadline_days} days{lawMeta.effective_date ? ` (effective ${lawMeta.effective_date})` : ''}</span>
              <span {...stylex.props(fossStyles.muted)}><strong>Who may exercise:</strong> {lawMeta.who_may_exercise}</span>
              <span {...stylex.props(fossStyles.muted)}><strong>Regulator &amp; complaint route:</strong> {lawMeta.regulator_name}. {lawMeta.complaint_route}</span>
              {lawMeta.official_registry ? (
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <span {...stylex.props(fossStyles.badge)}>Official registry: {lawMeta.official_registry.name} ({lawMeta.official_registry.statute})</span>
                  <a data-testid="data_brokers.official_portal_link" href={lawMeta.official_registry.url} target="_blank" rel="noopener noreferrer" {...stylex.props(fossStyles.btn)}>Open Official Portal</a>
                </div>
              ) : null}
              <div {...stylex.props(fossStyles.rowWrap)}>
                <a data-testid="data_brokers.law_source_link" href={lawMeta.source_url} target="_blank" rel="noopener noreferrer" {...stylex.props(fossStyles.muted)}>Official source: {lawMeta.source_url}</a>
              </div>
            </div>
          ) : null}

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Exact Request Text Preview (Sent Verbatim Before Any Letter Is Drafted)</strong>
            <textarea readOnly data-testid="data_brokers.law_preview" value={registryNote ? `${lawBody}\n\n${registryNote}` : lawBody} {...stylex.props(fossStyles.codeArea, fossStyles.resumeArea)} aria-label="Exact statute text preview" />
          </div>

          {regionalTips.length > 0 ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              <strong>Free Official Steps &amp; State Broker Registries ({catalog?.places[state.place]?.[0] || state.place})</strong>
              {regionalTips.map((tip) => (
                <span key={tip.slice(0, 48)} {...stylex.props(fossStyles.muted)}>{tip}</span>
              ))}
            </div>
          ) : null}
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
