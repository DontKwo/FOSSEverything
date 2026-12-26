import React, { useMemo } from 'react';
import { FossIcon } from '../components/FossIcon';
import { TOOL_CATALOG, TOOL_CATEGORIES } from '../lib/catalog';
import { useObservable } from '../lib/observable';
import {
  favoritesList,
  hiddenTools,
  homeCategory,
  homeDensity,
  openTool,
  searchQuery,
  toggleFavorite,
} from '../lib/stores';

/** Exact pywebview-parity Home Hub with pill filters, clean icon tiles, and minimal badges. */
export function HomeView(): React.ReactElement {
  const query = useObservable(searchQuery);
  const category = useObservable(homeCategory);
  const favs = useObservable(favoritesList);
  const hidden = useObservable(hiddenTools);
  const density = useObservable(homeDensity);

  const visibleTools = useMemo(() => {
    const searchText = query.trim().toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
      if (hidden.includes(tool.id) && !searchText) {
        return false;
      }
      if (category === 'Favorites' && !favs.includes(tool.id)) {
        return false;
      }
      if (category !== 'All' && category !== 'Favorites' && tool.category !== category) {
        return false;
      }
      if (!searchText) {
        return true;
      }
      const hay = `${tool.name} ${tool.category} ${tool.description} ${tool.keywords.join(' ')}`.toLowerCase();
      return searchText.split(/\s+/).every((tok) => hay.includes(tok));
    });
  }, [query, category, favs, hidden]);

  return (
    <section className="foss-page" aria-label="All Studios Home Hub" data-testid="home.view">
      <div className="home-hero">
        <h1 className="home-hero-title">FOSSEverything</h1>
        <p className="home-hero-sub" data-testid="home-hero-sub">
          {TOOL_CATALOG.length} tools for PDFs, images, media, 3D models and data. Files stay on this computer.
        </p>
      </div>

      <input
        type="search"
        value={query}
        placeholder="Search tools, keywords, or format extensions..."
        className="home-search-input"
        data-testid="home.search_input"
        aria-label="Search tools"
        onChange={(ev) => searchQuery.set(ev.target.value)}
      />

      <div className="home-filters-row" role="tablist" aria-label="Tool categories">
        {['All', 'Favorites', ...TOOL_CATEGORIES].map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              className={`chip ui-pulse-confirm${active ? ' active' : ''}`}
              aria-label={`Filter by ${cat}`}
              data-testid={`home.cat.${cat.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`}
              onClick={() => homeCategory.set(cat)}
            >
              {cat}
            </button>
          );
        })}
      </div>

      <div className="home-grid" data-testid="home.grid">
        {visibleTools.map((tool) => {
          const starred = favs.includes(tool.id);
          return (
            <article
              key={tool.id}
              className={`app-tile${density === 'compact' ? ' compact' : ''}`}
              data-testid={`home.tile.${tool.id}`}
              onClick={() => openTool(tool.id)}
            >
              <div className="tile-icon">
                <FossIcon name={tool.icon} size={22} />
              </div>

              <div className="tile-body">
                <div className="tile-head">
                  <button
                    type="button"
                    className="tile-open-btn"
                    aria-label={`Open ${tool.name}`}
                    data-testid={`home.open.${tool.id}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      openTool(tool.id);
                    }}
                  >
                    {tool.name}
                  </button>

                  <button
                    type="button"
                    className={`tile-fav-btn ui-pulse-confirm${starred ? ' starred' : ''}`}
                    aria-label={starred ? `Remove ${tool.name} from favorites` : `Star ${tool.name}`}
                    data-testid={`home.fav.${tool.id}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      toggleFavorite(tool.id);
                    }}
                  >
                    <FossIcon name={starred ? 'star_filled' : 'star'} size={14} />
                  </button>
                </div>

                {density === 'comfortable' ? (
                  <p className="tile-desc">{tool.description}</p>
                ) : null}

                {tool.usesNetwork ? (
                  <span className="tile-net-badge" data-testid={`home-tile-net-${tool.id}`}>
                    Uses network
                  </span>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {visibleTools.length === 0 ? (
        <div className="card" data-testid="home.empty">
          <strong>No matching studios</strong>
          <span className="tile-desc">Try clearing your search filter or switching back to All categories.</span>
        </div>
      ) : null}
    </section>
  );
}
