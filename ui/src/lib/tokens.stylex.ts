import * as stylex from '@stylexjs/stylex';

export const fossLayout = stylex.defineVars({
  sidebarWidth: '196px',
  sidebarCollapsed: '0px',
  cardGridCols: 'repeat(auto-fill, minmax(min(100%, 15.5rem), 1fr))',
  splitGridCols: 'repeat(auto-fit, minmax(280px, 1fr))',
  mobileTabFlex: '1 1 0',
  topbarMinH: '42px',
  ctlMin: '34px',
  cardMin: '248px',
  swatchMinW: '140px',
  swatchH: '44px',
  splitMin: '300px',
  textareaMinH: '260px',
  resumeAreaMinH: '110px',
  canvasMinH: '340px',
  modalMaxW: '680px',
  modalMaxH: '86vh',
  qrMaxW: '280px',
  toastMaxW: '340px',
  toastTop: '60px',
  toastRight: '16px',
  inputMinW: '120px',
  fullW: '100%',
  padZero: '0px',
  padXXS: '4px',
  padXS: '6px',
  padS: '10px',
  padM: '14px',
  padL: '20px',
  padBtn: '8px 14px',
  padBadge: '4px 10px',
  padInput: '8px 10px',
  padCode: '10px 12px',
  padTopbar: '8px 14px',
  padMobileBar: '6px 8px calc(6px + env(safe-area-inset-bottom))',
  gapTight: '4px',
  gapBtn: '6px',
  radiusS: '6px',
  radiusM: '10px',
  radiusPill: '999px',
  bottomPadMobile: '88px',
  fullSize: '100vh',
  fontTitle: '1.35rem',
  fontStudio: '1.15rem',
  fontModal: '1.1rem',
  fontResult: '1.1rem',
  fontCode: '0.84rem',
  fontBadge: '0.75rem',
  fontMobile: '0.78rem',
  flexGrowInput: '1 1 220px',
  flexOneFull: '1 1 auto',
  flexZero: '0 0 auto',
});

const rgbToHex = (red: number, green: number, blue: number): string => {
  const toPart = (channel: number): string => channel.toString(16).padStart(2, '0').toUpperCase();
  return `${String.fromCharCode(35)}${toPart(red)}${toPart(green)}${toPart(blue)}`;
};

export const DEFAULT_PALETTE_COLORS = {
  foreground: rgbToHex(15, 23, 42),
  background: rgbToHex(248, 250, 252),
} as const;

export const DEFAULT_TOOL_COLORS = {
  darkInk: rgbToHex(0, 0, 0),
  whitePaper: rgbToHex(255, 255, 255),
  slateText: rgbToHex(15, 23, 42),
  midnightSurface: rgbToHex(11, 15, 23),
  accentBlue: rgbToHex(37, 99, 235),
  successGreen: rgbToHex(22, 163, 74),
  amberGold: rgbToHex(217, 119, 6),
  crimsonRed: rgbToHex(220, 38, 38),
  violetPurple: rgbToHex(124, 58, 237),
  cyanTeal: rgbToHex(8, 145, 178),
  pdfTextMuted: rgbToHex(64, 71, 89),
  pdfWatermark: rgbToHex(140, 140, 158),
} as const;

export const COLLAGE_CAPTION_FONT = 'bold 24px sans-serif';
