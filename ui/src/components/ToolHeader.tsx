import React from 'react';
import { ActionGlyph, categoryTintForTool, StudioIcon } from './ToolIcons';
import { isTauriDesktop } from '../lib/bridge';
import { findTool } from '../lib/catalog';

export function ToolHeader({
  toolId,
  isFavorite,
  onBack,
  onToggleFavorite,
  status,
  isError = false,
  onClearStatus,
  actions,
}: {
  toolId: string;
  isFavorite: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
  status?: string;
  isError?: boolean;
  onClearStatus?: () => void;
  actions?: React.ReactNode;
}): React.ReactElement {
  const tool = findTool(toolId);
  const desktop = isTauriDesktop();
  const runtimeLabel = desktop
    ? 'Native Desktop Core'
    : tool?.runtime === 'hybrid'
      ? 'Rust WASM + Desktop'
      : tool?.runtime === 'desktop'
        ? 'Desktop Required for OS Ops'
        : 'Rust WASM Core';

  return (
    <div className="foss-col-stack" style={{ marginBottom: 'var(--sp-4)' }}>
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="foss-row-wrap foss-header-lead" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
          <button
            type="button"
            data-testid="tool.back"
            data-frequency="frequent"
            className="ui-btn-ghost ui-pulse-confirm"
            onClick={onBack}
          >
            <ActionGlyph name="back" />
            <span>Studios</span>
          </button>
          <span className="foss-icon-badge" data-tint={categoryTintForTool(toolId)}>
            <StudioIcon id={toolId} size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h1 className="foss-tool-title">
              {tool?.name ?? toolId}
            </h1>
            <p className="ui-selectable-text foss-tool-desc">
              {tool?.description}
            </p>
          </div>
        </div>
        <div className="foss-row-wrap">
          <span className="foss-badge">{runtimeLabel}</span>
          {tool?.usesNetwork ? (
            <span data-testid={`tool.network_badge.${tool.id}`} className="foss-badge foss-badge-warn">
              Uses network on action
            </span>
          ) : null}
          <button
            type="button"
            data-testid={`tool.fav.${toolId}`}
            data-frequency="frequent"
            className={`ui-pulse-confirm ${isFavorite ? 'ui-btn-active' : 'ui-btn-ghost'}`}
            onClick={onToggleFavorite}
          >
            <ActionGlyph name="pin" size={14} />
            <span>{isFavorite ? 'Pinned' : 'Pin'}</span>
          </button>
          {actions}
        </div>
      </div>
      {status ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="tool.status"
          className={`ui-selectable-text foss-status-banner foss-row-wrap ${isError ? 'foss-status-error' : ''}`}
          style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}
        >
          <span className="foss-row-wrap" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
            <span className="foss-status-dot" aria-hidden="true" />
            <span>{status}</span>
          </span>
          {onClearStatus ? (
            <button type="button" data-testid="tool.status_dismiss" className="ui-btn-ghost foss-status-dismiss" aria-label="Dismiss status" onClick={onClearStatus}>
              <ActionGlyph name="x" size={14} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
