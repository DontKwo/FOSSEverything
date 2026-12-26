import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  rights_url?: string;
  website?: string;
  url?: string;
  only?: string[];
  regions?: string[];
  b2b?: boolean;
  notes?: string;
  priority?: 'Major' | 'Large' | 'Standard';
  priority_rank?: number;
  priority_reason?: string;
  priority_source_url?: string;
  priority_last_verified?: string;
}

interface MailProviderGuide {
  id: string;
  name: string;
  supported: boolean;
  smtp_host?: string;
  smtp_port?: number;
  smtp_tls?: string;
  alt_smtp_port?: number;
  imap_host?: string;
  imap_port?: number;
  imap_tls?: string;
  source_url: string;
  limits_note: string;
  steps: string[];
}

interface MailTransportSettings {
  smtpHost: string;
  smtpPort: number;
  smtpTls: 'starttls' | 'ssl';
  imapHost: string;
  imapPort: number;
  imapTls: 'ssl' | 'starttls';
  rememberPassword: boolean;
  delaySeconds: number;
  dailyBatchEnabled: boolean;
  dailyBatchLimit: number;
  againDays: number;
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
  provider_guides?: MailProviderGuide[];
  keyring_warning?: string;
  tooltips?: Record<string, string>;
  registry_sources?: Record<string, { name?: string; page?: string; brokers?: number; captured?: string }>;
  brokers: BrokerEntry[];
}

interface NameIdentifier {
  value: string;
  kind: 'legal' | 'alias' | 'former';
  include: boolean;
}

interface EmailIdentifier {
  value: string;
  role: 'search' | 'reply_only';
  include: boolean;
}

interface LocationIdentifier {
  city: string;
  region: string;
  country: string;
  kind: 'current' | 'past';
  include: boolean;
}

interface PhoneIdentifier {
  value: string;
  include: boolean;
}

interface ReplyResult {
  ref: string;
  broker: string;
  kind: string;
  meaning: string;
  next_action: string;
  folder?: string;
  highlight?: boolean;
}

interface ChaseReminderItem {
  ref: string;
  broker: string;
  to?: string;
  form?: string;
  subject?: string;
  body: string;
}

interface ChaseComplaintItem {
  ref: string;
  broker: string;
  why: string;
  regulator: string;
  how: string;
  include: string;
}

interface FormFieldMapping {
  label: string;
  type: string;
  required: string;
  asks: string;
  selector: string;
  entry_id?: string;
  mapped_value: string;
  mapped: boolean;
}

interface FormSafetyPlan {
  url: string;
  made_with: string;
  captcha_detected: boolean;
  id_check: boolean;
  auto_fill_ready: boolean;
  confidence_pct: number;
  blocking_reasons: string[];
  field_mappings: FormFieldMapping[];
  google_prefill_url: string;
  meaning?: string;
}

interface SavedState {
  stateVersion?: number;
  name: string;
  email: string;
  city: string;
  region: string;
  country: string;
  place: string;
  names: NameIdentifier[];
  emails: EmailIdentifier[];
  locations: LocationIdentifier[];
  phones: PhoneIdentifier[];
  streetAddress: string;
  includeStreetAddress: boolean;
  dateOfBirth: string;
  includeDateOfBirth: boolean;
  wizardCompleted: boolean;
  mailSettings: MailTransportSettings;
  sentIds: string[];
  skippedIds: string[];
  queuedFormsIds: string[];
  dailySendLog: Record<string, number>;
  trackerStatuses: Record<string, string>;
  learnedRules: string[];
  customBrokers: BrokerEntry[];
  autopilotMeta: {
    lastRunDay: string;
    lastSummaryText: string;
    intervalDays: number;
  };
}

const STORAGE_KEY = 'foss_data_brokers_web_state';
const TABS: readonly WorkspaceTab[] = [
  { id: 'profile', label: 'Start & Profile' },
  { id: 'directory', label: 'Brokers Directory' },
  { id: 'letters', label: 'Letters & Export' },
  { id: 'forms', label: 'Forms Assistant' },
  { id: 'tracker', label: 'Tracker' },
  { id: 'help', label: 'Help & Glossary' },
];

const GLOSSARY_ENTRIES: readonly { term: string; meaning: string }[] = [
  { term: 'Burner / Reply-only mailbox', meaning: 'A dedicated inbox used solely for privacy requests. When tagged Reply-only, it appears in From/Reply-To but is never listed as a search identifier.' },
  { term: 'B2B work-contact brokers', meaning: 'Companies selling workplace directories (work email, title, company phone). Excluded unless you explicitly opt in.' },
  { term: 'Jurisdiction', meaning: 'Your location determines which statutory section, response deadline (30, 45, or 90 days), and regulator complaint route your letters quote.' },
  { term: 'App password', meaning: 'A 16-character per-app login code generated in Gmail, Yahoo, or iCloud security settings after enabling 2-step verification.' },
  { term: 'SMTP & IMAP', meaning: 'SMTP sends mail through your provider (port 587 STARTTLS or 465 SSL). IMAP reads replies in read-only mode (port 993 SSL or 143 STARTTLS).' },
  { term: 'Registry', meaning: 'Official public data broker lists maintained by California CPPA, Oregon DFR, Texas SOS, and Vermont SOS.' },
  { term: 'Skip / Draft / Mark Sent', meaning: 'Skip hides a broker from batches; Draft builds local request text without sending; Mark Sent starts the deadline clock after you send manually.' },
  { term: 'Chase Overdue / Confirm Deleted', meaning: 'Chase Overdue builds reminders or regulator complaints once deadlines pass; Confirm Deleted marks a broker complete.' },
  { term: 'Status labels', meaning: 'Draft (not sent), Web Form Waiting (open URL manually), Sent & Waiting (clock running), Acknowledged (auto-receipt), Answered (reply sent), ID Wall / Refused Twice (ready to escalate), Bounced (dead email), Deleted / No Record (closed).' },
];

const ACTION_GUIDE_ENTRIES: readonly { tab: string; button: string; network: string; effect: string }[] = [
  { tab: 'Setup Wizard', button: 'Test Connection (No Send)', network: 'Uses network (Desktop SMTP + IMAP login only)', effect: 'Logs in to verify credentials, issues IMAP read-only select and SMTP NOOP, and disconnects without sending mail.' },
  { tab: 'Profile & Law', button: 'Save & Validate Profile', network: 'Local only (no network)', effect: 'Validates search identifiers, updates local state, and redrafts unsent local requests.' },
  { tab: 'Brokers Directory', button: 'Draft Letter / Skip / Search', network: 'Local only (no network)', effect: 'Filters your bundled or cached broker catalog and creates local request drafts or exclusions.' },
  { tab: 'Brokers Directory', button: 'Refresh Registries (Desktop)', network: 'Uses network (explicit confirmation)', effect: 'Downloads official public CSV registries (such as California CPPA) and merges updated privacy contacts.' },
  { tab: 'Letters & Export', button: 'Copy Letter / Export .eml ZIP / Mark Sent', network: 'Local only (no network)', effect: 'Writes .eml files or updates local tracker state; Open in Email Client hands off a mailto draft to your OS mail app.' },
  { tab: 'Letters & Export', button: 'Send Batch via SMTP (Desktop)', network: 'Uses network (user password)', effect: 'Sends your drafted removal emails with your chosen search identifiers through your configured mail provider.' },
  { tab: 'Tracker', button: 'Check Replies (Desktop IMAP) / Chase Overdue / Export', network: 'Check Replies uses network (IMAP read-only); others local only', effect: 'Scans replies matching open requests without sending or deleting mail; Chase Overdue generates local reminders and complaint summaries.' },
];

const ACTION_TIPS: Record<string, string> = {
  saveProfile: 'Validate and save your search profile locally, and refresh unsent local drafts.',
  searchBrokers: 'Filter brokers by company name or privacy email using local search only.',
  directoryMeta: 'Shows broker privacy contact email or web form channel.',
  letterTarget: 'Selected recipient address and request channel.',
  copyLetter: 'Copy subject and body locally to clipboard with no network request.',
  openMailto: 'Open this letter in your system email client as an unsent compose window.',
  exportEmlZip: 'Download a local ZIP of eligible .eml draft files with no network request.',
  letterBody: 'Exact email subject and body that will be sent.',
  exportBackup: 'Download a local JSON backup of your profile, settings, and sent or skipped lists.',
  batchLimit: 'Number of eligible email brokers to draft or send in this batch.',
  batchAll: 'Include every remaining eligible email broker in this batch.',
  delaySeconds: 'Seconds to wait between outgoing emails to reduce spam-filter throttling.',
  dailyBatch: 'Split large sends across days using a daily quota and resume remaining brokers tomorrow.',
  dailyCap: 'Maximum emails sent per calendar day when daily batching is enabled.',
  automateAll: 'Draft all eligible email requests, move web-form brokers to your Forms queue, and review before sending.',
  reviewBatch: 'Inspect recipient count, disclosed search identifiers, From address, and provider limits before sending.',
  startBatch: 'Begin sending or recording this batch one broker at a time (crash-safe; nothing is sent twice).',
  pauseResumeBatch: 'Pause or resume the active batch without duplicating sent requests.',
  cancelBatch: 'Stop the remaining batch after the active broker finishes.',
  tierFilter: 'Filter brokers by evidence-backed prominence tier (Major, Large, Standard).',
  channelFilter: 'Filter by opt-out channel (Email, Web Form only, or First-party Platform).',
  statusFilter: 'Filter by your current request state for each broker.',
  sortBy: 'Sort the directory by importance, name, channel, status, or due date.',
  applicableOnly: 'Show only brokers that hold data on people in your selected jurisdiction.',
  topNInput: 'How many top-importance brokers to select with the Top N Important preset.',
  topNPreset: 'Filter and sort the directory to the Top N highest-importance brokers.',
  bulkSelectRow: 'Select broker for bulk Draft, Skip, or Unskip actions.',
  bulkDraft: 'Build tailored request drafts or queue form drafts for all checked brokers.',
  bulkSkip: 'Exclude all checked brokers from batches and overdue follow-ups.',
  bulkUnskip: 'Restore all checked skipped brokers back into your active queue.',
  againDays: 'Days to wait before re-requesting a broker that said Deleted or No Record (default 180).',
  saveAgainDays: 'Save the re-request cooldown interval in days.',
  markSelectedSent: 'Mark checked drafted requests as Sent and start their statutory clock.',
  markAllDraftsSent: 'Mark all unsent drafts as Sent after confirmation.',
  chaseOverdue: 'Generate reminder drafts and regulator complaints for overdue brokers.',
  checkReplies: 'Scan INBOX, Spam/Junk, and All Mail read-only via IMAP for broker replies.',
  queueReminder: 'Queue this overdue reminder letter for sending.',
  overrideReply: 'Manually classify what this reply means and update its request status.',
  teachReply: 'Teach a short 2-12 word phrase rule so future mailbox scans classify similar replies automatically.',
  trackerSort: 'Click to sort tracker rows by this column.',
  confirmDeletedRow: 'Confirm the broker reported deletion completed.',
  refreshRegistry: 'Download latest official California CPPA registry CSV over the network.',
  importRegistry: 'Import a downloaded California, Oregon, or Texas registry CSV file locally.',
  openForm: 'Open this broker privacy web form in a new tab so you can submit manually.',
  checkForm: 'Fetch the web form page over the network and inspect what personal fields it requires.',
  formDemandsId: 'Record that this form demanded a photo ID or government ID so you can escalate.',
  copyProfileField: 'Copy this single profile field locally to paste into a web form.',
  markFormsSubmitted: 'Record selected web forms as submitted and start their statutory deadlines.',
  importBackup: 'Restore your profile, settings, and request tracker from a JSON backup after confirmation.',
  deleteAllData: 'Delete all local Data Broker state and outbox files after confirmation.',
  startAutopilot: 'Validate your profile, preview what gets disclosed, draft all eligible email & web-form requests, and launch full removal in one flow.',
  maintenanceSweep: 'Run a continuous maintenance pass: check replies, follow up overdue deadlines, flag due re-checks, and queue new drafts.',
  customTakedown: 'Add a specific people-search URL or privacy email address into your local queue and tracking dashboard.',
  analyzeFormSafe: 'Inspect the web form over the network once to check CAPTCHA or ID walls and verify 100% deterministic field matching.',
  approvePrefillForm: 'Explicitly agree to fill ONLY the verified fields listed for this specific form without touching CAPTCHAs.',
  submitAndNextForm: 'Record this web form as submitted, start its legal clock, and advance immediately to the next pending form.',
  quickProvider: 'Apply Gmail, Yahoo, iCloud, or No-Password Local Batch settings without opening the full wizard.',
  openFormsAssistant: 'Jump straight to your pending web forms step-by-step assistant.',
};

function HelpBadge({ tip }: { tip: string }): React.ReactElement {
  return (
    <span {...stylex.props(fossStyles.badge)} title={tip} aria-label={tip}>
      ?
    </span>
  );
}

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

export function migrateSavedBrowserState(raw: Partial<SavedState> | null): SavedState {
  const base: SavedState = {
    stateVersion: 2,
    name: '',
    email: '',
    city: '',
    region: '',
    country: 'United States',
    place: 'us_other',
    names: [{ value: '', kind: 'legal', include: true }],
    emails: [{ value: '', role: 'search', include: true }],
    locations: [{ city: '', region: '', country: 'United States', kind: 'current', include: true }],
    phones: [],
    streetAddress: '',
    includeStreetAddress: false,
    dateOfBirth: '',
    includeDateOfBirth: false,
    wizardCompleted: false,
    mailSettings: {
      smtpHost: '',
      smtpPort: 587,
      smtpTls: 'starttls',
      imapHost: '',
      imapPort: 993,
      imapTls: 'ssl',
      rememberPassword: false,
      delaySeconds: 2,
      dailyBatchEnabled: false,
      dailyBatchLimit: 100,
      againDays: 180,
    },
    sentIds: [],
    skippedIds: [],
    queuedFormsIds: [],
    dailySendLog: {},
    trackerStatuses: {},
    learnedRules: [],
    customBrokers: [],
    autopilotMeta: { lastRunDay: '', lastSummaryText: '', intervalDays: 30 },
  };
  if (!raw || typeof raw !== 'object') return base;
  const rawPlace = String(raw.place || 'us_other').trim().toLowerCase();
  const names: NameIdentifier[] = Array.isArray(raw.names) && raw.names.length > 0
    ? raw.names.map((n) => ({
        value: String(n?.value || ''),
        kind: n?.kind === 'alias' || n?.kind === 'former' ? n.kind : 'legal',
        include: n?.include !== false,
      }))
    : [{ value: String(raw.name || ''), kind: 'legal', include: true }];
  const emails: EmailIdentifier[] = Array.isArray(raw.emails) && raw.emails.length > 0
    ? raw.emails.map((em) => {
        const role = em?.role === 'reply_only' ? 'reply_only' : 'search';
        return { value: String(em?.value || ''), role, include: role === 'reply_only' ? false : em?.include !== false };
      })
    : [{ value: String(raw.email || ''), role: 'search', include: true }];
  const locations: LocationIdentifier[] = Array.isArray(raw.locations) && raw.locations.length > 0
    ? raw.locations.map((loc) => ({
        city: String(loc?.city || ''),
        region: String(loc?.region || ''),
        country: String(loc?.country ?? 'United States'),
        kind: loc?.kind === 'past' ? 'past' : 'current',
        include: loc?.include !== false,
      }))
    : [{ city: String(raw.city || ''), region: String(raw.region || ''), country: String(raw.country ?? 'United States'), kind: 'current', include: true }];
  const phones: PhoneIdentifier[] = Array.isArray(raw.phones)
    ? raw.phones.map((p) => ({ value: String(p?.value || ''), include: Boolean(p?.include) }))
    : [];
  const streetAddress = String(raw.streetAddress || '');
  const dateOfBirth = String(raw.dateOfBirth || '');
  const rawMail = (raw.mailSettings || {}) as Partial<MailTransportSettings>;
  const smtpTls = rawMail.smtpTls === 'ssl' ? 'ssl' : 'starttls';
  const imapTls = rawMail.imapTls === 'starttls' ? 'starttls' : 'ssl';
  return {
    stateVersion: Math.max(4, Number(raw.stateVersion || 0)),
    name: names[0]?.value || String(raw.name || ''),
    email: emails[0]?.value || String(raw.email || ''),
    city: locations[0]?.city || String(raw.city || ''),
    region: locations[0]?.region || String(raw.region || ''),
    country: locations[0]?.country || String(raw.country ?? 'United States'),
    place: LEGACY_PLACE_ALIASES[rawPlace] || rawPlace || 'us_other',
    names,
    emails,
    locations,
    phones,
    streetAddress,
    includeStreetAddress: Boolean(streetAddress && raw.includeStreetAddress),
    dateOfBirth,
    includeDateOfBirth: Boolean(dateOfBirth && raw.includeDateOfBirth),
    wizardCompleted: Boolean(raw.wizardCompleted),
    mailSettings: {
      smtpHost: String(rawMail.smtpHost || ''),
      smtpPort: Number(rawMail.smtpPort) || (smtpTls === 'ssl' ? 465 : 587),
      smtpTls,
      imapHost: String(rawMail.imapHost || ''),
      imapPort: Number(rawMail.imapPort) || (imapTls === 'starttls' ? 143 : 993),
      imapTls,
      rememberPassword: Boolean(rawMail.rememberPassword),
      delaySeconds: Number.isFinite(Number(rawMail.delaySeconds)) ? Math.max(0, Math.min(60, Number(rawMail.delaySeconds))) : 2,
      dailyBatchEnabled: Boolean(rawMail.dailyBatchEnabled),
      dailyBatchLimit: Math.max(1, Number(rawMail.dailyBatchLimit) || 100),
      againDays: Math.max(1, Number(rawMail.againDays) || 180),
    },
    sentIds: Array.isArray(raw.sentIds) ? raw.sentIds : [],
    skippedIds: Array.isArray(raw.skippedIds) ? raw.skippedIds : [],
    queuedFormsIds: Array.isArray(raw.queuedFormsIds) ? raw.queuedFormsIds : [],
    dailySendLog: raw.dailySendLog && typeof raw.dailySendLog === 'object' ? raw.dailySendLog : {},
    trackerStatuses: raw.trackerStatuses && typeof raw.trackerStatuses === 'object' ? raw.trackerStatuses : {},
    learnedRules: Array.isArray(raw.learnedRules) ? raw.learnedRules : [],
    customBrokers: Array.isArray(raw.customBrokers) ? raw.customBrokers : [],
    autopilotMeta: raw.autopilotMeta && typeof raw.autopilotMeta === 'object'
      ? {
          lastRunDay: String(raw.autopilotMeta.lastRunDay || ''),
          lastSummaryText: String(raw.autopilotMeta.lastSummaryText || ''),
          intervalDays: Math.max(7, Number(raw.autopilotMeta.intervalDays) || 30),
        }
      : { lastRunDay: '', lastSummaryText: '', intervalDays: 30 },
  };
}

