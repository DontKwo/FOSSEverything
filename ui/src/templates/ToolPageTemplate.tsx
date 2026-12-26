import React from 'react';
import { getToolById } from '../lib/catalog';
import { isTauriDesktop } from '../lib/fossBridge';
import { helpToolId } from '../lib/stores';
import { useObservable } from '../lib/observable';
import { FossIcon } from '../components/FossIcon';

export interface TemplateTab {
  id: string;
  label: string;
}

interface ToolPageTemplateProps {
  toolId: string;
  tabs?: readonly TemplateTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  setupExpanded?: boolean;
  onToggleSetup?: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

/** Shared pywebview-faithful tool workbench chrome with single-row header, underlined tabs, and help guide modal. */
export function ToolPageTemplate({
  toolId,
  tabs = [],
  activeTab,
  onTabChange,
  setupExpanded,
  onToggleSetup,
  headerActions,
  children,
}: ToolPageTemplateProps): React.ReactElement {
  const tool = getToolById(toolId);
  const desktop = isTauriDesktop();
  const activeHelp = useObservable(helpToolId);
  const showDesktopNote = !desktop && tool.runtime === 'desktop';

  return (
    <section className="workbench" aria-label={tool.name} data-testid={`workspace.${tool.id}`}>
      <header className="workbench-header">
        <div className="workbench-title-group">
          <div className="workbench-title-wrap">
            <FossIcon name={tool.icon} size={18} />
            <h1 className="workbench-title">{tool.name}</h1>
          </div>

          {tabs.length > 0 && onTabChange ? (
            <div className="tabs" role="tablist" aria-label={`${tool.name} sections`}>
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    className={`tab-btn ui-pulse-confirm${selected ? ' active' : ''}`}
                    aria-label={tab.label}
                    aria-selected={selected}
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

        <div className="workbench-head-actions">
          {headerActions}
          {tool.usesNetwork ? (
            <span className="badge badge-warn" data-testid={`${tool.id}.net_badge`}>
              Uses network
            </span>
          ) : null}
          {typeof setupExpanded === 'boolean' && onToggleSetup ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm ui-pulse-confirm"
              aria-label={setupExpanded ? 'Hide setup panel' : 'Show setup panel'}
              data-testid="workspace.setup_toggle_btn"
              aria-expanded={setupExpanded}
              onClick={onToggleSetup}
            >
              <FossIcon name={setupExpanded ? 'chevron_up' : 'chevron_down'} size={14} />
              <span>{setupExpanded ? 'Hide Setup' : 'Show Setup'}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
            aria-label={`Open ${tool.name} help guide`}
            title="Tool Guide"
            data-testid="workspace.help_btn"
            onClick={() => helpToolId.set(tool.id)}
          >
            <FossIcon name="help" size={16} />
          </button>
        </div>
      </header>

      {showDesktopNote ? (
        <div className="card" data-testid="workspace.desktop_note">
          <div className="workbench-title-wrap">
            <strong>Desktop Companion Features Available</strong>
            <span className="badge">{desktop ? 'Desktop' : 'Browser'}</span>
          </div>
          <p className="tile-desc">{tool.browserNote || tool.description}</p>
          <div>
            <a
              href="https://github.com/DontKwo/FOSSEverything/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary btn-sm"
              data-testid="workspace.download_desktop"
            >
              Download Desktop Installer
            </a>
          </div>
        </div>
      ) : null}

      <div className="workbench-body">{children}</div>

      {activeHelp === tool.id ? (
        <div className="modal-backdrop" role="presentation">
          <div className="ui-focus-scrim" />
          <div
            className="foss-modal ui-mask-reveal ui-rubber-scroll"
            role="dialog"
            aria-modal="true"
            aria-label={`${tool.name} Guide`}
            data-testid="workspace.help_modal"
          >
            <div className="workbench-header">
              <strong className="workbench-title">{tool.name} Guide</strong>
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
                aria-label="Close guide dialog"
                data-testid="workspace.help_close"
                onClick={() => helpToolId.set(null)}
              >
                <FossIcon name="close" size={15} />
              </button>
            </div>

            <div className="tool-guide-section">
              <span className="tool-guide-heading">Why Use It</span>
              <p>{tool.whyUseIt}</p>
            </div>

            <div className="tool-guide-section">
              <span className="tool-guide-heading">How To Use It</span>
              <ol className="tool-guide-list">
                {tool.howToUseIt.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>

            <div className="tool-guide-section">
              <span className="tool-guide-heading">Key Features</span>
              <ul className="tool-guide-list">
                {tool.keyFeatures.map((feat) => (
                  <li key={feat}>{feat}</li>
                ))}
              </ul>
            </div>

            <div className="workbench-head-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm ui-pulse-confirm"
                aria-label="Close guide and continue"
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
