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
  { id: '9:16', label: '9:16', ratio: 9 / 16, useCase: 'Full màn Story / Reels / TikTok' },
  { id: '16:9', label: '16:9', ratio: 16 / 9, useCase: 'Khung ngang điện ảnh / du lịch' },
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
    blurLabel: 'Rõ toàn cảnh',
    tip: 'Giữ nét tự nhiên từ trước ra sau.',
  },
  {
    id: 'f1.4',
    label: 'f/1.4',
    fStop: 1.4,
    blurLabel: 'Xóa phông mạnh',
    tip: 'Hợp chân dung / ly nước khi đứng gần (0.5–1.2m).',
  },
  {
    id: 'f2.0',
    label: 'f/2.0',
    fStop: 2.0,
    blurLabel: 'Xóa phông mịn',
    tip: 'Cân bằng giữa nét mặt và nền mờ dịu mắt.',
  },
  {
    id: 'f2.8',
    label: 'f/2.8',
    fStop: 2.8,
    blurLabel: 'Xóa phông vừa',
    tip: 'Tự nhiên cho ảnh cafe, bạn bè và đồ ăn.',
  },
  {
    id: 'f4.0',
    label: 'f/4.0',
    fStop: 4.0,
    blurLabel: 'Mờ nền nhẹ',
    tip: 'Vẫn thấy rõ bối cảnh quán/điểm du lịch phía sau.',
  },
  {
    id: 'f8.0',
    label: 'f/8.0',
    fStop: 8.0,
    blurLabel: 'Nét sâu',
    tip: 'Tốt nhất cho phong cảnh, kiến trúc và ảnh nhóm đông.',
  },
];

export function getApertureMeta(id: AperturePreset): ApertureMeta {
  return APERTURE_OPTIONS.find((item) => item.id === id) ?? APERTURE_OPTIONS[0];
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
