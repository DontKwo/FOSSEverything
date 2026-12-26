import { describe, expect, it } from 'vitest';
import { ALL_THEMES, TOOL_CATALOG, TOOL_CATEGORIES, getToolById } from '../catalog';
import {
  analyzeWords,
  computeLineDiff,
  convertUnitPair,
  evaluateUnitExpression,
  renderMarkdownHtml,
  transformEncoding,
  transformTextCase,
} from '../browser/textEncodingUnits';
import {
  auditResumeAts,
  convertStructuredData,
  createZipFromFiles,
  inspectAndScrubMetadata,
  inspectZipBytes,
  previewBatchRename,
  renderCode39Svg,
} from '../browser/dataQrRenamerArchiveMeta';
import {
  analyzeMesh,
  createDefaultBoxMesh,
  exportBinaryStl,
  makeWatertightSolid,
  parseMeshBytes,
  simplifyMeshRatio,
  sliceMeshByPlane,
} from '../browser/model3dEngine';
import { exportPlaylistText, parsePlaylistText } from '../browser/mediaPlaylistPdfSvg';
import { buildDisclosureDetails, migrateSavedBrowserState } from '../../views/tools/DataBrokersStudio';

describe('FOSSEverything Astryx UI catalog and theme invariants', () => {
  it('registers all 24 unique studios across 7 categories', () => {
    expect(TOOL_CATALOG).toHaveLength(24);
    expect(TOOL_CATEGORIES).toHaveLength(7);
    const ids = new Set(TOOL_CATALOG.map((t) => t.id));
    expect(ids.size).toBe(24);
    expect(getToolById('pdf').name).toBe('PDF Studio');
    expect(getToolById('data').category).toBe('Data & Text');
  });

  it('marks usesNetwork strictly on Playlist Converter and Sherlock', () => {
    const netIds = TOOL_CATALOG.filter((t) => t.usesNetwork).map((t) => t.id);
    expect(netIds.sort()).toEqual(['playlist', 'sherlock']);
  });

  it('provides all 7 color themes with dark and light schemes', () => {
    expect(ALL_THEMES).toHaveLength(7);
    expect(ALL_THEMES.some((t) => t.scheme === 'dark')).toBe(true);
    expect(ALL_THEMES.some((t) => t.scheme === 'light')).toBe(true);
  });
});

