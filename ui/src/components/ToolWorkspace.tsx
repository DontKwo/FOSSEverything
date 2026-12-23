import React from 'react';
import * as stylex from '@stylexjs/stylex';
import { getToolById } from '../lib/catalog';
import { isTauriDesktop } from '../lib/fossBridge';
import { helpToolId } from '../lib/stores';
import { useObservable } from '../lib/observable';
import { fossStyles, withClass } from '../styles';

export interface WorkspaceTab {
  id: string;
  label: string;
}

interface ToolWorkspaceProps {
  toolId: string;
  tabs?: readonly WorkspaceTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  setupExpanded?: boolean;
  onToggleSetup?: () => void;
  children: React.ReactNode;
}

export function ToolWorkspace({
  toolId,
  tabs = [],
  activeTab,
  onTabChange,
  setupExpanded,
  onToggleSetup,
  children,
}: ToolWorkspaceProps): React.ReactElement {
  const tool = getToolById(toolId);
  const desktop = isTauriDesktop();
  const activeHelp = useObservable(helpToolId);

  const showDesktopNote = !desktop && tool.runtime === 'desktop';

  return (
    <section {...stylex.props(fossStyles.sectionStack)} aria-label={tool.name} data-testid={`workspace.${tool.id}`}>
      <div {...stylex.props(fossStyles.hairlineBar)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <h1 {...stylex.props(fossStyles.titleStudio)}>{tool.name}</h1>
          {tabs.length > 0 && onTabChange ? (
            <div {...stylex.props(fossStyles.rowWrap)} role="tablist" aria-label={`${tool.name} sections`}>
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    className="ui-pulse-confirm"
                    aria-label={tab.label}
                    aria-selected={selected}
                    {...stylex.props(fossStyles.btn, selected && fossStyles.btnActive)}
                    data-testid={`workspace.tab.${tab.id}`}
                    onClick={() => onTabChange(tab.id)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div {...stylex.props(fossStyles.rowWrap)}>
          <span
            {...stylex.props(fossStyles.badge, tool.runtime === 'wasm' ? fossStyles.badgeAccent : undefined)}
            data-testid={`${tool.id}.runtime_badge`}
          >
            {desktop
              ? tool.runtime === 'desktop'
                ? 'Desktop Worker'
                : 'Rust Native'
              : tool.runtime === 'wasm'
                ? 'Rust WASM Offline'
                : tool.runtime === 'hybrid'
                  ? 'WASM Core + Desktop'
                  : 'Desktop App Feature'}
          </span>
          {tool.usesNetwork ? (
            <span {...stylex.props(fossStyles.badge, fossStyles.badgeWarn)} data-testid={`${tool.id}.net_badge`}>
              Uses network
            </span>
          ) : null}
          {typeof setupExpanded === 'boolean' && onToggleSetup ? (
            <button
              type="button"
              className="ui-pulse-confirm"
              aria-label={setupExpanded ? 'Hide options panel' : 'Show options panel'}
              {...stylex.props(fossStyles.btn)}
              data-testid="workspace.setup_toggle_btn"
              aria-expanded={setupExpanded}
              onClick={onToggleSetup}
            >
              {setupExpanded ? 'Hide Options' : 'Show Options'}
            </button>
          ) : null}
          <button
            type="button"
            className="ui-pulse-confirm"
            {...stylex.props(fossStyles.btn)}
            data-testid="workspace.help_btn"
            aria-label={`Open ${tool.name} guide`}
            onClick={() => helpToolId.set(tool.id)}
          >
            ? Guide
          </button>
        </div>
      </div>

      {showDesktopNote ? (
        <div {...stylex.props(fossStyles.surfaceCard, fossStyles.rowBetween)} role="note" data-testid={`${tool.id}.desktop_notice`}>
          <span>
            <strong>Desktop App Feature:</strong> Native C/ML backends (PyMuPDF rendering, OpenCASCADE STEP/IGES, FFmpeg, OCR, rembg, yt-dlp, HDF5, OS sockets) run in the local Desktop sidecar without cloud uploads.
          </span>
          <a
            {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
            href="https://github.com/DontKwo/FOSSEverything/releases/latest"
            target="_blank"
            rel="noreferrer"
            data-testid="workspace.download_desktop"
          >
            Get Desktop App
          </a>
        </div>
      ) : null}

      {children}

      {activeHelp === tool.id ? (
        <div {...withClass('ui-focus-scrim', stylex.props(fossStyles.modalScrim))} role="presentation">
          <div {...withClass('ui-focus-panel ui-mask-reveal ui-rubber-scroll', stylex.props(fossStyles.modalPanel))} role="dialog" aria-modal="true" aria-label={`${tool.name} Guide`} data-testid="workspace.help_modal">
            <div {...stylex.props(fossStyles.rowBetween)}>
              <h2 {...stylex.props(fossStyles.titleModal)}>{tool.name} Guide</h2>
              <button
                type="button"
                className="ui-pulse-confirm"
                {...stylex.props(fossStyles.btn)}
                data-testid="workspace.help_close"
                aria-label="Close guide"
                onClick={() => helpToolId.set(null)}
              >
                Close
              </button>
            </div>
            <div {...stylex.props(fossStyles.sectionStack)}>
              <div>
                <strong>Why Use It</strong>
                <p {...stylex.props(fossStyles.muted)}>{tool.whyUseIt}</p>
              </div>
              <div>
                <strong>How To Use It</strong>
                <ol {...stylex.props(fossStyles.docList)}>
                  {tool.howToUseIt.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
              <div>
                <strong>Key Features</strong>
                <ul {...stylex.props(fossStyles.docList)}>
                  {tool.keyFeatures.map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.muted)}>{tool.category}</span>
              <button
                type="button"
                className="ui-pulse-confirm"
                {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
                aria-label="Confirm and close guide"
                data-testid="workspace.help_modal_confirm"
                onClick={() => helpToolId.set(null)}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
