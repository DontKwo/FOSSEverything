import { describe, expect, it } from 'vitest';
import { TOOL_CATALOG, findTool } from '../catalog';
import { computeWcagContrast, THEME_PRESETS } from '../themes';
import { deriveOutputName } from '../bridge';

describe('FOSSEverything v2 catalog and theme invariants', () => {
  it('registers all 23 studio workspaces with unique IDs', () => {
    expect(TOOL_CATALOG.length).toBe(23);
    const ids = new Set(TOOL_CATALOG.map((t) => t.id));
    expect(ids.size).toBe(TOOL_CATALOG.length);
    expect(findTool('pdf')?.name).toBe('PDF Studio');
    expect(findTool('data_brokers')?.usesNetwork).toBe(true);
  });

  it('meets WCAG AA 4.5:1 contrast across all 12 theme presets', () => {
    for (const preset of THEME_PRESETS) {
      const ratio = computeWcagContrast(preset.tokens.text, preset.tokens.surface);
      expect(ratio, `Preset ${preset.id} text contrast`).toBeGreaterThanOrEqual(4.5);
      const mutedRatio = computeWcagContrast(preset.tokens.muted, preset.tokens.surface);
      expect(mutedRatio, `Preset ${preset.id} muted contrast`).toBeGreaterThanOrEqual(4.5);
      const accentRatio = computeWcagContrast(preset.tokens.accentText, preset.tokens.accent);
      expect(accentRatio, `Preset ${preset.id} accent contrast`).toBeGreaterThanOrEqual(4.5);
      const dangerRatio = computeWcagContrast(preset.tokens.danger, preset.tokens.surface2);
      expect(dangerRatio, `Preset ${preset.id} danger contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('preserves input basename when deriving output names', () => {
    expect(deriveOutputName('quarterly_report.pdf', 'compressed', 'pdf')).toBe('quarterly_report_compressed.pdf');
    expect(deriveOutputName('photo.png', 'vector', 'svg')).toBe('photo_vector.svg');
  });
});
