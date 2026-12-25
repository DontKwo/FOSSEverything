import { createObservable } from './observable';
import { ALL_THEMES, TOOL_CATALOG, type ThemeId, type ThemeMeta } from './catalog';

export const activeView = createObservable<string>('home');
export const activeSubTab = createObservable<string>('default');
export const activeTheme = createObservable<ThemeId>('dark');
export const uiZoom = createObservable<number>(1.0);
export const sidebarOpen = createObservable<boolean>(true);
export const paletteOpen = createObservable<boolean>(false);
export const helpToolId = createObservable<string | null>(null);
export const searchQuery = createObservable<string>('');
export const homeCategory = createObservable<string>('All');
export const favoritesList = createObservable<string[]>(['pdf', 'data', 'unit_converter', 'archive']);
export const hiddenTools = createObservable<string[]>([]);
export const collapsedCategories = createObservable<string[]>([]);
export const homeDensity = createObservable<'compact' | 'comfortable'>('comfortable');
export const toolDefaultsMap = createObservable<Record<string, Record<string, unknown>>>({});
export const keybindingsMap = createObservable<Record<string, string>>({
  command_palette: 'Ctrl+K',
  home: 'Alt+H',
  settings: 'Ctrl+,',
  toggle_sidebar: 'Ctrl+B',
});
export const toastMessage = createObservable<string>('');
export const launchFilesQueue = createObservable<string[]>([]);

const THEME_STORAGE_KEY = 'foss_theme';
const ZOOM_STORAGE_KEY = 'foss_ui_scale';
const FAV_STORAGE_KEY = 'foss_favorites';
const HIDDEN_STORAGE_KEY = 'foss_hidden_tools';
const DENSITY_STORAGE_KEY = 'foss_home_density';
const DEFAULTS_STORAGE_KEY = 'foss_tool_defaults';
const KEYS_STORAGE_KEY = 'foss_keybindings';

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export function applyThemeToDom(themeId: ThemeId): void {
  activeTheme.set(themeId);
  if (typeof document !== 'undefined') {
    const meta = ALL_THEMES.find((themeEntry: ThemeMeta): boolean => themeEntry.id === themeId);
    const scheme = meta?.scheme ?? 'dark';
    document.documentElement.setAttribute('data-foss-theme', themeId);
    document.documentElement.setAttribute('data-theme', scheme);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // Ignore storage quota restrictions
    }
  }
}

export function applyZoomToDom(scale: number): void {
  const clamped = Math.max(0.5, Math.min(2.5, Math.round(scale * 20) / 20));
  uiZoom.set(clamped);
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--ui-zoom', String(clamped));
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  }
}

export function toggleFavorite(toolId: string): void {
  favoritesList.update((prev: string[]): string[] => {
    const next = prev.includes(toolId) ? prev.filter((id: string): boolean => id !== toolId) : [...prev, toolId];
    writeJsonStorage(FAV_STORAGE_KEY, next);
    return next;
  });
}

export function toggleHiddenTool(toolId: string): void {
  hiddenTools.update((prev: string[]): string[] => {
    const next = prev.includes(toolId) ? prev.filter((id: string): boolean => id !== toolId) : [...prev, toolId];
    writeJsonStorage(HIDDEN_STORAGE_KEY, next);
    return next;
  });
}

export function setToolDefault(toolId: string, key: string, value: unknown): void {
  toolDefaultsMap.update((prev) => {
    const next = {
      ...prev,
      [toolId]: { ...(prev[toolId] || {}), [key]: value },
    };
    writeJsonStorage(DEFAULTS_STORAGE_KEY, next);
    return next;
  });
}

export function getToolDefault<T>(toolId: string, key: string, fallback: T): T {
  const toolCfg = toolDefaultsMap.get()[toolId];
  if (toolCfg && toolCfg[key] !== undefined) {
    return toolCfg[key] as T;
  }
  return fallback;
}

export function setKeybinding(action: string, shortcut: string): void {
  keybindingsMap.update((prev) => {
    const next = { ...prev, [action]: shortcut };
    writeJsonStorage(KEYS_STORAGE_KEY, next);
    return next;
  });
}

export function setHomeDensity(density: 'compact' | 'comfortable'): void {
  homeDensity.set(density);
  writeJsonStorage(DENSITY_STORAGE_KEY, density);
}

export function showToast(msg: string): void {
  toastMessage.set(msg);
  if (typeof setTimeout !== 'undefined') {
    setTimeout((): void => {
      if (toastMessage.get() === msg) {
        toastMessage.set('');
      }
    }, 4500);
  }
}

export function openTool(toolId: string, subTab: string = 'default'): void {
  activeView.set(toolId);
  activeSubTab.set(subTab);
  paletteOpen.set(false);
}

export function resetAllPreferences(): void {
  applyThemeToDom('dark');
  applyZoomToDom(1.0);
  favoritesList.set(['pdf', 'data', 'unit_converter', 'archive']);
  hiddenTools.set([]);
  toolDefaultsMap.set({});
  homeDensity.set('comfortable');
  writeJsonStorage(FAV_STORAGE_KEY, ['pdf', 'data', 'unit_converter', 'archive']);
  writeJsonStorage(HIDDEN_STORAGE_KEY, []);
  writeJsonStorage(DEFAULTS_STORAGE_KEY, {});
  writeJsonStorage(DENSITY_STORAGE_KEY, 'comfortable');
}

export function hydratePreferences(): void {
  if (typeof localStorage === 'undefined') {
    applyThemeToDom('dark');
    return;
  }
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    if (savedTheme && ALL_THEMES.some((themeMeta: ThemeMeta): boolean => themeMeta.id === savedTheme)) {
      applyThemeToDom(savedTheme);
    } else {
      applyThemeToDom('dark');
    }
    const savedZoom = Number(localStorage.getItem(ZOOM_STORAGE_KEY) || '1');
    if (Number.isFinite(savedZoom) && savedZoom >= 0.5 && savedZoom <= 2.5) {
      applyZoomToDom(savedZoom);
    }
    const savedFavs = readJsonStorage<string[]>(FAV_STORAGE_KEY, []);
    if (Array.isArray(savedFavs) && savedFavs.length > 0) {
      const valid = new Set(TOOL_CATALOG.map((t) => t.id));
      favoritesList.set(savedFavs.filter((id) => valid.has(id)));
    }
    hiddenTools.set(readJsonStorage<string[]>(HIDDEN_STORAGE_KEY, []));
    homeDensity.set(readJsonStorage<'compact' | 'comfortable'>(DENSITY_STORAGE_KEY, 'comfortable'));
    toolDefaultsMap.set(readJsonStorage<Record<string, Record<string, unknown>>>(DEFAULTS_STORAGE_KEY, {}));
    keybindingsMap.update((def) => ({ ...def, ...readJsonStorage<Record<string, string>>(KEYS_STORAGE_KEY, {}) }));
  } catch (prefErr) {
    void prefErr;
    applyThemeToDom('dark');
  }
}
