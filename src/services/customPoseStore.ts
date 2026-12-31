import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { PoseCategory, PoseJointPath, PoseRenderMode, PoseTemplate } from '../types';

const CUSTOM_POSES_KEY = '@shotcoachai/custom_poses_v1';
const FAVORITE_POSES_KEY = '@shotcoachai/favorite_poses_v1';

function getCustomPosesDir(): Directory {
  const dir = new Directory(Paths.document, 'custom_poses');
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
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
    await src.copy(dest);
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

function normalizeExistingUri(uri?: string): string | undefined {
  if (!uri) return undefined;
  try {
    return new File(uri).exists ? uri : undefined;
  } catch {
    return undefined;
  }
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
      demoUri: normalizeExistingUri(pose.demoUri),
      cutoutUri: normalizeExistingUri(pose.cutoutUri),
      silhouetteUri: normalizeExistingUri(pose.silhouetteUri),
      sketchUri: normalizeExistingUri(pose.sketchUri),
    }));
  } catch {
    return [];
  }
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
  defaultRenderMode: PoseRenderMode;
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

  const newPose: PoseTemplate = {
    id,
    name: params.name.trim() || 'Dáng tự thêm',
    shortTip: params.shortTip.trim() || 'Căn theo khung và thả lỏng tự nhiên.',
    category: params.category,
    peopleCount: peopleLabel,
    personCount: count,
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
    defaultRenderMode: params.defaultRenderMode,
    createdAt: new Date().toISOString(),
  };

  const current = await loadCustomPoses();
  const next = [newPose, ...current];
  await AsyncStorage.setItem(CUSTOM_POSES_KEY, JSON.stringify(next));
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
