import { LightingMood, ManorRoom, ManorState } from './types';

export type ManorThemeId =
  | 'rosewater'
  | 'matcha'
  | 'twilight'
  | 'autumn'
  | 'mistfjord';

export interface ManorThemePreset {
  id: ManorThemeId;
  name: string;
  subtitle: string;
  swatches: [string, string, string, string];
  lightingMood: LightingMood;
  scene: {
    bg: string;
    fogDensity: number;
    keyColor: string;
    keyIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    rimColor: string;
    rimIntensity: number;
    winEmissive: number;
    exposure: number;
    skirtColor: string;
    grassTint: string;
  };
  exterior: {
    roofColor: string;
    roofAccentColor: string;
    exteriorWallColor: string;
    shutterColor: string;
  };
  roomHarmony: Record<
    string,
    { wallColor: string; trimColor: string; rugColor: string }
  >;
  ui: {
    isDark: boolean;
    surface: string;
    surfaceMuted: string;
    border: string;
    text: string;
    textMuted: string;
    accent: string;
    accentText: string;
    chipBg: string;
    dockBg: string;
    hitlBg: string;
    hitlBorder: string;
    hitlAccent: string;
    /**
     * Text/icon color ON `hitlAccent` fills. WCAG AA (4.5:1) is per-pair:
     * light golds need near-black, mid golds keep white (F-13).
     */
    hitlAccentText: string;
  };
}

