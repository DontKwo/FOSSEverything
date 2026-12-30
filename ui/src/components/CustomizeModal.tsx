import React, { useState } from 'react';
import { MaskRevealDialog, useConfirmPulse, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { TOOL_CATEGORIES } from '../lib/catalog';
import { computeWcagContrast, THEME_PRESETS, type ThemeTokens } from '../lib/themes';
import {
  DEFAULT_PREFERENCES,
  type DensityMode,
  type FontPairing,
  type HomeLayout,
  type MotionMode,
  type NavLayout,
  type WorkspacePreferences,
} from '../lib/store';
import { downloadTextFile } from '../lib/bridge';

const TOKEN_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: 'bg', label: 'Background' },
  { key: 'surface', label: 'Surface' },
  { key: 'surface2', label: 'Elevated Surface' },
  { key: 'border', label: 'Border' },
  { key: 'text', label: 'Primary Text' },
  { key: 'muted', label: 'Muted Text' },
  { key: 'accent', label: 'Accent' },
  { key: 'accentText', label: 'Accent Text' },
  { key: 'success', label: 'Success' },
  { key: 'warning', label: 'Warning' },
  { key: 'danger', label: 'Danger' },
];

export function CustomizeModal({
  open,
  prefs,
  onChange,
  onClose,
}: {
  open: boolean;
  prefs: WorkspacePreferences;
  onChange: (next: WorkspacePreferences) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const [tab, setTab] = useState<'themes' | 'colors' | 'layout' | 'profiles'>('themes');
  const [importJson, setImportJson] = useState<string>('');
  const [profileMsg, setProfileMsg] = useState<string>('');
  const { pulseProps, triggerPulse } = useConfirmPulse();

  const activePreset = THEME_PRESETS.find((preset) => preset.id === prefs.themeId) || THEME_PRESETS[0];
  const mergedTokens: ThemeTokens = { ...activePreset.tokens, ...prefs.customTokens };
  const textContrast = computeWcagContrast(mergedTokens.text, mergedTokens.surface);
  const accentContrast = computeWcagContrast(mergedTokens.accentText, mergedTokens.accent);

  const updateToken = (key: keyof ThemeTokens, colorHex: string): void => {
    onChange({
      ...prefs,
      customTokens: { ...prefs.customTokens, [key]: colorHex },
    });
  };

  return (
    <MaskRevealDialog open={open} title="Customize Studio & Workspace" onClose={onClose} maxWidth="var(--max-dialog)">
      <div className="foss-row-wrap" style={{ marginBottom: 'var(--sp-4)' }}>
        {([
          ['themes', 'Theme Presets'],
          ['colors', 'Token Colors'],
          ['layout', 'Layout & Typography'],
          ['profiles', 'Categories & Profiles'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`custom.tab.${id}`}
            data-frequency="frequent"
            className={tab === id ? 'ui-btn-primary' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'themes' ? (
        <div className="foss-preset-grid">
          {THEME_PRESETS.map((preset) => {
            const active = prefs.themeId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`custom.preset.${preset.id}`}
                data-active={active ? 'true' : 'false'}
                className={`foss-preset-card ${active ? 'ui-btn-active' : ''}`}
                style={{
                  backgroundColor: preset.tokens.surface,
                  color: preset.tokens.text,
                  borderColor: active ? preset.tokens.accent : preset.tokens.border,
                }}
                onClick={() => {
                  onChange({ ...prefs, themeId: preset.id, customTokens: {} });
                  triggerPulse();
                }}
              >
                <span className="foss-preset-swatches" aria-hidden="true">
                  <span className="foss-preset-swatch-bar" style={{ backgroundColor: preset.tokens.bg }} />
                  <span className="foss-preset-swatch-bar" style={{ backgroundColor: preset.tokens.surface2 }} />
                  <span className="foss-preset-swatch-bar" style={{ backgroundColor: preset.tokens.accent }} />
                </span>
                <span className="foss-row-wrap" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{preset.name}</span>
                  <span className="foss-preset-scheme" style={{ color: preset.tokens.muted }}>
                    {preset.scheme === 'light' ? 'Light' : 'Dark'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {tab === 'colors' ? (
        <div className="foss-col-stack">
          <div className="foss-row-wrap">
            <span className="ui-tabular">
              Text/Surface WCAG Contrast: <strong>{textContrast}:1</strong> ({textContrast >= 4.5 ? 'AA Pass' : 'Low'})
            </span>
            <span className="ui-tabular">
              Accent Contrast: <strong>{accentContrast}:1</strong> ({accentContrast >= 4.5 ? 'AA Pass' : 'Check'})
            </span>
            <button
              type="button"
              data-testid="custom.reset_colors"
              onClick={() => {
                onChange({ ...prefs, customTokens: {} });
                triggerPulse();
              }}
            >
              Reset Token Overrides
            </button>
          </div>
          <div className="foss-token-grid">
            {TOKEN_FIELDS.map((field) => {
              const current = mergedTokens[field.key];
              return (
                <label key={field.key} className="foss-color-row">
                  <span>{field.label}</span>
                  <span className="foss-color-controls">
                    <input
                      type="color"
                      data-testid={`custom.color.${field.key}`}
                      aria-label={`${field.label} picker`}
                      value={current}
                      onChange={(ev) => updateToken(field.key, ev.target.value)}
                      className="foss-color-swatch"
                    />
                    <input
                      type="text"
                      data-testid={`custom.hex.${field.key}`}
                      aria-label={`${field.label} hex`}
                      value={current}
                      onChange={(ev) => updateToken(field.key, ev.target.value)}
                      className="foss-hex-input"
                    />
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'layout' ? (
        <div className="foss-form-grid">
          <label className="foss-col-stack">
            <span>Navigation Placement</span>
            <select
              data-testid="custom.nav_layout"
              value={prefs.navLayout}
              onChange={(ev) => onChange({ ...prefs, navLayout: ev.target.value as NavLayout })}
            >
              <option value="left-rail">Left Rail (Full)</option>
              <option value="compact-rail">Compact Icon Rail</option>
              <option value="top-bar">Top Horizontal Strip</option>
              <option value="minimal">Minimal (Command Palette)</option>
            </select>
          </label>
          <label className="foss-col-stack">
            <span>Home Hub View</span>
            <select
              data-testid="custom.home_layout"
              value={prefs.homeLayout}
              onChange={(ev) => onChange({ ...prefs, homeLayout: ev.target.value as HomeLayout })}
            >
              <option value="grid">Adaptive Studio Grid</option>
              <option value="list">Compact Table List</option>
              <option value="shelves">Grouped Category Shelves</option>
            </select>
          </label>
          <label className="foss-col-stack">
            <span>Density</span>
            <select
              data-testid="custom.density"
              value={prefs.density}
              onChange={(ev) => onChange({ ...prefs, density: ev.target.value as DensityMode })}
            >
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
              <option value="spacious">Spacious</option>
            </select>
          </label>
          <label className="foss-col-stack">
            <span>Font Pairing</span>
            <select
              data-testid="custom.font"
              value={prefs.fontPairing}
              onChange={(ev) => onChange({ ...prefs, fontPairing: ev.target.value as FontPairing })}
            >
              <option value="system">System UI Sans</option>
              <option value="geometric">Geometric Studio</option>
              <option value="editorial">Editorial Serif</option>
              <option value="monospace">Workstation Monospace</option>
            </select>
          </label>
          <label className="foss-col-stack">
            <span>Corner Radius (px)</span>
            <WheelSafeNumberInput
              ariaLabel="Corner Radius"
              value={prefs.radiusPx}
              min={0}
              max={16}
              step={1}
              onChange={(val) => onChange({ ...prefs, radiusPx: Math.max(0, Math.min(16, val)) })}
            />
          </label>
          <label className="foss-col-stack">
            <span>Border Width (px)</span>
            <WheelSafeNumberInput
              ariaLabel="Border Width"
              value={prefs.borderPx}
              min={0}
              max={2}
              step={1}
              onChange={(val) => onChange({ ...prefs, borderPx: Math.max(0, Math.min(2, val)) })}
            />
          </label>
          <label className="foss-col-stack">
            <span>Interface Scale ({Math.round(prefs.scale * 100)}%)</span>
            <WheelSafeNumberInput
              ariaLabel="Interface Scale"
              value={Math.round(prefs.scale * 100)}
              min={50}
              max={250}
              step={5}
              onChange={(val) => onChange({ ...prefs, scale: Math.max(0.5, Math.min(2.5, val / 100)) })}
            />
          </label>
          <label className="foss-col-stack">
            <span>Motion Physics</span>
            <select
              data-testid="custom.motion"
              value={prefs.motion}
              onChange={(ev) => onChange({ ...prefs, motion: ev.target.value as MotionMode })}
            >
              <option value="full">Full Spring Physics</option>
              <option value="crisp">Crisp Fast</option>
              <option value="reduced">Reduced Motion</option>
            </select>
          </label>
        </div>
      ) : null}

      {tab === 'profiles' ? (
        <div className="foss-col-stack">
          <div>
            <strong style={{ display: 'block', marginBottom: 'var(--sp-2)' }}>Visible Categories</strong>
            <div className="foss-row-wrap">
              {TOOL_CATEGORIES.map((cat) => {
                const visible = !prefs.hiddenCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`custom.cat.${cat.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`}
                    className={visible ? 'ui-btn-active' : ''}
                    onClick={() => {
                      const next = visible
                        ? [...prefs.hiddenCategories, cat]
                        : prefs.hiddenCategories.filter((item) => item !== cat);
                      onChange({ ...prefs, hiddenCategories: next });
                    }}
                  >
                    {visible ? `Shown: ${cat}` : `Hidden: ${cat}`}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="foss-row-wrap">
            <button
              type="button"
              {...pulseProps}
              data-testid="custom.export_json"
              className={`ui-btn-primary ${pulseProps.className}`}
              onClick={() => {
                downloadTextFile('fosseverything-workspace.json', JSON.stringify(prefs, null, 2), 'application/json');
                setProfileMsg('Exported workspace profile JSON.');
                triggerPulse();
              }}
            >
              Export Workspace JSON
            </button>
            <button
              type="button"
              data-testid="custom.reset_all"
              className="ui-btn-danger"
              onClick={() => {
                onChange({ ...DEFAULT_PREFERENCES });
                setProfileMsg('Workspace reset to defaults.');
                triggerPulse();
              }}
            >
              Reset Everything
            </button>
          </div>
          <div className="foss-col-stack">
            <textarea
              data-testid="custom.import_text"
              aria-label="Paste workspace JSON to import"
              placeholder="Paste exported workspace JSON here..."
              value={importJson}
              onChange={(ev) => setImportJson(ev.target.value)}
            />
            <button
              type="button"
              data-testid="custom.import_btn"
              onClick={() => {
                try {
                  const parsed = JSON.parse(importJson) as Partial<WorkspacePreferences>;
                  onChange({ ...DEFAULT_PREFERENCES, ...parsed });
                  setProfileMsg('Imported workspace profile.');
                  triggerPulse();
                } catch {
                  setProfileMsg('Invalid JSON workspace profile.');
                }
              }}
            >
              Import Workspace JSON
            </button>
            {profileMsg ? <span className="ui-selectable-text">{profileMsg}</span> : null}
          </div>
        </div>
      ) : null}
    </MaskRevealDialog>
  );
}
