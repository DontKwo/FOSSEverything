export interface ThemeTokens {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  success: string;
  warning: string;
  danger: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  scheme: 'dark' | 'light';
  tokens: ThemeTokens;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Dark',
    scheme: 'dark',
    tokens: {
      bg: '#0b0f17',
      surface: '#131924',
      surface2: '#1c2536',
      border: '#2a364d',
      text: '#f1f5f9',
      muted: '#94a3b8',
      accent: '#2563eb',
      accentText: '#ffffff',
      success: '#22c55e',
      warning: '#f59e0b',
      danger: '#ef4444',
    },
  },
  {
    id: 'daylight',
    name: 'Swiss Daylight',
    scheme: 'light',
    tokens: {
      bg: '#f4f6f9',
      surface: '#ffffff',
      surface2: '#e9eef5',
      border: '#cbd5e1',
      text: '#0f172a',
      muted: '#475569',
      accent: '#1d4ed8',
      accentText: '#ffffff',
      success: '#15803d',
      warning: '#b45309',
      danger: '#b91c1c',
    },
  },
  {
    id: 'nord',
    name: 'Nord Slate',
    scheme: 'dark',
    tokens: {
      bg: '#1c212b',
      surface: '#242a37',
      surface2: '#2e3647',
      border: '#3b455b',
      text: '#eceff4',
      muted: '#a5b1c5',
      accent: '#88c0d0',
      accentText: '#0f172a',
      success: '#a3be8c',
      warning: '#ebcb8b',
      danger: '#bf616a',
    },
  },
  {
    id: 'high_contrast',
    name: 'High Contrast AAA',
    scheme: 'dark',
    tokens: {
      bg: '#000000',
      surface: '#0d0d0d',
      surface2: '#1a1a1a',
      border: '#ffffff',
      text: '#ffffff',
      muted: '#d4d4d8',
      accent: '#ffd60a',
      accentText: '#000000',
      success: '#00e676',
      warning: '#ffd60a',
      danger: '#ff5252',
    },
  },
  {
    id: 'solarized',
    name: 'Solarized Deep',
    scheme: 'dark',
    tokens: {
      bg: '#00212b',
      surface: '#073642',
      surface2: '#0d4654',
      border: '#2c5c69',
      text: '#eee8d5',
      muted: '#aec2c2',
      accent: '#2aa198',
      accentText: '#00212b',
      success: '#859900',
      warning: '#b58900',
      danger: '#dc322f',
    },
  },
  {
    id: 'sepia',
    name: 'Archival Sepia',
    scheme: 'light',
    tokens: {
      bg: '#f2e8d2',
      surface: '#fbf6ea',
      surface2: '#eadcc0',
      border: '#cbb68e',
      text: '#3b2b1a',
      muted: '#6e5a44',
      accent: '#9a581c',
      accentText: '#ffffff',
      success: '#3e6e2e',
      warning: '#9c6216',
      danger: '#9c2b22',
    },
  },
  {
    id: 'burnt_orange',
    name: 'Burnt Orange Light',
    scheme: 'light',
    tokens: {
      bg: '#f7f5f1',
      surface: '#ffffff',
      surface2: '#efece4',
      border: '#d6cfc2',
      text: '#2b353e',
      muted: '#5c6670',
      accent: '#bf5700',
      accentText: '#ffffff',
      success: '#3f6a20',
      warning: '#9a5600',
      danger: '#b3261e',
    },
  },
  {
    id: 'burnt_orange_dark',
    name: 'Burnt Orange Dark',
    scheme: 'dark',
    tokens: {
      bg: '#13171a',
      surface: '#1d2429',
      surface2: '#273138',
      border: '#3a4750',
      text: '#f5f3ee',
      muted: '#b2bcc2',
      accent: '#e06d10',
      accentText: '#0b0f17',
      success: '#4caf50',
      warning: '#f59e0b',
      danger: '#ef4444',
    },
  },
  {
    id: 'midnight_violet',
    name: 'Midnight Violet',
    scheme: 'dark',
    tokens: {
      bg: '#0e0b1a',
      surface: '#17122b',
      surface2: '#221b3d',
      border: '#382e63',
      text: '#f3f0ff',
      muted: '#b1a7d9',
      accent: '#6d28d9',
      accentText: '#ffffff',
      success: '#34d399',
      warning: '#fbbf24',
      danger: '#fb7185',
    },
  },
  {
    id: 'emerald_terminal',
    name: 'Emerald Studio',
    scheme: 'dark',
    tokens: {
      bg: '#071410',
      surface: '#0d201a',
      surface2: '#142f26',
      border: '#224c3e',
      text: '#ecfdf5',
      muted: '#86b5a5',
      accent: '#10b981',
      accentText: '#04120d',
      success: '#34d399',
      warning: '#f59e0b',
      danger: '#f87171',
    },
  },
  {
    id: 'rose_paper',
    name: 'Paper & Rose',
    scheme: 'light',
    tokens: {
      bg: '#fdf7f8',
      surface: '#ffffff',
      surface2: '#fceef1',
      border: '#e5cfd5',
      text: '#1f1216',
      muted: '#6b4f58',
      accent: '#be123c',
      accentText: '#ffffff',
      success: '#15803d',
      warning: '#b45309',
      danger: '#991b1b',
    },
  },
  {
    id: 'cobalt_studio',
    name: 'Cobalt Midnight',
    scheme: 'dark',
    tokens: {
      bg: '#070d1f',
      surface: '#0f1833',
      surface2: '#172347',
      border: '#293a6b',
      text: '#eef4ff',
      muted: '#93a7d1',
      accent: '#38bdf8',
      accentText: '#04131e',
      success: '#22c55e',
      warning: '#f59e0b',
      danger: '#fb7185',
    },
  },
];

export function isValidHex6(hex: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(hex.trim());
}

export function computeWcagContrast(hexA: string, hexB: string): number {
  const parse = (hex: string): [number, number, number] => {
    const clean = isValidHex6(hex) ? hex.trim().slice(1) : '000000';
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  };
  const lum = (rgb: [number, number, number]): number => {
    const channel = (rawVal: number): number => {
      const scaled = rawVal / 255;
      return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4);
    };
    const redLum = 0.2126 * channel(rgb[0]);
    const greenLum = 0.7152 * channel(rgb[1]);
    const blueLum = 0.0722 * channel(rgb[2]);
    return redLum + greenLum + blueLum;
  };
  const l1 = lum(parse(hexA));
  const l2 = lum(parse(hexB));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}