export const MANOR_THEMES: ManorThemePreset[] = [
  {
    id: 'rosewater',
    name: 'Rosewater Cottage',
    subtitle: 'Dusty rose shingles & sunlit sage garden',
    swatches: ['#cf939b', '#98ae8f', '#d9c5d1', '#f6efe4'],
    lightingMood: 'daylight',
    scene: {
      bg: '#f6efe4',
      fogDensity: 0.011,
      keyColor: '#fff2db',
      keyIntensity: 2.35,
      hemiSky: '#d9e6f0',
      hemiGround: '#8d7a64',
      hemiIntensity: 1.05,
      rimColor: '#e4ecf5',
      rimIntensity: 0.55,
      winEmissive: 0.9,
      exposure: 1.06,
      skirtColor: '#eee4d3',
      grassTint: '#8c9b5d',
    },
    exterior: {
      roofColor: '#cf939b',
      roofAccentColor: '#98ae8f',
      exteriorWallColor: '#d9c5d1',
      shutterColor: '#7f9875',
    },
    roomHarmony: {
      library: { wallColor: '#d9c4cf', trimColor: '#8d6445', rugColor: '#8f6c58' },
      parlor: { wallColor: '#e2d0c8', trimColor: '#8d6445', rugColor: '#9e8868' },
      turret: { wallColor: '#dce0d3', trimColor: '#7a8a6b', rugColor: '#7b8c6e' },
      atelier: { wallColor: '#dbc9d4', trimColor: '#8d6445', rugColor: '#b98d8f' },
      observatory: { wallColor: '#d4dce0', trimColor: '#7a5d47', rugColor: '#6f8596' },
    },
    ui: {
      isDark: false,
      surface: '#faf4ea',
      surfaceMuted: '#f2e8da',
      border: '#d8ccba',
      text: '#2b221b',
      textMuted: '#6f5e4f',
      accent: '#6e8a64',
      accentText: '#faf7f2',
      chipBg: '#eee4d5',
      dockBg: '#faf4ea',
      hitlBg: '#fbf3e0',
      hitlBorder: '#d8b468',
      hitlAccent: '#b07b28',
      hitlAccentText: '#1a140c',
    },
  },
  {
    id: 'matcha',
    name: 'Matcha Botanical',
    subtitle: 'Eucalyptus clay tiles & warm cedar beams',
    swatches: ['#7c9a76', '#b8946e', '#e7dfd0', '#eef3e8'],
    lightingMood: 'daylight',
    scene: {
      bg: '#edf2e6',
      fogDensity: 0.011,
      keyColor: '#fff5df',
      keyIntensity: 2.3,
      hemiSky: '#d8ebdf',
      hemiGround: '#7a7558',
      hemiIntensity: 1.08,
      rimColor: '#e2efe6',
      rimIntensity: 0.58,
      winEmissive: 0.88,
      exposure: 1.05,
      skirtColor: '#e1e8d6',
      grassTint: '#7f9958',
    },
    exterior: {
      roofColor: '#7c9a76',
      roofAccentColor: '#be9871',
      exteriorWallColor: '#e7dfd0',
      shutterColor: '#5d7b5e',
    },
    roomHarmony: {
      library: { wallColor: '#e2e6d8', trimColor: '#7b5a3c', rugColor: '#6b7d5e' },
      parlor: { wallColor: '#eae3d3', trimColor: '#886644', rugColor: '#9c8360' },
      turret: { wallColor: '#d9e5d4', trimColor: '#5d7552', rugColor: '#647d58' },
      atelier: { wallColor: '#e3e8db', trimColor: '#7b5a3c', rugColor: '#89a07b' },
      observatory: { wallColor: '#d9e3de', trimColor: '#5c6b58', rugColor: '#5d7f74' },
    },
    ui: {
      isDark: false,
      surface: '#f4f7ef',
      surfaceMuted: '#e7ede0',
      border: '#cbd5bf',
      text: '#232b20',
      textMuted: '#5c6957',
      accent: '#4d734b',
      accentText: '#f4f7ef',
      chipBg: '#e2ead9',
      dockBg: '#f4f7ef',
      hitlBg: '#f5f0dc',
      hitlBorder: '#c8ae62',
      hitlAccent: '#8c6e22',
      hitlAccentText: '#ffffff',
    },
  },
  {
    id: 'autumn',
    name: 'Amber Autumn',
    subtitle: 'Terracotta shingles & golden harvest glow',
    swatches: ['#be6f52', '#d2a15a', '#eadac2', '#f0dec9'],
    lightingMood: 'sunset',
    scene: {
      bg: '#ebd4be',
      fogDensity: 0.013,
      keyColor: '#ffc588',
      keyIntensity: 2.55,
      hemiSky: '#ecd0c2',
      hemiGround: '#6c4d3a',
      hemiIntensity: 0.88,
      rimColor: '#dea082',
      rimIntensity: 0.72,
      winEmissive: 1.4,
      exposure: 1.04,
      skirtColor: '#e3c7ad',
      grassTint: '#9c924b',
    },
    exterior: {
      roofColor: '#be6f52',
      roofAccentColor: '#c99c58',
      exteriorWallColor: '#eadac2',
      shutterColor: '#6d734d',
    },
    roomHarmony: {
      library: { wallColor: '#e3cfb8', trimColor: '#6c442b', rugColor: '#915540' },
      parlor: { wallColor: '#ead9c4', trimColor: '#784e32', rugColor: '#b38249' },
      turret: { wallColor: '#dfd3b6', trimColor: '#6f6b44', rugColor: '#8d7a47' },
      atelier: { wallColor: '#e6d3bd', trimColor: '#6c442b', rugColor: '#a6684f' },
      observatory: { wallColor: '#dfd5c6', trimColor: '#644a38', rugColor: '#7f6254' },
    },
    ui: {
      isDark: false,
      surface: '#fbf3e7',
      surfaceMuted: '#f0e2ce',
      border: '#dac1a3',
      text: '#312116',
      textMuted: '#785942',
      accent: '#a95838',
      accentText: '#fdf6ee',
      chipBg: '#eddcbf',
      dockBg: '#fbf3e7',
      hitlBg: '#fdf0d5',
      hitlBorder: '#d99e4e',
      hitlAccent: '#9e6218',
      hitlAccentText: '#ffffff',
    },
  },
  {
    id: 'twilight',
    name: 'Twilight Enchanted',
    subtitle: 'Dusky plum roofs & warm lantern sanctuary',
    swatches: ['#735f87', '#556c85', '#b9acc9', '#252a38'],
    lightingMood: 'twilight',
    scene: {
      bg: '#252a38',
      fogDensity: 0.016,
      keyColor: '#a4bae0',
      keyIntensity: 1.2,
      hemiSky: '#4f5e7f',
      hemiGround: '#322b26',
      hemiIntensity: 0.78,
      rimColor: '#c39fd1',
      rimIntensity: 0.7,
      winEmissive: 2.05,
      exposure: 1.04,
      skirtColor: '#2c3242',
      grassTint: '#596e52',
    },
    exterior: {
      roofColor: '#735f87',
      roofAccentColor: '#566f87',
      exteriorWallColor: '#b9acc9',
      shutterColor: '#4c5e6c',
    },
    roomHarmony: {
      library: { wallColor: '#5b4e69', trimColor: '#453545', rugColor: '#7a5a68' },
      parlor: { wallColor: '#695866', trimColor: '#4d3a3f', rugColor: '#8d7356' },
      turret: { wallColor: '#4e5d6b', trimColor: '#3a4a55', rugColor: '#536e73' },
      atelier: { wallColor: '#5e506c', trimColor: '#45354a', rugColor: '#84607c' },
      observatory: { wallColor: '#465269', trimColor: '#333d50', rugColor: '#586e8f' },
    },
    ui: {
      isDark: true,
      surface: '#282d3c',
      surfaceMuted: '#32384a',
      border: '#464f67',
      text: '#f3ece2',
      textMuted: '#b7bed1',
      accent: '#9c7eb8',
      accentText: '#f8f5fb',
      chipBg: '#373e52',
      dockBg: '#262b39',
      hitlBg: '#363044',
      hitlBorder: '#c9a15a',
      hitlAccent: '#e6c27a',
      hitlAccentText: '#241a0e',
    },
  },
  {
    id: 'mistfjord',
    name: 'Mistfjord Porcelain',
    subtitle: 'Slate-blue shingles & crisp dove plaster',
    swatches: ['#6f89a1', '#95aaa6', '#e6e8eb', '#edf2f5'],
    lightingMood: 'daylight',
    scene: {
      bg: '#ecf1f5',
      fogDensity: 0.011,
      keyColor: '#f7f9ff',
      keyIntensity: 2.35,
      hemiSky: '#cfe1f2',
      hemiGround: '#7a8086',
      hemiIntensity: 1.08,
      rimColor: '#dce8f5',
      rimIntensity: 0.62,
      winEmissive: 0.95,
      exposure: 1.06,
      skirtColor: '#e0e7ed',
      grassTint: '#79916d',
    },
    exterior: {
      roofColor: '#6f89a1',
      roofAccentColor: '#8ca8a3',
      exteriorWallColor: '#e4e7ec',
      shutterColor: '#5d7487',
    },
    roomHarmony: {
      library: { wallColor: '#dce3ea', trimColor: '#5c6670', rugColor: '#607488' },
      parlor: { wallColor: '#e5e7ea', trimColor: '#6a6560', rugColor: '#829591' },
      turret: { wallColor: '#dae5e4', trimColor: '#586d6d', rugColor: '#64807f' },
      atelier: { wallColor: '#dfe5ec', trimColor: '#5c6670', rugColor: '#768ca4' },
      observatory: { wallColor: '#d7e1ec', trimColor: '#4e5d6e', rugColor: '#58718c' },
    },
    ui: {
      isDark: false,
      surface: '#f5f8fa',
      surfaceMuted: '#e8eef2',
      border: '#cad6df',
      text: '#1f2832',
      textMuted: '#58697a',
      accent: '#4f718f',
      accentText: '#f5f8fa',
      chipBg: '#e2ebf2',
      dockBg: '#f5f8fa',
      hitlBg: '#f2f0e3',
      hitlBorder: '#c4ab67',
      hitlAccent: '#8a6f27',
      hitlAccentText: '#ffffff',
    },
  },
];

export function getManorTheme(themeId?: string | null): ManorThemePreset {
  return MANOR_THEMES.find((t) => t.id === themeId) ?? MANOR_THEMES[0];
}

export function applyThemeToManorState(
  prev: ManorState,
  themeId: ManorThemeId,
): ManorState {
  const theme = getManorTheme(themeId);
  return {
    ...prev,
    themeId: theme.id,
    roofColor: theme.exterior.roofColor,
    roofAccentColor: theme.exterior.roofAccentColor,
    exteriorWallColor: theme.exterior.exteriorWallColor,
    shutterColor: theme.exterior.shutterColor,
    rooms: prev.rooms.map((r) => {
      const harmony = theme.roomHarmony[r.id];
      if (!harmony) return r;
      return {
        ...r,
        wallColor: harmony.wallColor,
        trimColor: harmony.trimColor,
        rugColor: harmony.rugColor,
      };
    }),
  };
}
