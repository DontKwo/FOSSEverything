import { createObservable } from './observable';
import { ALL_THEMES, type ThemeId, type ThemeMeta } from './catalog';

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
export const toastMessage = createObservable<string>('');

const THEME_STORAGE_KEY = 'foss_theme';
const ZOOM_STORAGE_KEY = 'foss_ui_scale';
const FAV_STORAGE_KEY = 'foss_favorites';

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
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    }
    return next;
  });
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
    const savedFavs = localStorage.getItem(FAV_STORAGE_KEY);
    if (savedFavs) {
      const parsed = JSON.parse(savedFavs);
      if (Array.isArray(parsed)) {
        favoritesList.set(parsed.filter((favItem: unknown): favItem is string => typeof favItem === 'string'));
      }
    }
  } catch (prefErr) {
    void prefErr;
    applyThemeToDom('dark');
  }
}
