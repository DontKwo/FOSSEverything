import React, { useMemo } from 'react';
import * as stylex from '@stylexjs/stylex';
import { TOOL_CATALOG, TOOL_CATEGORIES } from '../lib/catalog';
import { useObservable } from '../lib/observable';
import { favoritesList, homeCategory, openTool, searchQuery, toggleFavorite } from '../lib/stores';
import { fossStyles } from '../styles';

export function HomeView(): React.ReactElement {
  const query = useObservable(searchQuery);
  const category = useObservable(homeCategory);
  const favs = useObservable(favoritesList);

  const visibleTools = useMemo(() => {
    const searchText = query.trim().toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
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
  }, [query, category, favs]);

  return (
    <section {...stylex.props(fossStyles.sectionStack)} aria-label="All Studios Home Hub" data-testid="home.view">
      <div {...stylex.props(fossStyles.rowBetween)}>
        <div>
          <h1 {...stylex.props(fossStyles.titleHero)}>FOSSEverything</h1>
          <p {...stylex.props(fossStyles.muted)} data-testid="home-hero-sub">
            {TOOL_CATALOG.length} tools for PDFs, images, media, 3D models, archives, and structured data. Files stay on this device.
          </p>
        </div>
      </div>

      <input
        type="text"
        value={query}
        placeholder="Search tools, keywords, or file extensions..."
        {...stylex.props(fossStyles.input, fossStyles.inputFull)}
        data-testid="home.search_input"
        aria-label="Search tools"
        onChange={(ev) => searchQuery.set(ev.target.value)}
      />

      <div {...stylex.props(fossStyles.rowWrap)} role="tablist" aria-label="Tool categories">
        {['All', 'Favorites', ...TOOL_CATEGORIES].map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              className="ui-pulse-confirm"
              aria-label={`Filter by ${cat}`}
              {...stylex.props(fossStyles.btn, active && fossStyles.btnActive)}
              data-testid={`home.cat.${cat.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`}
              onClick={() => homeCategory.set(cat)}
            >
              {cat}
            </button>
          );
        })}
      </div>

      <div {...stylex.props(fossStyles.tileGrid)} data-testid="home.grid">
        {visibleTools.map((tool) => {
          const starred = favs.includes(tool.id);
          return (
            <div key={tool.id} {...stylex.props(fossStyles.surfaceCard)} data-testid={`home.tile.${tool.id}`}>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <button
                  type="button"
                  className="ui-pulse-confirm"
                  aria-label={`Open ${tool.name}`}
                  {...stylex.props(fossStyles.navBtn, fossStyles.navBtnCompact)}
                  data-testid={`home.open.${tool.id}`}
                  onClick={() => openTool(tool.id)}
                >
                  {tool.name}
                </button>
                <button
                  type="button"
                  className="ui-pulse-confirm"
                  {...stylex.props(fossStyles.btn)}
                  aria-label={starred ? `Remove ${tool.name} from favorites` : `Star ${tool.name}`}
                  data-testid={`home.fav.${tool.id}`}
                  onClick={() => toggleFavorite(tool.id)}
                >
                  {starred ? 'Starred' : 'Pin'}
                </button>
              </div>
              <p {...stylex.props(fossStyles.muted, fossStyles.cardDesc)}>
                {tool.description}
              </p>
              <div {...stylex.props(fossStyles.rowBetween)}>
                <span {...stylex.props(fossStyles.badge)}>
                  {tool.runtime === 'wasm' ? 'Offline Core' : tool.runtime === 'hybrid' ? 'Core + Desktop' : 'Desktop Worker'}
                </span>
                {tool.usesNetwork ? (
                  <span {...stylex.props(fossStyles.badge, fossStyles.badgeWarn)} data-testid={`home-tile-net-${tool.id}`}>
                    Uses network
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {visibleTools.length === 0 ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="home.empty">
          <strong>No matching studios</strong>
          <span {...stylex.props(fossStyles.muted)}>Try clearing your search filter or switching back to All categories.</span>
        </div>
      ) : null}
    </section>
  );
}
