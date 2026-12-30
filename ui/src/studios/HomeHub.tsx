import React, { useMemo, useState } from 'react';
import { ActionGlyph, categoryTintForTool, StudioIcon } from '../components/ToolIcons';
import { findTool, TOOL_CATALOG, TOOL_CATEGORIES, type ToolDef } from '../lib/catalog';
import type { WorkspacePreferences } from '../lib/store';

export function HomeHub({
  prefs,
  onOpenTool,
  onToggleFavorite,
}: {
  prefs: WorkspacePreferences;
  onOpenTool: (id: string) => void;
  onToggleFavorite: (id: string) => void;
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

  const quickTools = useMemo(() => {
    const combined = Array.from(new Set([...prefs.recentTools, ...prefs.favorites])).slice(0, 6);
    return combined.map((id) => findTool(id)).filter((t): t is ToolDef => Boolean(t));
  }, [prefs.recentTools, prefs.favorites]);

  const densityClass =
    prefs.density === 'compact' ? 'foss-card-compact' : prefs.density === 'spacious' ? 'foss-card-spacious' : '';

  const renderToolItem = (tool: ToolDef): React.ReactElement => {
    const pinned = prefs.favorites.includes(tool.id);
    const tint = categoryTintForTool(tool.id);
    if (prefs.homeLayout === 'list') {
      return (
        <div key={tool.id} data-testid={`home.tile.${tool.id}`} className="foss-cell foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <div className="foss-row-wrap foss-input-grow">
            <span className="foss-icon-badge" data-tint={tint}>
              <StudioIcon id={tool.id} />
            </span>
            <button
              type="button"
              data-testid={`home.open.${tool.id}`}
              className="ui-btn-ghost ui-pulse-confirm"
              style={{ fontWeight: 600 }}
              onClick={() => onOpenTool(tool.id)}
            >
              {tool.name}
            </button>
            <span className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
              {tool.description}
            </span>
          </div>
          <div className="foss-row-wrap">
            <span className="foss-badge">{tool.category}</span>
            <button
              type="button"
              data-testid={`home.fav.${tool.id}`}
              className={pinned ? 'ui-btn-active' : 'ui-btn-ghost'}
              onClick={() => onToggleFavorite(tool.id)}
            >
              <ActionGlyph name="pin" size={14} />
              <span>{pinned ? 'Pinned' : 'Pin'}</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div key={tool.id} data-testid={`home.tile.${tool.id}`} className={`foss-card foss-card-interactive ${densityClass}`}>
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'center' }}>
          <div className="foss-row-wrap" style={{ flexWrap: 'nowrap', minWidth: 0, flex: 1 }}>
            <span className="foss-icon-badge" data-tint={tint}>
              <StudioIcon id={tool.id} />
            </span>
            <button
              type="button"
              data-testid={`home.open.${tool.id}`}
              data-frequency="frequent"
              className="ui-btn-ghost ui-pulse-confirm foss-card-title-btn"
              onClick={() => onOpenTool(tool.id)}
            >
              {tool.name}
            </button>
          </div>
          <button
            type="button"
            data-testid={`home.fav.${tool.id}`}
            data-frequency="frequent"
            className="ui-btn-ghost ui-pulse-confirm"
            style={{ color: pinned ? 'var(--ui-accent)' : 'var(--ui-muted)' }}
            aria-label={pinned ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
            onClick={() => onToggleFavorite(tool.id)}
          >
            <ActionGlyph name="pin" size={14} />
          </button>
        </div>
        <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)', fontSize: '0.88rem' }}>
          {tool.description}
        </p>
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--ui-muted)', fontSize: '0.8rem' }}>{tool.category}</span>
          <div className="foss-row-wrap">
            <span className="foss-badge">
              {tool.runtime === 'wasm' ? 'Rust WASM' : tool.runtime === 'hybrid' ? 'Rust + Desktop' : 'Desktop Native'}
            </span>
            {tool.usesNetwork ? <span className="foss-badge foss-badge-warn">Network</span> : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section data-testid="home.view" className="foss-col-stack">
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div>
          <h1 style={{ margin: 0, fontWeight: 700, fontSize: '1.6rem' }}>Studio Hub</h1>
          <p className="ui-selectable-text" style={{ margin: 0, color: 'var(--ui-muted)' }}>
            {visibleTools.length} of {TOOL_CATALOG.length} local-first studios ready on device.
          </p>
        </div>
      </div>

      {quickTools.length > 0 && !query.trim() && category === 'All' ? (
        <div className="foss-cat-pills foss-hide-mobile" aria-label="Recent and pinned quick launch">
          <span style={{ color: 'var(--ui-muted)', fontSize: '0.82rem', fontWeight: 600, flexShrink: 0 }}>Quick launch:</span>
          {quickTools.map((tool) => (
            <button
              key={`quick-${tool.id}`}
              type="button"
              data-testid={`home.quick.${tool.id}`}
              className="foss-cat-pill ui-pulse-confirm"
              onClick={() => onOpenTool(tool.id)}
            >
              <StudioIcon id={tool.id} size={14} />
              <span>{tool.navName}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="foss-row-wrap" style={{ flexWrap: 'nowrap' }}>
        <input
          type="text"
          data-testid="home.search_input"
          aria-label="Search tools"
          placeholder="Search studios, tools, or extensions (.pdf, .stl, .csv, aes)..."
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          className="foss-input-grow"
        />
        {query ? (
          <button type="button" data-testid="home.search_clear" className="ui-btn-ghost" aria-label="Reset search filter" onClick={() => setQuery('')}> {/* noqa: 67 */}
            <ActionGlyph name="x" />
          </button>
        ) : null}
      </div>

      <div className="foss-cat-pills" role="tablist" aria-label="Studio categories">
        {['All', 'Pinned', ...visibleCategories].map((cat) => (
          <button
            key={cat}
            type="button"
            data-testid={`home.cat.${cat.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`}
            data-frequency="frequent"
            className={`foss-cat-pill ${category === cat ? 'ui-btn-primary' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat === 'All' ? `All (${TOOL_CATALOG.length})` : cat === 'Pinned' ? `Pinned (${prefs.favorites.length})` : cat}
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
                <h2 style={{ margin: 0, fontWeight: 600, fontSize: '1.08rem' }}>{cat}</h2>
                <div className="foss-grid-layout">{group.map(renderToolItem)}</div>
              </div>
            );
          })}
        </div>
      ) : visibleTools.length > 0 ? (
        <div className={prefs.homeLayout === 'list' ? 'foss-col-stack' : 'foss-grid-layout'}>
          {visibleTools.map(renderToolItem)}
        </div>
      ) : (
        <div data-testid="home.empty" className="foss-preview-surface">
          No studios matched your filter. Clear search or check hidden categories in Customize.
        </div>
      )}
    </section>
  );
}
