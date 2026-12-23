import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog, ThemeToggle } from '@dontkwo/astryx-ui';
import { ALL_THEMES, type ThemeId } from '../lib/catalog';
import { isTauriDesktop } from '../lib/fossBridge';
import { useObservable } from '../lib/observable';
import { activeTheme, applyThemeToDom, applyZoomToDom, favoritesList, uiZoom } from '../lib/stores';
import { fossStyles, withClass } from '../styles';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps): React.ReactElement | null {
  const theme = useObservable(activeTheme);
  const zoom = useObservable(uiZoom);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  if (!open) {
    return null;
  }

  const resetAll = (): void => {
    applyThemeToDom('dark');
    applyZoomToDom(1.0);
    favoritesList.set(['pdf', 'data', 'unit_converter', 'archive']);
    setConfirmReset(false);
  };

  return (
    <div {...withClass('ui-focus-scrim', stylex.props(fossStyles.modalScrim))} role="presentation">
      <div {...withClass('ui-focus-panel ui-mask-reveal ui-rubber-scroll', stylex.props(fossStyles.modalPanel))} role="dialog" aria-modal="true" aria-label="Appearance and Runtime Settings" data-testid="settings.modal">
        <div {...stylex.props(fossStyles.rowBetween)}>
          <h2 {...stylex.props(fossStyles.titleModal)}>Preferences &amp; Runtime</h2>
          <button type="button" className="ui-pulse-confirm" aria-label="Close settings" {...stylex.props(fossStyles.btn)} data-testid="settings.close" onClick={onClose}>
            Close
          </button>
        </div>

        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>Color Theme (All 7 WCAG-Verified Presets)</strong>
            <ThemeToggle
              theme={theme === 'light' || theme === 'burnt_orange' ? 'light' : 'dark'}
              onToggle={() => applyThemeToDom(theme === 'light' || theme === 'burnt_orange' ? 'dark' : 'light')}
            />
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            {ALL_THEMES.map((item) => (
              <button
                key={item.id}
                type="button"
                className="ui-pulse-confirm"
                aria-label={`Apply ${item.label} theme`}
                {...stylex.props(fossStyles.btn, theme === item.id && fossStyles.btnActive)}
                data-testid={`settings.theme.${item.id}`}
                onClick={() => applyThemeToDom(item.id as ThemeId)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <label htmlFor="settings.zoom_range">
              <strong>UI Text &amp; Control Scale</strong>
            </label>
            <span {...stylex.props(fossStyles.badge, fossStyles.mono)} data-testid="settings.zoom_label">
              {Math.round(zoom * 100)}%
            </span>
          </div>
          <input
            id="settings.zoom_range"
            type="range"
            aria-label="Interface zoom scale"
            min="0.5"
            max="2.5"
            step="0.05"
            value={zoom}
            data-testid="settings.zoom_range"
            onChange={(ev) => applyZoomToDom(Number(ev.target.value))}
          />
        </div>

        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.rowBetween)}>
          <span>
            <strong>Runtime Mode:</strong>{' '}
            {isTauriDesktop() ? 'Desktop Native + Lazy Python Worker' : 'Browser / Android Rust WASM Offline'}
          </span>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Reset all preferences"
            {...stylex.props(fossStyles.btn, fossStyles.btnDanger)}
            data-testid="settings.reset_btn"
            onClick={() => setConfirmReset(true)}
          >
            Reset Defaults
          </button>
        </div>

        {confirmReset ? (
          <ConfirmDialog
            open={true}
            title="Reset Preferences?"
            message="Restore Midnight Dark theme, 100% scale, and default pinned studios."
            confirmLabel="Reset Now"
            onConfirm={resetAll}
            onCancel={() => setConfirmReset(false)}
          />
        ) : null}
      </div>
    </div>
  );
}
