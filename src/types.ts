import type { OnDevicePhotoAuditResult } from '../modules/shotcoach-vision/src';

export type GridMode = 'thirds' | 'golden' | 'diagonal' | 'off';

export type AspectRatioOption = '3:4' | '1:1' | '9:16';

export type AperturePreset = 'off' | 'f1.4' | 'f2.0' | 'f2.8' | 'f4.0' | 'f8.0';

export type AestheticStyle = 'natural' | 'minimal_korean' | 'warm_film' | 'vivid_travel';

export type ScoreTier = 'needs_work' | 'decent' | 'good' | 'excellent';

export type ContextHint =
  | 'auto'
  | 'portrait'
  | 'full_body'
  | 'group'
  | 'landscape'
  | 'object_food';

export type PoseCategory =
  | 'all'
  | 'portrait'
  | 'full_body'
  | 'seated'
  | 'cafe'
  | 'travel'
  | 'couple'
  | 'group'
  | 'dynamic';

export type PoseRenderMode = 'silhouette' | 'sketch' | 'angles' | 'formation';

export type RecommendedLens = '0.5x' | '1x' | '2x' | '3x' | '5x';

export type CameraAngleType =
  | 'low_angle'
  | 'eye_level'
  | 'high_angle'
  | 'top_down'
  | 'over_shoulder';

/** Normalized point in [0..1000] image coordinate space */
export interface NormalizedPoint {
  x: number;
  y: number;
}

/** Normalized bounding box in [0..1000] image coordinate space */
export interface NormalizedBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  label?: string;
}

export type AIComposePhase =
  | 'idle'
  | 'scanning'
  | 'aim_ring'
  | 'zoom_frame'
  | 'ready';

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
  // Optional fields for user-added poses extracted via Apple Vision ANE
  isCustom?: boolean;
  demoUri?: string;
  cutoutUri?: string;
  silhouetteUri?: string;
  sketchUri?: string;
  imageAspect?: number;
  anglesShapes?: PoseJointPath[];
  formationShapes?: PoseJointPath[];
  previewAnglesShapes?: PoseJointPath[];
  previewFormationShapes?: PoseJointPath[];
  previewViewBoxW?: number;
  previewViewBoxH?: number;
  defaultRenderMode?: PoseRenderMode;
  personCount?: number;
  tags?: string[];
  /** Optional 3-step pose instructions (1. Thân/Chân -> 2. Tay/Đạo cụ -> 3. Mặt/Ánh nhìn) */
  steps?: string[];
  createdAt?: string;
}

export interface AISuggestedPose {
  pose_id: string;
  label: string;
  reason: string;
}

/** 4-axis photography rubric (each 0..25 raw from model; total weighted by active photographer profile) */
export interface RubricBreakdown {
  composition: number;
  background_clean: number;
  lighting: number;
  angle_pose: number;
}

export interface PhotographerProfile {
  id: string;
  name: string;
  role: string;
  isGeneral: boolean;
  contextHint: ContextHint;
  sceneLabel: string;
  cameraLabel: string;
  styleLabel: string;
  badgeColor: string;
  iconName: string;
  recommendedRatio: AspectRatioOption;
  recommendedAperture: AperturePreset;
  recommendedLens: RecommendedLens;
  recommendedGrid: GridMode;
  targetPitchDeg: number;
  shortTip: string;
  rules: string[];
  avoid: string;
  aiCriteria: string;
  hardPenalties: string;
  rubricWeights: RubricBreakdown;
  preferredPoseTags?: string[];
  preferredPoseIds?: string[];
}

export interface StyleFilterParams {
  brightness: number; // -0.35..0.35 (0 = neutral)
  contrast: number;   // 0.7..1.45 (1 = neutral)
  saturation: number; // 0..1.6 (1 = neutral)
  warmth: number;     // -0.25..0.25 (0 = neutral)
  fade: number;       // 0..0.25 (0 = neutral)
}

export interface SkillStyleOption {
  id: AestheticStyle;
  label: string;
  shortDesc: string;
  /** Chỉ đạo chỉnh màu & hậu kì (EV, contrast, warmth, fade, gợi ý crop nhẹ) — chỉ dùng ở hậu kì */
  aiPrompt: string;
  /** Mẹo chỉnh ảnh ngắn 1–2 câu hiển thị ở màn Album khi chuyển qua lại giữa các style */
  editTips?: string;
  /** Preset màu quản lý từ JSON/backend thay vì chỉ hardcode trong app */
  filterParams?: StyleFilterParams;
}

export interface SkillsBundle {
  version: string;
  updatedAt: string;
  updatedBy: string;
  trendNote: string;
  globalRubricRules: string;
  profiles: PhotographerProfile[];
  styles: SkillStyleOption[];
}

export interface ScoreTierMeta {
  tier: ScoreTier;
  label: string;
  color: string;
}