export interface DisclosureDetails {
  lines: string[];
  replyNote: string;
  searchEmails: string[];
  searchIdentifierCount: number;
  text: string;
}

export function buildDisclosureDetails(state: SavedState): DisclosureDetails {
  const lines: string[] = [];
  const incNames = state.names.filter((n) => n.include && n.value.trim());
  for (const n of incNames) {
    const label = n.kind === 'legal' ? 'Full legal name' : n.kind === 'former' ? 'Former name' : 'Also known as / Alias';
    lines.push(`  ${label}: ${n.value.trim()}`);
  }
  const searchEmails = state.emails.filter((e) => e.role !== 'reply_only' && e.include && e.value.trim()).map((e) => e.value.trim());
  if (searchEmails[0]) lines.push(`  Email address: ${searchEmails[0]}`);
  for (const addr of searchEmails.slice(1)) {
    lines.push(`  Other email address: ${addr}`);
  }
  const incPhones = state.phones.filter((p) => p.include && p.value.trim()).map((p) => p.value.trim());
  for (const ph of incPhones) {
    lines.push(`  Phone number: ${ph}`);
  }
  const incLocs = state.locations.filter((loc) => loc.include && (loc.city.trim() || loc.region.trim() || loc.country.trim()));
  for (const loc of incLocs) {
    const formatted = [loc.city.trim(), loc.region.trim(), loc.country.trim()].filter(Boolean).join(', ');
    if (formatted) {
      const prefix = loc.kind === 'past' ? 'Past location (no street address)' : 'Location (no street address)';
      lines.push(`  ${prefix}: ${formatted}`);
    }
  }
  if (state.includeStreetAddress && state.streetAddress.trim()) {
    lines.push(`  Street address: ${state.streetAddress.trim()}`);
  }
  if (state.includeDateOfBirth && state.dateOfBirth.trim()) {
    lines.push(`  Date of birth: ${state.dateOfBirth.trim()}`);
  }
  const replyOnlyEmail = state.emails.find((e) => e.role === 'reply_only' && e.value.trim())?.value.trim() || '';
  const replyNote = replyOnlyEmail
    ? `I am writing from ${replyOnlyEmail}, an address I use only for privacy requests. It is not in your records; please do not add it to them or link it to me, and use it only to reply to this request.`
    : '';
  const searchIdentifierCount =
    incNames.length +
    searchEmails.length +
    incPhones.length +
    incLocs.length +
    (state.includeStreetAddress && state.streetAddress.trim() ? 1 : 0);
  const parts = [`Details, provided only so that you can locate my records:\n${lines.length ? lines.join('\n') : '  [No search identifiers selected]'}`];
  if (replyNote) parts.push(replyNote);
  return {
    lines,
    replyNote,
    searchEmails,
    searchIdentifierCount,
    text: parts.join('\n\n'),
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
      if (raw.registry_sources) setRegistrySources(raw.registry_sources);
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

  const [tierFilter, setTierFilter] = useState<string>('all');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'importance' | 'name' | 'channel' | 'status' | 'due_date'>('importance');
  const [applicableOnly, setApplicableOnly] = useState<boolean>(true);
  const [topNValue, setTopNValue] = useState<number>(25);
  const [topNActive, setTopNActive] = useState<boolean>(false);
  const [selectedBrokerKeys, setSelectedBrokerKeys] = useState<Record<string, boolean>>({});
  const [draftedIds, setDraftedIds] = useState<string[]>([]);
  const [skipDraftPrompt, setSkipDraftPrompt] = useState<string[] | null>(null);
  const [trackerFilter, setTrackerFilter] = useState<string>('all');
  const [trackerSortBy, setTrackerSortBy] = useState<'broker' | 'status' | 'due'>('broker');
  const [trackerSortDir, setTrackerSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedTrackerIds, setSelectedTrackerIds] = useState<Record<string, boolean>>({});
  const [confirmMarkAllOpen, setConfirmMarkAllOpen] = useState<boolean>(false);
  const [chaseResults, setChaseResults] = useState<{ reminders: ChaseReminderItem[]; complaints: ChaseComplaintItem[]; ran: boolean }>({ reminders: [], complaints: [], ran: false });
  const [replyResults, setReplyResults] = useState<ReplyResult[]>([]);
  const [replyNotice, setReplyNotice] = useState<string>('');
  const [overrideSelections, setOverrideSelections] = useState<Record<string, string>>({});
  const [teachKind, setTeachKind] = useState<string>('done');
  const [teachPhrase, setTeachPhrase] = useState<string>('');
  const [importSource, setImportSource] = useState<'ca' | 'or' | 'tx'>('or');
  const [registryStatusMsg, setRegistryStatusMsg] = useState<string>('');
  const [registrySources, setRegistrySources] = useState<Record<string, { name?: string; page?: string; brokers?: number; captured?: string }>>({});
  const [selectedFormIds, setSelectedFormIds] = useState<Record<string, boolean>>({});
  const [formCheckResults, setFormCheckResults] = useState<Record<string, string>>({});
  const [formActionNotice, setFormActionNotice] = useState<string>('');
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState<boolean>(false);
  const [importBackupOpen, setImportBackupOpen] = useState<boolean>(false);
  const [importBackupText, setImportBackupText] = useState<string>('');
  const [safetyNotice, setSafetyNotice] = useState<string>('');

  const todayIso = new Date().toISOString().slice(0, 10);
  const sentSet = useMemo(() => new Set(state.sentIds), [state.sentIds]);
  const skippedSet = useMemo(() => new Set(state.skippedIds), [state.skippedIds]);
  const draftedSet = useMemo(() => new Set(draftedIds), [draftedIds]);
  const queuedFormsSet = useMemo(() => new Set(state.queuedFormsIds), [state.queuedFormsIds]);

  const formUrlOf = (b: BrokerEntry): string => b.form || b.rights_url || (b.email ? '' : (b.website || ''));
  const brokerChannel = (b: BrokerEntry): 'email' | 'form' | 'site' => (b.email ? 'email' : (formUrlOf(b) ? 'form' : 'site'));
  const brokerStatus = (b: BrokerEntry): 'skipped' | 'sent' | 'form' | 'draft' | 'uncontacted' => {
    if (skippedSet.has(b.id)) return 'skipped';
    if (sentSet.has(b.id)) return 'sent';
    if (queuedFormsSet.has(b.id)) return 'form';
    if (draftedSet.has(b.id)) return 'draft';
    return 'uncontacted';
  };

  const allCatalogBrokers = useMemo(
    () => [...(catalog?.brokers || []), ...(state.customBrokers || [])],
    [catalog, state.customBrokers],
  );

  const applicableBrokers = useMemo(() => {
    if (!catalog) return [];
    const usSet = new Set(catalog.us_places || ['california', 'us_other']);
    return allCatalogBrokers.filter((b) => {
      if (applicableOnly && b.only && b.only.length > 0) {
        return b.only.includes(state.place) || (usSet.has(state.place) && b.only.includes('us_other'));
      }
      return true;
    });
  }, [catalog, allCatalogBrokers, applicableOnly, state.place]);

  const filteredBrokers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = applicableBrokers.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q) && !(b.email || '').toLowerCase().includes(q)) return false;
      if (tierFilter !== 'all' && (b.priority || 'Standard') !== tierFilter) return false;
      if (channelFilter === 'email' && !b.email) return false;
      if (channelFilter === 'form' && (Boolean(b.email) || !formUrlOf(b))) return false;
      if (channelFilter === 'platform' && !b.id.startsWith('app-')) return false;
      const st = brokerStatus(b);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      return true;
    });
    const statusOrder: Record<string, number> = { uncontacted: 1, draft: 2, form: 3, sent: 4, skipped: 5 };
    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'channel') return brokerChannel(a).localeCompare(brokerChannel(b)) || a.name.localeCompare(b.name);
      if (sortBy === 'status') return (statusOrder[brokerStatus(a)] || 9) - (statusOrder[brokerStatus(b)] || 9) || a.name.localeCompare(b.name);
      if (sortBy === 'due_date') {
        const aSent = sentSet.has(a.id) ? 0 : 1;
        const bSent = sentSet.has(b.id) ? 0 : 1;
        return aSent - bSent || a.name.localeCompare(b.name);
      }
      return (a.priority_rank || 3) - (b.priority_rank || 3) || a.name.localeCompare(b.name);
    });
    return topNActive ? list.slice(0, Math.max(1, topNValue)) : list;
  }, [applicableBrokers, search, tierFilter, channelFilter, statusFilter, sortBy, topNActive, topNValue, sentSet, skippedSet, draftedSet, queuedFormsSet]);

  const activeBroker = useMemo(
    () => allCatalogBrokers.find((b) => b.id === selectedBrokerId) ?? filteredBrokers[0] ?? null,
    [allCatalogBrokers, selectedBrokerId, filteredBrokers],
  );

  const disclosure = useMemo(() => buildDisclosureDetails(state), [state]);
  const [profileNotice, setProfileNotice] = useState<string>('');
  const [wizardOpen, setWizardOpen] = useState<boolean>(false);
  const [wizardStep, setWizardStep] = useState<number>(0);
  const [autopilotConfirmOpen, setAutopilotConfirmOpen] = useState<boolean>(false);
  const [autopilotConsentChecked, setAutopilotConsentChecked] = useState<boolean>(false);
  const [autopilotResultText, setAutopilotResultText] = useState<string>('');
  const [quickProviderPreset, setQuickProviderPreset] = useState<string>('local');
  const [customName, setCustomName] = useState<string>('');
  const [customTarget, setCustomTarget] = useState<string>('');
  const [customNotes, setCustomNotes] = useState<string>('');
  const [activeFormIdx, setActiveFormIdx] = useState<number>(0);
  const [copiedFieldLabel, setCopiedFieldLabel] = useState<string>('');
  const [formSafetyPlans, setFormSafetyPlans] = useState<Record<string, FormSafetyPlan>>({});
  const [perFormConsentChecked, setPerFormConsentChecked] = useState<Record<string, boolean>>({});
  const [perFormAutoSubmitChecked, setPerFormAutoSubmitChecked] = useState<Record<string, boolean>>({});
  const [formRunnerNotice, setFormRunnerNotice] = useState<string>('');
  const [mailPassword, setMailPassword] = useState<string>('');
  const [connectionStatus, setConnectionStatus] = useState<string>('');
  const [batchLimit, setBatchLimit] = useState<number>(25);
  const [batchAll, setBatchAll] = useState<boolean>(false);
  const [confirmBatchOpen, setConfirmBatchOpen] = useState<boolean>(false);
  const [batchStatus, setBatchStatus] = useState<'idle' | 'running' | 'paused' | 'cancelled' | 'done'>('idle');
  const [batchProgress, setBatchProgress] = useState<{ sent: number; total: number; note: string }>({ sent: 0, total: 0, note: '' });
  const batchPausedRef = useRef<boolean>(false);
  const batchCancelledRef = useRef<boolean>(false);

  const syncPrimaryFields = (next: SavedState): SavedState => ({
    ...next,
    name: next.names[0]?.value || '',
    email: next.emails.find((e) => e.role === 'reply_only')?.value || next.emails[0]?.value || '',
    city: next.locations[0]?.city || '',
    region: next.locations[0]?.region || '',
    country: next.locations[0]?.country || 'United States',
  });

  const handleSaveProfile = async (): Promise<void> => {
    if (disclosure.searchIdentifierCount === 0) {
      setProfileNotice('Validation error: include at least one search identifier (name, search email, phone, or location). Reply-only emails cannot be listed as search identifiers.');
      return;
    }
    const validEmails = state.emails.filter((e) => e.value.trim());
    if (validEmails.length === 0) {
      setProfileNotice('Validation error: enter at least one valid email address.');
      return;
    }
    const res = await callApi('data_brokers_save_profile', {
      name: state.name,
      email: state.email,
      city: state.city,
      region: state.region,
      country: state.country,
      place: state.place,
      names: state.names,
      emails: state.emails,
      locations: state.locations,
      phones: state.phones,
      street_address: state.streetAddress,
      include_street_address: state.includeStreetAddress,
      date_of_birth: state.dateOfBirth,
      include_date_of_birth: state.includeDateOfBirth,
    }, { silent: true });
    if (res.desktop_only) {
      setProfileNotice('Profile validated and saved locally in browser storage.');
    } else if (res.ok === false) {
      setProfileNotice(res.error || 'Could not save profile.');
    } else {
      setProfileNotice(`Profile saved cleanly (${String(res.redrafted_count ?? 0)} unsent drafts updated).`);
    }
  };

  const handleTestConnection = async (): Promise<void> => {
    setConnectionStatus('Testing encrypted SMTP and IMAP login without sending any mail...');
    const res = await callApi('data_brokers_test_connection', {
      email: state.email,
      password: mailPassword,
      smtp_host: state.mailSettings.smtpHost,
      smtp_port: state.mailSettings.smtpPort,
      smtp_tls: state.mailSettings.smtpTls,
      imap_host: state.mailSettings.imapHost,
      imap_port: state.mailSettings.imapPort,
      imap_tls: state.mailSettings.imapTls,
    }, { silent: true });
    if (res.desktop_only) {
      setConnectionStatus('Desktop runtime required: pure browser tabs cannot open raw SMTP/IMAP sockets. Use Export .eml ZIP / Open in Email Client in Browser mode, or run the Desktop installer for direct SMTP/IMAP tests.');
      return;
    }
    if (res.ok === false) {
      setConnectionStatus(res.error || 'Connection test failed.');
      return;
    }
    const smtpInfo = res.smtp as { host?: string; port?: number; tls?: string } | undefined;
    const imapInfo = res.imap as { host?: string; port?: number; tls?: string } | undefined;
    setConnectionStatus(`Connected cleanly without sending: SMTP ${smtpInfo?.host}:${smtpInfo?.port} (${smtpInfo?.tls}) and IMAP ${imapInfo?.host}:${imapInfo?.port} (${imapInfo?.tls}).`);
  };

  const handleFinishWizard = async (): Promise<void> => {
    setState((s) => ({ ...s, wizardCompleted: true }));
    setWizardOpen(false);
    await callApi('data_brokers_save_mail_settings', {
      smtp_host: state.mailSettings.smtpHost,
      smtp_port: state.mailSettings.smtpPort,
      smtp_tls: state.mailSettings.smtpTls,
      imap_host: state.mailSettings.imapHost,
      imap_port: state.mailSettings.imapPort,
      imap_tls: state.mailSettings.imapTls,
      wizard_completed: true,
      remember_password: state.mailSettings.rememberPassword,
      password: state.mailSettings.rememberPassword ? mailPassword : '',
      delay_seconds: state.mailSettings.delaySeconds,
      daily_batch_limit: state.mailSettings.dailyBatchEnabled ? state.mailSettings.dailyBatchLimit : 0,
    }, { silent: true });
  };

  const buildLetter = (b: BrokerEntry): { subject: string; body: string } => {
    const sender = state.names.find((n) => n.kind === 'legal' && n.value.trim())?.value.trim() || state.name.trim() || '[Your Name]';
    const ref = `FOSS-${b.id.toUpperCase().slice(0, 8)}`;
    const subject = `${lawTitle} from ${sender} [${ref}]`;
    const isPlatform = b.id.startsWith('app-');
    const parts = [
      `To the privacy contact at ${b.name},`,
      `I am ${sender}. This is my own request about my own personal information.`,
      lawBody,
      ...(!isPlatform && registryNote ? [registryNote] : []),
      'Please locate only records matching me and the details below, delete matching personal information, and opt me out of sale or sharing.',
      disclosure.text,
      `Please confirm completion within ${deadlineDays} days. Reference ${ref}.`,
      sender,
    ];
    return { subject, body: parts.join('\n\n') };
  };

  const eligibleEmailBrokers = useMemo(
    () => applicableBrokers.filter((b) => Boolean(b.email) && !sentSet.has(b.id) && !skippedSet.has(b.id)),
    [applicableBrokers, sentSet, skippedSet],
  );
  const eligibleFormBrokers = useMemo(
    () => applicableBrokers.filter((b) => !b.email && Boolean(formUrlOf(b)) && !sentSet.has(b.id) && !skippedSet.has(b.id)),
    [applicableBrokers, sentSet, skippedSet],
  );
  const downloadEmlBatch = async (): Promise<void> => {
    if (!catalog) return;
    const files = eligibleEmailBrokers
      .slice(0, batchAll ? eligibleEmailBrokers.length : Math.max(1, batchLimit))
      .map((b) => {
        const { subject, body } = buildLetter(b);
        const eml = `To: ${b.email}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`;
        return { name: `${b.id}.eml`, bytes: new TextEncoder().encode(eml) };
      });
    const z = await createZipFromFiles(files, 6);
    downloadBytes(z.bytes, 'data_broker_letters_eml.zip', 'application/zip');
  };
  const sentTodayCount = state.dailySendLog[todayIso] || 0;
  const remainingTodayAllowance = state.mailSettings.dailyBatchEnabled
    ? Math.max(0, state.mailSettings.dailyBatchLimit - sentTodayCount)
    : eligibleEmailBrokers.length;
  const requestedEmailBatch = eligibleEmailBrokers.slice(
    0,
    Math.min(batchAll ? eligibleEmailBrokers.length : Math.max(1, batchLimit), remainingTodayAllowance),
  );
  const fromEmail = state.emails.find((e) => e.role === 'reply_only' && e.value.trim())?.value.trim() || state.email.trim() || '[not set]';
  const fromDomain = fromEmail.includes('@') ? fromEmail.split('@')[1].toLowerCase() : '';
  const providerLimitWarning = fromDomain.includes('gmail') || fromDomain.includes('googlemail')
    ? 'Gmail limits personal accounts to 500 recipients per rolling 24 hours (support.google.com/mail/answer/22839). Use Daily Batches for larger runs.'
    : fromDomain.includes('icloud') || fromDomain.includes('me.com') || fromDomain.includes('mac.com')
      ? 'Apple limits iCloud Mail to 1,000 messages and recipients per day (support.apple.com/en-us/102568).'
      : fromDomain.includes('yahoo')
        ? 'Yahoo applies dynamic anti-spam rate throttling without a published fixed daily cap; keep a delay between sends.'
        : 'Mail providers enforce daily sending caps; keep at least a 2-second delay and enable Daily Batches for large queues.';

  const handleAutomateEverything = async (): Promise<void> => {
    const formIds = eligibleFormBrokers.map((b) => b.id);
    setBatchAll(true);
    setState((s) => ({
      ...s,
      queuedFormsIds: Array.from(new Set([...s.queuedFormsIds, ...formIds])),
    }));
    await callApi('data_brokers_generate_letters', {
      limit: 100000,
      all: true,
      automate_everything: true,
    }, { silent: true });
    setConfirmBatchOpen(true);
  };

  const handleStartBatch = async (): Promise<void> => {
    if (disclosure.searchIdentifierCount === 0) {
      setBatchProgress({ sent: 0, total: 0, note: 'Save a profile with at least one search identifier before sending.' });
      return;
    }
    const batchTargets = [...requestedEmailBatch];
    if (batchTargets.length === 0) {
      setBatchProgress({
        sent: 0,
        total: 0,
        note: state.mailSettings.dailyBatchEnabled && remainingTodayAllowance === 0
          ? `Daily batch limit (${state.mailSettings.dailyBatchLimit}/day) already reached for ${todayIso}; resume tomorrow.`
          : 'No unsent eligible email brokers remain in this selection.',
      });
      return;
    }
    batchPausedRef.current = false;
    batchCancelledRef.current = false;
    setBatchStatus('running');
    setBatchProgress({ sent: 0, total: batchTargets.length, note: `Preparing batch of ${batchTargets.length} broker(s)...` });

    const desktopRes = await callApi('data_brokers_send_smtp', {
      limit: batchAll ? 100000 : Math.max(1, batchLimit),
      all: batchAll,
      password: mailPassword,
      smtp_host: state.mailSettings.smtpHost,
      smtp_port: state.mailSettings.smtpPort,
      smtp_tls: state.mailSettings.smtpTls,
      delay_seconds: state.mailSettings.delaySeconds,
      daily_limit: state.mailSettings.dailyBatchEnabled ? state.mailSettings.dailyBatchLimit : 0,
    }, { silent: true });

    if (!desktopRes.desktop_only) {
      if (desktopRes.ok === false) {
        setBatchStatus('idle');
        setBatchProgress({ sent: 0, total: batchTargets.length, note: desktopRes.error || 'SMTP batch send failed.' });
        return;
      }
      const sentCount = Number(desktopRes.count || 0);
      setBatchStatus('done');
      setBatchProgress({ sent: sentCount, total: batchTargets.length, note: `Sent ${sentCount} email(s) via desktop SMTP.` });
      return;
    }

    // Pure browser mode: export .eml ZIP once, then checkpoint each broker state atomically with Pause/Resume/Cancel.
    await downloadEmlBatch();
    const waitMs = Math.min(250, Math.round(state.mailSettings.delaySeconds * 40));
    let completed = 0;
    for (const broker of batchTargets) {
      while (batchPausedRef.current && !batchCancelledRef.current) {
        setBatchStatus('paused');
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      if (batchCancelledRef.current) {
        setBatchStatus('cancelled');
        setBatchProgress({ sent: completed, total: batchTargets.length, note: `Cancelled after recording ${completed} of ${batchTargets.length}. Remaining brokers stay unsent.` });
        return;
      }
      setBatchStatus('running');
      setState((prev) => {
        if (prev.sentIds.includes(broker.id)) return prev;
        return {
          ...prev,
          sentIds: [...prev.sentIds, broker.id],
          dailySendLog: {
            ...prev.dailySendLog,
            [todayIso]: (prev.dailySendLog[todayIso] || 0) + 1,
          },
        };
      });
      completed += 1;
      setBatchProgress({ sent: completed, total: batchTargets.length, note: `Recorded ${completed}/${batchTargets.length}: ${broker.name}` });
      if (waitMs > 0 && completed < batchTargets.length) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
    setBatchStatus('done');
    setBatchProgress({ sent: completed, total: batchTargets.length, note: `Batch complete: exported .eml ZIP and recorded ${completed} request(s).` });
  };

  const handlePauseResumeBatch = async (): Promise<void> => {
    const nextPaused = !batchPausedRef.current;
    batchPausedRef.current = nextPaused;
    setBatchStatus(nextPaused ? 'paused' : 'running');
    await callApi('data_brokers_send_control', { action: nextPaused ? 'pause' : 'resume' }, { silent: true });
  };

  const handleCancelBatch = async (): Promise<void> => {
    batchCancelledRef.current = true;
    batchPausedRef.current = false;
    setBatchStatus('cancelled');
    await callApi('data_brokers_send_control', { action: 'cancel' }, { silent: true });
  };

  const handleBulkDirectoryAction = async (action: 'draft' | 'skip' | 'unskip'): Promise<void> => {
    const chosen = Object.entries(selectedBrokerKeys).filter(([, checked]) => checked).map(([id]) => id);
    if (chosen.length === 0) return;
    if (action === 'skip') {
      const hasUnsent = chosen.some((id) => draftedSet.has(id) || queuedFormsSet.has(id));
      if (hasUnsent) {
        setSkipDraftPrompt(chosen);
        return;
      }
      setState((s) => ({ ...s, skippedIds: Array.from(new Set([...s.skippedIds, ...chosen])) }));
    } else if (action === 'unskip') {
      const drop = new Set(chosen);
      setState((s) => ({ ...s, skippedIds: s.skippedIds.filter((id) => !drop.has(id)) }));
    } else {
      setDraftedIds((prev) => Array.from(new Set([...prev, ...chosen])));
      const formAdds = chosen.filter((id) => {
        const b = catalog?.brokers.find((item) => item.id === id);
        return Boolean(b && !b.email && formUrlOf(b));
      });
      if (formAdds.length > 0) {
        setState((s) => ({ ...s, queuedFormsIds: Array.from(new Set([...s.queuedFormsIds, ...formAdds])) }));
      }
    }
    await callApi('data_brokers_bulk_action', { broker_keys: chosen, action }, { silent: true });
    setSelectedBrokerKeys({});
  };

  const handleRequestSkip = async (brokerId: string): Promise<void> => {
    if (draftedSet.has(brokerId) || queuedFormsSet.has(brokerId)) {
      setSkipDraftPrompt([brokerId]);
      return;
    }
    setState((s) => ({ ...s, skippedIds: Array.from(new Set([...s.skippedIds, brokerId])) }));
    await callApi('data_brokers_toggle_skip', { broker_key: brokerId, skip: true }, { silent: true });
  };

  const confirmSkipWithDraftChoice = async (deleteUnsentDrafts: boolean): Promise<void> => {
    if (!skipDraftPrompt) return;
    const targetIds = skipDraftPrompt;
    const dropSet = new Set(targetIds);
    setState((s) => ({
      ...s,
      skippedIds: Array.from(new Set([...s.skippedIds, ...targetIds])),
      queuedFormsIds: deleteUnsentDrafts ? s.queuedFormsIds.filter((id) => !dropSet.has(id)) : s.queuedFormsIds,
    }));
    if (deleteUnsentDrafts) {
      setDraftedIds((prev) => prev.filter((id) => !dropSet.has(id)));
    }
    await callApi('data_brokers_bulk_action', {
      broker_keys: targetIds,
      action: 'skip',
      delete_unsent_drafts: deleteUnsentDrafts,
    }, { silent: true });
    setSkipDraftPrompt(null);
    setSelectedBrokerKeys({});
  };

  const trackerRows = useMemo(() => {
    const allIds = Array.from(new Set([...draftedIds, ...state.sentIds, ...state.queuedFormsIds, ...Object.keys(state.trackerStatuses)]));
    return allIds.map((id) => {
      const b = allCatalogBrokers.find((item) => item.id === id);
      const overrideSt = state.trackerStatuses[id];
      const st = overrideSt || (state.sentIds.includes(id) ? 'sent' : (state.queuedFormsIds.includes(id) ? 'form' : 'draft'));
      return {
        id,
        name: b?.name || id,
        email: b?.email || '',
        form: b ? formUrlOf(b) : '',
        status: st,
        dueDays: deadlineDays,
      };
    });
  }, [allCatalogBrokers, draftedIds, state.sentIds, state.queuedFormsIds, state.trackerStatuses, deadlineDays]);

  const trackerCounts = useMemo(() => {
    const map: Record<string, number> = { all: trackerRows.length, draft: 0, form: 0, sent: 0, overdue: 0, done: 0, no_record: 0, refused: 0 };
    for (const row of trackerRows) {
      if (row.status === 'sent' || row.status === 'acknowledged' || row.status === 'answered') {
        map.sent += 1;
      } else if (row.status in map) {
        map[row.status] += 1;
      }
    }
    return map;
  }, [trackerRows]);

  const filteredTrackerRows = useMemo(() => {
    const filtered = trackerRows.filter((r) => {
      if (trackerFilter === 'all') return true;
      if (trackerFilter === 'sent') return r.status === 'sent' || r.status === 'acknowledged' || r.status === 'answered';
      return r.status === trackerFilter;
    });
    const mult = trackerSortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (trackerSortBy === 'status') return mult * a.status.localeCompare(b.status) || a.name.localeCompare(b.name);
      if (trackerSortBy === 'due') return mult * (a.dueDays - b.dueDays) || a.name.localeCompare(b.name);
      return mult * a.name.localeCompare(b.name);
    });
  }, [trackerRows, trackerFilter, trackerSortBy, trackerSortDir]);

  const handleBulkMarkSent = async (allDrafts: boolean): Promise<void> => {
    const chosen = allDrafts
      ? trackerRows.filter((r) => r.status === 'draft' || r.status === 'form').map((r) => r.id)
      : Object.entries(selectedTrackerIds).filter(([, checked]) => checked).map(([id]) => id);
    if (chosen.length === 0) return;
    setState((s) => ({
      ...s,
      sentIds: Array.from(new Set([...s.sentIds, ...chosen])),
    }));
    setSelectedTrackerIds({});
    setConfirmMarkAllOpen(false);
    await callApi('data_brokers_bulk_mark_sent', { all_drafts: allDrafts, refs: chosen }, { silent: true });
  };

  const handleChaseOverdue = async (): Promise<void> => {
    const res = await callApi('data_brokers_generate_chases', { confirm: true }, { silent: true });
    if (!res.desktop_only && res.ok !== false) {
      setChaseResults({
        reminders: (res.reminders as ChaseReminderItem[]) || [],
        complaints: (res.complaints as ChaseComplaintItem[]) || [],
        ran: true,
      });
      return;
    }
    const localReminders: ChaseReminderItem[] = trackerRows
      .filter((r) => r.status === 'sent' || r.status === 'acknowledged' || r.status === 'answered')
      .slice(0, 10)
      .map((r) => ({
        ref: r.id,
        broker: r.name,
        to: r.email || r.form,
        subject: `Overdue follow-up reminder: ${r.name} [${r.id}]`,
        body: `Follow-up reminder under ${lawTitle}: deadline (${deadlineDays}d) has elapsed for request ${r.id}. Please confirm deletion.`,
      }));
    const regName = lawMeta?.regulator_name || 'Relevant Privacy Regulator';
    const regHow = lawMeta?.complaint_route || 'Submit your request copy and correspondence log via the official complaint portal.';
    const localComplaints: ChaseComplaintItem[] = trackerRows
      .filter((r) => r.status === 'refused')
      .map((r) => ({
        ref: r.id,
        broker: r.name,
        why: 'Refused twice or refused to process statutory deletion request.',
        regulator: regName,
        how: regHow,
        include: 'Original request copy, broker replies, and follow-up notice.',
      }));
    setChaseResults({ reminders: localReminders, complaints: localComplaints, ran: true });
  };

  const handleCheckReplies = async (): Promise<void> => {
    const res = await callApi('data_brokers_check_replies', {
      password: mailPassword,
      imap_host: state.mailSettings.imapHost,
      imap_port: state.mailSettings.imapPort,
      imap_tls: state.mailSettings.imapTls,
    }, { silent: true });
    if (res.desktop_only) {
      setReplyNotice('IMAP mailbox scan (INBOX, Spam/Junk, All Mail read-only) requires Desktop runtime. You can still classify or teach rules below.');
      return;
    }
    if (res.ok === false) {
      setReplyNotice(res.error || 'Could not scan mailbox.');
      return;
    }
    const list = (res.replies as ReplyResult[]) || [];
    setReplyResults(list);
    setReplyNotice(`Scanned INBOX, Spam/Junk, and All Mail: ${list.length} matching reply(s).`);
  };

  const handleOverrideReply = async (ref: string): Promise<void> => {
    const chosenKind = overrideSelections[ref] || 'done';
    setState((s) => ({
      ...s,
      trackerStatuses: { ...s.trackerStatuses, [ref]: chosenKind === 'received' ? 'acknowledged' : chosenKind },
    }));
    setReplyResults((prev) => prev.map((r) => (r.ref === ref ? { ...r, kind: chosenKind } : r)));
    await callApi('data_brokers_override_reply', { ref, kind: chosenKind }, { silent: true });
  };

  const handleTeachReply = async (): Promise<void> => {
    const phrase = teachPhrase.trim().toLowerCase();
    const words = phrase.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 12 || /[\d@/]/.test(phrase)) {
      setReplyNotice('Validation error: enter 2 to 12 words without numbers, emails, or URLs.');
      return;
    }
    const rule = `${teachKind}: ${words.join(' ')}`;
    setState((s) => ({ ...s, learnedRules: Array.from(new Set([...s.learnedRules, rule])) }));
    setTeachPhrase('');
    setReplyNotice(`Learned local reply rule: ${rule}`);
    await callApi('data_brokers_teach_reply', { kind: teachKind, phrase: words.join(' ') }, { silent: true });
  };

  const handleRefreshRegistry = async (): Promise<void> => {
    setRegistryStatusMsg('Fetching public registry updates...');
    const res = await callApi('data_brokers_refresh_registry', { confirm: true }, { silent: true });
    if (res.desktop_only) {
      setRegistryStatusMsg('Live registry download uses the Desktop API or Import Registry File... below for local OR/TX/CA CSV uploads.');
      return;
    }
    if (res.ok === false) {
      setRegistryStatusMsg(res.error || 'Could not refresh registry.');
      return;
    }
    if (res.sources && typeof res.sources === 'object') {
      setRegistrySources(res.sources as Record<string, { name?: string; page?: string; brokers?: number; captured?: string }>);
    }
    setRegistryStatusMsg(`Registry refreshed: ${String(res.in_registry || 0)} entries (${String(res.new || 0)} new).`);
  };

  const handleImportRegistryFile = async (): Promise<void> => {
    const pickRes = await callApi('select_file', {
      title: 'Import Registry CSV File',
      file_types: [{ name: 'CSV Registry (*.csv)', extensions: ['csv'] }],
    }, { silent: true });
    if (!pickRes.desktop_only) {
      if (pickRes.cancelled || !pickRes.path) return;
      const impRes = await callApi('data_brokers_import_registry', {
        source_key: importSource,
        file_path: String(pickRes.path),
      }, { silent: true });
      if (impRes.ok === false) {
        setRegistryStatusMsg(impRes.error || 'Import failed.');
        return;
      }
      if (impRes.sources && typeof impRes.sources === 'object') {
        setRegistrySources(impRes.sources as Record<string, { name?: string; page?: string; brokers?: number; captured?: string }>);
      }
      setRegistryStatusMsg(`Imported ${String(impRes.in_registry || 0)} row(s) into ${importSource.toUpperCase()}.`);
      return;
    }
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.csv,text/csv';
    picker.onchange = () => {
      const f = picker.files?.[0];
      if (!f) return;
      void f.text().then((txt) => {
        const lines = txt.split(/\r?\n/).filter((ln) => ln.trim().length > 0);
        const count = Math.max(0, lines.length - 1);
        const today = new Date().toISOString().slice(0, 10);
        setRegistrySources((prev) => ({
          ...prev,
          [importSource]: { ...prev[importSource], brokers: count, captured: today },
        }));
        setRegistryStatusMsg(`Parsed ${count} row(s) from ${f.name} for ${importSource.toUpperCase()} (${today}).`);
      });
    };
    picker.click();
  };

  const formsQueueBrokers = useMemo(() => {
    const activeIds = new Set([...state.queuedFormsIds, ...eligibleFormBrokers.map((b) => b.id)]);
    return applicableBrokers.filter((b) => activeIds.has(b.id) && !b.email && Boolean(formUrlOf(b)) && !sentSet.has(b.id) && !skippedSet.has(b.id));
  }, [applicableBrokers, state.queuedFormsIds, eligibleFormBrokers, sentSet, skippedSet]);

  const copyableProfileFields = useMemo(() => {
    const out: { label: string; value: string }[] = [];
    for (const n of state.names.filter((x) => x.include && x.value.trim())) {
      out.push({ label: n.kind === 'legal' ? 'Name' : `Name (${n.kind})`, value: n.value.trim() });
    }
    const sEmails = state.emails.filter((e) => e.role !== 'reply_only' && e.include && e.value.trim());
    sEmails.forEach((e, idx) => out.push({ label: idx === 0 ? 'Search Email' : `Email #${idx + 1}`, value: e.value.trim() }));
    const locs = state.locations.filter((l) => l.include);
    if (locs[0]?.city.trim()) out.push({ label: 'City', value: locs[0].city.trim() });
    if (locs[0]?.region.trim()) out.push({ label: 'Region', value: locs[0].region.trim() });
    if (locs[0]?.country.trim()) out.push({ label: 'Country', value: locs[0].country.trim() });
    state.phones.filter((p) => p.include && p.value.trim()).forEach((p, idx) => out.push({ label: idx === 0 ? 'Phone' : `Phone #${idx + 1}`, value: p.value.trim() }));
    if (state.includeStreetAddress && state.streetAddress.trim()) out.push({ label: 'Street Address', value: state.streetAddress.trim() });
    if (state.includeDateOfBirth && state.dateOfBirth.trim()) out.push({ label: 'Date of Birth', value: state.dateOfBirth.trim() });
    return out;
  }, [state]);

  const handleBulkSubmitForms = async (): Promise<void> => {
    const chosen = Object.entries(selectedFormIds).filter(([, checked]) => checked).map(([id]) => id);
    if (chosen.length === 0) return;
    setState((s) => ({
      ...s,
      sentIds: Array.from(new Set([...s.sentIds, ...chosen])),
      queuedFormsIds: s.queuedFormsIds.filter((id) => !chosen.includes(id)),
    }));
    setSelectedFormIds({});
    setFormActionNotice(`Marked ${chosen.length} web form request(s) submitted.`);
    await callApi('data_brokers_bulk_mark_sent', { refs: chosen }, { silent: true });
  };

  const handleCheckForm = async (b: BrokerEntry): Promise<void> => {
    const targetUrl = formUrlOf(b);
    const res = await callApi('data_brokers_check_form', { ref: b.id, url: targetUrl }, { silent: true });
    if (res.desktop_only) {
      setFormCheckResults((prev) => ({
        ...prev,
        [b.id]: 'Inspecting external forms over HTTPS requires Desktop runtime (never fetches from browser to avoid CORS leaks). Compare fields against your Copy Profile buttons above before submitting.',
      }));
      return;
    }
    if (res.ok === false) {
      setFormCheckResults((prev) => ({ ...prev, [b.id]: res.error || 'Could not inspect form.' }));
      return;
    }
    setFormCheckResults((prev) => ({ ...prev, [b.id]: String(res.meaning || 'Form inspected.') }));
  };

  const handleFormDemandsId = async (b: BrokerEntry): Promise<void> => {
    const res = await callApi('data_brokers_form_demands_id', { ref: b.id }, { silent: true });
    if (!res.desktop_only && res.ok !== false) {
      setFormActionNotice(String(res.meaning || `Escalated ${b.name} ID wall.`));
      return;
    }
    const regName = lawMeta?.regulator_name || 'your privacy regulator';
    const nextMsg = b.email
      ? `${b.name} form demanded ID. Refusing ID upload; switching back to written email removal notice.`
      : `${b.name} form demanded ID and publishes no email. Recorded as ID Wall; escalate to ${regName}.`;
    setState((s) => ({
      ...s,
      trackerStatuses: { ...s.trackerStatuses, [b.id]: 'refused' },
    }));
    setFormActionNotice(nextMsg);
  };

  const handleImportBackupConfirm = async (): Promise<void> => {
    try {
      const parsed = JSON.parse(importBackupText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        setSafetyNotice('Invalid backup JSON: expected object.');
        return;
      }
      const nextState = migrateSavedBrowserState(parsed as Partial<SavedState>);
      setState(nextState);
      setImportBackupOpen(false);
      setImportBackupText('');
      await callApi('data_brokers_import_backup', { backup_json: importBackupText, confirm: true }, { silent: true });
      setSafetyNotice('Backup imported and migrated cleanly.');
    } catch {
      setSafetyNotice('Invalid JSON format in backup payload.');
    }
  };

  const handleDeleteAllDataConfirm = async (): Promise<void> => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setState(migrateSavedBrowserState(null));
    setDraftedIds([]);
    setReplyResults([]);
    setChaseResults({ reminders: [], complaints: [], ran: false });
    setConfirmDeleteAllOpen(false);
    await callApi('data_brokers_delete_all_data', { confirm: true }, { silent: true });
    setSafetyNotice('All saved personal details, drafts, and request records have been deleted.');
  };

  const handleApplyProviderPreset = (presetId: string): void => {
    setQuickProviderPreset(presetId);
    const guide = catalog?.provider_guides?.find((g) => g.id === presetId && g.supported);
    if (!guide) return;
    setState((s) => ({
      ...s,
      mailSettings: {
        ...s.mailSettings,
        smtpHost: guide.smtp_host || s.mailSettings.smtpHost,
        smtpPort: guide.smtp_port || 587,
        smtpTls: guide.smtp_tls === 'ssl' ? 'ssl' : 'starttls',
        imapHost: guide.imap_host || s.mailSettings.imapHost,
        imapPort: guide.imap_port || 993,
        imapTls: guide.imap_tls === 'starttls' ? 'starttls' : 'ssl',
      },
    }));
  };

  const handleStartFullRemovalClick = (): void => {
    if (disclosure.searchIdentifierCount === 0) {
      setAutopilotResultText('Enter at least one name, search email, or location to include before starting removal.');
      return;
    }
    const validEmails = state.emails.filter((e) => e.value.trim());
    if (validEmails.length === 0) {
      setAutopilotResultText('Enter at least one valid email address to start removal.');
      return;
    }
    setAutopilotConfirmOpen(true);
  };

  const handleConfirmAutopilotRun = async (): Promise<void> => {
    if (!autopilotConsentChecked) {
      setAutopilotResultText('Check the consent box confirming who will receive your selected search details before starting.');
      return;
    }
    await handleSaveProfile();
    const emailIds = eligibleEmailBrokers.map((b) => b.id);
    const formIds = eligibleFormBrokers.map((b) => b.id);
    const res = await callApi('data_brokers_run_autopilot', {
      password: mailPassword,
      smtp_host: state.mailSettings.smtpHost,
      smtp_port: state.mailSettings.smtpPort,
      smtp_tls: state.mailSettings.smtpTls,
      imap_host: state.mailSettings.imapHost,
      imap_port: state.mailSettings.imapPort,
      imap_tls: state.mailSettings.imapTls,
      daily_limit: state.mailSettings.dailyBatchEnabled ? state.mailSettings.dailyBatchLimit : 0,
      delay_seconds: state.mailSettings.delaySeconds,
      check_replies: Boolean(mailPassword),
      send_emails: Boolean(mailPassword),
      refresh_registries: false,
      interval_days: state.autopilotMeta.intervalDays,
    }, { silent: true });

    let nextMsg = '';
    if (!res.desktop_only && res.ok !== false) {
      const sentCnt = Number(res.emails_sent || 0);
      const draftCnt = Number(res.email_drafts_created || 0);
      const formsPending = Number(res.forms_pending_total || formIds.length);
      nextMsg = `Autopilot sweep completed: ${sentCnt} email(s) sent, ${draftCnt} new draft(s), ${formsPending} web form(s) queued in Forms Assistant.`;
      setAutopilotResultText(nextMsg);
      setDraftedIds((prev) => Array.from(new Set([...prev, ...emailIds])));
      setState((s) => ({
        ...s,
        queuedFormsIds: Array.from(new Set([...s.queuedFormsIds, ...formIds])),
        autopilotMeta: { ...s.autopilotMeta, lastRunDay: todayIso, lastSummaryText: nextMsg },
      }));
    } else {
      // Browser offline mode: queue all eligible emails + forms locally and download ready .eml ZIP when email brokers exist.
      if (emailIds.length > 0) {
        await downloadEmlBatch();
      }
      nextMsg = `Full removal prepared locally: ${emailIds.length} email letter(s) drafted, ${formIds.length} web form(s) ready in Forms Assistant.`;
      setAutopilotResultText(nextMsg);
      setDraftedIds((prev) => Array.from(new Set([...prev, ...emailIds])));
      setState((s) => ({
        ...s,
        queuedFormsIds: Array.from(new Set([...s.queuedFormsIds, ...formIds])),
        autopilotMeta: { ...s.autopilotMeta, lastRunDay: todayIso, lastSummaryText: nextMsg },
      }));
    }
    setAutopilotConfirmOpen(false);
    setAutopilotConsentChecked(false);
  };

  const handleMaintenanceSweep = async (): Promise<void> => {
    const res = await callApi('data_brokers_run_autopilot', {
      password: mailPassword,
      smtp_host: state.mailSettings.smtpHost,
      smtp_port: state.mailSettings.smtpPort,
      smtp_tls: state.mailSettings.smtpTls,
      imap_host: state.mailSettings.imapHost,
      imap_port: state.mailSettings.imapPort,
      imap_tls: state.mailSettings.imapTls,
      check_replies: Boolean(mailPassword),
      send_emails: Boolean(mailPassword),
      interval_days: state.autopilotMeta.intervalDays,
    }, { silent: true });
    if (!res.desktop_only && res.ok !== false) {
      const msg = `Maintenance sweep: ${Number(res.replies_processed || 0)} reply(s) scanned, ${Number(res.reminders_generated || 0)} reminder(s), ${Number(res.relisted_rechecks || 0)} due re-check(s).`;
      setAutopilotResultText(msg);
      setState((s) => ({ ...s, autopilotMeta: { ...s.autopilotMeta, lastRunDay: todayIso, lastSummaryText: msg } }));
      return;
    }
    await handleChaseOverdue();
    const localMsg = `Local maintenance check finished: ${eligibleEmailBrokers.length} unsent broker(s), ${formsQueueBrokers.length} form(s) pending.`;
    setAutopilotResultText(localMsg);
    setState((s) => ({ ...s, autopilotMeta: { ...s.autopilotMeta, lastRunDay: todayIso, lastSummaryText: localMsg } }));
  };

  const handleAddCustomTakedown = async (): Promise<void> => {
    const nameClean = customName.trim();
    const targetClean = customTarget.trim();
    if (!nameClean || !targetClean) {
      setAutopilotResultText('Enter both the site or broker name and either an https:// opt-out URL or privacy email.');
      return;
    }
    const isEmail = targetClean.includes('@') && !targetClean.startsWith('http');
    const customId = `custom-${nameClean.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}-${Date.now().toString(36).slice(-4)}`;
    const newBroker: BrokerEntry = {
      id: customId,
      name: nameClean,
      email: isEmail ? targetClean : undefined,
      rights_url: isEmail ? undefined : targetClean,
      priority: 'Standard',
      notes: customNotes.trim(),
    };
    setState((s) => ({
      ...s,
      customBrokers: [...(s.customBrokers || []), newBroker],
      queuedFormsIds: isEmail ? s.queuedFormsIds : Array.from(new Set([...s.queuedFormsIds, customId])),
    }));
    if (isEmail) {
      setDraftedIds((prev) => Array.from(new Set([...prev, customId])));
    }
    await callApi('data_brokers_add_custom_request', {
      name: nameClean,
      url: isEmail ? '' : targetClean,
      email: isEmail ? targetClean : '',
      notes: customNotes.trim(),
    }, { silent: true });
    setAutopilotResultText(`Added custom request for ${nameClean} (${isEmail ? 'email draft' : 'Forms Assistant queue'}).`);
    setCustomName('');
    setCustomTarget('');
    setCustomNotes('');
  };

  const handleCopyFieldWithPulse = async (label: string, value: string): Promise<void> => {
    await callApi('copy_to_clipboard', { text: value });
    setCopiedFieldLabel(`${label} copied`);
  };

  const safeActiveFormIdx = formsQueueBrokers.length > 0 ? Math.min(activeFormIdx, formsQueueBrokers.length - 1) : 0;
  const spotlightFormBroker = formsQueueBrokers[safeActiveFormIdx] || null;

  const handleAnalyzeActiveForm = async (): Promise<void> => {
    if (!spotlightFormBroker) return;
    const targetUrl = formUrlOf(spotlightFormBroker);
    const res = await callApi('data_brokers_analyze_form', { ref: spotlightFormBroker.id, url: targetUrl }, { silent: true });
    if (res.desktop_only) {
      setFormSafetyPlans((prev) => ({
        ...prev,
        [spotlightFormBroker.id]: {
          url: targetUrl,
          made_with: 'browser-mode',
          captcha_detected: false,
          id_check: false,
          auto_fill_ready: false,
          confidence_pct: 0,
          blocking_reasons: ['Inspecting remote forms safely over HTTPS runs in the Desktop runtime; use Open Form and 1-click Copy buttons below.'],
          field_mappings: [],
          google_prefill_url: '',
        },
      }));
      return;
    }
    if (res.ok === false) {
      setFormRunnerNotice(res.error || 'Could not analyze form.');
      return;
    }
    const plan: FormSafetyPlan = {
      url: String(res.url || targetUrl),
      made_with: String(res.made_with || 'unknown'),
      captcha_detected: Boolean(res.captcha_detected),
      id_check: Boolean(res.id_check),
      auto_fill_ready: Boolean(res.auto_fill_ready),
      confidence_pct: Number(res.confidence_pct || 0),
      blocking_reasons: Array.isArray(res.blocking_reasons) ? (res.blocking_reasons as string[]) : [],
      field_mappings: Array.isArray(res.field_mappings) ? (res.field_mappings as FormFieldMapping[]) : [],
      google_prefill_url: String(res.google_prefill_url || ''),
      meaning: String(res.meaning || ''),
    };
    setFormSafetyPlans((prev) => ({ ...prev, [spotlightFormBroker.id]: plan }));
    setFormRunnerNotice(
      plan.auto_fill_ready
        ? `100% deterministic match verified for ${spotlightFormBroker.name}. Review the exact pairs below before approving.`
        : `Safe gate paused auto-fill for ${spotlightFormBroker.name}: ${plan.blocking_reasons[0] || 'complete manually.'}`,
    );
  };

  const handleExecuteApprovedForm = async (): Promise<void> => {
    if (!spotlightFormBroker) return;
    if (!perFormConsentChecked[spotlightFormBroker.id]) {
      setFormRunnerNotice('Check the per-form agreement box after reviewing every field mapping first.');
      return;
    }
    const res = await callApi('data_brokers_execute_assisted_form', {
      ref: spotlightFormBroker.id,
      confirm_each: true,
      auto_submit: Boolean(perFormAutoSubmitChecked[spotlightFormBroker.id]),
    }, { silent: true });
    if (res.desktop_only) {
      setFormRunnerNotice('Open Form in a new tab and use the 1-click Copy buttons below; desktop Playwright pre-fill runs on the Desktop build.');
      return;
    }
    if (res.ok === false) {
      setFormRunnerNotice(res.error || 'Assisted pre-fill blocked.');
      return;
    }
    setFormRunnerNotice(String(res.message || 'Assisted form session completed.'));
    if (res.submitted) {
      setState((s) => ({
        ...s,
        sentIds: Array.from(new Set([...s.sentIds, spotlightFormBroker.id])),
        queuedFormsIds: s.queuedFormsIds.filter((id) => id !== spotlightFormBroker.id),
      }));
    }
  };

  const handleSubmitActiveFormAndNext = async (): Promise<void> => {
    if (!spotlightFormBroker) return;
    const finishedId = spotlightFormBroker.id;
    setState((s) => ({
      ...s,
      sentIds: Array.from(new Set([...s.sentIds, finishedId])),
      queuedFormsIds: s.queuedFormsIds.filter((id) => id !== finishedId),
    }));
    setFormRunnerNotice(`Marked ${spotlightFormBroker.name} as submitted and loaded next form.`);
    setActiveFormIdx((idx) => Math.max(0, Math.min(idx, formsQueueBrokers.length - 2)));
    await callApi('data_brokers_bulk_mark_sent', { refs: [finishedId] }, { silent: true });
  };

  const applicableTotalCount = applicableBrokers.length;
  const removedCleanCount = state.sentIds.filter((id) => state.trackerStatuses[id] === 'done' || state.trackerStatuses[id] === 'no_record').length;
  const activeCoveredCount = state.sentIds.length;
  const coveragePct = applicableTotalCount > 0 ? Math.round((activeCoveredCount / applicableTotalCount) * 100) : 0;

  const preview = activeBroker ? buildLetter(activeBroker) : null;
  const getTip = (key: string): string => catalog?.tooltips?.[key] || '';

  return (
    <ToolWorkspace toolId="data_brokers" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowWrap)}>
        <span {...stylex.props(fossStyles.badge)}>Brokers Loaded: {catalog ? catalog.brokers.length : '...'}</span>
        <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Sent / Marked: {state.sentIds.length}</span>
        <span {...stylex.props(fossStyles.badge)}>Skipped: {state.skippedIds.length}</span>
        <span {...stylex.props(fossStyles.badge)}>Deadline: {deadlineDays} days</span>
        <span {...stylex.props(fossStyles.muted)}>Not legal advice, results not guaranteed.</span>
        <button
          type="button"
          data-testid="data_brokers.rerun_setup_btn"
          {...stylex.props(fossStyles.btn)}
          onClick={() => { setWizardStep(0); setWizardOpen((v) => !v); }}
        >
          {wizardOpen ? 'Hide Setup Wizard' : state.wizardCompleted ? 'Re-run Setup' : 'Open Setup Wizard'}
        </button>
      </div>

      {wizardOpen ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>Guided Setup Wizard (Step {wizardStep + 1} of 7)</strong>
            <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>
              {['Overview', 'Data Flow', 'Burner Mailbox', 'App Passwords', 'Test Connection', 'Jurisdiction', 'Save & Finish'][wizardStep]}
            </span>
          </div>

          {wizardStep === 0 ? (
            <span {...stylex.props(fossStyles.muted)}>
              Complete setup in order: 1) Configure a burner mailbox and test login, 2) Pick your state or country to preview exact citations, 3) Save your search identifiers, then export or send batches and track deadlines.
            </span>
          ) : null}

          {wizardStep === 1 ? (
            <span {...stylex.props(fossStyles.muted)}>
              Plain-language data-flow summary: Your profile stays strictly in local storage or state.json on this machine. Only the search identifiers you check are included in outgoing requests to brokers you choose. Nothing is uploaded to any server run by this project.
            </span>
          ) : null}

          {wizardStep === 2 ? (
            <span {...stylex.props(fossStyles.muted)}>
              Burner mailbox recommendation: Create a fresh free email used only for privacy requests, enter it first, and mark it &quot;Reply-only / Burner&quot; in Profile &amp; Law. That lets you track broker replies cleanly while never listing your burner inbox as a lookup identifier.
            </span>
          ) : null}

          {wizardStep === 3 && catalog?.provider_guides ? (
            <div {...stylex.props(fossStyles.sectionStack)}>
              {catalog.provider_guides.map((g) => (
                <div key={g.id} {...stylex.props(fossStyles.surfaceCard)}>
                  <div {...stylex.props(fossStyles.rowBetween)}>
                    <strong>{g.name}</strong>
                    <span {...stylex.props(fossStyles.badge, g.supported ? fossStyles.badgeAccent : fossStyles.badge)}>
                      {g.supported ? `SMTP ${g.smtp_port} / IMAP ${g.imap_port}` : 'SMTP & IMAP Unsupported'}
                    </span>
                  </div>
                  {g.steps.map((stepText, idx) => (
                    <span key={`${g.id}-s-${idx}`} {...stylex.props(fossStyles.muted)}>{idx + 1}. {stepText}</span>
                  ))}
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <a data-testid={`data_brokers.provider_link_${g.id}`} href={g.source_url} target="_blank" rel="noopener noreferrer" {...stylex.props(fossStyles.muted)}>
                      Official provider documentation: {g.source_url}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {wizardStep === 4 ? (
            <div {...stylex.props(fossStyles.sectionStack)}>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="text"
                  data-testid="data_brokers.smtp_host_input"
                  value={state.mailSettings.smtpHost}
                  onChange={(e) => setState((s) => ({ ...s, mailSettings: { ...s.mailSettings, smtpHost: e.target.value } }))}
                  placeholder="SMTP host (auto for Gmail/Yahoo/iCloud)"
                  aria-label="SMTP Host"
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <input
                  type="number"
                  data-testid="data_brokers.smtp_port_input"
                  value={state.mailSettings.smtpPort}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setState((s) => ({ ...s, mailSettings: { ...s.mailSettings, smtpPort: Number(e.target.value) || 587 } }))}
                  placeholder="SMTP port (587 or 465)"
                  aria-label="SMTP Port"
                  {...stylex.props(fossStyles.input)}
                />
                <select
                  data-testid="data_brokers.smtp_tls_select"
                  value={state.mailSettings.smtpTls}
                  aria-label="SMTP TLS Mode"
                  onChange={(e) => {
                    const tls = e.target.value === 'ssl' ? 'ssl' : 'starttls';
                    setState((s) => ({
                      ...s,
                      mailSettings: { ...s.mailSettings, smtpTls: tls, smtpPort: tls === 'ssl' ? 465 : 587 },
                    }));
                  }}
                  {...stylex.props(fossStyles.input)}
                >
                  <option value="starttls">SMTP STARTTLS (Port 587)</option>
                  <option value="ssl">SMTP SSL/TLS (Port 465)</option>
                </select>
              </div>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="text"
                  data-testid="data_brokers.imap_host_input"
                  value={state.mailSettings.imapHost}
                  onChange={(e) => setState((s) => ({ ...s, mailSettings: { ...s.mailSettings, imapHost: e.target.value } }))}
                  placeholder="IMAP host (auto for Gmail/Yahoo/iCloud)"
                  aria-label="IMAP Host"
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <input
                  type="number"
                  data-testid="data_brokers.imap_port_input"
                  value={state.mailSettings.imapPort}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setState((s) => ({ ...s, mailSettings: { ...s.mailSettings, imapPort: Number(e.target.value) || 993 } }))}
                  placeholder="IMAP port (993 or 143)"
                  aria-label="IMAP Port"
                  {...stylex.props(fossStyles.input)}
                />
                <select
                  data-testid="data_brokers.imap_tls_select"
                  value={state.mailSettings.imapTls}
                  aria-label="IMAP TLS Mode"
                  onChange={(e) => {
                    const tls = e.target.value === 'starttls' ? 'starttls' : 'ssl';
                    setState((s) => ({
                      ...s,
                      mailSettings: { ...s.mailSettings, imapTls: tls, imapPort: tls === 'starttls' ? 143 : 993 },
                    }));
                  }}
                  {...stylex.props(fossStyles.input)}
                >
                  <option value="ssl">IMAP SSL/TLS (Port 993)</option>
                  <option value="starttls">IMAP STARTTLS (Port 143)</option>
                </select>
              </div>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="password"
                  data-testid="data_brokers.wizard_pass_input"
                  value={mailPassword}
                  onChange={(e) => setMailPassword(e.target.value)}
                  placeholder="App password (memory only by default)"
                  aria-label="Mailbox app password"
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <button
                  type="button"
                  data-testid="data_brokers.test_connection_btn"
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => void handleTestConnection()}
                >
                  Test Connection (No Send)
                </button>
              </div>
              <label {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="checkbox"
                  data-testid="data_brokers.remember_pw_chk"
                  checked={state.mailSettings.rememberPassword}
                  onChange={(e) => setState((s) => ({
                    ...s,
                    mailSettings: { ...s.mailSettings, rememberPassword: e.target.checked },
                  }))}
                />
                <span>Remember app password in OS keyring only (off by default)</span>
              </label>
              <span {...stylex.props(fossStyles.muted)}>
                {catalog?.keyring_warning || 'Off by default. Passwords are never written to disk or state.json; opt-in storage uses only the OS keyring.'}
              </span>
              {connectionStatus ? <span {...stylex.props(fossStyles.muted)}>{connectionStatus}</span> : null}
            </div>
          ) : null}

          {wizardStep === 5 ? (
            <div {...stylex.props(fossStyles.rowWrap)}>
              <select
                value={state.place}
                onChange={(e) => setState((s) => ({ ...s, place: e.target.value }))}
                aria-label="Wizard privacy jurisdiction"
                data-testid="data_brokers.wizard_place_select"
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              >
                {catalog
                  ? Object.entries(catalog.places).map(([id, [label]]) => (
                      <option key={`wiz-${id}`} value={id}>{label}</option>
                    ))
                  : null}
              </select>
            </div>
          ) : null}

          {wizardStep === 6 ? (
            <span {...stylex.props(fossStyles.muted)}>
              Review your Profile &amp; Law fields below, check your Live Disclosure Preview, then click Save &amp; Complete Setup to store wizard completion.
            </span>
          ) : null}

          <div {...stylex.props(fossStyles.rowBetween)}>
            <button
              type="button"
              data-testid="data_brokers.wizard_prev_btn"
              {...stylex.props(fossStyles.btn)}
              disabled={wizardStep === 0}
              onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
            >
              Previous Step
            </button>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button
                type="button"
                data-testid="data_brokers.wizard_next_btn"
                {...stylex.props(fossStyles.btn)}
                disabled={wizardStep >= 6}
                onClick={() => setWizardStep((s) => Math.min(6, s + 1))}
              >
                Next Step
              </button>
              <button
                type="button"
                data-testid="data_brokers.wizard_finish_btn"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                onClick={() => void handleFinishWizard()}
              >
                Save &amp; Finish Setup
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'profile' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <div>
                <strong>One-Click Removal Autopilot</strong>
                <div {...stylex.props(fossStyles.muted)}>
                  Enter your name, email, and jurisdiction below, pick Local Batch or Auto Mail, and press Start Full Removal.
                </div>
              </div>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button
                  type="button"
                  title={ACTION_TIPS.startAutopilot}
                  data-testid="data_brokers.autopilot_start_btn"
                  className="ui-pulse-confirm"
                  {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  onClick={handleStartFullRemovalClick}
                >
                  Start Full Removal
                </button>
                <button
                  type="button"
                  title={ACTION_TIPS.maintenanceSweep}
                  data-testid="data_brokers.autopilot_sweep_btn"
                  className="ui-pulse-confirm"
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => void handleMaintenanceSweep()}
                >
                  Run Maintenance Sweep
                </button>
              </div>
            </div>

            <div {...stylex.props(fossStyles.rowWrap)}>
              <span {...stylex.props(fossStyles.badge)}>Applicable Brokers: {applicableTotalCount}</span>
              <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>In Progress: {activeCoveredCount} ({coveragePct}%)</span>
              <span {...stylex.props(fossStyles.badge)}>Removed Clean: {removedCleanCount}</span>
              <span {...stylex.props(fossStyles.badge)}>Re-Check Cycle: {state.mailSettings.againDays}d</span>
              <button
                type="button"
                title={ACTION_TIPS.openFormsAssistant}
                data-testid="data_brokers.jump_forms_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setTab('forms')}
              >
                Open Forms Assistant ({formsQueueBrokers.length})
              </button>
            </div>
            <progress max={Math.max(1, applicableTotalCount)} value={activeCoveredCount} {...stylex.props(fossStyles.inputFull)} />

            <div {...stylex.props(fossStyles.rowWrap)}>
              <select
                title={ACTION_TIPS.quickProvider}
                data-testid="data_brokers.quick_provider_select"
                aria-label="Mail delivery mode"
                value={quickProviderPreset}
                onChange={(e) => handleApplyProviderPreset(e.target.value)}
                {...stylex.props(fossStyles.input)}
              >
                <option value="local">Mode: Local Batch (.eml ZIP + Mailto, no password)</option>
                <option value="gmail">Auto Mail: Gmail App Password (smtp.gmail.com)</option>
                <option value="yahoo">Auto Mail: Yahoo App Password (smtp.mail.yahoo.com)</option>
                <option value="icloud">Auto Mail: iCloud App Password (smtp.mail.me.com)</option>
              </select>
              {quickProviderPreset !== 'local' ? (
                <input
                  type="password"
                  title={getTip('App password')}
                  data-testid="data_brokers.quick_pass_input"
                  value={mailPassword}
                  onChange={(e) => setMailPassword(e.target.value)}
                  placeholder="16-char App Password (session memory only)"
                  aria-label="Quick app password"
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
              ) : null}
            </div>

            {autopilotResultText ? (
              <span {...stylex.props(fossStyles.muted)} data-testid="data_brokers.autopilot_status">{autopilotResultText}</span>
            ) : state.autopilotMeta.lastRunDay ? (
              <span {...stylex.props(fossStyles.muted)}>Last Autopilot run: {state.autopilotMeta.lastRunDay} ({state.autopilotMeta.lastSummaryText})</span>
            ) : null}

            {autopilotConfirmOpen ? (
              <div {...stylex.props(fossStyles.surfaceCard)} data-testid="data_brokers.autopilot_confirm_panel">
                <strong>Confirm Before Starting Removal Sweep</strong>
                <span {...stylex.props(fossStyles.muted)}>
                  Ready to process {eligibleEmailBrokers.length} email broker(s) and {eligibleFormBrokers.length} web-form broker(s) using From address {fromEmail}. Third-party CAPTCHA forms always stay manual; nothing is submitted without explicit per-form consent.
                </span>
                <span {...stylex.props(fossStyles.muted)}>{providerLimitWarning}</span>
                <textarea readOnly title={ACTION_TIPS.letterBody} data-testid="data_brokers.autopilot_disclosure_preview" aria-label="Autopilot disclosure summary" value={disclosure.text} {...stylex.props(fossStyles.codeArea)} />
                <label {...stylex.props(fossStyles.rowWrap)}>
                  <input
                    type="checkbox"
                    data-testid="data_brokers.autopilot_consent_chk"
                    checked={autopilotConsentChecked}
                    onChange={(e) => setAutopilotConsentChecked(e.target.checked)}
                  />
                  <span>I authorize generating and dispatching my removal requests with these checked search identifiers only.</span>
                </label>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button
                    type="button"
                    title={ACTION_TIPS.startAutopilot}
                    data-testid="data_brokers.autopilot_confirm_btn"
                    className="ui-pulse-confirm"
                    {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                    onClick={() => void handleConfirmAutopilotRun()}
                  >
                    Confirm &amp; Run Removal
                  </button>
                  <button
                    type="button"
                    title={ACTION_TIPS.startAutopilot}
                    data-testid="data_brokers.autopilot_cancel_btn"
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => setAutopilotConfirmOpen(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}

            <div {...stylex.props(fossStyles.rowWrap)}>
              <input
                type="text"
                title={ACTION_TIPS.customTakedown}
                data-testid="data_brokers.custom_name_input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Site or broker name"
                aria-label="Custom site or broker name"
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              />
              <input
                type="text"
                title={ACTION_TIPS.customTakedown}
                data-testid="data_brokers.custom_target_input"
                value={customTarget}
                onChange={(e) => setCustomTarget(e.target.value)}
                placeholder="Opt-out URL or email"
                aria-label="Custom opt-out URL or email"
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              />
              <input
                type="text"
                title={ACTION_TIPS.customTakedown}
                data-testid="data_brokers.custom_notes_input"
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
                placeholder="Notes (optional)"
                aria-label="Custom listing notes"
                {...stylex.props(fossStyles.input)}
              />
              <button
                type="button"
                title={ACTION_TIPS.customTakedown}
                data-testid="data_brokers.custom_add_btn"
                className="ui-pulse-confirm"
                {...stylex.props(fossStyles.btn)}
                onClick={() => void handleAddCustomTakedown()}
              >
                Add Custom Takedown
              </button>
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Names (Legal Name, Aliases &amp; Former Names)</strong>
              <button
                type="button"
                data-testid="data_brokers.add_name_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setState((s) => syncPrimaryFields({ ...s, names: [...s.names, { value: '', kind: 'alias', include: true }] }))}
              >
                Add Alias / Former Name
              </button>
            </div>
            {state.names.map((n, idx) => (
              <div key={`name-${idx}`} {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="text"
                  data-testid={`data_brokers.name_input_${idx}`}
                  value={n.value}
                  onChange={(e) => setState((s) => {
                    const next = s.names.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item));
                    return syncPrimaryFields({ ...s, names: next });
                  })}
                  placeholder={idx === 0 ? 'Full legal name' : 'Alias or former name'}
                  aria-label={idx === 0 ? 'Full Name' : `Additional name ${idx + 1}`}
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <select
                  data-testid={`data_brokers.name_kind_${idx}`}
                  value={n.kind}
                  aria-label={`Name type ${idx + 1}`}
                  onChange={(e) => setState((s) => ({
                    ...s,
                    names: s.names.map((item, i) => (i === idx ? { ...item, kind: e.target.value as NameIdentifier['kind'] } : item)),
                  }))}
                  {...stylex.props(fossStyles.input)}
                >
                  <option value="legal">Legal Name</option>
                  <option value="alias">Alias / Nickname</option>
                  <option value="former">Former / Maiden Name</option>
                </select>
                <label {...stylex.props(fossStyles.rowWrap)}>
                  <input
                    type="checkbox"
                    data-testid={`data_brokers.name_include_${idx}`}
                    checked={n.include}
                    onChange={(e) => setState((s) => ({
                      ...s,
                      names: s.names.map((item, i) => (i === idx ? { ...item, include: e.target.checked } : item)),
                    }))}
                  />
                  <span>Include in letters</span>
                </label>
                {state.names.length > 1 ? (
                  <button
                    type="button"
                    data-testid={`data_brokers.name_remove_${idx}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => setState((s) => syncPrimaryFields({ ...s, names: s.names.filter((_, i) => i !== idx) }))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Email Addresses (Unlimited)</strong>
              <button
                type="button"
                data-testid="data_brokers.add_email_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setState((s) => syncPrimaryFields({ ...s, emails: [...s.emails, { value: '', role: 'search', include: true }] }))}
              >
                Add Email Address
              </button>
            </div>
            <span {...stylex.props(fossStyles.muted)}>Privacy trade-off: adding searchable emails improves record matching across old accounts, while tagging an inbox &quot;Reply-only / Burner&quot; keeps it strictly out of search lists so brokers cannot harvest it.</span>
            {state.emails.map((em, idx) => (
              <div key={`email-${idx}`} {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="email"
                  data-testid={`data_brokers.email_input_${idx}`}
                  value={em.value}
                  onChange={(e) => setState((s) => {
                    const next = s.emails.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item));
                    return syncPrimaryFields({ ...s, emails: next });
                  })}
                  placeholder={em.role === 'reply_only' ? 'burner-replies@example.com' : 'email-to-search@example.com'}
                  aria-label={idx === 0 ? 'Email Address' : `Email address ${idx + 1}`}
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <select
                  data-testid={`data_brokers.email_role_${idx}`}
                  value={em.role}
                  aria-label={`Email role ${idx + 1}`}
                  onChange={(e) => setState((s) => {
                    const role: EmailIdentifier['role'] = e.target.value === 'reply_only' ? 'reply_only' : 'search';
                    const next = s.emails.map((item, i) => (i === idx ? { ...item, role, include: role === 'reply_only' ? false : true } : item));
                    return syncPrimaryFields({ ...s, emails: next });
                  })}
                  {...stylex.props(fossStyles.input)}
                >
                  <option value="search">Search for this</option>
                  <option value="reply_only">Reply-only / Burner (never search)</option>
                </select>
                {em.role === 'reply_only' ? (
                  <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Reply-only (excluded from lookup)</span>
                ) : (
                  <label {...stylex.props(fossStyles.rowWrap)}>
                    <input
                      type="checkbox"
                      data-testid={`data_brokers.email_include_${idx}`}
                      checked={em.include}
                      onChange={(e) => setState((s) => ({
                        ...s,
                        emails: s.emails.map((item, i) => (i === idx ? { ...item, include: e.target.checked } : item)),
                      }))}
                    />
                    <span>Include in letters</span>
                  </label>
                )}
                {state.emails.length > 1 ? (
                  <button
                    type="button"
                    data-testid={`data_brokers.email_remove_${idx}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => setState((s) => syncPrimaryFields({ ...s, emails: s.emails.filter((_, i) => i !== idx) }))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Locations &amp; Jurisdiction</strong>
              <button
                type="button"
                data-testid="data_brokers.add_location_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setState((s) => syncPrimaryFields({ ...s, locations: [...s.locations, { city: '', region: '', country: 'United States', kind: 'past', include: true }] }))}
              >
                Add Past / Other Location
              </button>
            </div>
            {state.locations.map((loc, idx) => (
              <div key={`loc-${idx}`} {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="text"
                  data-testid={`data_brokers.city_input_${idx}`}
                  value={loc.city}
                  onChange={(e) => setState((s) => {
                    const next = s.locations.map((item, i) => (i === idx ? { ...item, city: e.target.value } : item));
                    return syncPrimaryFields({ ...s, locations: next });
                  })}
                  placeholder="City (optional)"
                  aria-label={idx === 0 ? 'City' : `City ${idx + 1}`}
                  {...stylex.props(fossStyles.input)}
                />
                <input
                  type="text"
                  data-testid={`data_brokers.region_input_${idx}`}
                  value={loc.region}
                  onChange={(e) => setState((s) => {
                    const next = s.locations.map((item, i) => (i === idx ? { ...item, region: e.target.value } : item));
                    return syncPrimaryFields({ ...s, locations: next });
                  })}
                  placeholder="State / Region"
                  aria-label={idx === 0 ? 'State or Region' : `Region ${idx + 1}`}
                  {...stylex.props(fossStyles.input)}
                />
                <input
                  type="text"
                  data-testid={`data_brokers.loc_country_${idx}`}
                  value={loc.country}
                  onChange={(e) => setState((s) => {
                    const next = s.locations.map((item, i) => (i === idx ? { ...item, country: e.target.value } : item));
                    return syncPrimaryFields({ ...s, locations: next });
                  })}
                  placeholder="Country"
                  aria-label={`Country ${idx + 1}`}
                  {...stylex.props(fossStyles.input)}
                />
                <select
                  data-testid={`data_brokers.loc_kind_${idx}`}
                  value={loc.kind}
                  aria-label={`Location timeline ${idx + 1}`}
                  onChange={(e) => setState((s) => ({
                    ...s,
                    locations: s.locations.map((item, i) => (i === idx ? { ...item, kind: e.target.value === 'past' ? 'past' : 'current' } : item)),
                  }))}
                  {...stylex.props(fossStyles.input)}
                >
                  <option value="current">Current</option>
                  <option value="past">Past location</option>
                </select>
                <label {...stylex.props(fossStyles.rowWrap)}>
                  <input
                    type="checkbox"
                    data-testid={`data_brokers.loc_include_${idx}`}
                    checked={loc.include}
                    onChange={(e) => setState((s) => ({
                      ...s,
                      locations: s.locations.map((item, i) => (i === idx ? { ...item, include: e.target.checked } : item)),
                    }))}
                  />
                  <span>Include in letters</span>
                </label>
                {state.locations.length > 1 ? (
                  <button
                    type="button"
                    data-testid={`data_brokers.loc_remove_${idx}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => setState((s) => syncPrimaryFields({ ...s, locations: s.locations.filter((_, i) => i !== idx) }))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
            <div {...stylex.props(fossStyles.rowWrap)}>
              <select title={getTip('Privacy jurisdiction')} value={state.place} onChange={(e) => setState({ ...state, place: e.target.value })} aria-label="Privacy jurisdiction" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} data-testid="data_brokers.place_select">
                {catalog
                  ? Object.entries(catalog.places).map(([id, [label]]) => (
                      <option key={id} value={id}>{label}</option>
                    ))
                  : null}
              </select>
              <HelpBadge tip={getTip('Privacy jurisdiction')} />
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Opt-In Extra Identifiers (Higher Matching vs More Exposure)</strong>
              <button
                type="button"
                data-testid="data_brokers.add_phone_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setState((s) => ({ ...s, phones: [...s.phones, { value: '', include: false }] }))}
              >
                Add Phone Number
              </button>
            </div>
            <span {...stylex.props(fossStyles.muted)}>Privacy trade-off: phone numbers, street addresses, and dates of birth help disambiguate common names, but hand sensitive personal records to every recipient. All stay excluded unless explicitly checked.</span>
            {state.phones.map((ph, idx) => (
              <div key={`phone-${idx}`} {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="tel"
                  data-testid={`data_brokers.phone_input_${idx}`}
                  value={ph.value}
                  onChange={(e) => setState((s) => ({
                    ...s,
                    phones: s.phones.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                  }))}
                  placeholder="Optional phone number"
                  aria-label={`Phone number ${idx + 1}`}
                  {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
                />
                <label {...stylex.props(fossStyles.rowWrap)}>
                  <input
                    type="checkbox"
                    data-testid={`data_brokers.phone_include_${idx}`}
                    checked={ph.include}
                    onChange={(e) => setState((s) => ({
                      ...s,
                      phones: s.phones.map((item, i) => (i === idx ? { ...item, include: e.target.checked } : item)),
                    }))}
                  />
                  <span>Include in letters</span>
                </label>
                <button
                  type="button"
                  data-testid={`data_brokers.phone_remove_${idx}`}
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => setState((s) => ({ ...s, phones: s.phones.filter((_, i) => i !== idx) }))}
                >
                  Remove
                </button>
              </div>
            ))}
            <div {...stylex.props(fossStyles.rowWrap)}>
              <input
                type="text"
                data-testid="data_brokers.street_input"
                value={state.streetAddress}
                onChange={(e) => setState((s) => ({ ...s, streetAddress: e.target.value }))}
                placeholder="Opt-in street address (kept out unless checked)"
                aria-label="Street address opt-in"
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              />
              <label {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="checkbox"
                  data-testid="data_brokers.include_street_chk"
                  checked={state.includeStreetAddress}
                  onChange={(e) => setState((s) => ({ ...s, includeStreetAddress: e.target.checked }))}
                />
                <span>Include street address in letters</span>
              </label>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <input
                type="text"
                data-testid="data_brokers.dob_input"
                value={state.dateOfBirth}
                onChange={(e) => setState((s) => ({ ...s, dateOfBirth: e.target.value }))}
                placeholder="Opt-in date of birth YYYY-MM-DD (kept out unless checked)"
                aria-label="Date of birth opt-in"
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              />
              <label {...stylex.props(fossStyles.rowWrap)}>
                <input
                  type="checkbox"
                  data-testid="data_brokers.include_dob_chk"
                  checked={state.includeDateOfBirth}
                  onChange={(e) => setState((s) => ({ ...s, includeDateOfBirth: e.target.checked }))}
                />
                <span>Include date of birth in letters</span>
              </label>
            </div>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <button type="button" title={ACTION_TIPS.saveProfile} data-testid="data_brokers.save_profile_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void handleSaveProfile()}>
                Save &amp; Validate Profile
              </button>
              <span {...stylex.props(fossStyles.muted)}>
                {disclosure.searchIdentifierCount === 0
                  ? 'Validation warning: select at least one search identifier to include in letters.'
                  : profileNotice || `Ready: ${disclosure.searchIdentifierCount} included search identifier(s).`}
              </span>
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Live Letter Identifier Disclosure Preview (Exactly What Will Be Sent)</strong>
            <textarea readOnly data-testid="data_brokers.disclosure_preview" value={disclosure.text} {...stylex.props(fossStyles.codeArea)} aria-label="Live letter identifier disclosure preview" />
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
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <input type="text" title={ACTION_TIPS.searchBrokers} data-testid="data_brokers.search_input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${catalog?.brokers.length || 0} brokers by name or email...`} aria-label="Filter brokers" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} />
              <select title={ACTION_TIPS.tierFilter} data-testid="data_brokers.tier_filter_select" aria-label="Filter by tier" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} {...stylex.props(fossStyles.input)}>
                <option value="all">All Tiers</option>
                <option value="Major">Major</option>
                <option value="Large">Large</option>
                <option value="Standard">Standard</option>
              </select>
              <select title={ACTION_TIPS.channelFilter} data-testid="data_brokers.channel_filter_select" aria-label="Filter by channel" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} {...stylex.props(fossStyles.input)}>
                <option value="all">All Channels</option>
                <option value="email">Email</option>
                <option value="form">Web Form Only</option>
                <option value="platform">Platforms</option>
              </select>
              <select title={ACTION_TIPS.statusFilter} data-testid="data_brokers.status_filter_select" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} {...stylex.props(fossStyles.input)}>
                <option value="all">All Statuses</option>
                <option value="uncontacted">Uncontacted</option>
                <option value="draft">Draft</option>
                <option value="form">Web Form Waiting</option>
                <option value="sent">Sent &amp; Waiting</option>
                <option value="skipped">Skipped</option>
              </select>
              <select title={ACTION_TIPS.sortBy} data-testid="data_brokers.sort_select" aria-label="Sort brokers" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'importance' | 'name' | 'channel' | 'status' | 'due_date')} {...stylex.props(fossStyles.input)}>
                <option value="importance">Sort: Importance</option>
                <option value="name">Sort: Name</option>
                <option value="channel">Sort: Channel</option>
                <option value="status">Sort: Status</option>
                <option value="due_date">Sort: Due Date</option>
              </select>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <label {...stylex.props(fossStyles.rowWrap)} title={ACTION_TIPS.applicableOnly}>
                <input type="checkbox" data-testid="data_brokers.applicable_only_chk" checked={applicableOnly} onChange={(e) => setApplicableOnly(e.target.checked)} />
                <span>Jurisdiction applicable only</span>
              </label>
              <input
                type="number"
                min={1}
                max={500}
                title={ACTION_TIPS.topNInput}
                data-testid="data_brokers.top_n_input"
                aria-label="Top N important count"
                value={topNValue}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setTopNValue(Math.max(1, Number(e.target.value) || 25))}
                {...stylex.props(fossStyles.input)}
              />
              <button type="button" title={ACTION_TIPS.topNPreset} data-testid="data_brokers.top_n_preset_btn" {...stylex.props(fossStyles.btn)} onClick={() => { setSortBy('importance'); setTopNActive((v) => !v); }}>
                {topNActive ? `Showing Top ${topNValue} (Reset)` : `Top ${topNValue} Most Important`}
              </button>
              <button type="button" title={ACTION_TIPS.bulkDraft} data-testid="data_brokers.bulk_draft_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void handleBulkDirectoryAction('draft')}>Bulk Draft</button>
              <button type="button" title={ACTION_TIPS.bulkSkip} data-testid="data_brokers.bulk_skip_btn" {...stylex.props(fossStyles.btn)} onClick={() => void handleBulkDirectoryAction('skip')}>Bulk Skip</button>
              <button type="button" title={ACTION_TIPS.bulkUnskip} data-testid="data_brokers.bulk_unskip_btn" {...stylex.props(fossStyles.btn)} onClick={() => void handleBulkDirectoryAction('unskip')}>Bulk Unskip</button>
              <HelpBadge tip={ACTION_TIPS.searchBrokers} />
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" title={ACTION_TIPS.refreshRegistry} data-testid="data_brokers.refresh_registry_btn" {...stylex.props(fossStyles.btn)} onClick={() => void handleRefreshRegistry()}>
                Refresh Registries (Uses Network)
              </button>
              <select
                title={ACTION_TIPS.importRegistry}
                data-testid="data_brokers.import_source_select"
                aria-label="Registry CSV source"
                value={importSource}
                onChange={(e) => setImportSource((e.target.value as 'ca' | 'or' | 'tx') || 'or')}
                {...stylex.props(fossStyles.input)}
              >
                <option value="or">Oregon DFR CSV</option>
                <option value="tx">Texas SOS CSV</option>
                <option value="ca">California CPPA CSV</option>
              </select>
              <button type="button" title={ACTION_TIPS.importRegistry} data-testid="data_brokers.import_registry_btn" {...stylex.props(fossStyles.btn)} onClick={() => void handleImportRegistryFile()}>
                Import Registry File...
              </button>
            </div>
            <span {...stylex.props(fossStyles.muted)} data-testid="data_brokers.registry_sources_summary">
              {registryStatusMsg ? `${registryStatusMsg} | ` : ''}
              {Object.entries(registrySources).map(([k, info]) => `${k.toUpperCase()}: ${info.brokers || 0} (${info.captured || 'bundled'})`).join(' | ') || 'Sources: bundled CA/OR/TX'}
            </span>
            {skipDraftPrompt ? (
              <div {...stylex.props(fossStyles.rowBetween)}>
                <span><strong>Skip confirmation:</strong> {skipDraftPrompt.length} broker(s) have already-written unsent drafts. Delete those unsent drafts too?</span>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button type="button" title={ACTION_TIPS.bulkSkip} data-testid="data_brokers.skip_delete_drafts_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void confirmSkipWithDraftChoice(true)}>Confirm: Skip &amp; Delete Drafts</button>
                  <button type="button" title={ACTION_TIPS.bulkSkip} data-testid="data_brokers.skip_keep_drafts_btn" {...stylex.props(fossStyles.btn)} onClick={() => void confirmSkipWithDraftChoice(false)}>Skip &amp; Keep Drafts</button>
                </div>
              </div>
            ) : null}
          </div>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            {filteredBrokers.slice(0, 60).map((b) => {
              const ch = brokerChannel(b);
              const st = brokerStatus(b);
              const tierTip = b.priority_reason
                ? `${b.priority || 'Standard'}: ${b.priority_reason} (verified ${b.priority_last_verified || ''})`
                : ACTION_TIPS.directoryMeta;
              return (
                <div key={b.id} {...stylex.props(fossStyles.rowBetween)}>
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <input
                      type="checkbox"
                      title={ACTION_TIPS.bulkSelectRow}
                      data-testid={`data_brokers.select_${b.id}`}
                      aria-label={`Select ${b.name}`}
                      checked={Boolean(selectedBrokerKeys[b.id])}
                      onChange={(e) => setSelectedBrokerKeys((prev) => ({ ...prev, [b.id]: e.target.checked }))}
                    />
                    <span title={tierTip}><strong>{b.name}</strong> {b.email ? `(${b.email})` : ''}</span>
                    <span title={tierTip} {...stylex.props(fossStyles.badge, b.priority === 'Major' ? fossStyles.badgeAccent : fossStyles.badge)}>{b.priority || 'Standard'}</span>
                    <span {...stylex.props(fossStyles.badge)}>{ch === 'email' ? 'Email' : ch === 'form' ? 'Web Form' : 'Site'}</span>
                    <span {...stylex.props(fossStyles.badge)}>{st === 'skipped' ? 'Skipped' : st === 'sent' ? 'Sent & Waiting' : st === 'form' ? 'Web Form Waiting' : st === 'draft' ? 'Draft' : 'Uncontacted'}</span>
                  </div>
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <button type="button" title={getTip('Draft letter')} data-testid={`data_brokers.draft_${b.id}`} {...stylex.props(fossStyles.btn)} onClick={() => { setDraftedIds((prev) => Array.from(new Set([...prev, b.id]))); setSelectedBrokerId(b.id); setTab('letters'); }}>Draft Letter</button>
                    <button type="button" title={getTip('Skip broker')} data-testid={`data_brokers.skip_${b.id}`} {...stylex.props(fossStyles.btn)} onClick={() => void handleRequestSkip(b.id)}>Skip</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'letters' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Batch Sending &amp; Automation Controls</strong>
              <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)} data-testid="data_brokers.forms_queue_badge">
                Forms to do later: {Math.max(state.queuedFormsIds.length, eligibleFormBrokers.length)}
              </span>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <input
                type="number"
                min={1}
                step={1}
                disabled={batchAll}
                title={ACTION_TIPS.batchLimit}
                data-testid="data_brokers.batch_limit_input"
                aria-label="Batch recipient limit"
                value={batchLimit}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setBatchLimit(Math.max(1, Number(e.target.value) || 1))}
                {...stylex.props(fossStyles.input)}
              />
              <label {...stylex.props(fossStyles.rowWrap)} title={ACTION_TIPS.batchAll}>
                <input
                  type="checkbox"
                  data-testid="data_brokers.batch_all_chk"
                  checked={batchAll}
                  onChange={(e) => setBatchAll(e.target.checked)}
                />
                <span>All ({eligibleEmailBrokers.length} eligible email brokers)</span>
              </label>
              <input
                type="number"
                min={0}
                max={60}
                step={0.5}
                title={ACTION_TIPS.delaySeconds}
                data-testid="data_brokers.delay_input"
                aria-label="Delay between sends in seconds"
                value={state.mailSettings.delaySeconds}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setState((s) => ({
                  ...s,
                  mailSettings: { ...s.mailSettings, delaySeconds: Math.max(0, Math.min(60, Number(e.target.value) || 0)) },
                }))}
                {...stylex.props(fossStyles.input)}
              />
              <span {...stylex.props(fossStyles.muted)}>sec delay</span>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <label {...stylex.props(fossStyles.rowWrap)} title={ACTION_TIPS.dailyBatch}>
                <input
                  type="checkbox"
                  data-testid="data_brokers.daily_batch_chk"
                  checked={state.mailSettings.dailyBatchEnabled}
                  onChange={(e) => setState((s) => ({
                    ...s,
                    mailSettings: { ...s.mailSettings, dailyBatchEnabled: e.target.checked },
                  }))}
                />
                <span>Send in daily batches (resume tomorrow)</span>
              </label>
              <input
                type="number"
                min={1}
                max={2000}
                disabled={!state.mailSettings.dailyBatchEnabled}
                title={ACTION_TIPS.dailyCap}
                data-testid="data_brokers.daily_cap_input"
                aria-label="Daily batch limit"
                value={state.mailSettings.dailyBatchLimit}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setState((s) => ({
                  ...s,
                  mailSettings: { ...s.mailSettings, dailyBatchLimit: Math.max(1, Number(e.target.value) || 1) },
                }))}
                {...stylex.props(fossStyles.input)}
              />
              <span {...stylex.props(fossStyles.muted)}>Sent today: {sentTodayCount}</span>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button
                type="button"
                title={ACTION_TIPS.reviewBatch}
                data-testid="data_brokers.review_batch_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setConfirmBatchOpen((v) => !v)}
              >
                {confirmBatchOpen ? 'Hide Pre-Send Review' : `Review & Confirm Batch (${requestedEmailBatch.length})`}
              </button>
              <button
                type="button"
                title={ACTION_TIPS.automateAll}
                data-testid="data_brokers.automate_all_btn"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                onClick={() => void handleAutomateEverything()}
              >
                Send Everything That Can Be Automated
              </button>
              <button
                type="button"
                title={ACTION_TIPS.exportEmlZip}
                data-testid="data_brokers.summary_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => void downloadEmlBatch()}
              >
                Export Batch .eml ZIP
              </button>
            </div>
          </div>

          {confirmBatchOpen ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <strong>Pre-Send Batch Confirmation</strong>
                <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>
                  {requestedEmailBatch.length} recipient(s) selected
                </span>
              </div>
              <span {...stylex.props(fossStyles.muted)}><strong>From address:</strong> {fromEmail}</span>
              <span {...stylex.props(fossStyles.muted)}><strong>Sending limits notice:</strong> {providerLimitWarning}</span>
              <textarea
                readOnly
                title={ACTION_TIPS.letterBody}
                data-testid="data_brokers.batch_disclosure_preview"
                aria-label="Disclosed identifiers for this batch"
                value={disclosure.text}
                {...stylex.props(fossStyles.codeArea)}
              />
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button
                  type="button"
                  title={ACTION_TIPS.startBatch}
                  data-testid="data_brokers.start_batch_btn"
                  disabled={batchStatus === 'running' || batchStatus === 'paused'}
                  {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  onClick={() => void handleStartBatch()}
                >
                  Confirm &amp; Start Batch ({requestedEmailBatch.length})
                </button>
                <button
                  type="button"
                  title={ACTION_TIPS.pauseResumeBatch}
                  data-testid="data_brokers.pause_resume_btn"
                  disabled={batchStatus !== 'running' && batchStatus !== 'paused'}
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => void handlePauseResumeBatch()}
                >
                  {batchStatus === 'paused' ? 'Resume Batch' : 'Pause Batch'}
                </button>
                <button
                  type="button"
                  title={ACTION_TIPS.cancelBatch}
                  data-testid="data_brokers.cancel_batch_btn"
                  disabled={batchStatus !== 'running' && batchStatus !== 'paused'}
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => void handleCancelBatch()}
                >
                  Cancel Batch
                </button>
              </div>
              {batchProgress.total > 0 || batchProgress.note ? (
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <progress
                    data-testid="data_brokers.batch_progress_bar"
                    max={Math.max(1, batchProgress.total)}
                    value={batchProgress.sent}
                  />
                  <span {...stylex.props(fossStyles.muted)}>
                    {batchProgress.sent}/{batchProgress.total} ({Math.round((batchProgress.sent / Math.max(1, batchProgress.total)) * 100)}%) - {batchProgress.note}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {activeBroker && preview ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <strong title={ACTION_TIPS.letterTarget}>Who Gets What: {activeBroker.name} ({activeBroker.email || formUrlOf(activeBroker) || 'see URL'})</strong>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button type="button" title={ACTION_TIPS.copyLetter} data-testid="data_brokers.copy_btn" {...stylex.props(fossStyles.btn)} onClick={() => void callApi('copy_to_clipboard', { text: `${preview.subject}\n\n${preview.body}` })}>Copy Letter</button>
                  {activeBroker.email ? (
                    <a title={ACTION_TIPS.openMailto} data-testid="data_brokers.mailto_link" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} href={`mailto:${encodeURIComponent(activeBroker.email)}?subject=${encodeURIComponent(preview.subject)}&body=${encodeURIComponent(preview.body)}`}>
                      Open in Email Client
                    </a>
                  ) : null}
                  <button type="button" title={getTip('Mark Sent')} data-testid="data_brokers.mark_sent_btn" {...stylex.props(fossStyles.btn)} onClick={() => setState((s) => ({ ...s, sentIds: Array.from(new Set([...s.sentIds, activeBroker.id])) }))}>
                    Mark Sent
                  </button>
                </div>
              </div>
              <span {...stylex.props(fossStyles.muted)}>
                <strong>From:</strong> {fromEmail} | <strong>Disclosed identifiers:</strong> {disclosure.lines.map((l) => l.trim()).join('; ') || 'none selected'}
              </span>
              <textarea readOnly title={ACTION_TIPS.letterBody} value={`Subject: ${preview.subject}\n\n${preview.body}`} {...stylex.props(fossStyles.codeArea)} aria-label="Letter preview" data-testid="data_brokers.output" />
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'forms' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)} data-testid="data_brokers.form_runner_card">
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>
                {spotlightFormBroker
                  ? `Step-by-Step Form Assistant (${safeActiveFormIdx + 1} of ${formsQueueBrokers.length}): ${spotlightFormBroker.name}`
                  : 'Step-by-Step Form Assistant (All Clear)'}
              </strong>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button
                  type="button"
                  title={ACTION_TIPS.openFormsAssistant}
                  data-testid="data_brokers.form_prev_btn"
                  disabled={formsQueueBrokers.length <= 1}
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => setActiveFormIdx((idx) => (idx <= 0 ? Math.max(0, formsQueueBrokers.length - 1) : idx - 1))}
                >
                  Previous Form
                </button>
                <button
                  type="button"
                  title={ACTION_TIPS.openFormsAssistant}
                  data-testid="data_brokers.form_next_btn"
                  disabled={formsQueueBrokers.length <= 1}
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => setActiveFormIdx((idx) => (formsQueueBrokers.length ? (idx + 1) % formsQueueBrokers.length : 0))}
                >
                  Next Form
                </button>
                <button
                  type="button"
                  title={ACTION_TIPS.submitAndNextForm}
                  data-testid="data_brokers.form_submit_next_btn"
                  disabled={!spotlightFormBroker}
                  className="ui-pulse-confirm"
                  {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  onClick={() => void handleSubmitActiveFormAndNext()}
                >
                  Mark Submitted &amp; Load Next
                </button>
              </div>
            </div>
            {spotlightFormBroker ? (
              <div {...stylex.props(fossStyles.sectionStack)}>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <span {...stylex.props(fossStyles.badge)}>{spotlightFormBroker.priority || 'Standard'}</span>
                  <span {...stylex.props(fossStyles.muted)}>{formUrlOf(spotlightFormBroker)}</span>
                </div>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <a
                    title={ACTION_TIPS.openForm}
                    data-testid="data_brokers.spotlight_open_form_link"
                    href={formUrlOf(spotlightFormBroker) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  >
                    Open Form
                  </a>
                  <button
                    type="button"
                    title={ACTION_TIPS.copyLetter}
                    data-testid="data_brokers.spotlight_copy_text_btn"
                    className="ui-pulse-confirm"
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => void handleCopyFieldWithPulse('Request text', buildLetter(spotlightFormBroker).body)}
                  >
                    Copy Request Text
                  </button>
                  <button
                    type="button"
                    title={ACTION_TIPS.analyzeFormSafe}
                    data-testid="data_brokers.analyze_active_form_btn"
                    className="ui-pulse-confirm"
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => void handleAnalyzeActiveForm()}
                  >
                    Analyze Form &amp; Auto-Fill Safety (Uses Network)
                  </button>
                </div>
                {copiedFieldLabel ? <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>{copiedFieldLabel}</span> : null}
                {formRunnerNotice ? <span {...stylex.props(fossStyles.muted)}>{formRunnerNotice}</span> : null}
                {formSafetyPlans[spotlightFormBroker.id] ? (
                  <div {...stylex.props(fossStyles.surfaceCard)}>
                    <div {...stylex.props(fossStyles.rowBetween)}>
                      <strong>
                        Safe Auto-Fill Audit ({formSafetyPlans[spotlightFormBroker.id].confidence_pct}% deterministic match)
                      </strong>
                      <span {...stylex.props(fossStyles.badge)}>
                        {formSafetyPlans[spotlightFormBroker.id].auto_fill_ready ? 'Verified Safe for Consent Pre-Fill' : 'Manual Assisted Mode'}
                      </span>
                    </div>
                    {formSafetyPlans[spotlightFormBroker.id].blocking_reasons.map((reason, rIdx) => (
                      <span key={`blk-${rIdx}`} {...stylex.props(fossStyles.muted)}>{reason}</span>
                    ))}
                    {formSafetyPlans[spotlightFormBroker.id].auto_fill_ready ? (
                      <div {...stylex.props(fossStyles.sectionStack)}>
                        {formSafetyPlans[spotlightFormBroker.id].field_mappings
                          .filter((m) => m.mapped)
                          .map((m, mIdx) => (
                            <span key={`map-${mIdx}`} {...stylex.props(fossStyles.muted)}>
                              <strong>{m.label}:</strong> {m.mapped_value}
                            </span>
                          ))}
                        <label {...stylex.props(fossStyles.rowWrap)}>
                          <input
                            type="checkbox"
                            data-testid="data_brokers.approve_form_chk"
                            checked={Boolean(perFormConsentChecked[spotlightFormBroker.id])}
                            onChange={(e) => setPerFormConsentChecked((prev) => ({ ...prev, [spotlightFormBroker.id]: e.target.checked }))}
                          />
                          <span>I reviewed this specific form and approve filling only these verified fields.</span>
                        </label>
                        <label {...stylex.props(fossStyles.rowWrap)}>
                          <input
                            type="checkbox"
                            data-testid="data_brokers.approve_autosubmit_chk"
                            checked={Boolean(perFormAutoSubmitChecked[spotlightFormBroker.id])}
                            onChange={(e) => setPerFormAutoSubmitChecked((prev) => ({ ...prev, [spotlightFormBroker.id]: e.target.checked }))}
                          />
                          <span>Also submit this approved form automatically if zero CAPTCHA appears.</span>
                        </label>
                        <div {...stylex.props(fossStyles.rowWrap)}>
                          <button
                            type="button"
                            title={ACTION_TIPS.approvePrefillForm}
                            data-testid="data_brokers.approve_prefill_btn"
                            className="ui-pulse-confirm"
                            {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                            onClick={() => void handleExecuteApprovedForm()}
                          >
                            Approve &amp; Pre-Fill This Form
                          </button>
                          {formSafetyPlans[spotlightFormBroker.id].google_prefill_url ? (
                            <a
                              title={ACTION_TIPS.openForm}
                              data-testid="data_brokers.google_prefill_link"
                              href={formSafetyPlans[spotlightFormBroker.id].google_prefill_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              {...stylex.props(fossStyles.btn)}
                            >
                              Open Verified Pre-Filled Google Form
                            </a>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <span {...stylex.props(fossStyles.muted)}>No web forms are currently pending. Click Start Full Removal on Start &amp; Profile to queue eligible brokers.</span>
            )}
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Interactive Web Forms Queue ({formsQueueBrokers.length} pending)</strong>
              <button
                type="button"
                title={ACTION_TIPS.markFormsSubmitted}
                data-testid="data_brokers.forms_bulk_submit_btn"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                onClick={() => void handleBulkSubmitForms()}
              >
                Mark Selected Submitted
              </button>
            </div>
            <span {...stylex.props(fossStyles.muted)}>
              Who gets what: This tool never auto-submits third-party web forms without your per-form consent and 100% deterministic verification. Only checked search fields copy below; your reply-only burner email stays out.
            </span>
            {formActionNotice ? <span {...stylex.props(fossStyles.muted)}>{formActionNotice}</span> : null}
            <div {...stylex.props(fossStyles.rowWrap)}>
              {copyableProfileFields.map((fld, idx) => (
                <button
                  key={`${fld.label}-${idx}`}
                  type="button"
                  title={ACTION_TIPS.copyProfileField}
                  data-testid={`data_brokers.copy_field_${idx}`}
                  className="ui-pulse-confirm"
                  {...stylex.props(fossStyles.btn)}
                  onClick={() => void handleCopyFieldWithPulse(fld.label, fld.value)}
                >
                  Copy {fld.label}
                </button>
              ))}
            </div>
          </div>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            {formsQueueBrokers.slice(0, 40).map((b) => {
              const formBody = buildLetter(b).body;
              return (
                <div key={`fq-${b.id}`} {...stylex.props(fossStyles.surfaceCard)}>
                  <div {...stylex.props(fossStyles.rowBetween)}>
                    <div {...stylex.props(fossStyles.rowWrap)}>
                      <input
                        type="checkbox"
                        title={ACTION_TIPS.bulkSelectRow}
                        data-testid={`data_brokers.form_sel_${b.id}`}
                        aria-label={`Select form for ${b.name}`}
                        checked={Boolean(selectedFormIds[b.id])}
                        onChange={(e) => setSelectedFormIds((prev) => ({ ...prev, [b.id]: e.target.checked }))}
                      />
                      <strong>{b.name}</strong>
                    </div>
                    <div {...stylex.props(fossStyles.rowWrap)}>
                      <a
                        title={ACTION_TIPS.openForm}
                        data-testid={`data_brokers.open_form_${b.id}`}
                        href={formUrlOf(b) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                      >
                        Open Form
                      </a>
                      <button
                        type="button"
                        title={ACTION_TIPS.copyLetter}
                        data-testid={`data_brokers.copy_form_text_${b.id}`}
                        {...stylex.props(fossStyles.btn)}
                        onClick={() => void callApi('copy_to_clipboard', { text: formBody })}
                      >
                        Copy Request Text
                      </button>
                      <button
                        type="button"
                        title={ACTION_TIPS.checkForm}
                        data-testid={`data_brokers.check_form_${b.id}`}
                        {...stylex.props(fossStyles.btn)}
                        onClick={() => void handleCheckForm(b)}
                      >
                        See what this form asks for (uses network)
                      </button>
                      <button
                        type="button"
                        title={ACTION_TIPS.formDemandsId}
                        data-testid={`data_brokers.form_id_wall_${b.id}`}
                        {...stylex.props(fossStyles.btn)}
                        onClick={() => void handleFormDemandsId(b)}
                      >
                        Form Demands ID
                      </button>
                    </div>
                  </div>
                  <span {...stylex.props(fossStyles.muted)}>{formUrlOf(b)}</span>
                  {formCheckResults[b.id] ? <span {...stylex.props(fossStyles.muted)}>{formCheckResults[b.id]}</span> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'tracker' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.rowWrap)}>
                <strong>Tracker, Deadlines &amp; Replies</strong>
                <HelpBadge tip={getTip('Status: Sent & Waiting')} />
              </span>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button type="button" title={ACTION_TIPS.exportBackup} data-testid="data_brokers.backup_btn" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(JSON.stringify(state, null, 2), 'data_brokers_backup.json', 'application/json')}>Export Backup JSON</button>
                <button type="button" title={ACTION_TIPS.importBackup} data-testid="data_brokers.import_backup_btn" {...stylex.props(fossStyles.btn)} onClick={() => setImportBackupOpen((v) => !v)}>Import Backup JSON</button>
                <button type="button" title={ACTION_TIPS.deleteAllData} data-testid="data_brokers.delete_all_btn" {...stylex.props(fossStyles.btn)} onClick={() => setConfirmDeleteAllOpen((v) => !v)}>Delete All My Data (Confirm Step)</button>
              </div>
            </div>
            {importBackupOpen ? (
              <div {...stylex.props(fossStyles.sectionStack)}>
                <textarea
                  title={ACTION_TIPS.importBackup}
                  data-testid="data_brokers.import_backup_textarea"
                  aria-label="Paste backup JSON"
                  placeholder="Paste exported data_brokers_backup.json contents here..."
                  value={importBackupText}
                  onChange={(e) => setImportBackupText(e.target.value)}
                  {...stylex.props(fossStyles.codeArea)}
                />
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button type="button" title={ACTION_TIPS.importBackup} data-testid="data_brokers.confirm_import_backup_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void handleImportBackupConfirm()}>Confirm Import Backup</button>
                </div>
              </div>
            ) : null}
            {confirmDeleteAllOpen ? (
              <div {...stylex.props(fossStyles.rowBetween)}>
                <span><strong>Permanent deletion:</strong> removes state.json, state.bak, the outbox folder, and local browser storage.</span>
                <button type="button" title={ACTION_TIPS.deleteAllData} data-testid="data_brokers.confirm_delete_all_btn" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => void handleDeleteAllDataConfirm()}>Confirm: Delete All My Data</button>
              </div>
            ) : null}
            {safetyNotice ? <span {...stylex.props(fossStyles.muted)}>{safetyNotice}</span> : null}
            <span {...stylex.props(fossStyles.muted)}>
              Local files holding personal data: state.json, state.bak, outbox/*.eml, outbox/send.html, outbox/forms.html (inside your user app-data folder, or browser localStorage in Web Demo). Windows permission notice: Windows does not isolate files via POSIX 0700/0600 modes like macOS/Linux, so avoid syncing that folder to shared drives and use device encryption if sharing your PC.
            </span>
            <div {...stylex.props(fossStyles.rowWrap)}>
              {(['all', 'draft', 'form', 'sent', 'overdue', 'done', 'no_record', 'refused'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  title={getTip('Status: Sent & Waiting')}
                  data-testid={`data_brokers.chip_${statusKey}`}
                  {...stylex.props(fossStyles.btn, trackerFilter === statusKey ? fossStyles.btnPrimary : fossStyles.btn)}
                  onClick={() => setTrackerFilter(statusKey)}
                >
                  {statusKey === 'sent' ? 'Sent / Waiting' : statusKey === 'no_record' ? 'No Record' : statusKey.charAt(0).toUpperCase() + statusKey.slice(1)} ({trackerCounts[statusKey] || 0})
                </button>
              ))}
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <input
                type="number"
                min={1}
                max={3650}
                title={ACTION_TIPS.againDays}
                data-testid="data_brokers.again_days_input"
                aria-label="Re-request after N days"
                value={state.mailSettings.againDays}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setState((s) => ({
                  ...s,
                  mailSettings: { ...s.mailSettings, againDays: Math.max(1, Number(e.target.value) || 180) },
                }))}
                {...stylex.props(fossStyles.input)}
              />
              <button
                type="button"
                title={ACTION_TIPS.saveAgainDays}
                data-testid="data_brokers.save_again_days_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => void callApi('data_brokers_save_mail_settings', { again_days: state.mailSettings.againDays }, { silent: true })}
              >
                Save Re-Request Days
              </button>
              <button
                type="button"
                title={ACTION_TIPS.markSelectedSent}
                data-testid="data_brokers.mark_selected_sent_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => void handleBulkMarkSent(false)}
              >
                Mark Selected Sent
              </button>
              <button
                type="button"
                title={ACTION_TIPS.markAllDraftsSent}
                data-testid="data_brokers.mark_all_drafts_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => setConfirmMarkAllOpen((v) => !v)}
              >
                Mark All Drafts Sent
              </button>
              {confirmMarkAllOpen ? (
                <button
                  type="button"
                  title={ACTION_TIPS.markAllDraftsSent}
                  data-testid="data_brokers.confirm_mark_all_btn"
                  {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                  onClick={() => void handleBulkMarkSent(true)}
                >
                  Confirm Mark All Drafts Sent
                </button>
              ) : null}
              <button
                type="button"
                title={ACTION_TIPS.chaseOverdue}
                data-testid="data_brokers.chase_overdue_btn"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                onClick={() => void handleChaseOverdue()}
              >
                Chase Overdue
              </button>
              <button
                type="button"
                title={ACTION_TIPS.checkReplies}
                data-testid="data_brokers.check_replies_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => void handleCheckReplies()}
              >
                Check Replies (IMAP)
              </button>
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" title={ACTION_TIPS.trackerSort} data-testid="data_brokers.tracker_sort_broker" {...stylex.props(fossStyles.btn)} onClick={() => { setTrackerSortBy('broker'); setTrackerSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); }}>Sort: Broker</button>
              <button type="button" title={ACTION_TIPS.trackerSort} data-testid="data_brokers.tracker_sort_status" {...stylex.props(fossStyles.btn)} onClick={() => { setTrackerSortBy('status'); setTrackerSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); }}>Sort: Status</button>
              <button type="button" title={ACTION_TIPS.trackerSort} data-testid="data_brokers.tracker_sort_due" {...stylex.props(fossStyles.btn)} onClick={() => { setTrackerSortBy('due'); setTrackerSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); }}>Sort: Due Date</button>
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            {filteredTrackerRows.length === 0 ? (
              <span {...stylex.props(fossStyles.muted)}>Draft or mark letters as Sent in Letters &amp; Export to track follow-up deadlines.</span>
            ) : (
              filteredTrackerRows.map((row) => (
                <div key={row.id} {...stylex.props(fossStyles.rowBetween)}>
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <input
                      type="checkbox"
                      title={ACTION_TIPS.bulkSelectRow}
                      data-testid={`data_brokers.tracker_sel_${row.id}`}
                      aria-label={`Select tracked request ${row.name}`}
                      checked={Boolean(selectedTrackerIds[row.id])}
                      onChange={(e) => setSelectedTrackerIds((prev) => ({ ...prev, [row.id]: e.target.checked }))}
                    />
                    <span><strong>{row.name}</strong></span>
                    <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)} title={getTip('Status: Sent & Waiting')}>{row.status} ({row.dueDays}d window)</span>
                  </div>
                  <button
                    type="button"
                    title={ACTION_TIPS.confirmDeletedRow}
                    data-testid={`data_brokers.confirm_del_${row.id}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => setState((s) => ({ ...s, trackerStatuses: { ...s.trackerStatuses, [row.id]: 'done' } }))}
                  >
                    Confirm Deleted
                  </button>
                </div>
              ))
            )}
          </div>

          {chaseResults.ran ? (
            <div {...stylex.props(fossStyles.surfaceCard)}>
              <strong>Chase Overdue Results ({chaseResults.reminders.length} reminder(s), {chaseResults.complaints.length} complaint(s))</strong>
              {chaseResults.reminders.length === 0 && chaseResults.complaints.length === 0 ? (
                <span {...stylex.props(fossStyles.muted)}>No requests have passed their statutory deadline yet.</span>
              ) : null}
              {chaseResults.reminders.map((rem) => (
                <div key={rem.ref} {...stylex.props(fossStyles.surfaceCard)}>
                  <div {...stylex.props(fossStyles.rowBetween)}>
                    <strong>Reminder: {rem.broker} ({rem.ref})</strong>
                    <button
                      type="button"
                      title={ACTION_TIPS.queueReminder}
                      data-testid={`data_brokers.queue_reminder_${rem.ref}`}
                      {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                      onClick={() => void callApi('data_brokers_queue_reminder', { ref: rem.ref }, { silent: true })}
                    >
                      Queue to Send
                    </button>
                  </div>
                  <span {...stylex.props(fossStyles.muted)}>{rem.subject || rem.form || ''}</span>
                  <span {...stylex.props(fossStyles.muted)}>{rem.body}</span>
                </div>
              ))}
              {chaseResults.complaints.map((cmp) => (
                <div key={cmp.ref} {...stylex.props(fossStyles.surfaceCard)}>
                  <strong>Complaint Ready: {cmp.broker} ({cmp.ref})</strong>
                  <span {...stylex.props(fossStyles.muted)}><strong>Regulator:</strong> {cmp.regulator}</span>
                  <span {...stylex.props(fossStyles.muted)}><strong>How to file:</strong> {cmp.how}</span>
                  <span {...stylex.props(fossStyles.muted)}><strong>Include:</strong> {cmp.include}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Check Replies &amp; Teach Classifier</strong>
            {replyNotice ? <span {...stylex.props(fossStyles.muted)}>{replyNotice}</span> : null}
            <div {...stylex.props(fossStyles.rowWrap)}>
              <select
                title={ACTION_TIPS.overrideReply}
                data-testid="data_brokers.manual_ref_select"
                aria-label="Select tracked broker reply to classify"
                value={overrideSelections.__manual_ref || trackerRows[0]?.id || ''}
                onChange={(e) => setOverrideSelections((prev) => ({ ...prev, __manual_ref: e.target.value }))}
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              >
                {trackerRows.map((r) => (
                  <option key={`mr-${r.id}`} value={r.id}>{r.name} ({r.status})</option>
                ))}
              </select>
              <select
                title={ACTION_TIPS.overrideReply}
                data-testid="data_brokers.manual_kind_select"
                aria-label="This reply means"
                value={overrideSelections.__manual_kind || 'done'}
                onChange={(e) => setOverrideSelections((prev) => ({ ...prev, __manual_kind: e.target.value }))}
                {...stylex.props(fossStyles.input)}
              >
                <option value="done">Deleted (done)</option>
                <option value="no_record">No Record</option>
                <option value="click_link">Click a Link</option>
                <option value="use_form">Use Our Form</option>
                <option value="wants_id">Wants ID</option>
                <option value="wants_details">Wants Details</option>
                <option value="refused">Refused</option>
                <option value="received">Receipt Only</option>
              </select>
              <button
                type="button"
                title={ACTION_TIPS.overrideReply}
                data-testid="data_brokers.manual_override_btn"
                disabled={!trackerRows.length}
                {...stylex.props(fossStyles.btn)}
                onClick={() => {
                  const targetRef = overrideSelections.__manual_ref || trackerRows[0]?.id || '';
                  const chosenKind = overrideSelections.__manual_kind || 'done';
                  if (!targetRef) return;
                  const targetRow = trackerRows.find((r) => r.id === targetRef);
                  const highlight = ['click_link', 'use_form', 'wants_id', 'unclear'].includes(chosenKind);
                  setState((s) => ({
                    ...s,
                    trackerStatuses: { ...s.trackerStatuses, [targetRef]: chosenKind === 'received' ? 'acknowledged' : chosenKind },
                  }));
                  setReplyResults((prev) => [
                    {
                      ref: targetRef,
                      broker: targetRow?.name || targetRef,
                      kind: chosenKind,
                      meaning: `Classified manually as '${chosenKind}'.`,
                      next_action: highlight ? 'Action needed: review link, web form, or ID refusal step.' : 'Status recorded in Tracker.',
                      highlight,
                    },
                    ...prev.filter((r) => r.ref !== targetRef),
                  ]);
                  void callApi('data_brokers_override_reply', { ref: targetRef, kind: chosenKind }, { silent: true });
                }}
              >
                This Reply Means...
              </button>
            </div>
            {replyResults.map((rep) => (
              <div key={rep.ref} {...stylex.props(fossStyles.surfaceCard)}>
                <div {...stylex.props(fossStyles.rowBetween)}>
                  <span>
                    <strong>{rep.broker}</strong> ({rep.ref}) {rep.highlight ? '[ACTION REQUIRED]' : ''} {rep.folder ? `[${rep.folder}]` : ''}
                  </span>
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <select
                      title={ACTION_TIPS.overrideReply}
                      data-testid={`data_brokers.override_sel_${rep.ref}`}
                      aria-label={`This reply means for ${rep.broker}`}
                      value={overrideSelections[rep.ref] || rep.kind || 'done'}
                      onChange={(e) => setOverrideSelections((prev) => ({ ...prev, [rep.ref]: e.target.value }))}
                      {...stylex.props(fossStyles.input)}
                    >
                      <option value="done">Deleted (done)</option>
                      <option value="no_record">No Record</option>
                      <option value="click_link">Click a Link</option>
                      <option value="use_form">Use Our Form</option>
                      <option value="wants_id">Wants ID</option>
                      <option value="wants_details">Wants Details</option>
                      <option value="refused">Refused</option>
                      <option value="received">Receipt Only</option>
                    </select>
                    <button
                      type="button"
                      title={ACTION_TIPS.overrideReply}
                      data-testid={`data_brokers.override_btn_${rep.ref}`}
                      {...stylex.props(fossStyles.btn)}
                      onClick={() => void handleOverrideReply(rep.ref)}
                    >
                      Apply Meaning
                    </button>
                  </div>
                </div>
                <span {...stylex.props(fossStyles.muted)}>{rep.meaning}</span>
                <span {...stylex.props(fossStyles.muted)}><strong>Next action:</strong> {rep.next_action}</span>
              </div>
            ))}
            <div {...stylex.props(fossStyles.rowWrap)}>
              <select
                title={ACTION_TIPS.teachReply}
                data-testid="data_brokers.teach_kind_select"
                aria-label="Teach rule classification"
                value={teachKind}
                onChange={(e) => setTeachKind(e.target.value)}
                {...stylex.props(fossStyles.input)}
              >
                <option value="done">Teach: Deleted</option>
                <option value="no_record">Teach: No Record</option>
                <option value="click_link">Teach: Click Link</option>
                <option value="use_form">Teach: Use Web Form</option>
                <option value="wants_id">Teach: Demands ID</option>
                <option value="refused">Teach: Refused</option>
                <option value="received">Teach: Receipt</option>
              </select>
              <input
                type="text"
                title={ACTION_TIPS.teachReply}
                data-testid="data_brokers.teach_phrase_input"
                aria-label="Phrase from reply (2-12 words)"
                value={teachPhrase}
                onChange={(e) => setTeachPhrase(e.target.value)}
                placeholder="Paste 2-12 words from reply (no emails/numbers/links)..."
                {...stylex.props(fossStyles.input, fossStyles.inputGrow)}
              />
              <button
                type="button"
                title={ACTION_TIPS.teachReply}
                data-testid="data_brokers.teach_reply_btn"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                onClick={() => void handleTeachReply()}
              >
                Teach Rule
              </button>
            </div>
            {state.learnedRules.length > 0 ? (
              <span {...stylex.props(fossStyles.muted)}>Learned local rules: {state.learnedRules.join(' | ')}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'help' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Plain-Language Glossary</strong>
            {GLOSSARY_ENTRIES.map((g) => (
              <span key={g.term} {...stylex.props(fossStyles.muted)}>
                <strong>{g.term}:</strong> {g.meaning}
              </span>
            ))}
          </div>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>What Happens When I Click This (Network Disclosure Per Button)</strong>
            {ACTION_GUIDE_ENTRIES.map((a) => (
              <span key={a.button} {...stylex.props(fossStyles.muted)}>
                <strong>[{a.tab}] {a.button}</strong> ({a.network}): {a.effect}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
