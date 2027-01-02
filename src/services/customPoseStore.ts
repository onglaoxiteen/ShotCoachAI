import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { PoseCategory, PoseJointPath, PoseRenderMode, PoseTemplate } from '../types';

const CUSTOM_POSES_KEY = '@shotcoachai/custom_poses_v1';
const FAVORITE_POSES_KEY = '@shotcoachai/favorite_poses_v1';
const POSE_TAGS_KEY = '@shotcoachai/custom_pose_tags_v1';

export const DEFAULT_SUGGESTED_TAGS: string[] = [
  'áo dài',
  'cafe',
  'biển',
  'dạo phố',
  'ngồi ghế',
  'đứng 1/3',
  'cầm hoa',
  'cầm ly',
  'quay lưng',
  'nghiêng mặt',
  'nắng',
  'ban đêm',
];

function getCustomPosesDir(): Directory {
  const dir = new Directory(Paths.document, 'custom_poses');
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').replace(/^#+/, '');
}

export function mergeUniqueTags(...lists: Array<string[] | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const cleaned = normalizeTag(raw);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(cleaned);
      }
    }
  }
  return result;
}

async function copyAssetIfPresent(
  tempUri: string | undefined,
  destName: string,
): Promise<string | undefined> {
  if (!tempUri) return undefined;
  try {
    const dir = getCustomPosesDir();
    const dest = new File(dir, destName);
    const src = new File(tempUri);
    if (!src.exists) return undefined;
    await src.copy(dest, { overwrite: true });
    return dest.uri;
  } catch {
    return tempUri;
  }
}

