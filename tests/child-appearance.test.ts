import { describe, expect, it } from 'vitest';
import { childAccentTextColor } from '@/lib/application/child-appearance';
import { MANOR_THEMES } from '@/lib/themes';

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const encoded = ((value >> shift) & 0xff) / 255;
    return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

function contrastRatio(foreground: string, background: string): number {
  const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

describe('child theme contrast', () => {
  it.each(MANOR_THEMES.map((theme) => [theme.id, theme.ui] as const))(
    '%s keeps child body text and accent labels at WCAG AA',
    (_id, ui) => {
      expect(contrastRatio(ui.text, ui.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ui.textMuted, ui.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(childAccentTextColor(ui.accent), ui.accent)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
