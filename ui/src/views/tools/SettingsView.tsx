import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog, NumericField, ThemeToggle } from '@dontkwo/astryx-ui';
import { ALL_THEMES, TOOL_CATALOG, type ThemeId } from '../../lib/catalog';
import { downloadText, getRuntimeLabel } from '../../lib/fossBridge';
import { useObservable } from '../../lib/observable';
import {
  activeTheme,
  applyThemeToDom,
  applyZoomToDom,
  favoritesList,
  hiddenTools,
  homeDensity,
  keybindingsMap,
  resetAllPreferences,
  setHomeDensity,
  setKeybinding,
  setToolDefault,
  toggleFavorite,
  toggleHiddenTool,
  toolDefaultsMap,
  uiZoom,
} from '../../lib/stores';
import { fossStyles } from '../../styles';

type SettingsTab = 'appearance' | 'sidebar' | 'defaults' | 'home' | 'keybindings' | 'privacy' | 'about';

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'appearance', label: 'Appearance & Theme' },
  { id: 'sidebar', label: 'Sidebar & Apps' },
  { id: 'defaults', label: 'Per-App Defaults' },
  { id: 'home', label: 'Home & Density' },
  { id: 'keybindings', label: 'Keybindings' },
  { id: 'privacy', label: 'Privacy & Data' },
  { id: 'about', label: 'Runtime & About' },
];

