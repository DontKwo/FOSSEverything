import React, { useEffect, useMemo, useState } from 'react';
import { MaskRevealDialog, RubberBandScroll } from '../astryx/MotionPrimitives';
import { TOOL_CATALOG } from '../lib/catalog';

export function CommandPalette({
  open,
  onSelectTool,
  onOpenCustomize,
  onClose,
}: {
  open: boolean;
  onSelectTool: (id: string) => void;
  onOpenCustomize: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const [query, setQuery] = useState<string>('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOL_CATALOG;
    return TOOL_CATALOG.filter((tool) => {
      const hay = `${tool.name} ${tool.category} ${tool.description} ${tool.keywords.join(' ')} ${tool.formats.join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((tok) => hay.includes(tok));
    });
  }, [query]);

  return (
    <MaskRevealDialog open={open} title="Quick Switcher" onClose={onClose} maxWidth="var(--max-dialog)">
      <div className="foss-col-stack">
        <input
          type="text"
          autoFocus
          data-testid="palette.input"
          aria-label="Search tools and commands"
          placeholder="Type a studio, format (.pdf, .stl, .json), or action..."
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
        <RubberBandScroll className="foss-palette-list">
          <button
            type="button"
            data-testid="palette.customize"
            style={{ justifyContent: 'space-between' }}
            onClick={() => {
              onClose();
              onOpenCustomize();
            }}
          >
            <span>Customize Theme, Colors & Layout</span>
            <span style={{ color: 'var(--ui-muted)' }}>Workspace</span>
          </button>
          {matches.map((tool) => (
            <button
              key={tool.id}
              type="button"
              data-testid={`palette.item.${tool.id}`}
              style={{ justifyContent: 'space-between', textAlign: 'left' }}
              onClick={() => {
                onSelectTool(tool.id);
                onClose();
              }}
            >
              <span>{tool.name}</span>
              <span style={{ color: 'var(--ui-muted)' }}>{tool.category}</span>
            </button>
          ))}
          {matches.length === 0 ? (
            <p className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
              No matching studios.
            </p>
          ) : null}
        </RubberBandScroll>
      </div>
    </MaskRevealDialog>
  );
}
