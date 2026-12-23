import { describe, expect, it } from 'vitest';
import { ALL_THEMES, TOOL_CATALOG, TOOL_CATEGORIES, getToolById } from '../catalog';

describe('FOSSEverything Astryx UI catalog and theme invariants', () => {
  it('registers all 24 unique studios across 7 categories', () => {
    expect(TOOL_CATALOG).toHaveLength(24);
    expect(TOOL_CATEGORIES).toHaveLength(7);
    const ids = new Set(TOOL_CATALOG.map((t) => t.id));
    expect(ids.size).toBe(24);
    expect(getToolById('pdf').name).toBe('PDF Studio');
    expect(getToolById('data').category).toBe('Data & Text');
  });

  it('marks usesNetwork strictly on Playlist Converter and Sherlock', () => {
    const netIds = TOOL_CATALOG.filter((t) => t.usesNetwork).map((t) => t.id);
    expect(netIds.sort()).toEqual(['playlist', 'sherlock']);
  });

  it('provides all 7 color themes with dark and light schemes', () => {
    expect(ALL_THEMES).toHaveLength(7);
    expect(ALL_THEMES.some((t) => t.scheme === 'dark')).toBe(true);
    expect(ALL_THEMES.some((t) => t.scheme === 'light')).toBe(true);
  });
});
