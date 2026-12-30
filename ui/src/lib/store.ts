import { THEME_PRESETS, type ThemeTokens } from './themes';

export type NavLayout = 'left-rail' | 'compact-rail' | 'top-bar' | 'minimal';
export type HomeLayout = 'grid' | 'list' | 'shelves';
export type DensityMode = 'compact' | 'comfortable' | 'spacious';
export type FontPairing = 'system' | 'geometric' | 'editorial' | 'monospace';
export type MotionMode = 'full' | 'crisp' | 'reduced';

export interface WorkspacePreferences {
  themeId: string;
  customTokens: Partial<ThemeTokens>;
  navLayout: NavLayout;
  homeLayout: HomeLayout;
  density: DensityMode;
  fontPairing: FontPairing;
  radiusPx: number;
  borderPx: number;
  scale: number;
  motion: MotionMode;
  favorites: string[];
  hiddenCategories: string[];
  recentTools: string[];
}

const STORAGE_KEY = 'fosseverything.v2.preferences';

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  themeId: 'obsidian',
  customTokens: {},
  navLayout: 'left-rail',
  homeLayout: 'grid',
  density: 'comfortable',
  fontPairing: 'system',
  radiusPx: 8,
  borderPx: 1,
  scale: 1,
  motion: 'full',
  favorites: ['pdf', 'images', 'model3d', 'data', 'converter'],
  hiddenCategories: [],
  recentTools: [],
};

export function loadPreferences(): WorkspacePreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    const radiusPx = typeof parsed.radiusPx === 'number' ? Math.max(0, Math.min(16, parsed.radiusPx)) : DEFAULT_PREFERENCES.radiusPx;
    const borderPx = typeof parsed.borderPx === 'number' ? Math.max(0, Math.min(2, parsed.borderPx)) : DEFAULT_PREFERENCES.borderPx;
    const scale = typeof parsed.scale === 'number' ? Math.max(0.5, Math.min(2.5, parsed.scale)) : DEFAULT_PREFERENCES.scale;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      radiusPx,
      borderPx,
      scale,
      customTokens: { ...DEFAULT_PREFERENCES.customTokens, ...(parsed.customTokens || {}) },
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: WorkspacePreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in restricted embeds.
  }
}

const FONT_STACKS: Record<FontPairing, string> = {
  system: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
  geometric: '"Plus Jakarta Sans", "Avenir Next", "Segoe UI", system-ui, sans-serif',
  editorial: '"Georgia", "Charter", "Times New Roman", serif',
  monospace: '"JetBrains Mono", "Cascadia Code", ui-monospace, monospace',
};

export function applyPreferencesToDom(prefs: WorkspacePreferences): void {
  const root = document.documentElement;
  const preset = THEME_PRESETS.find((p) => p.id === prefs.themeId) || THEME_PRESETS[0];
  const merged: ThemeTokens = { ...preset.tokens, ...prefs.customTokens };

  const hex = merged.bg.trim();
  let effectiveScheme = preset.scheme;
  if (/^#[0-9a-f]{6}$/i.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    effectiveScheme = luma >= 0.5 ? 'light' : 'dark';
  }

  root.setAttribute('data-theme', preset.id);
  root.setAttribute('data-color-scheme', effectiveScheme);
  root.setAttribute('data-density', prefs.density);
  root.setAttribute('data-motion', prefs.motion);

  root.style.setProperty('--ui-bg', merged.bg);
  root.style.setProperty('--ui-surface', merged.surface);
  root.style.setProperty('--ui-surface-2', merged.surface2);
  root.style.setProperty('--ui-border', merged.border);
  root.style.setProperty('--ui-text', merged.text);
  root.style.setProperty('--ui-muted', merged.muted);
  root.style.setProperty('--ui-accent', merged.accent);
  root.style.setProperty('--ui-accent-text', merged.accentText);
  root.style.setProperty('--ui-success', merged.success);
  root.style.setProperty('--ui-warning', merged.warning);
  root.style.setProperty('--ui-danger', merged.danger);
  root.style.setProperty('--ui-radius', `${prefs.radiusPx}px`);
  root.style.setProperty('--ui-radius-lg', `${Math.min(20, prefs.radiusPx + 4)}px`);
  root.style.setProperty('--ui-border-w', `${prefs.borderPx}px`);
  root.style.setProperty('--ui-scale', String(prefs.scale));
  root.style.setProperty('--ui-font', FONT_STACKS[prefs.fontPairing]);

  const [freq, std, rare] =
    prefs.motion === 'reduced'
      ? ['1ms', '1ms', '1ms']
      : prefs.motion === 'crisp'
        ? ['55ms', '110ms', '160ms']
        : ['85ms', '180ms', '260ms'];
  root.style.setProperty('--motion-frequent', freq);
  root.style.setProperty('--motion-standard', std);
  root.style.setProperty('--motion-rare', rare);
}
