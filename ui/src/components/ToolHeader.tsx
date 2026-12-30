import React from 'react';
import { findTool } from '../lib/catalog';
import { isTauriDesktop } from '../lib/bridge';

export function ToolHeader({
  toolId,
  isFavorite,
  onBack,
  onToggleFavorite,
  status,
  isError = false,
  actions,
}: {
  toolId: string;
  isFavorite: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
  status?: string;
  isError?: boolean;
  actions?: React.ReactNode;
}): React.ReactElement {
  const tool = findTool(toolId);
  const desktop = isTauriDesktop();

  return (
    <div className="foss-col-stack" style={{ marginBottom: 'var(--sp-4)' }}>
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
        <div className="foss-row-wrap">
          <button
            type="button"
            data-testid="tool.back"
            data-frequency="frequent"
            className="ui-pulse-confirm"
            onClick={onBack}
          >
            All Studios
          </button>
          <div>
            <h1 style={{ margin: 0, fontWeight: 700 }}>
              {tool?.name ?? toolId}
            </h1>
            <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
              {tool?.description}
            </p>
          </div>
        </div>
        <div className="foss-row-wrap">
          <span className="foss-badge">
            {desktop ? 'Native Desktop Core' : tool?.runtime === 'desktop' ? 'Desktop Required for OS Ops' : 'Rust WASM Core'}
          </span>
          {tool?.usesNetwork ? (
            <span data-testid={`tool.network_badge.${tool.id}`} className="foss-badge foss-badge-warn">
              Uses network on action
            </span>
          ) : null}
          <button
            type="button"
            data-testid={`tool.fav.${toolId}`}
            data-frequency="frequent"
            className={`ui-pulse-confirm ${isFavorite ? 'ui-btn-active' : ''}`}
            onClick={onToggleFavorite}
          >
            {isFavorite ? 'Pinned' : 'Pin'}
          </button>
          {actions}
        </div>
      </div>
      {status ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="tool.status"
          className={`ui-selectable-text foss-status-banner ${isError ? 'foss-status-error' : ''}`}
        >
          {status}
        </div>
      ) : null}
    </div>
  );
}