export default function SettingsView(): React.ReactElement {
  const [sec, setSec] = useState<SettingsTab>('appearance');
  const theme = useObservable(activeTheme);
  const zoom = useObservable(uiZoom);
  const favs = useObservable(favoritesList);
  const hidden = useObservable(hiddenTools);
  const density = useObservable(homeDensity);
  const defaults = useObservable(toolDefaultsMap);
  const keys = useObservable(keybindingsMap);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  return (
    <section {...stylex.props(fossStyles.sectionStack)} aria-label="Application Settings" data-testid="settings-view">
      <div {...stylex.props(fossStyles.hairlineBar)}>
        <h1 {...stylex.props(fossStyles.titleStudio)}>Settings</h1>
        <span {...stylex.props(fossStyles.badge)}>{getRuntimeLabel()}</span>
      </div>

      <div {...stylex.props(fossStyles.rowWrap)} role="tablist" aria-label="Settings sections">
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={sec === t.id}
            data-testid={`settings.nav_${t.id}`}
            {...stylex.props(fossStyles.btn, sec === t.id && fossStyles.btnActive)}
            onClick={() => setSec(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {sec === 'appearance' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <strong>Color Theme (All 7 WCAG Presets)</strong>
              <ThemeToggle theme={theme === 'light' || theme === 'burnt_orange' ? 'light' : 'dark'} onToggle={() => applyThemeToDom(theme === 'light' || theme === 'burnt_orange' ? 'dark' : 'light')} />
            </div>
            <div {...stylex.props(fossStyles.rowWrap)}>
              {ALL_THEMES.map((item) => (
                <button key={item.id} type="button" {...stylex.props(fossStyles.btn, theme === item.id && fossStyles.btnActive)} data-testid={`settings.theme.${item.id}`} onClick={() => applyThemeToDom(item.id as ThemeId)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <label htmlFor="settings.zoom_range"><strong>UI Text &amp; Control Scale (50% - 250%)</strong></label>
              <span {...stylex.props(fossStyles.badge, fossStyles.mono)} data-testid="settings.zoom_label">{Math.round(zoom * 100)}%</span>
            </div>
            <input id="settings.zoom_range" type="range" min="0.5" max="2.5" step="0.05" value={zoom} data-testid="settings.zoom_range" onChange={(e) => applyZoomToDom(Number(e.target.value))} />
          </div>
        </div>
      ) : null}

      {sec === 'sidebar' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Show/Hide &amp; Pin Tools ({TOOL_CATALOG.length})</strong>
          {TOOL_CATALOG.map((tool) => (
            <div key={tool.id} {...stylex.props(fossStyles.rowBetween)}>
              <span>{tool.name} <span {...stylex.props(fossStyles.muted)}>({tool.category})</span></span>
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button type="button" data-testid={`settings.pin_${tool.id}`} {...stylex.props(fossStyles.btn, favs.includes(tool.id) && fossStyles.btnActive)} onClick={() => toggleFavorite(tool.id)}>
                  {favs.includes(tool.id) ? 'Pinned' : 'Pin'}
                </button>
                <button type="button" data-testid={`settings.hide_${tool.id}`} {...stylex.props(fossStyles.btn)} onClick={() => toggleHiddenTool(tool.id)}>
                  {hidden.includes(tool.id) ? 'Hidden (Show)' : 'Visible'}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {sec === 'defaults' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Per-Tool Default Preferences</strong>
          {TOOL_CATALOG.filter((t) => t.defaultFields && t.defaultFields.length > 0).map((tool) => (
            <div key={tool.id} {...stylex.props(fossStyles.surfaceCard)}>
              <strong>{tool.name}</strong>
              {tool.defaultFields?.map((f) => {
                const cur = defaults[tool.id]?.[f.key] ?? f.defaultValue;
                return (
                  <div key={f.key} {...stylex.props(fossStyles.rowBetween)}>
                    <span>{f.label}</span>
                    {f.type === 'select' ? (
                      <select data-testid={`settings.def_${tool.id}`} value={String(cur)} onChange={(e) => setToolDefault(tool.id, f.key, e.target.value)} aria-label={`${tool.name} ${f.label}`} {...stylex.props(fossStyles.input)}>
                        {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <NumericField id={`settings.def_${tool.id}_${f.key}`} testId={`settings.def_${tool.id}_${f.key}`} showLabel={false} value={Number(cur)} min={f.min} max={f.max} step={f.step} ariaLabel={`${tool.name} ${f.label}`} onChange={(nextVal) => setToolDefault(tool.id, f.key, nextVal)} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}

      {sec === 'home' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Home Hub Layout Density</strong>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" data-testid="settings.density_comfortable" {...stylex.props(fossStyles.btn, density === 'comfortable' && fossStyles.btnActive)} onClick={() => setHomeDensity('comfortable')}>Comfortable Cards</button>
            <button type="button" data-testid="settings.density_compact" {...stylex.props(fossStyles.btn, density === 'compact' && fossStyles.btnActive)} onClick={() => setHomeDensity('compact')}>Compact Grid</button>
          </div>
        </div>
      ) : null}

      {sec === 'keybindings' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Keyboard Shortcuts</strong>
          {Object.entries(keys).map(([action, combo]) => (
            <div key={action} {...stylex.props(fossStyles.rowBetween)}>
              <span>{action}</span>
              <input type="text" data-testid={`settings.key_${action.replace(/[^a-z0-9_.-]+/gi, '_')}`} value={combo} aria-label={`Shortcut for ${action}`} {...stylex.props(fossStyles.input)} onChange={(e) => setKeybinding(action, e.target.value)} />
            </div>
          ))}
        </div>
      ) : null}

      {sec === 'privacy' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Local Storage &amp; Data Export</strong>
          <span {...stylex.props(fossStyles.muted)}>All processing stays on your device. Browser preferences and Data Broker drafts are saved in localStorage only.</span>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" data-testid="settings.export_prefs" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(JSON.stringify(localStorage), 'fosseverything_preferences.json', 'application/json')}>
              Export Browser Preferences
            </button>
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnDanger)} data-testid="settings.reset_btn" onClick={() => setConfirmReset(true)}>
              Reset All Preferences
            </button>
          </div>
        </div>
      ) : null}

      {sec === 'about' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>FOSSEverything</strong>
          <span {...stylex.props(fossStyles.muted)}>24 offline-capable tools in React 19 + StyleX + WebAssembly / Web APIs / Tauri v2.</span>
          <span {...stylex.props(fossStyles.muted)}>Active Runtime: {getRuntimeLabel()}</span>
        </div>
      ) : null}

      {confirmReset ? (
        <ConfirmDialog
          open={true}
          title="Reset Preferences?"
          message="Restore Midnight Dark theme, 100% scale, and default pinned studios?"
          confirmLabel="Reset Now"
          onConfirm={() => { resetAllPreferences(); setConfirmReset(false); }}
          onCancel={() => setConfirmReset(false)}
        />
      ) : null}
    </section>
  );
}
