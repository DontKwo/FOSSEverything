import React, { useMemo, useState } from 'react';
import { TOOL_CATALOG, TOOL_CATEGORIES, type ToolDef } from '../lib/catalog';
import type { WorkspacePreferences } from '../lib/store';

export function HomeHub({
  prefs,
  onOpenTool,
  onToggleFavorite,
  onOpenCustomize,
}: {
  prefs: WorkspacePreferences;
  onOpenTool: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onOpenCustomize: () => void;
}): React.ReactElement {
  const [query, setQuery] = useState<string>('');
  const [category, setCategory] = useState<string>('All');

  const visibleCategories = useMemo(
    () => TOOL_CATEGORIES.filter((cat) => !prefs.hiddenCategories.includes(cat)),
    [prefs.hiddenCategories],
  );

  const visibleTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
      if (prefs.hiddenCategories.includes(tool.category)) return false;
      if (category === 'Pinned' && !prefs.favorites.includes(tool.id)) return false;
      if (category !== 'All' && category !== 'Pinned' && tool.category !== category) return false;
      if (!q) return true;
      const hay = `${tool.name} ${tool.category} ${tool.description} ${tool.keywords.join(' ')} ${tool.formats.join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((tok) => hay.includes(tok));
    });
  }, [query, category, prefs.favorites, prefs.hiddenCategories]);

  const densityClass =
    prefs.density === 'compact' ? 'foss-card-compact' : prefs.density === 'spacious' ? 'foss-card-spacious' : '';

  const renderToolItem = (tool: ToolDef): React.ReactElement => {
    const pinned = prefs.favorites.includes(tool.id);
    if (prefs.homeLayout === 'list') {
      return (
        <div key={tool.id} data-testid={`home.tile.${tool.id}`} className="foss-cell foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <div className="foss-row-wrap foss-input-grow">
            <button
              type="button"
              data-testid={`home.open.${tool.id}`}
              className="ui-btn-primary ui-pulse-confirm"
              onClick={() => onOpenTool(tool.id)}
            >
              {tool.name}
            </button>
            <span className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
              {tool.description}
            </span>
          </div>
          <div className="foss-row-wrap">
            <span style={{ color: 'var(--ui-muted)' }}>{tool.category}</span>
            <button
              type="button"
              data-testid={`home.fav.${tool.id}`}
              className={pinned ? 'ui-btn-active' : ''}
              onClick={() => onToggleFavorite(tool.id)}
            >
              {pinned ? 'Pinned' : 'Pin'}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div key={tool.id} data-testid={`home.tile.${tool.id}`} className={`foss-card ${densityClass}`}>
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            data-testid={`home.open.${tool.id}`}
            data-frequency="frequent"
            className="ui-pulse-confirm"
            style={{ flex: 1, justifyContent: 'flex-start', borderColor: 'transparent', fontWeight: 600 }}
            onClick={() => onOpenTool(tool.id)}
          >
            {tool.name}
          </button>
          <button
            type="button"
            data-testid={`home.fav.${tool.id}`}
            data-frequency="frequent"
            className={`ui-pulse-confirm ${pinned ? 'ui-btn-active' : ''}`}
            aria-label={pinned ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
            onClick={() => onToggleFavorite(tool.id)}
          >
            {pinned ? 'Pinned' : 'Pin'}
          </button>
        </div>
        <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
          {tool.description}
        </p>
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--ui-muted)' }}>{tool.category}</span>
          <div className="foss-row-wrap">
            <span className="foss-badge">
              {tool.runtime === 'wasm' ? 'Rust WASM' : tool.runtime === 'hybrid' ? 'Rust + Desktop' : 'Desktop Native'}
            </span>
            {tool.usesNetwork ? <span className="foss-badge foss-badge-warn">Uses network</span> : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section data-testid="home.view" className="foss-col-stack">
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ margin: 0, fontWeight: 700 }}>FOSSEverything</h1>
          <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
            {TOOL_CATALOG.length} local-first studios for PDFs, images, 3D geometry, media, archives, and structured data.
          </p>
        </div>
        <button type="button" data-testid="home.customize_btn" onClick={onOpenCustomize}>
          Customize Workspace
        </button>
      </div>

      <div className="foss-row-wrap">
        <input
          type="text"
          data-testid="home.search_input"
          aria-label="Search tools"
          placeholder="Search studios or extensions..."
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          className="foss-input-grow"
        />
      </div>

      <div className="foss-row-wrap" role="tablist" aria-label="Studio categories">
        {['All', 'Pinned', ...visibleCategories].map((cat) => (
          <button
            key={cat}
            type="button"
            data-testid={`home.cat.${cat.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`}
            data-frequency="frequent"
            className={category === cat ? 'ui-btn-primary' : ''}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {prefs.homeLayout === 'shelves' && category === 'All' && !query.trim() ? (
        <div className="foss-col-stack">
          {visibleCategories.map((cat) => {
            const group = visibleTools.filter((tool) => tool.category === cat);
            if (group.length === 0) return null;
            return (
              <div key={cat} className="foss-col-stack">
                <h2 style={{ margin: 0, fontWeight: 600 }}>{cat}</h2>
                <div className="foss-grid-layout">{group.map(renderToolItem)}</div>
              </div>
            );
          })}
        </div>
      ) : prefs.homeLayout === 'list' ? (
        <div className="foss-card" style={{ padding: 0, overflow: 'hidden' }}>
          {visibleTools.map(renderToolItem)}
        </div>
      ) : (
        <div className="foss-grid-layout" data-testid="home.grid">
          {visibleTools.map(renderToolItem)}
        </div>
      )}

      {visibleTools.length === 0 ? (
        <div data-testid="home.empty" className="foss-preview-surface">
          <strong>No matching studios</strong>
          <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
            Clear the search filter or switch to All categories.
          </p>
        </div>
      ) : null}
    </section>
  );
}