function deleteAssetQuietly(uri?: string): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) {
      f.delete();
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Re-resolves stored asset URIs against the current Documents/custom_poses directory
 * so iOS container UUID changes (e.g. reinstalling an updated IPA via SideStore)
 * never break saved demo, cutout, silhouette, or sketch images.
 */
function normalizeExistingUri(uri?: string): string | undefined {
  if (!uri) return undefined;
  try {
    if (new File(uri).exists) return uri;
  } catch {
    // Fall through to filename re-resolution
  }
  try {
    const fileName = uri.split('/').pop()?.split('?')[0];
    if (fileName) {
      const relocated = new File(getCustomPosesDir(), fileName);
      if (relocated.exists) {
        return relocated.uri;
      }
    }
  } catch {
    // Ignore
  }
  return undefined;
}

export async function loadCustomPoses(): Promise<PoseTemplate[]> {
  try {
    const raw = await AsyncStorage.getItem(CUSTOM_POSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PoseTemplate[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((pose) => ({
      ...pose,
      isCustom: true,
      tags: Array.isArray(pose.tags) ? mergeUniqueTags(pose.tags) : [],
      demoUri: normalizeExistingUri(pose.demoUri),
      cutoutUri: normalizeExistingUri(pose.cutoutUri),
      silhouetteUri: normalizeExistingUri(pose.silhouetteUri),
      sketchUri: normalizeExistingUri(pose.sketchUri),
    }));
  } catch {
    return [];
  }
}

export async function loadPoseTags(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(POSE_TAGS_KEY);
    const saved = raw ? (JSON.parse(raw) as unknown) : [];
    const validSaved = Array.isArray(saved)
      ? saved.filter((x): x is string => typeof x === 'string')
      : [];
    return mergeUniqueTags(validSaved, DEFAULT_SUGGESTED_TAGS);
  } catch {
    return [...DEFAULT_SUGGESTED_TAGS];
  }
}

export async function savePoseTags(tags: string[]): Promise<string[]> {
  const cleaned = mergeUniqueTags(tags, DEFAULT_SUGGESTED_TAGS);
  try {
    await AsyncStorage.setItem(POSE_TAGS_KEY, JSON.stringify(cleaned));
  } catch {
    // Non-fatal
  }
  return cleaned;
}

export async function saveCustomPose(params: {
  name: string;
  shortTip: string;
  category: Exclude<PoseCategory, 'all'>;
  personCount: number;
  imageAspect?: number;
  demoTempUri?: string;
  cutoutTempUri?: string;
  silhouetteTempUri?: string;
  sketchTempUri?: string;
  anglesShapes: PoseJointPath[];
  formationShapes: PoseJointPath[];
  previewAnglesShapes?: PoseJointPath[];
  previewFormationShapes?: PoseJointPath[];
  previewViewBoxW?: number;
  previewViewBoxH?: number;
  defaultRenderMode: PoseRenderMode;
  tags?: string[];
  steps?: string[];
}): Promise<PoseTemplate> {
  const id = `pose_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const [demoUri, cutoutUri, silhouetteUri, sketchUri] = await Promise.all([
    copyAssetIfPresent(params.demoTempUri, `${id}_demo.jpg`),
    copyAssetIfPresent(params.cutoutTempUri, `${id}_cutout.png`),
    copyAssetIfPresent(params.silhouetteTempUri, `${id}_sil.png`),
    copyAssetIfPresent(params.sketchTempUri, `${id}_sketch.png`),
  ]);

  const count = Math.max(0, params.personCount);
  const peopleLabel =
    count === 0 ? 'Mẫu ảnh' : count === 1 ? '1 người' : count === 2 ? '2 người' : `${count} người`;

  const fallbackShapes =
    params.defaultRenderMode === 'formation' && params.formationShapes.length > 0
      ? params.formationShapes
      : params.anglesShapes.length > 0
        ? params.anglesShapes
        : params.formationShapes;

  const cleanTags = mergeUniqueTags(params.tags);
  const cleanSteps = (params.steps ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 5);

  const newPose: PoseTemplate = {
    id,
    name: params.name.trim() || 'Dáng tự thêm',
    shortTip: params.shortTip.trim() || 'Căn theo khung và thả lỏng tự nhiên.',
    category: params.category,
    peopleCount: peopleLabel,
    personCount: count,
    tags: cleanTags,
    steps: cleanSteps.length > 0 ? cleanSteps : undefined,
    recommendedLens: params.category === 'portrait' || params.category === 'cafe' ? '2x' : '1x',
    recommendedAngle: params.category === 'full_body' ? 'low_angle' : 'eye_level',
    shapes: fallbackShapes,
    isCustom: true,
    demoUri,
    cutoutUri,
    silhouetteUri,
    sketchUri,
    imageAspect: params.imageAspect,
    anglesShapes: params.anglesShapes,
    formationShapes: params.formationShapes,
    previewAnglesShapes: params.previewAnglesShapes,
    previewFormationShapes: params.previewFormationShapes,
    previewViewBoxW: params.previewViewBoxW,
    previewViewBoxH: params.previewViewBoxH,
    defaultRenderMode: params.defaultRenderMode,
    createdAt: new Date().toISOString(),
  };

  const current = await loadCustomPoses();
  const next = [newPose, ...current];
  await AsyncStorage.setItem(CUSTOM_POSES_KEY, JSON.stringify(next));

  // Auto-persist any brand-new tags so future poses can reuse them with 1 tap
  if (cleanTags.length > 0) {
    const existingTags = await loadPoseTags();
    await savePoseTags(mergeUniqueTags(cleanTags, existingTags));
  }

  return newPose;
}

export async function deleteCustomPose(id: string): Promise<PoseTemplate[]> {
  const current = await loadCustomPoses();
  const target = current.find((p) => p.id === id);
  if (target) {
    deleteAssetQuietly(target.demoUri);
    deleteAssetQuietly(target.cutoutUri);
    deleteAssetQuietly(target.silhouetteUri);
    deleteAssetQuietly(target.sketchUri);
  }
  const next = current.filter((p) => p.id !== id);
  await AsyncStorage.setItem(CUSTOM_POSES_KEY, JSON.stringify(next));
  return next;
}

export async function loadFavoritePoseIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(FAVORITE_POSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveFavoritePoseIds(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(FAVORITE_POSES_KEY, JSON.stringify(ids));
  } catch {
    // Non-fatal
  }
}

export function getAvailableRenderModes(pose: PoseTemplate): PoseRenderMode[] {
  if (!pose.isCustom) return [];
  const modes: PoseRenderMode[] = [];
  if (pose.silhouetteUri) modes.push('silhouette');
  if (pose.sketchUri) modes.push('sketch');
  if (pose.anglesShapes && pose.anglesShapes.length > 0) modes.push('angles');
  if (pose.formationShapes && pose.formationShapes.length > 0) modes.push('formation');
  return modes;
}

export function resolveEffectiveRenderMode(
  pose: PoseTemplate,
  override?: PoseRenderMode | null,
): PoseRenderMode {
  const available = getAvailableRenderModes(pose);
  if (override && available.includes(override)) return override;
  if (pose.defaultRenderMode && available.includes(pose.defaultRenderMode)) {
    return pose.defaultRenderMode;
  }
  return available[0] ?? 'angles';
}

export const POSE_RENDER_MODE_LABELS: Record<PoseRenderMode, string> = {
  silhouette: 'Viền dáng',
  sketch: 'Sketch',
  angles: 'Đường góc',
  formation: 'Đội hình',
};

export interface PosePackPayload {
  schemaVersion: 1;
  packName: string;
  exportedAt: string;
  poses: PoseTemplate[];
}

const VALID_PACK_CATEGORIES = new Set<Exclude<PoseCategory, 'all'>>([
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
 * Exports custom poses into a portable Pose Pack JSON string (vectors + #tags + steps[] + metadata),
 * stripping device-local file:// URIs so packs can be shared cleanly between iPhones.
 */
export function serializePosePack(
  poses: PoseTemplate[],
  packName = 'ShotCoach AI Pose Pack',
): string {
  const portablePoses: PoseTemplate[] = poses.map((p) => ({
    id: p.id,
    name: p.name,
    shortTip: p.shortTip,
    category: p.category,
    peopleCount: p.peopleCount,
    personCount: p.personCount,
    tags: mergeUniqueTags(p.tags),
    steps: Array.isArray(p.steps)
      ? p.steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
      : undefined,
    recommendedLens: p.recommendedLens,
    recommendedAngle: p.recommendedAngle,
    shapes: p.shapes ?? [],
    isCustom: true,
    imageAspect: p.imageAspect,
    anglesShapes: p.anglesShapes,
    formationShapes: p.formationShapes,
    previewAnglesShapes: p.previewAnglesShapes,
    previewFormationShapes: p.previewFormationShapes,
    previewViewBoxW: p.previewViewBoxW,
    previewViewBoxH: p.previewViewBoxH,
    defaultRenderMode: p.defaultRenderMode === 'angles' || p.defaultRenderMode === 'formation'
      ? p.defaultRenderMode
      : 'angles',
    createdAt: p.createdAt,
  }));

  const payload: PosePackPayload = {
    schemaVersion: 1,
    packName: packName.trim() || 'ShotCoach AI Pose Pack',
    exportedAt: new Date().toISOString(),
    poses: portablePoses,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates a Pose Pack JSON string (accepts either a full PosePackPayload object
 * or a raw PoseTemplate array). Preserves steps[], tags[], and vector shapes.
 */
export function parsePosePackJson(rawJson: string): PoseTemplate[] {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    throw new Error('Nội dung JSON trống. Vui lòng dán Pose Pack JSON hợp lệ.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('JSON không hợp lệ. Vui lòng kiểm tra dấu ngoặc hoặc dấu phẩy.');
  }

  const rawList: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { poses?: unknown }).poses)
      ? (parsed as { poses: unknown[] }).poses
      : null;

  if (!rawList || rawList.length === 0) {
    throw new Error('Không tìm thấy danh sách "poses" trong gói JSON.');
  }

  const out: PoseTemplate[] = [];
  rawList.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!rawName) return;

    const rawCat = String(obj.category ?? 'portrait') as Exclude<PoseCategory, 'all'>;
    const category = VALID_PACK_CATEGORIES.has(rawCat) ? rawCat : 'portrait';
    const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const id = rawId.startsWith('pose_custom_')
      ? rawId
      : `pose_custom_pack_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;

    const rawPersonCount =
      typeof obj.personCount === 'number' && Number.isFinite(obj.personCount)
        ? Math.max(0, Math.round(obj.personCount))
        : 1;
    const peopleCount =
      typeof obj.peopleCount === 'string' && obj.peopleCount.trim()
        ? obj.peopleCount.trim()
        : rawPersonCount === 0
          ? 'Mẫu ảnh'
          : `${rawPersonCount} người`;

    const tags = Array.isArray(obj.tags)
      ? mergeUniqueTags(obj.tags.map((t) => String(t)))
      : [];
    const steps = Array.isArray(obj.steps)
      ? obj.steps
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 5)
      : undefined;

    const shapes = Array.isArray(obj.shapes) ? (obj.shapes as PoseJointPath[]) : [];
    const anglesShapes = Array.isArray(obj.anglesShapes)
      ? (obj.anglesShapes as PoseJointPath[])
      : undefined;
    const formationShapes = Array.isArray(obj.formationShapes)
      ? (obj.formationShapes as PoseJointPath[])
      : undefined;
    const previewAnglesShapes = Array.isArray(obj.previewAnglesShapes)
      ? (obj.previewAnglesShapes as PoseJointPath[])
      : undefined;
    const previewFormationShapes = Array.isArray(obj.previewFormationShapes)
      ? (obj.previewFormationShapes as PoseJointPath[])
      : undefined;

    out.push({
      id,
      name: rawName,
      shortTip:
        typeof obj.shortTip === 'string' && obj.shortTip.trim()
          ? obj.shortTip.trim()
          : 'Căn theo khung và thả lỏng tự nhiên.',
      category,
      peopleCount,
      personCount: rawPersonCount,
      tags,
      steps: steps && steps.length > 0 ? steps : undefined,
      recommendedLens:
        obj.recommendedLens === '0.5x' ||
        obj.recommendedLens === '1x' ||
        obj.recommendedLens === '2x' ||
        obj.recommendedLens === '3x'
          ? obj.recommendedLens
          : '1x',
      recommendedAngle:
        obj.recommendedAngle === 'low_angle' ||
        obj.recommendedAngle === 'eye_level' ||
        obj.recommendedAngle === 'high_angle' ||
        obj.recommendedAngle === 'top_down' ||
        obj.recommendedAngle === 'over_shoulder'
          ? obj.recommendedAngle
          : 'eye_level',
      shapes: shapes.length > 0 ? shapes : anglesShapes ?? formationShapes ?? [],
      isCustom: true,
      imageAspect:
        typeof obj.imageAspect === 'number' && obj.imageAspect > 0.2
          ? obj.imageAspect
          : undefined,
      anglesShapes,
      formationShapes,
      previewAnglesShapes,
      previewFormationShapes,
      previewViewBoxW:
        typeof obj.previewViewBoxW === 'number' ? obj.previewViewBoxW : undefined,
      previewViewBoxH:
        typeof obj.previewViewBoxH === 'number' ? obj.previewViewBoxH : undefined,
      defaultRenderMode:
        obj.defaultRenderMode === 'formation' ? 'formation' : 'angles',
      createdAt:
        typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    });
  });

  if (out.length === 0) {
    throw new Error('Không có dáng hợp lệ nào trong Pose Pack JSON.');
  }

  return out;
}

export async function importPosePack(rawJson: string): Promise<{
  importedCount: number;
  poses: PoseTemplate[];
}> {
  const incoming = parsePosePackJson(rawJson);
  const current = await loadCustomPoses();
  const byId = new Map<string, PoseTemplate>();
  for (const p of current) {
    byId.set(p.id, p);
  }
  let importedCount = 0;
  for (const p of incoming) {
    if (!byId.has(p.id)) {
      importedCount += 1;
    }
    byId.set(p.id, p);
  }
  const next = Array.from(byId.values());
  await AsyncStorage.setItem(CUSTOM_POSES_KEY, JSON.stringify(next));

  const incomingTags = incoming.flatMap((p) => p.tags ?? []);
  if (incomingTags.length > 0) {
    const existingTags = await loadPoseTags();
    await savePoseTags(mergeUniqueTags(incomingTags, existingTags));
  }

  return { importedCount, poses: next };
}
