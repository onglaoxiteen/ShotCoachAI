import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  computeWeightedScore,
  DEFAULT_SKILLS_BUNDLE,
  findProfileById,
  findProfileForContext,
} from '../data/photoSkills';
import { POSE_CATALOG } from '../data/poseCatalog';
import { getTopTopics } from './tasteProfile';
import {
  ActiveShotRecipe,
  AICoachResult,
  AIFilterRecommendation,
  AperturePreset,
  AspectRatioOption,
  ContextHint,
  GridMode,
  NormalizedBox,
  NormalizedPoint,
  PhotographerProfile,
  PoseTemplate,
  ReferenceRecipeResult,
  RubricBreakdown,
  ScoringDebugInfo,
  SkillsBundle,
  TasteProfile,
} from '../types';

export interface OnDeviceVisionSnapshot {
  face_count: number;
  faces?: Array<{
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
    eyes_closed?: boolean;
  }>;
  eye_line_y?: number;
  eyes_closed?: boolean;
  pose_joints?: Array<{ name: string; x: number; y: number }>;
  salient_box?: { xmin: number; ymin: number; xmax: number; ymax: number } | null;
  warnings?: string[];
  iso?: number;
  exposure_ms?: number;
  is_low_light?: boolean;
  active_physical_lens?: string;
  available_optical_zooms?: number[];
}

export const DEFAULT_SOFT_APP_KEY = 'shotcoach-ios-v1';

export function buildAiRequestHeaders(appKey?: string): Record<string, string> {
  const envKey =
    typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_APP_KEY
      ? process.env.EXPO_PUBLIC_APP_KEY.trim()
      : '';
  const resolvedKey = appKey?.trim() || envKey || DEFAULT_SOFT_APP_KEY;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (resolvedKey) {
    headers['x-app-key'] = resolvedKey;
  }
  return headers;
}

export interface PoseIndexCandidate {
  id: string;
  name: string;
  category: string;
  people: string;
  tags?: string[];
  tip?: string;
  lens?: string;
  angle?: string;
  is_custom?: boolean;
}

function estimatePosePeopleBucket(pose: PoseTemplate): 'single' | 'couple' | 'group' {
  if ((pose.personCount ?? 0) >= 3 || pose.category === 'group' || pose.peopleCount.includes('3')) {
    return 'group';
  }
  if ((pose.personCount ?? 0) === 2 || pose.category === 'couple' || pose.peopleCount.includes('2')) {
    return 'couple';
  }
  return 'single';
}

/**
 * Merges POSE_CATALOG + user customPoses into a compact Pose Index with #tags,
 * pre-ranked on-device using Apple Vision face/ankle telemetry & context so Gemini
 * receives the ~28 highest-relevance candidates (including custom poses like `pose_custom_*`).
 */
