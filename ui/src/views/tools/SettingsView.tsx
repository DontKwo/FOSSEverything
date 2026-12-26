import React, { useState } from 'react';
import { ConfirmDialog, NumericField, ThemeToggle } from '@dontkwo/astryx-ui';
import { ALL_THEMES, TOOL_CATALOG, type ThemeId } from '../../lib/catalog';
import { callApi, downloadText, getRuntimeLabel, isTauriDesktop } from '../../lib/fossBridge';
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
  showToast,
  toggleFavorite,
  toggleHiddenTool,
  toolDefaultsMap,
  uiZoom,
} from '../../lib/stores';

type SettingsTab =
  | 'appearance'
  | 'sidebar'
  | 'defaults'
  | 'home'
  | 'models'
  | 'keybindings'
  | 'shell'
  | 'privacy'
  | 'about';

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'appearance', label: 'Appearance & Theme' },
  { id: 'sidebar', label: 'Sidebar & Apps' },
  { id: 'defaults', label: 'Per-App Defaults' },
  { id: 'home', label: 'Home & Workspaces' },
  { id: 'models', label: 'Optional Models & Tools' },
  { id: 'keybindings', label: 'Keybindings' },
  { id: 'shell', label: 'File Associations & Shell' },
  { id: 'privacy', label: 'Privacy & Data' },
  { id: 'about', label: 'Updates & About' },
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
  const [modelStatus, setModelStatus] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<string>('');
  const desktop = isTauriDesktop();

  const runModelCheck = async (): Promise<void> => {
    const res = await callApi('settings_list_models', {});
    setModelStatus(res.ok ? JSON.stringify(res) : res.error || 'Desktop runtime needed for local ONNX/Tesseract bundles.');
  };

  const runShellAction = async (method: string): Promise<void> => {
    const res = await callApi(method, {});
    showToast(res.ok ? 'Shell action completed.' : res.error || 'Available in Desktop build.');
  };

  const runUpdateCheck = async (): Promise<void> => {
    const res = await callApi('updates_check', { confirm: true });
    setUpdateStatus(
      res.ok
        ? (res.update_available ? `Update v${String(res.latest_version)} available.` : 'You are running the latest build.')
        : res.error || 'Release checks run inside Desktop or via GitHub Releases.',
    );
  };

  return (
    <section className="foss-page" aria-label="Application Settings" data-testid="settings-view">
      <div className="workbench-header">
        <div>
          <h1 className="home-hero-title">Settings</h1>
          <p className="home-hero-sub">Configure themes, sidebar navigation, per-app defaults, keybindings, shell integration, and privacy.</p>
        </div>
        <span className="badge">{getRuntimeLabel()}</span>
      </div>

      <div className="tabs" role="tablist" aria-label="Settings sections">
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={sec === t.id}
            data-testid={`settings.nav_${t.id}`}
            className={`tab-btn ui-pulse-confirm${sec === t.id ? ' active' : ''}`}
            onClick={() => setSec(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {sec === 'appearance' ? (
        <div className="workbench-body">
          <section className="toolbar-bar">
            <div className="workbench-header" style={{ width: '100%' }}>
              <strong>Color Theme (All 7 WCAG Presets)</strong>
              <ThemeToggle
                theme={theme === 'light' || theme === 'burnt_orange' ? 'light' : 'dark'}
                onToggle={() => applyThemeToDom(theme === 'light' || theme === 'burnt_orange' ? 'dark' : 'light')}
              />
            </div>
            <div className="home-filters-row">
              {ALL_THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`chip ui-pulse-confirm${theme === item.id ? ' active' : ''}`}
                  data-testid={`settings.theme.${item.id}`}
                  onClick={() => applyThemeToDom(item.id as ThemeId)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          <section className="toolbar-bar">
            <div className="workbench-header" style={{ width: '100%' }}>
              <label htmlFor="settings.zoom_range"><strong>UI Text &amp; Control Scale (50% - 250%)</strong></label>
              <span className="badge" data-testid="settings.zoom_label">{Math.round(zoom * 100)}%</span>
            </div>
            <div className="topbar-left" style={{ width: '100%' }}>
              <button
                type="button"
                className="btn btn-sm"
                data-testid="settings.zoom_down"
                onClick={() => applyZoomToDom(zoom - 0.1)}
              >
                -10%
              </button>
              <input
                id="settings.zoom_range"
                type="range"
                min="0.5"
                max="2.5"
                step="0.05"
                value={zoom}
                style={{ flex: 1 }}
                data-testid="settings.zoom_range"
                onChange={(e) => applyZoomToDom(Number(e.target.value))}
              />
              <button
                type="button"
                className="btn btn-sm"
                data-testid="settings.zoom_up"
                onClick={() => applyZoomToDom(zoom + 0.1)}
              >
                +10%
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="settings.zoom_reset"
                onClick={() => applyZoomToDom(1.0)}
              >
                Reset 100%
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {sec === 'sidebar' ? (
        <section className="toolbar-bar" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <strong>Show/Hide &amp; Pin Tools ({TOOL_CATALOG.length})</strong>
          {TOOL_CATALOG.map((tool) => (
            <div key={tool.id} className="editor-pane-header">
              <span>{tool.name} <span className="tile-desc">({tool.category})</span></span>
              <div className="topbar-left">
                <button
                  type="button"
                  data-testid={`settings.pin_${tool.id}`}
                  className={`btn btn-sm${favs.includes(tool.id) ? ' btn-primary' : ''}`}
                  onClick={() => toggleFavorite(tool.id)}
                >
                  {favs.includes(tool.id) ? 'Pinned' : 'Pin'}
                </button>
                <button
                  type="button"
                  data-testid={`settings.hide_${tool.id}`}
                  className="btn btn-sm"
                  onClick={() => toggleHiddenTool(tool.id)}
                >
                  {hidden.includes(tool.id) ? 'Hidden (Show)' : 'Visible'}
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {sec === 'defaults' ? (
        <div className="card">
          <strong>Per-Tool Default Preferences</strong>
          {TOOL_CATALOG.filter((t) => t.defaultFields && t.defaultFields.length > 0).map((tool) => (
            <div key={tool.id} className="editor-pane">
              <strong>{tool.name}</strong>
              {tool.defaultFields?.map((f) => {
                const cur = defaults[tool.id]?.[f.key] ?? f.defaultValue;
                return (
                  <div key={f.key} className="editor-pane-header">
                    <span>{f.label}</span>
                    {f.type === 'select' ? (
                      <select
                        data-testid={`settings.def_${tool.id}`}
                        value={String(cur)}
                        onChange={(e) => setToolDefault(tool.id, f.key, e.target.value)}
                        aria-label={`${tool.name} ${f.label}`}
                        className="select select-sm"
                      >
                        {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <NumericField
                        id={`settings.def_${tool.id}_${f.key}`}
                        testId={`settings.def_${tool.id}_${f.key}`}
                        showLabel={false}
                        value={Number(cur)}
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        ariaLabel={`${tool.name} ${f.label}`}
                        onChange={(nextVal) => setToolDefault(tool.id, f.key, nextVal)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}

      {sec === 'home' ? (
        <div className="editor-pane">
          <strong>Home Hub Layout Density</strong>
          <div className="home-filters-row">
            <button
              type="button"
              data-testid="settings.density_comfortable"
              className={`chip${density === 'comfortable' ? ' active' : ''}`}
              onClick={() => setHomeDensity('comfortable')}
            >
              Comfortable Cards
            </button>
            <button
              type="button"
              data-testid="settings.density_compact"
              className={`chip${density === 'compact' ? ' active' : ''}`}
              onClick={() => setHomeDensity('compact')}
            >
              Compact Grid
            </button>
          </div>
        </div>
      ) : null}

      {sec === 'models' ? (
        <div className="editor-pane">
          <strong>Optional Local Models &amp; Tools</strong>
          <p className="tile-desc">
            Inspect downloaded ONNX background-removal weights, Whisper models, and Tesseract OCR packs.
          </p>
          <div className="home-filters-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="settings.check_models_btn"
              onClick={() => { void runModelCheck(); }}
            >
              Inspect Local Models
            </button>
          </div>
          {modelStatus ? <pre className="foss-textarea">{modelStatus}</pre> : null}
        </div>
      ) : null}

      {sec === 'keybindings' ? (
        <div className="editor-pane">
          <strong>Keyboard Shortcuts</strong>
          {Object.entries(keys).map(([action, combo]) => (
            <div key={action} className="editor-pane-header">
              <span>{action}</span>
              <input
                type="text"
                data-testid={`settings.key_${action.replace(/[^a-z0-9_.-]+/gi, '_')}`}
                value={combo}
                aria-label={`Shortcut for ${action}`}
                className="input input-sm"
                onChange={(e) => setKeybinding(action, e.target.value)}
              />
            </div>
          ))}
        </div>
      ) : null}

      {sec === 'shell' ? (
        <div className="editor-pane">
          <strong>File Associations &amp; Context Menu</strong>
          <p className="tile-desc">
            {desktop
              ? 'Register or remove Explorer "Open in FOSSEverything" and file associations on Windows/Linux.'
              : 'Available in the Windows/Linux Desktop build; Live Web runs inside your browser.'}
          </p>
          <div className="home-filters-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="settings.shell_register_btn"
              onClick={() => { void runShellAction('shell_register'); }}
            >
              Register Shell Integration
            </button>
            <button
              type="button"
              className="btn btn-sm"
              data-testid="settings.shell_unregister_btn"
              onClick={() => { void runShellAction('shell_unregister'); }}
            >
              Remove Shell Integration
            </button>
          </div>
        </div>
      ) : null}

      {sec === 'privacy' ? (
        <div className="editor-pane">
          <strong>Local Storage &amp; Data Export</strong>
          <span className="tile-desc">All processing stays on your device. Browser preferences and Data Broker drafts are saved in localStorage only.</span>
          <div className="home-filters-row">
            <button
              type="button"
              data-testid="settings.export_prefs"
              className="btn btn-sm"
              onClick={() => downloadText(JSON.stringify(localStorage), 'fosseverything_preferences.json', 'application/json')}
            >
              Export Browser Preferences
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              data-testid="settings.reset_btn"
              onClick={() => setConfirmReset(true)}
            >
              Reset All Preferences
            </button>
          </div>
        </div>
      ) : null}

      {sec === 'about' ? (
        <div className="editor-pane">
          <strong>FOSSEverything</strong>
          <span className="tile-desc">24 offline-capable utilities across React 19 + WebAssembly + Tauri v2 Desktop. Active Runtime: {getRuntimeLabel()}.</span>
          <div className="home-filters-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="settings.check_updates_btn"
              onClick={() => { void runUpdateCheck(); }}
            >
              Check for Updates
            </button>
          </div>
          {updateStatus ? <span className="badge">{updateStatus}</span> : null}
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
