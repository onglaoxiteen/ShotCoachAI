export interface FilterParams {
  brightness: number; // -0.35..0.35 (0 = neutral)
  contrast: number;   // 0.7..1.45 (1 = neutral)
  saturation: number; // 0..1.6 (1 = neutral)
  warmth: number;     // -0.25..0.25 (0 = neutral)
  fade: number;       // 0..0.25 (0 = neutral)
}

export interface PhotoFilterPreset {
  id: string;
  label: string;
  swatchColor: string;
  params: FilterParams;
}

export const NEUTRAL_FILTER: FilterParams = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  warmth: 0,
  fade: 0,
};

export const BUILTIN_FILTERS: PhotoFilterPreset[] = [
  {
    id: 'original',
    label: 'Gốc',
    swatchColor: '#52525B',
    params: NEUTRAL_FILTER,
  },
  {
    id: 'korean_clean',
    label: 'Hàn Trong',
    swatchColor: '#93C5FD',
    params: { brightness: 0.07, contrast: 0.96, saturation: 0.92, warmth: -0.04, fade: 0.04 },
  },
  {
    id: 'film_warm',
    label: 'Film Ấm',
    swatchColor: '#FDBA74',
    params: { brightness: 0.02, contrast: 1.06, saturation: 0.95, warmth: 0.12, fade: 0.09 },
  },
  {
    id: 'cafe_mood',
    label: 'Cà Phê',
    swatchColor: '#D97706',
    params: { brightness: -0.02, contrast: 1.14, saturation: 1.06, warmth: 0.10, fade: 0.05 },
  },
  {
    id: 'travel_vivid',
    label: 'Du Lịch',
    swatchColor: '#34D399',
    params: { brightness: 0.03, contrast: 1.12, saturation: 1.24, warmth: 0.03, fade: 0 },
  },
  {
    id: 'mono_bw',
    label: 'Đen Trắng',
    swatchColor: '#E4E4E7',
    params: { brightness: 0.02, contrast: 1.18, saturation: 0, warmth: 0, fade: 0.03 },
  },
];

export function interpolateFilter(params: FilterParams, intensity: number): FilterParams {
  const t = Math.max(0, Math.min(1, intensity));
  return {
    brightness: params.brightness * t,
    contrast: 1 + (params.contrast - 1) * t,
    saturation: 1 + (params.saturation - 1) * t,
    warmth: params.warmth * t,
    fade: params.fade * t,
  };
}

/**
 * Builds a 20-value 4x5 SVG feColorMatrix combining saturation, contrast, brightness, warmth, and film fade.
 */
export function buildColorMatrix(params: FilterParams): string {
  const s = Math.max(0, Math.min(2, params.saturation));
  const c = Math.max(0.5, Math.min(1.6, params.contrast));
  const b = Math.max(-0.4, Math.min(0.4, params.brightness));
  const w = Math.max(-0.3, Math.min(0.3, params.warmth));
  const f = Math.max(0, Math.min(0.3, params.fade));

  // Rec.709 luminance weights for saturation
  const rw = 0.2126;
  const gw = 0.7152;
  const bw = 0.0722;
  const invS = 1 - s;

  // Contrast & film fade scaling
  const fadeScale = 1 - f * 0.35;
  const scale = c * fadeScale;
  const offset = 0.5 * (1 - c) + b + f * 0.38;

  // Warmth channel multipliers
  const rWarm = 1 + w * 0.28;
  const gWarm = 1 + w * 0.05;
  const bWarm = 1 - w * 0.30;

  const r0 = (rw * invS + s) * scale * rWarm;
  const r1 = gw * invS * scale * rWarm;
  const r2 = bw * invS * scale * rWarm;

  const g0 = rw * invS * scale * gWarm;
  const g1 = (gw * invS + s) * scale * gWarm;
  const g2 = bw * invS * scale * gWarm;

  const b0 = rw * invS * scale * bWarm;
  const b1 = gw * invS * scale * bWarm;
  const b2 = (bw * invS + s) * scale * bWarm;

  const matrix = [
    r0, r1, r2, 0, offset,
    g0, g1, g2, 0, offset,
    b0, b1, b2, 0, offset,
    0,  0,  0,  1, 0,
  ];

  return matrix.map((v) => v.toFixed(4)).join(' ');
}