export function buildPoseCandidatesForAI(params: {
  customPoses?: PoseTemplate[];
  onDeviceVision?: OnDeviceVisionSnapshot | null;
  contextHint?: ContextHint;
  profile?: PhotographerProfile;
  activePoseId?: string | null;
  favoritePoseIds?: string[];
  maxCandidates?: number;
}): PoseIndexCandidate[] {
  const {
    customPoses = [],
    onDeviceVision,
    contextHint = 'auto',
    profile,
    activePoseId,
    favoritePoseIds = [],
    maxCandidates = 28,
  } = params;

  const seen = new Set<string>();
  const combined: PoseTemplate[] = [];
  for (const p of [...customPoses, ...POSE_CATALOG]) {
    if (!p?.id || seen.has(p.id)) continue;
    seen.add(p.id);
    combined.push(p);
  }

  const favoriteSet = new Set(favoritePoseIds);
  const preferredIdSet = new Set(
    (profile?.preferredPoseIds ?? []).map((id) => id.trim()).filter(Boolean),
  );
  const preferredTagSet = new Set(
    (profile?.preferredPoseTags ?? [])
      .map((t) => t.trim().replace(/^#+/, '').toLowerCase())
      .filter(Boolean),
  );

  const faceCount = onDeviceVision?.face_count;
  const hasAnkles = (onDeviceVision?.pose_joints ?? []).some(
    (j) => j.name === 'leftAnkle' || j.name === 'rightAnkle',
  );

  let targetBucket: 'single' | 'couple' | 'group' | null = null;
  if (typeof faceCount === 'number' && faceCount >= 3) {
    targetBucket = 'group';
  } else if (typeof faceCount === 'number' && faceCount === 2) {
    targetBucket = 'couple';
  } else if (contextHint === 'group') {
    targetBucket = 'couple';
  } else if (
    (typeof faceCount === 'number' && faceCount === 1) ||
    contextHint === 'portrait' ||
    contextHint === 'full_body'
  ) {
    targetBucket = 'single';
  }

  const preferFullBody =
    contextHint === 'full_body' || (targetBucket === 'single' && hasAnkles);
  const preferPortraitOrCafe =
    contextHint === 'portrait' ||
    (targetBucket === 'single' && !hasAnkles && typeof faceCount === 'number' && faceCount === 1);

  const scored = combined.map((pose, index) => {
    let score = 0;
    const bucket = estimatePosePeopleBucket(pose);

    if (activePoseId && pose.id === activePoseId) {
      score += 60;
    }

    if (targetBucket === 'group') {
      if (bucket === 'group') score += 36;
      else if (bucket === 'couple') score += 16;
      else score -= 14;
    } else if (targetBucket === 'couple') {
      if (bucket === 'couple') score += 34;
      else if (bucket === 'group') score += 18;
      else score -= 12;
    } else if (targetBucket === 'single') {
      if (bucket === 'single') score += 24;
      else score -= 15;
    }

    if (preferFullBody) {
      if (pose.category === 'full_body' || pose.category === 'travel' || pose.category === 'dynamic') {
        score += 14;
      }
    } else if (preferPortraitOrCafe) {
      if (pose.category === 'portrait' || pose.category === 'cafe' || pose.category === 'seated') {
        score += 13;
      }
    }

    // Soft Skills <-> Pose link: boost poses matching active PhotographerProfile's preferredPoseIds / preferredPoseTags
    if (preferredIdSet.has(pose.id)) {
      score += 18;
    }
    if (preferredTagSet.size > 0 && pose.tags && pose.tags.length > 0) {
      let tagMatches = 0;
      for (const rawTag of pose.tags) {
        const key = rawTag.trim().replace(/^#+/, '').toLowerCase();
        if (preferredTagSet.has(key)) {
          tagMatches += 1;
        }
      }
      if (tagMatches > 0) {
        score += Math.min(28, tagMatches * 14);
      }
    }

    if (pose.isCustom) {
      score += 11;
    }
    if (favoriteSet.has(pose.id)) {
      score += 8;
    }
    if (pose.tags && pose.tags.length > 0) {
      score += 3;
    }

    return { pose, score, index };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));

  return scored.slice(0, Math.max(5, maxCandidates)).map(({ pose }) => {
    const candidate: PoseIndexCandidate = {
      id: pose.id,
      name: pose.name,
      category: pose.category,
      people: pose.peopleCount,
      lens: pose.recommendedLens,
      angle: pose.recommendedAngle,
    };
    if (pose.tags && pose.tags.length > 0) {
      candidate.tags = pose.tags.slice(0, 8);
    }
    if (pose.shortTip && pose.shortTip.trim().length > 0) {
      candidate.tip = pose.shortTip.trim().slice(0, 80);
    }
    if (pose.isCustom) {
      candidate.is_custom = true;
    }
    return candidate;
  });
}

export interface AnalyzeFrameInput {
  imageUri: string;
  contextHint: ContextHint;
  photographerProfileId?: string | null;
  skillsBundle?: SkillsBundle;
  aspectRatio?: AspectRatioOption;
  desiredAperture?: AperturePreset;
  tasteProfile?: TasteProfile;
  rollDeg: number;
  pitchDeg: number;
  proxyUrl: string;
  appKey?: string;
  focusPoint?: NormalizedPoint | null;
  focusBox?: NormalizedBox | null;
  activePoseId?: string | null;
  customPoses?: PoseTemplate[];
  favoritePoseIds?: string[];
  onDeviceVision?: OnDeviceVisionSnapshot | null;
}

const ANGLE_LABELS: Record<AICoachResult['recommended_angle'], string> = {
  low_angle: 'Góc thấp (hạ máy ngang hông)',
  eye_level: 'Ngang tầm mắt',
  high_angle: 'Góc cao nhẹ (chếch 20–30°)',
  top_down: 'Từ trên xuống (90°)',
  over_shoulder: 'Qua vai / góc nghiêng',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeBox(raw: unknown, fallback: NormalizedBox): NormalizedBox {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;
  const ymin = typeof r.ymin === 'number' ? clamp(r.ymin, 0, 960) : fallback.ymin;
  const xmin = typeof r.xmin === 'number' ? clamp(r.xmin, 0, 960) : fallback.xmin;
  const ymax = typeof r.ymax === 'number' ? clamp(r.ymax, ymin + 180, 1000) : fallback.ymax;
  const xmax = typeof r.xmax === 'number' ? clamp(r.xmax, xmin + 180, 1000) : fallback.xmax;
  if (ymax - ymin < 180 || xmax - xmin < 180) return fallback;
  return {
    ymin: Math.round(ymin),
    xmin: Math.round(xmin),
    ymax: Math.round(ymax),
    xmax: Math.round(xmax),
    label: typeof r.label === 'string' ? r.label : undefined,
  };
}

function normalizePoint(raw: unknown, fallback: NormalizedPoint): NormalizedPoint {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;
  const x = typeof r.x === 'number' ? clamp(r.x, 0, 1000) : fallback.x;
  const y = typeof r.y === 'number' ? clamp(r.y, 0, 1000) : fallback.y;
  return { x: Math.round(x), y: Math.round(y) };
}

function normalizeAperture(val: unknown, fallback: AperturePreset): AperturePreset {
  if (
    val === 'off' ||
    val === 'f1.4' ||
    val === 'f2.0' ||
    val === 'f2.8' ||
    val === 'f4.0' ||
    val === 'f8.0'
  ) {
    return val;
  }
  return fallback;
}

function normalizeRubric(raw: unknown): RubricBreakdown | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const composition =
    typeof r.composition === 'number' ? Math.round(clamp(r.composition, 0, 25)) : null;
  const background_clean =
    typeof r.background_clean === 'number' ? Math.round(clamp(r.background_clean, 0, 25)) : null;
  const lighting = typeof r.lighting === 'number' ? Math.round(clamp(r.lighting, 0, 25)) : null;
  const angle_pose =
    typeof r.angle_pose === 'number' ? Math.round(clamp(r.angle_pose, 0, 25)) : null;
  if (composition === null || background_clean === null || lighting === null || angle_pose === null) {
    return undefined;
  }
  return { composition, background_clean, lighting, angle_pose };
}

function normalizeScoringDebug(raw: unknown): ScoringDebugInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const composition_style =
    typeof r.composition_style === 'string' && r.composition_style.trim()
      ? r.composition_style.trim()
      : 'Chưa xác định';
  return {
    composition_style,
    composition_reason:
      typeof r.composition_reason === 'string' ? r.composition_reason.trim() : '',
    background_reason:
      typeof r.background_reason === 'string' ? r.background_reason.trim() : '',
    lighting_reason: typeof r.lighting_reason === 'string' ? r.lighting_reason.trim() : '',
    angle_pose_reason:
      typeof r.angle_pose_reason === 'string' ? r.angle_pose_reason.trim() : '',
    penalties_applied:
      typeof r.penalties_applied === 'string' && r.penalties_applied.trim()
        ? r.penalties_applied.trim()
        : 'Không có lỗi cứng',
    zoom_crop_reason:
      typeof r.zoom_crop_reason === 'string' ? r.zoom_crop_reason.trim() : '',
  };
}

function normalizeRecommendedFilter(
  raw: unknown,
  fallback?: AIFilterRecommendation,
): AIFilterRecommendation | undefined {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : fallback?.name || 'Màu AI',
    reason:
      typeof r.reason === 'string' && r.reason.trim()
        ? r.reason.trim()
        : fallback?.reason || 'Cân bằng sáng & màu tự nhiên.',
    brightness:
      typeof r.brightness === 'number' ? Number(clamp(r.brightness, -0.25, 0.25).toFixed(3)) : 0.04,
    contrast:
      typeof r.contrast === 'number' ? Number(clamp(r.contrast, 0.8, 1.35).toFixed(3)) : 1.06,
    saturation:
      typeof r.saturation === 'number' ? Number(clamp(r.saturation, 0.6, 1.35).toFixed(3)) : 1.04,
    warmth: typeof r.warmth === 'number' ? Number(clamp(r.warmth, -0.2, 0.2).toFixed(3)) : 0.04,
    fade: typeof r.fade === 'number' ? Number(clamp(r.fade, 0, 0.18).toFixed(3)) : 0.03,
  };
}

async function compressFrameForAI(uri: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: 768 });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.65,
    base64: true,
  });
  if (!saved.base64) {
    throw new Error('Không thể nén ảnh để gửi AI phân tích.');
  }
  return saved.base64;
}

