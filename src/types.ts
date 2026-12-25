export type GridMode = 'thirds' | 'golden' | 'diagonal' | 'off';

export type ContextHint =
  | 'auto'
  | 'portrait'
  | 'full_body'
  | 'group'
  | 'landscape'
  | 'object_food';

export type PoseCategory = 'all' | 'portrait' | 'full_body' | 'seated' | 'couple' | 'group' | 'dynamic';

export type RecommendedLens = '0.5x' | '1x' | '2x';

export type CameraAngleType =
  | 'low_angle'
  | 'eye_level'
  | 'high_angle'
  | 'top_down'
  | 'over_shoulder';

export interface PoseJointPath {
  type: 'circle' | 'line' | 'path';
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  d?: string;
  strokeWidth?: number;
}

export interface PoseTemplate {
  id: string;
  name: string;
  shortTip: string;
  category: Exclude<PoseCategory, 'all'>;
  peopleCount: string;
  recommendedLens: RecommendedLens;
  recommendedAngle: CameraAngleType;
  shapes: PoseJointPath[];
}

export interface AISuggestedPose {
  pose_id: string;
  label: string;
  reason: string;
}

export interface AICoachResult {
  source: 'cloud_ai' | 'demo_mode';
  scene_detected: string;
  lighting_note: string;
  recommended_lens: RecommendedLens;
  recommended_angle: CameraAngleType;
  recommended_angle_label: string;
  composition_score: number;
  angle_tip: string;
  composition_tip: string;
  pose_tip: string;
  subject_voice_prompt: string;
  avoid_warning: string;
  recommended_grid: GridMode;
  suggested_poses: AISuggestedPose[];
  analyzed_at: string;
}

export interface AppSettings {
  proxyUrl: string;
  aiConsentAccepted: boolean | null; // null = never asked, true = allowed, false = offline only
  voiceEnabled: boolean;
  defaultGrid: GridMode;
  poseOpacity: number;
  showHorizon: boolean;
}

export interface ContextOption {
  id: ContextHint;
  label: string;
  shortLabel: string;
  icon: string;
}

export const CONTEXT_OPTIONS: ContextOption[] = [
  { id: 'auto', label: 'Tự động nhận cảnh', shortLabel: 'Tự động', icon: 'sparkles' },
  { id: 'portrait', label: 'Chân dung / Bán thân', shortLabel: 'Chân dung', icon: 'person-outline' },
  { id: 'full_body', label: 'Toàn thân / Kéo chân', shortLabel: 'Toàn thân', icon: 'accessibility-outline' },
  { id: 'group', label: 'Cặp đôi / Nhóm người', shortLabel: 'Nhóm', icon: 'people-outline' },
  { id: 'landscape', label: 'Phong cảnh / Kiến trúc', shortLabel: 'Cảnh đẹp', icon: 'image-outline' },
  { id: 'object_food', label: 'Đồ ăn / Đồ vật', shortLabel: 'Đồ vật', icon: 'cafe-outline' },
];
