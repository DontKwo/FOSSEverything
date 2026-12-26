import React, { useMemo, useState } from 'react';
import { FossIcon } from './FossIcon';
import { TOOL_CATALOG } from '../lib/catalog';
import { useObservable } from '../lib/observable';
import { openTool, paletteOpen } from '../lib/stores';

/** Command palette matching pywebview's clean top-centered search & suggested tools list. */
export function CommandPaletteModal(): React.ReactElement | null {
  const isOpen = useObservable(paletteOpen);
  const [query, setQuery] = useState<string>('');

  const matches = useMemo(() => {
    const searchText = query.trim().toLowerCase();
    if (!searchText) {
      return TOOL_CATALOG.slice(0, 12);
    }
    return TOOL_CATALOG.filter((tool) => {
      const hay = `${tool.name} ${tool.category} ${tool.description} ${tool.keywords.join(' ')}`.toLowerCase();
      return searchText.split(/\s+/).every((tok) => hay.includes(tok));
    }).slice(0, 12);
  }, [query]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-backdrop palette-align" role="presentation">
      <div className="ui-focus-scrim" />
      <div
        className="palette-modal ui-mask-reveal ui-rubber-scroll"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        data-testid="palette.modal"
      >
        <div className="topbar-left" style={{ width: '100%' }}>
          <input
            type="search"
            autoFocus
            value={query}
            placeholder="Search tools, categories, actions... (Esc to close)"
            className="input"
            style={{ flex: 1 }}
            data-testid="palette.search_input"
            aria-label="Filter tools in command palette"
            onChange={(ev) => setQuery(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === 'Escape') {
                paletteOpen.set(false);
              } else if (ev.key === 'Enter' && matches.length > 0) {
                openTool(matches[0].id);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm ui-pulse-confirm"
            aria-label="Close command palette"
            data-testid="palette.close"
            onClick={() => paletteOpen.set(false)}
          >
            Esc
          </button>
        </div>

        <div className="palette-category-label">
          {query.trim() ? 'Matching Tools' : 'Suggested Tools'}
        </div>

        <div className="palette-results">
          {matches.map((tool, idx) => (
            <button
              key={tool.id}
              type="button"
              className={`palette-item ui-pulse-confirm${idx === 0 ? ' first' : ''}`}
              aria-label={`Jump to ${tool.name}`}
              data-testid={`palette.item.${tool.id}`}
              onClick={() => openTool(tool.id)}
            >
              <div className="palette-item-left">
                <FossIcon name={tool.icon} size={18} />
                <div style={{ minWidth: 0 }}>
                  <span className="palette-item-title">{tool.name}</span>
                  <span className="palette-item-desc">{tool.description}</span>
                </div>
              </div>
              <span className="badge">{tool.category}</span>
            </button>
          ))}
          {matches.length === 0 ? (
            <span className="tile-desc" data-testid="palette.empty">
              No matching studios found.
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