function resolveProfile(
  bundle: SkillsBundle,
  profileId?: string | null,
  contextHint?: ContextHint,
): PhotographerProfile {
  if (profileId) return findProfileById(bundle, profileId);
  if (contextHint && contextHint !== 'auto') return findProfileForContext(bundle, contextHint);
  return findProfileById(bundle, null);
}

function buildDemoCoaching(
  profile: PhotographerProfile,
  skillsVersion: string,
  rollDeg: number,
  pitchDeg: number,
  focusPoint?: NormalizedPoint | null,
): AICoachResult {
  const contextHint = profile.contextHint;
  const fx = focusPoint ? clamp(focusPoint.x, 220, 780) : 590;
  const fy = focusPoint ? clamp(focusPoint.y, 240, 760) : 440;
  const halfW = contextHint === 'landscape' ? 430 : 300;
  const halfH = contextHint === 'landscape' ? 420 : 340;

  const demoCrop: NormalizedBox = {
    xmin: Math.round(clamp(fx - halfW, 30, 420)),
    xmax: Math.round(clamp(fx + halfW, 580, 970)),
    ymin: Math.round(clamp(fy - halfH, 40, 380)),
    ymax: Math.round(clamp(fy + halfH, 600, 960)),
  };

  const cropRatio = (demoCrop.xmax - demoCrop.xmin) / 1000;
  const demoZoom = Number(clamp(1 / Math.max(0.45, cropRatio), 1.0, 2.0).toFixed(1));
  const isLevel = Math.abs(rollDeg) <= 1.8;
  const tiltNote = isLevel
    ? 'Độ cân bằng ngang đang đẹp.'
    : `Máy hơi nghiêng ${Math.abs(rollDeg).toFixed(1)}° — xoay lại cho thẳng.`;

  const hasPerson = contextHint !== 'landscape' && contextHint !== 'object_food';
  const rubric: RubricBreakdown = {
    composition: isLevel ? 20 : 16,
    background_clean: 13,
    lighting: 19,
    angle_pose: isLevel ? 19 : 15,
  };
  const totalScore = computeWeightedScore(rubric, profile.rubricWeights);

  const basePoses = {
    auto: [
      { pose_id: 'portrait_3_4_angle', label: 'Nghiêng vai 45°', reason: 'Dễ đẹp với mọi bối cảnh.' },
      { pose_id: 'full_leg_extension', label: 'Kéo chân góc thấp', reason: 'Tối ưu tỉ lệ toàn thân.' },
      { pose_id: 'seated_table_prop', label: 'Ngồi bàn cầm đạo cụ', reason: 'Tự nhiên khi ngồi bàn.' },
    ],
    portrait: [
      { pose_id: 'portrait_3_4_angle', label: 'Nghiêng vai 45°', reason: 'Gọn mặt, dễ bắt sáng.' },
      { pose_id: 'portrait_chin_rest', label: 'Chống cằm tự nhiên', reason: 'Gọn khung bán thân.' },
      { pose_id: 'portrait_over_shoulder', label: 'Ngoái qua vai', reason: 'Tạo chuyển động tự nhiên.' },
    ],
    full_body: [
      { pose_id: 'full_leg_extension', label: 'Kéo chân góc thấp', reason: 'Đôi chân trông dài hơn.' },
      { pose_id: 'full_lean_wall', label: 'Tựa nhẹ tường', reason: 'Thư giãn, không bị cứng.' },
      { pose_id: 'dynamic_walk_candid', label: 'Bước đi tự nhiên', reason: 'Bắt khoảnh khắc sống động.' },
    ],
    group: [
      { pose_id: 'couple_side_lean', label: 'Cặp đôi tựa vai', reason: 'Gắn kết tự nhiên 2 người.' },
      { pose_id: 'group_triangle_3', label: 'Nhóm 3 tam giác', reason: 'Cân đối không che nhau.' },
      { pose_id: 'group_row_4', label: 'Gia đình so le', reason: 'Cao thấp rõ ràng.' },
    ],
    landscape: [
      { pose_id: 'full_wide_scenery', label: 'Nhỏ giữa cảnh rộng', reason: 'Giữ trọn nền đẹp.' },
      { pose_id: 'dynamic_walk_candid', label: 'Bước qua khung', reason: 'Tạo sức sống cho cảnh.' },
      { pose_id: 'full_lean_wall', label: 'Tựa lan can', reason: 'Hợp góc phố, cầu, biển.' },
    ],
    object_food: [
      { pose_id: 'seated_table_prop', label: 'Cầm ly / đạo cụ', reason: 'Thêm tay tạo chiều sâu.' },
      { pose_id: 'portrait_chin_rest', label: 'Chống cằm bên bàn', reason: 'Ghép người cùng món.' },
      { pose_id: 'portrait_3_4_angle', label: 'Nghiêng vai 45°', reason: 'Dễ chuyển sang chân dung.' },
    ],
  }[contextHint];

  return {
    source: 'demo_mode',
    scene_detected: `${profile.name} · Chế độ thử nghiệm`,
    has_person: hasPerson,
    lighting_note: 'Hướng mặt chủ thể về nguồn sáng mềm để nổi khối.',
    one_line_reason: focusPoint
      ? 'Lấy chủ thể bạn vừa chạm làm trung tâm bố cục 1/3.'
      : profile.shortTip,
    recommended_lens: profile.recommendedLens,
    recommended_zoom: demoZoom,
    recommended_angle:
      contextHint === 'full_body'
        ? 'low_angle'
        : contextHint === 'object_food'
          ? 'high_angle'
          : pitchDeg < -35
            ? 'top_down'
            : 'eye_level',
    recommended_angle_label:
      contextHint === 'full_body'
        ? ANGLE_LABELS.low_angle
        : contextHint === 'object_food'
          ? ANGLE_LABELS.high_angle
          : ANGLE_LABELS.eye_level,
    recommended_aperture: profile.recommendedAperture,
    target_pitch_deg: profile.targetPitchDeg,
    best_crop: demoCrop,
    subject_point: { x: Math.round(fx), y: Math.round(fy) },
    clutter_boxes: [{ ymin: 760, xmin: 0, ymax: 980, xmax: 300, label: 'Vùng rìa dễ rối' }],
    composition_score: totalScore,
    rubric,
    rubric_weights: profile.rubricWeights,
    profile_id: profile.id,
    profile_name: profile.name,
    skills_version: skillsVersion,
    rubric_note: `Chấm thử theo tiêu chuẩn ${profile.name}: rìa nền còn rối nên bị trừ.`,
    topic_tip: profile.shortTip,
    recommended_filter: {
      name: 'Sáng trong AI',
      reason: 'Nâng nhẹ sáng & giữ màu tự nhiên.',
      brightness: 0.05,
      contrast: 1.06,
      saturation: 1.04,
      warmth: 0.04,
      fade: 0.03,
    },
    angle_tip: tiltNote,
    composition_tip: 'Canh chủ thể vào khung sáng vừa thu gọn.',
    pose_tip: 'Xoay vai 45° nhẹ và thả lỏng bàn tay.',
    subject_voice_prompt: 'Xoay vai nhẹ sang bên, thả lỏng tay và mỉm cười tự nhiên nhé!',
    avoid_warning: profile.avoid,
    recommended_grid: profile.recommendedGrid,
    suggested_poses: basePoses,
    analyzed_at: new Date().toISOString(),
  };
}

