import defaultSkillsJson from './defaultSkills.json';
import {
  AestheticStyle,
  AperturePreset,
  AspectRatioOption,
  ContextHint,
  PhotographerProfile,
  RubricBreakdown,
  SkillsBundle,
} from '../types';

export const DEFAULT_SKILLS_BUNDLE = defaultSkillsJson as SkillsBundle;

export interface AspectRatioMeta {
  id: AspectRatioOption;
  label: string;
  /** Portrait display ratio width / height */
  ratio: number;
  useCase: string;
}

export const ASPECT_RATIO_OPTIONS: AspectRatioMeta[] = [
  { id: '3:4', label: '3:4', ratio: 3 / 4, useCase: 'Chuẩn iPhone, tối ưu cảm biến' },
  { id: '1:1', label: '1:1', ratio: 1, useCase: 'Vuông gọn, hợp Instagram / avatar' },
  { id: '9:16', label: '9:16', ratio: 9 / 16, useCase: 'Toàn màn hình dọc, hợp Story / TikTok' },
];

export function getAspectRatioMeta(id: AspectRatioOption): AspectRatioMeta {
  return ASPECT_RATIO_OPTIONS.find((item) => item.id === id) ?? ASPECT_RATIO_OPTIONS[0];
}

export interface ApertureMeta {
  id: AperturePreset;
  label: string;
  fStop: number | null;
  blurLabel: string;
  tip: string;
}

export const APERTURE_OPTIONS: ApertureMeta[] = [
  {
    id: 'off',
    label: 'Tắt',
    fStop: null,
    blurLabel: 'Giữ nét toàn khung',
    tip: 'Không làm mờ nền — hợp cảnh, kiến trúc, ảnh nhóm.',
  },
  {
    id: 'f8.0',
    label: 'Rất nhẹ',
    fStop: 8.0,
    blurLabel: 'Nét sâu tự nhiên',
    tip: 'Gần như rõ toàn cảnh, chỉ tách rất nhẹ nền xa.',
  },
  {
    id: 'f4.0',
    label: 'Nhẹ',
    fStop: 4.0,
    blurLabel: 'Mờ dịu nền xa',
    tip: 'Vẫn thấy rõ không gian quán hoặc điểm du lịch phía sau.',
  },
  {
    id: 'f2.8',
    label: 'Vừa',
    fStop: 2.8,
    blurLabel: 'Tách chủ thể tự nhiên',
    tip: 'Cân bằng nhất cho người, cafe & đồ ăn (đứng 0.8–2.5m).',
  },
  {
    id: 'f2.0',
    label: 'Khá mạnh',
    fStop: 2.0,
    blurLabel: 'Mờ mềm mịn',
    tip: 'Nền mờ hơn — nhớ giữ đủ sáng để viền tóc sạch.',
  },
  {
    id: 'f1.4',
    label: 'Mạnh',
    fStop: 1.4,
    blurLabel: 'Mờ mịt hậu cảnh rối',
    tip: 'Tách hẳn chủ thể khỏi nền rối (đẹp nhất khi dùng 2x/3x).',
  },
];

/** Ordered horizontal ruler stops from sharpest (left) to strongest bokeh (right). */
export const BLUR_WHEEL_ORDER: AperturePreset[] = ['off', 'f4.0', 'f2.8', 'f1.4'];

export function getApertureMeta(id: AperturePreset): ApertureMeta {
  return APERTURE_OPTIONS.find((item) => item.id === id) ?? APERTURE_OPTIONS[0];
}

export function getBlurChipLabel(id: AperturePreset): string {
  switch (id) {
    case 'off':
      return 'Bokeh';
    case 'f8.0':
    case 'f4.0':
      return 'Nhẹ';
    case 'f2.8':
    case 'f2.0':
      return 'Vừa';
    case 'f1.4':
      return 'Mạnh';
    default:
      return 'Bokeh';
  }
}

export function normalizeBlurPresetToWheel(id: AperturePreset): AperturePreset {
  if (id === 'f8.0') return 'f4.0';
  if (id === 'f2.0') return 'f2.8';
  return id;
}

/** Maps AperturePreset to Core Image CIDepthBlurEffect inputAperture (nil = no blur). */
export function getCoreImageBlurAperture(id: AperturePreset): number | null {
  switch (id) {
    case 'f1.4':
      return 1.6;
    case 'f2.0':
      return 2.2;
    case 'f2.8':
      return 3.0;
    case 'f4.0':
      return 4.5;
    case 'f8.0':
      return 6.3;
    default:
      return null;
  }
}

export const AESTHETIC_STYLES: { id: AestheticStyle; label: string; shortDesc: string }[] =
  DEFAULT_SKILLS_BUNDLE.styles.map(({ id, label, shortDesc }) => ({ id, label, shortDesc }));

export function findProfileById(
  bundle: SkillsBundle,
  profileId?: string | null,
): PhotographerProfile {
  if (profileId) {
    const match = bundle.profiles.find((p) => p.id === profileId);
    if (match) return match;
  }
  return bundle.profiles.find((p) => p.isGeneral) ?? bundle.profiles[0];
}

export function findProfileForContext(
  bundle: SkillsBundle,
  contextHint: ContextHint,
): PhotographerProfile {
  const match = bundle.profiles.find((p) => p.contextHint === contextHint);
  return match ?? bundle.profiles[0];
}

export function computeWeightedScore(
  rubric: RubricBreakdown,
  weights?: RubricBreakdown,
): number {
  const w = weights ?? {
    composition: 25,
    background_clean: 25,
    lighting: 25,
    angle_pose: 25,
  };
  const sumW = w.composition + w.background_clean + w.lighting + w.angle_pose;
  if (sumW <= 0) {
    return Math.round(
      rubric.composition + rubric.background_clean + rubric.lighting + rubric.angle_pose,
    );
  }
  const weighted =
    (rubric.composition / 25) * w.composition +
    (rubric.background_clean / 25) * w.background_clean +
    (rubric.lighting / 25) * w.lighting +
    (rubric.angle_pose / 25) * w.angle_pose;
  return Math.max(0, Math.min(100, Math.round((weighted / sumW) * 100)));
}