describe('Browser client engines across tools', () => {
  it('runs encoding, text transforms, LCS diff, markdown, and readability', () => {
    const enc = transformEncoding('FOSSEverything', 'base64', 'encode');
    expect(enc.ok).toBe(true);
    expect(transformEncoding(String(enc.result), 'base64', 'decode').result).toBe('FOSSEverything');
    expect(transformTextCase('hello world', 'kebab')).toBe('hello-world');
    expect(computeLineDiff('a\nb', 'a\nc').some((r) => r.type === 'added' && r.text === 'c')).toBe(true);
    expect(analyzeWords('One two three.').words).toBe(3);
    expect(renderMarkdownHtml('# Hello\n- item').html).toContain('<h1>Hello</h1>');
  });

  it('converts scientific units and compound expressions', () => {
    const c = convertUnitPair(100, 'C', 'F', 5);
    expect(c.ok).toBe(true);
    expect(Number(c.result)).toBeCloseTo(212, 3);
    const ex = evaluateUnitExpression('100 km / 2 hr', 'km_h', 5);
    expect(ex.ok).toBe(true);
    expect(Number(ex.result)).toBeCloseTo(50, 3);
  });

  it('handles structured data, ZIP archives, PNG metadata scrub, renamer, barcode & ATS', async () => {
    const yamlRes = convertStructuredData('{"app":"foss","ok":true}', 'json', 'yaml');
    expect(yamlRes.ok).toBe(true);
    expect(String(yamlRes.result)).toContain('app: foss');

    const { bytes, sha256 } = await createZipFromFiles([{ name: 'hello.txt', bytes: new TextEncoder().encode('world') }], 6);
    expect(sha256).toHaveLength(64);
    const listing = await inspectZipBytes(bytes);
    expect(listing.ok).toBe(true);
    expect((listing.entries as { name: string }[])[0].name).toBe('hello.txt');

    const cleanRes = inspectAndScrubMetadata(new Uint8Array([1, 2, 3]), 'test.bin');
    expect(cleanRes.cleanBytes.byteLength).toBe(3);

    const ren = previewBatchRename(['My Photo.PNG', 'My Photo.PNG'], {
      prefix: '01_', suffix: '', find: '', replace: '', useRegex: false,
      caseMode: 'snake', addCounter: false, counterPad: 2, counterStart: 1, extMode: 'lower',
    });
    expect(ren[0].next).toBe('01_my_photo.png');
    expect(ren[1].next).toBe('01_my_photo_2.png');

    expect(renderCode39Svg('FOSS')).toContain('<svg');
    expect(auditResumeAts({
      name: 'Alex', contact: 'a@b.com', summary: 'One two three four five six seven eight nine ten eleven twelve thirteen.',
      skills: 'a,b,c,d,e', experience: 'Cut latency 50%', education: 'BS CS',
    }).score).toBe(100);
  });

  it('parses, simplifies, repairs watertightness, slices & exports 3D meshes and playlists', () => {
    const box = createDefaultBoxMesh(10);
    const stl = exportBinaryStl(box);
    const parsed = parseMeshBytes(stl, 'box.stl');
    const diag = analyzeMesh(parsed, 'stl');
    expect(diag.watertight).toBe(true);
    expect(diag.faces).toBe(12);
    expect(simplifyMeshRatio(parsed, 1).indices.length).toBe(parsed.indices.length);
    const sliced = sliceMeshByPlane(parsed, { nx: 0, ny: 0, nz: 1, d: 0 });
    expect(makeWatertightSolid(sliced).indices.length).toBeGreaterThan(0);

    const tracks = parsePlaylistText('#EXTM3U\n#EXTINF:120,Artist - Song\nhttps://example.com/1.mp3', 'm3u8');
    expect(tracks).toHaveLength(1);
    expect(exportPlaylistText(tracks, 'json')).toContain('Song');
  });

  it('validates Data Brokers statutory catalog metadata with verified URLs and dates', async () => {
    const mod = await import('../../data/data_brokers_catalog.json');
    const catalog = mod.default as unknown as {
      places: Record<string, [string, string]>;
      deadline_days: Record<string, number>;
      law_text: Record<string, string>;
      law_metadata: Record<string, { source_url: string; last_verified: string; deletion_statute: string }>;
    };
    expect(Object.keys(catalog.places).length).toBeGreaterThanOrEqual(40);
    expect(catalog.places.virginia[1]).toBe('vcdpa');
    expect(catalog.deadline_days.icdpa).toBe(90);
    expect(catalog.law_text.us_other.toLowerCase()).toContain('not asserting a statutory');
    for (const [placeKey, [, lawCode]] of Object.entries(catalog.places)) {
      const meta = catalog.law_metadata[lawCode];
      expect(meta, `Missing metadata for ${placeKey}`).toBeDefined();
      expect(meta.source_url.startsWith('https://')).toBe(true);
      expect(/^\d{4}-\d{2}-\d{2}$/.test(meta.last_verified)).toBe(true);
      expect(meta.deletion_statute.length).toBeGreaterThan(3);
    }
  });

  it('migrates legacy Data Brokers browser state and excludes reply-only burner emails from search details', () => {
    const migrated = migrateSavedBrowserState({
      name: 'Alex Legacy',
      email: 'alex@example.org',
      city: 'Austin',
      region: 'TX',
      place: 'va',
    });
    expect(migrated.stateVersion).toBeGreaterThanOrEqual(2);
    expect(migrated.place).toBe('virginia');
    expect(migrated.names).toEqual([{ value: 'Alex Legacy', kind: 'legal', include: true }]);

    const disc = buildDisclosureDetails({
      ...migrated,
      names: [
        { value: 'Alex Legacy', kind: 'legal', include: true },
        { value: 'Secret Alias', kind: 'alias', include: false },
      ],
      emails: [
        { value: 'burner@example.org', role: 'reply_only', include: true },
        { value: 'real@example.org', role: 'search', include: true },
      ],
      phones: [{ value: '+1-555-0101', include: false }],
      streetAddress: '999 Private Ave',
      includeStreetAddress: false,
      dateOfBirth: '1985-05-05',
      includeDateOfBirth: true,
    });
    expect(disc.searchEmails).toEqual(['real@example.org']);
    expect(disc.text).toContain('Email address: real@example.org');
    expect(disc.text).not.toContain('+1-555-0101');
    expect(disc.text).not.toContain('999 Private Ave');
    expect(disc.text).toContain('Date of birth: 1985-05-05');
    expect(disc.replyNote).toContain('burner@example.org');
  });

  it('provides Phase 3 guided wizard defaults and verified mail provider guides', async () => {
    const fresh = migrateSavedBrowserState(null);
    expect(fresh.wizardCompleted).toBe(false);
    expect(fresh.mailSettings.smtpPort).toBe(587);
    expect(fresh.mailSettings.smtpTls).toBe('starttls');
    expect(fresh.mailSettings.imapPort).toBe(993);
    expect(fresh.mailSettings.imapTls).toBe('ssl');
    expect(fresh.mailSettings.rememberPassword).toBe(false);

    const mod = await import('../../data/data_brokers_catalog.json');
    const catalog = mod.default as unknown as { provider_guides: { id: string; supported: boolean; source_url: string }[] };
    const byId = Object.fromEntries(catalog.provider_guides.map((g) => [g.id, g]));
    expect(byId.gmail.supported).toBe(true);
    expect(byId.yahoo.supported).toBe(true);
    expect(byId.icloud.supported).toBe(true);
    expect(byId.outlook.supported).toBe(false);
    expect(byId.outlook.source_url).toContain('microsoft.com');
  });

  it('migrates Phase 5 batch delay, daily batch cap, forms queue, and daily send log defaults', () => {
    const fresh = migrateSavedBrowserState({
      name: 'Taylor User',
      email: 'taylor@example.org',
      place: 'california',
      stateVersion: 3,
    });
    expect(fresh.stateVersion).toBeGreaterThanOrEqual(4);
    expect(fresh.mailSettings.delaySeconds).toBe(2);
    expect(fresh.mailSettings.dailyBatchEnabled).toBe(false);
    expect(fresh.mailSettings.dailyBatchLimit).toBe(100);
    expect(fresh.queuedFormsIds).toEqual([]);
    expect(fresh.dailySendLog).toEqual({});
  });

  it('includes evidence-backed priority tiers with source URLs and verified dates for every UI catalog broker', async () => {
    const mod = await import('../../data/data_brokers_catalog.json');
    const catalog = mod.default as unknown as {
      brokers: {
        id: string;
        priority?: string;
        priority_reason?: string;
        priority_source_url?: string;
        priority_last_verified?: string;
      }[];
    };
    expect(catalog.brokers.length).toBeGreaterThan(500);
    const seen = new Set<string>();
    for (const b of catalog.brokers) {
      expect(['Major', 'Large', 'Standard']).toContain(b.priority);
      expect((b.priority_reason || '').length).toBeGreaterThan(5);
      expect(b.priority_source_url || '').toMatch(/^https?:\/\//);
      expect(b.priority_last_verified || '').toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (b.priority) seen.add(b.priority);
    }
    expect(seen.has('Major')).toBe(true);
    expect(seen.has('Large')).toBe(true);
    expect(seen.has('Standard')).toBe(true);
  });

  it('migrates Phase 7 trackerStatuses, learnedRules, and configurable againDays defaults', () => {
    const migrated = migrateSavedBrowserState({
      name: 'Morgan User',
      email: 'morgan@example.org',
      place: 'california',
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
        againDays: 90,
      },
      learnedRules: ['done: purged from database'],
    });
    expect(migrated.mailSettings.againDays).toBe(90);
    expect(migrated.learnedRules).toEqual(['done: purged from database']);
    expect(migrated.trackerStatuses).toEqual({});
    expect(migrated.customBrokers).toEqual([]);
    expect(migrated.autopilotMeta.intervalDays).toBe(30);
  });
});