function normalizeGrid(val: unknown): GridMode {
  if (val === 'thirds' || val === 'golden' || val === 'diagonal' || val === 'off') {
    return val;
  }
  return 'thirds';
}

function normalizeAngle(val: unknown): AICoachResult['recommended_angle'] {
  if (
    val === 'low_angle' ||
    val === 'eye_level' ||
    val === 'high_angle' ||
    val === 'top_down' ||
    val === 'over_shoulder'
  ) {
    return val;
  }
  return 'eye_level';
}

export async function analyzeCameraFrame(input: AnalyzeFrameInput): Promise<AICoachResult> {
  const bundle = input.skillsBundle ?? DEFAULT_SKILLS_BUNDLE;
  const profile = resolveProfile(bundle, input.photographerProfileId, input.contextHint);
  const trimmedUrl = input.proxyUrl.trim().replace(/\/+$/, '');

  if (!trimmedUrl) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return buildDemoCoaching(
      profile,
      bundle.version,
      input.rollDeg,
      input.pitchDeg,
      input.focusPoint,
    );
  }

  const imageBase64 = await compressFrameForAI(input.imageUri);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  const topTopics = input.tasteProfile
    ? getTopTopics(input.tasteProfile, 3).map((t) => `${t.topic} (${t.shots} chụp/${t.saved} lưu)`)
    : [];

  try {
    const response = await fetch(`${trimmedUrl}/v1/coach`, {
      method: 'POST',
      headers: buildAiRequestHeaders(input.appKey),
      body: JSON.stringify({
        image_base64: imageBase64,
        mime_type: 'image/jpeg',
        context_hint: input.contextHint,
        photographer_profile_id: profile.id,
        aspect_ratio: input.aspectRatio ?? profile.recommendedRatio,
        desired_aperture: input.desiredAperture ?? profile.recommendedAperture,
        taste_profile: input.tasteProfile
          ? {
              preferred_style: input.tasteProfile.preferredStyle,
              auto_personalize: input.tasteProfile.autoPersonalize,
              top_topics: topTopics,
            }
          : null,
        sensors: {
          roll_deg: input.rollDeg,
          pitch_deg: input.pitchDeg,
        },
        focus_point: input.focusPoint ?? null,
        focus_box: input.focusBox ?? null,
        active_pose_id: input.activePoseId ?? null,
        on_device_vision: input.onDeviceVision ?? null,
        available_poses: buildPoseCandidatesForAI({
          customPoses: input.customPoses,
          onDeviceVision: input.onDeviceVision,
          contextHint: input.contextHint,
          profile,
          activePoseId: input.activePoseId,
          favoritePoseIds: input.favoritePoseIds,
          maxCandidates: 28,
        }),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const isHtml = /^\s*<!doctype html|<html/i.test(errorText);
      let parsedError = '';
      if (!isHtml && errorText.trim().startsWith('{')) {
        try {
          const errObj = JSON.parse(errorText) as { error?: unknown };
          if (typeof errObj.error === 'string') {
            parsedError = errObj.error;
          }
        } catch {
          // Keep raw errorText fallback
        }
      }
      const cleanMessage = isHtml
        ? 'Máy chủ AI tạm quá tải hoặc phản hồi chậm. Vui lòng thử bấm lại nhé.'
        : parsedError || errorText.slice(0, 220) || 'Vui lòng thử lại.';
      if (response.status === 429 && parsedError) {
        throw new Error(parsedError);
      }
      throw new Error(`Máy chủ AI trả lỗi (${response.status}): ${cleanMessage}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    const allPoses: PoseTemplate[] = [...(input.customPoses ?? []), ...POSE_CATALOG];
    const validPoseIds = new Set(allPoses.map((p) => p.id));
    const rawPoses = Array.isArray(data.suggested_poses) ? data.suggested_poses : [];
    const suggestedPoses = rawPoses
      .filter(
        (item): item is { pose_id: string; label?: string; reason?: string } =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as { pose_id?: unknown }).pose_id === 'string' &&
          validPoseIds.has((item as { pose_id: string }).pose_id),
      )
      .slice(0, 3)
      .map((item) => {
        const match = allPoses.find((p) => p.id === item.pose_id);
        return {
          pose_id: item.pose_id,
          label: item.label || match?.name || item.pose_id,
          reason: item.reason || match?.shortTip || '',
        };
      });

    const fallback = buildDemoCoaching(
      profile,
      bundle.version,
      input.rollDeg,
      input.pitchDeg,
      input.focusPoint,
    );

    const angle = normalizeAngle(data.recommended_angle);
    const lens =
      data.recommended_lens === '0.5x' ||
      data.recommended_lens === '1x' ||
      data.recommended_lens === '2x' ||
      data.recommended_lens === '3x' ||
      data.recommended_lens === '5x'
        ? data.recommended_lens
        : profile.recommendedLens;

    const bestCrop = normalizeBox(data.best_crop, fallback.best_crop);
    const cropCenterX = (bestCrop.xmin + bestCrop.xmax) / 2;
    const cropCenterY = (bestCrop.ymin + bestCrop.ymax) / 2;
    const subjectPoint = normalizePoint(data.subject_point, {
      x: Math.round(cropCenterX),
      y: Math.round(cropCenterY),
    });

    const rawClutter = Array.isArray(data.clutter_boxes) ? data.clutter_boxes : [];
    const clutterBoxes = rawClutter
      .slice(0, 2)
      .map((box) => normalizeBox(box, { ymin: 0, xmin: 0, ymax: 0, xmax: 0 }))
      .filter((box) => box.ymax - box.ymin >= 120 && box.xmax - box.xmin >= 120);

    const cropSpan = Math.max(
      (bestCrop.xmax - bestCrop.xmin) / 1000,
      (bestCrop.ymax - bestCrop.ymin) / 1000,
    );
    const derivedZoom =
      lens === '0.5x' && cropSpan >= 0.92
        ? 0.5
        : clamp(1 / Math.max(0.22, cropSpan), 1.0, 5.0);

    let recommendedZoom =
      typeof data.recommended_zoom === 'number'
        ? Number(clamp(data.recommended_zoom, 0.5, 5.0).toFixed(2))
        : Number(derivedZoom.toFixed(2));

    // Only lift a timid recommended_zoom toward derivedZoom when best_crop is a realistic subject-safe crop
    if (cropSpan >= 0.22 && cropSpan < 0.78 && recommendedZoom < derivedZoom - 0.25) {
      recommendedZoom = Number(derivedZoom.toFixed(2));
    }

    let targetPitchDeg =
      typeof data.target_pitch_deg === 'number'
        ? Math.round(clamp(data.target_pitch_deg, -90, 45))
        : profile.targetPitchDeg;
    if (angle === 'top_down' && targetPitchDeg > -55) {
      targetPitchDeg = input.pitchDeg <= -55 ? input.pitchDeg : -78;
    } else if (angle === 'high_angle' && targetPitchDeg > -18) {
      targetPitchDeg = input.pitchDeg <= -20 ? Math.max(-50, input.pitchDeg) : -35;
    } else if (angle === 'low_angle' && targetPitchDeg < 6) {
      targetPitchDeg = 12;
    }

    const rubric = normalizeRubric(data.rubric);
    const weights = normalizeRubric(data.rubric_weights) ?? profile.rubricWeights;
    const compositionScore = rubric
      ? computeWeightedScore(rubric, weights)
      : typeof data.composition_score === 'number'
        ? Math.max(0, Math.min(100, Math.round(data.composition_score)))
        : 70;

    return {
      source: 'cloud_ai',
      scene_detected: String(data.scene_detected ?? profile.sceneLabel),
      has_person: typeof data.has_person === 'boolean' ? data.has_person : true,
      lighting_note: String(data.lighting_note ?? 'Chú ý hướng sáng chính chiếu vào chủ thể.'),
      one_line_reason: String(
        data.one_line_reason ?? data.composition_tip ?? 'Bố cục gọn gàng, chủ thể nổi bật.',
      ),
      recommended_lens: lens,
      recommended_zoom: recommendedZoom,
      recommended_angle: angle,
      recommended_angle_label:
        typeof data.recommended_angle_label === 'string'
          ? data.recommended_angle_label
          : ANGLE_LABELS[angle],
      recommended_aperture: normalizeAperture(
        data.recommended_aperture,
        profile.recommendedAperture,
      ),
      target_pitch_deg: targetPitchDeg,
      best_crop: bestCrop,
      subject_point: subjectPoint,
      clutter_boxes: clutterBoxes,
      composition_score: compositionScore,
      rubric,
      rubric_weights: weights,
      profile_id: typeof data.profile_id === 'string' ? data.profile_id : profile.id,
      profile_name: typeof data.profile_name === 'string' ? data.profile_name : profile.name,
      skills_version:
        typeof data.skills_version === 'string' ? data.skills_version : bundle.version,
      rubric_note: typeof data.rubric_note === 'string' ? data.rubric_note : undefined,
      scoring_debug: normalizeScoringDebug(data.scoring_debug),
      topic_tip: typeof data.topic_tip === 'string' ? data.topic_tip : profile.shortTip,
      recommended_filter: normalizeRecommendedFilter(
        data.recommended_filter,
        fallback.recommended_filter,
      ),
      angle_tip: String(data.angle_tip ?? 'Giữ máy ổn định và căn thẳng đường chân trời.'),
      composition_tip: String(data.composition_tip ?? 'Đặt điểm nhấn chính gần giao điểm 1/3.'),
      pose_tip: String(data.pose_tip ?? 'Xoay nhẹ góc nghiêng tự nhiên và thả lỏng vai.'),
      subject_voice_prompt: String(
        data.subject_voice_prompt ?? 'Thả lỏng vai và nhìn lệch nhẹ khỏi ống kính nhé.',
      ),
      avoid_warning: String(data.avoid_warning ?? profile.avoid),
      recommended_grid: normalizeGrid(data.recommended_grid),
      suggested_poses: suggestedPoses.length > 0 ? suggestedPoses : fallback.suggested_poses,
      analyzed_at: new Date().toISOString(),
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('cancel'))
    ) {
      throw new Error('Kết nối AI bị gián đoạn hoặc quá 30 giây. Vui lòng bấm Quét lại.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export interface GeneratedPoseGuide {
  suggestedName: string;
  category:
    | 'portrait'
    | 'full_body'
    | 'seated'
    | 'cafe'
    | 'travel'
    | 'couple'
    | 'group'
    | 'dynamic';
  tags: string[];
  shortTip: string;
  steps: string[];
  modelUsed?: string;
}

const VALID_POSE_CATEGORIES = new Set<GeneratedPoseGuide['category']>([
  'portrait',
  'full_body',
  'seated',
  'cafe',
  'travel',
  'couple',
  'group',
  'dynamic',
]);

/**
 * Calls POST /v1/pose-guide (Gemini Flash standard) once during pose authoring
 * to generate a natural pose name, category, #tags, shortTip, and 3-step instructions.
 */
export async function generatePoseGuideWithAI(params: {
  imageUri: string;
  proxyUrl: string;
  personCount: number;
  suggestedCategory?: string;
  existingTags?: string[];
  appKey?: string;
}): Promise<GeneratedPoseGuide> {
  const trimmedUrl = params.proxyUrl.trim().replace(/\/+$/, '');
  if (!trimmedUrl) {
    throw new Error('Chưa cấu hình URL Cloudflare Worker trong tab "Tôi".');
  }

  const imageBase64 = await compressFrameForAI(params.imageUri);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 28000);

  try {
    const response = await fetch(`${trimmedUrl}/v1/pose-guide`, {
      method: 'POST',
      headers: buildAiRequestHeaders(params.appKey),
      body: JSON.stringify({
        image_base64: imageBase64,
        mime_type: 'image/jpeg',
        person_count: params.personCount,
        suggested_category: params.suggestedCategory,
        existing_tags: (params.existingTags ?? []).slice(0, 20),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      let parsedError = '';
      if (errorText.trim().startsWith('{')) {
        try {
          const errObj = JSON.parse(errorText) as { error?: unknown };
          if (typeof errObj.error === 'string') parsedError = errObj.error;
        } catch {
          // ignore
        }
      }
      if (response.status === 404) {
        throw new Error(
          'Worker chưa cập nhật endpoint /v1/pose-guide. Vui lòng chạy `npx wrangler deploy`.',
        );
      }
      throw new Error(
        parsedError || `Máy chủ AI trả lỗi (${response.status}). Vui lòng thử lại.`,
      );
    }

    const data = (await response.json()) as Record<string, unknown>;
    const rawCat = String(data.category ?? '') as GeneratedPoseGuide['category'];
    const category = VALID_POSE_CATEGORIES.has(rawCat)
      ? rawCat
      : VALID_POSE_CATEGORIES.has(params.suggestedCategory as GeneratedPoseGuide['category'])
        ? (params.suggestedCategory as GeneratedPoseGuide['category'])
        : 'portrait';

    const steps = Array.isArray(data.steps)
      ? data.steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
      : [];
    const tags = Array.isArray(data.tags)
      ? data.tags
          .map((t) => String(t).replace(/^#+/, '').trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];

    return {
      suggestedName: typeof data.suggestedName === 'string' ? data.suggestedName.trim() : '',
      category,
      tags,
      shortTip: typeof data.shortTip === 'string' ? data.shortTip.trim() : '',
      steps,
      modelUsed: typeof data.model_used === 'string' ? data.model_used : undefined,
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('cancel'))
    ) {
      throw new Error('Kết nối AI quá 28 giây. Vui lòng thử lại.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function lensToZoomMultiplier(lens: ReferenceRecipeResult['recommendedLens']): number {
  if (lens === '0.5x') return 0.5;
  if (lens === '2x') return 2.0;
  if (lens === '3x') return 3.0;
  return 1.0;
}

/**
 * Calls POST /v1/reference-recipe (Cloud flash-lite) to extract lens, aperture,
 * pitch angle, grid, tips, and reference color filter parameters from a sample photo.
 */
export async function analyzeReferencePhotoRecipe(params: {
  imageUri: string;
  proxyUrl: string;
  appKey?: string;
}): Promise<ReferenceRecipeResult> {
  const trimmedUrl = params.proxyUrl.trim().replace(/\/+$/, '');
  if (!trimmedUrl) {
    throw new Error('Chưa cấu hình URL Cloudflare Worker trong tab "Tôi".');
  }

  const imageBase64 = await compressFrameForAI(params.imageUri);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 24000);

  try {
    const response = await fetch(`${trimmedUrl}/v1/reference-recipe`, {
      method: 'POST',
      headers: buildAiRequestHeaders(params.appKey),
      body: JSON.stringify({
        image_base64: imageBase64,
        mime_type: 'image/jpeg',
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      let parsedError = '';
      if (errorText.trim().startsWith('{')) {
        try {
          const errObj = JSON.parse(errorText) as { error?: unknown };
          if (typeof errObj.error === 'string') parsedError = errObj.error;
        } catch {
          // ignore
        }
      }
      if (response.status === 404) {
        throw new Error(
          'Worker chưa cập nhật endpoint /v1/reference-recipe. Vui lòng chạy `npx wrangler deploy`.',
        );
      }
      throw new Error(
        parsedError || `Máy chủ AI trả lỗi (${response.status}). Vui lòng thử lại.`,
      );
    }

    const data = (await response.json()) as Record<string, unknown>;
    const rawLens = String(data.recommendedLens ?? '1x');
    const recommendedLens: ReferenceRecipeResult['recommendedLens'] =
      rawLens === '0.5x' || rawLens === '2x' || rawLens === '3x' ? rawLens : '1x';
    const recommendedAperture = normalizeAperture(data.recommendedAperture, 'f2.8');
    const rawGrid = String(data.recommendedGrid ?? 'thirds');
    const recommendedGrid: GridMode =
      rawGrid === 'thirds' || rawGrid === 'golden' || rawGrid === 'diagonal' || rawGrid === 'off'
        ? rawGrid
        : 'thirds';
    const targetPitchDeg =
      typeof data.targetPitchDeg === 'number' && Number.isFinite(data.targetPitchDeg)
        ? Math.round(clamp(data.targetPitchDeg, -35, 35))
        : 0;
    const rawFilter = (data.filterParams ?? {}) as Record<string, unknown>;

    return {
      sceneName:
        typeof data.sceneName === 'string' && data.sceneName.trim()
          ? data.sceneName.trim()
          : 'Theo ảnh mẫu',
      recommendedLens,
      recommendedAperture,
      targetPitchDeg,
      recommendedGrid,
      subjectBox: normalizeBox(data.subjectBox, { xmin: 220, ymin: 120, xmax: 780, ymax: 920 }),
      lightingTip: typeof data.lightingTip === 'string' ? data.lightingTip.trim() : '',
      poseTip: typeof data.poseTip === 'string' ? data.poseTip.trim() : '',
      steps: Array.isArray(data.steps)
        ? data.steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
        : undefined,
      tags: Array.isArray(data.tags)
        ? data.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 6)
        : undefined,
      filterLabel:
        typeof data.filterLabel === 'string' && data.filterLabel.trim()
          ? data.filterLabel.trim()
          : 'Tông ảnh mẫu',
      filterParams: {
        warmth: typeof rawFilter.warmth === 'number' ? clamp(rawFilter.warmth, -0.3, 0.3) : 0,
        exposure: typeof rawFilter.exposure === 'number' ? clamp(rawFilter.exposure, -0.25, 0.25) : 0,
        contrast: typeof rawFilter.contrast === 'number' ? clamp(rawFilter.contrast, 0.85, 1.25) : 1,
        saturation:
          typeof rawFilter.saturation === 'number' ? clamp(rawFilter.saturation, 0.75, 1.25) : 1,
        fade: typeof rawFilter.fade === 'number' ? clamp(rawFilter.fade, 0, 0.18) : 0,
        tint: typeof rawFilter.tint === 'number' ? clamp(rawFilter.tint, -0.12, 0.12) : 0,
      },
      modelUsed: typeof data.model_used === 'string' ? data.model_used : undefined,
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('cancel'))
    ) {
      throw new Error('Kết nối AI quá 24 giây. Vui lòng thử lại.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Builds an ActiveShotRecipe combining Cloud reference analysis with an optional
 * 1:1 on-device extracted pose overlay.
 */
export function buildRecipeFromReference(params: {
  recipe: ReferenceRecipeResult;
  poseId: string | null;
  poseLabel?: string;
}): ActiveShotRecipe {
  const { recipe, poseId, poseLabel } = params;
  return {
    source: 'reference_match',
    sceneName: recipe.sceneName,
    poseId,
    poseLabel: poseLabel ?? recipe.sceneName,
    recommendedLens: recipe.recommendedLens,
    recommendedZoom: lensToZoomMultiplier(recipe.recommendedLens),
    recommendedAperture: recipe.recommendedAperture,
    recommendedGrid: recipe.recommendedGrid,
    targetPitchDeg: recipe.targetPitchDeg,
    lightingTip: recipe.lightingTip,
    poseTip: recipe.poseTip,
    filterRecommendation: {
      name: recipe.filterLabel || 'Tông ảnh mẫu',
      reason: `Lấy tông tham chiếu từ "${recipe.sceneName}"`,
      brightness: clamp(recipe.filterParams.exposure, -0.25, 0.25),
      contrast: clamp(recipe.filterParams.contrast, 0.8, 1.35),
      saturation: clamp(recipe.filterParams.saturation, 0.6, 1.35),
      warmth: clamp(recipe.filterParams.warmth, -0.2, 0.2),
      fade: clamp(recipe.filterParams.fade, 0, 0.18),
    },
    createdAt: new Date().toISOString(),
  };
}
