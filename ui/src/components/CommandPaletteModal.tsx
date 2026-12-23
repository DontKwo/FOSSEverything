import React, { useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { TOOL_CATALOG } from '../lib/catalog';
import { useObservable } from '../lib/observable';
import { openTool, paletteOpen } from '../lib/stores';
import { fossStyles, withClass } from '../styles';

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
    <div {...withClass('ui-focus-scrim', stylex.props(fossStyles.modalScrim))} role="presentation">
      <div {...withClass('ui-focus-panel ui-mask-reveal ui-rubber-scroll', stylex.props(fossStyles.modalPanel))} role="dialog" aria-modal="true" aria-label="Command Palette" data-testid="palette.modal">
        <div {...stylex.props(fossStyles.rowBetween)}>
          <strong>Jump to Tool (Ctrl+K)</strong>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Close command palette"
            {...stylex.props(fossStyles.btn)}
            data-testid="palette.close"
            onClick={() => paletteOpen.set(false)}
          >
            Close
          </button>
        </div>

        <input
          type="text"
          autoFocus
          value={query}
          placeholder="Search PDF, image, STL, YAML, QR, units..."
          {...stylex.props(fossStyles.input)}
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

        <div {...stylex.props(fossStyles.sectionStack)}>
          {matches.map((tool, idx) => (
            <button
              key={tool.id}
              type="button"
              className="ui-pulse-confirm"
              aria-label={`Jump to ${tool.name}`}
              {...stylex.props(fossStyles.navBtn, idx === 0 && fossStyles.surfaceCard)}
              data-testid={`palette.item.${tool.id}`}
              onClick={() => openTool(tool.id)}
            >
              <span>
                <strong>{tool.name}</strong>{' '}
                <span {...stylex.props(fossStyles.muted)}>({tool.category})</span>
              </span>
              <span {...stylex.props(fossStyles.badge)}>Open</span>
            </button>
          ))}
          {matches.length === 0 ? (
            <span {...stylex.props(fossStyles.muted)} data-testid="palette.empty">No matching studios found.</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