export function getScoreTier(score: number): ScoreTierMeta {
  if (score >= 85) return { tier: 'excellent', label: 'Xuất sắc', color: '#34D399' };
  if (score >= 73) return { tier: 'good', label: 'Khá đẹp', color: '#5EEAD4' };
  if (score >= 58) return { tier: 'decent', label: 'Khá ổn', color: '#F5C451' };
  return { tier: 'needs_work', label: 'Cần chỉnh', color: '#FB7185' };
}

export interface AIFilterRecommendation {
  name: string;
  reason: string;
  brightness: number; // -0.25..0.25
  contrast: number;   // 0.8..1.35
  saturation: number; // 0.6..1.35
  warmth: number;     // -0.2..0.2
  fade: number;       // 0..0.18
}

export interface ScoringDebugInfo {
  composition_style: string;
  composition_reason: string;
  background_reason: string;
  lighting_reason: string;
  angle_pose_reason: string;
  penalties_applied: string;
  zoom_crop_reason: string;
}

export interface AICoachResult {
  source: 'cloud_ai' | 'demo_mode';
  scene_detected: string;
  has_person: boolean;
  lighting_note: string;
  one_line_reason: string;
  recommended_lens: RecommendedLens;
  /** Suggested digital/optical zoom multiplier relative to current preview (0.5 - 5.0) */
  recommended_zoom: number;
  recommended_angle: CameraAngleType;
  recommended_angle_label: string;
  recommended_aperture?: AperturePreset;
  /** Target pitch angle in degrees (+ = tilt slightly upward/low angle, - = downward/flat-lay) */
  target_pitch_deg: number;
  /** Best crop rectangle in [0..1000] image coordinates used for Doka-style aim ring & zoom box */
  best_crop: NormalizedBox;
  /** Detected main subject center in [0..1000] */
  subject_point: NormalizedPoint;
  /** Distracting clutter zones to avoid or crop out */
  clutter_boxes: NormalizedBox[];
  composition_score: number;
  rubric?: RubricBreakdown;
  rubric_weights?: RubricBreakdown;
  profile_id?: string;
  profile_name?: string;
  skills_version?: string;
  rubric_note?: string;
  scoring_debug?: ScoringDebugInfo;
  topic_tip?: string;
  recommended_filter?: AIFilterRecommendation;
  angle_tip: string;
  composition_tip: string;
  pose_tip: string;
  subject_voice_prompt: string;
  avoid_warning: string;
  recommended_grid: GridMode;
  suggested_poses: AISuggestedPose[];
  analyzed_at: string;
}

export interface ActiveShotRecipe {
  source: 'ai_compose' | 'reference_match';
  sceneName?: string;
  profileId?: string;
  poseId: string | null;
  poseLabel?: string;
  recommendedLens: RecommendedLens;
  recommendedZoom: number;
  recommendedAperture: AperturePreset;
  recommendedGrid: GridMode;
  targetPitchDeg: number;
  lightingTip?: string;
  poseTip?: string;
  filterRecommendation?: AIFilterRecommendation;
  createdAt: string;
}

export interface ReferenceRecipeResult {
  sceneName: string;
  recommendedLens: RecommendedLens;
  recommendedAperture: AperturePreset;
  targetPitchDeg: number;
  recommendedGrid: GridMode;
  subjectBox: NormalizedBox;
  lightingTip: string;
  poseTip: string;
  steps?: string[];
  tags?: string[];
  filterLabel: string;
  filterParams: {
    warmth: number;
    exposure: number;
    contrast: number;
    saturation: number;
    fade: number;
    tint: number;
  };
  modelUsed?: string;
}

export interface TasteProfile {
  shotCounts: Partial<Record<ContextHint, number>>;
  savedCounts: Partial<Record<ContextHint, number>>;
  savedPoseCounts?: Record<string, number>;
  savedProfileCounts?: Record<string, number>;
  preferredStyle: AestheticStyle;
  autoPersonalize: boolean;
}

export interface AppSettings {
  proxyUrl: string;
  aiConsentAccepted: boolean | null; // null = never asked, true = allowed, false = offline only
  voiceEnabled: boolean;
  defaultGrid: GridMode;
  defaultAspectRatio: AspectRatioOption;
  defaultAperture: AperturePreset;
  activeProfileId: string;
  preferredStyle: AestheticStyle;
  autoPersonalize: boolean;
  showTopicTips: boolean;
  poseOpacity: number;
  poseStrokeWidth: number;
  skeletonOpacity: number;
  showHorizon: boolean;
}

export type AppTab = 'camera' | 'album' | 'me';

export interface DraftPhoto {
  id: string;
  uri: string;
  createdAt: string;
  savedToLibrary: boolean;
  contextHint: ContextHint;
  profileId?: string;
  poseId?: string | null;
  aspectRatio?: AspectRatioOption;
  aperture?: AperturePreset;
  source: 'camera' | 'imported';
  aiResult?: AICoachResult | null;
  onDeviceAudit?: OnDevicePhotoAuditResult | null;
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
