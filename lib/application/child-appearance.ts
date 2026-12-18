const DARK_FOREGROUND = '#191611';
const LIGHT_FOREGROUND = '#ffffff';

function channel(hex: string, start: number): number {
  const encoded = parseInt(hex.slice(start, start + 2), 16) / 255;
  return encoded <= 0.04045
    ? encoded / 12.92
    : ((encoded + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

function contrastRatio(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

/** Choose the stronger black/white label color for a themed child action. */
export function childAccentTextColor(accent: string): string {
  if (!/^#[\da-f]{6}$/i.test(accent)) return LIGHT_FOREGROUND;
  return contrastRatio(DARK_FOREGROUND, accent) >= contrastRatio(LIGHT_FOREGROUND, accent)
    ? DARK_FOREGROUND
    : LIGHT_FOREGROUND;
}
