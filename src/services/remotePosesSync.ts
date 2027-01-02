import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { PoseTemplate } from '../types';

const REMOTE_POSES_CACHE_KEY = '@shotcoachai/remote_poses_v1';
const REMOTE_POSES_SYNCED_AT_KEY = '@shotcoachai/remote_poses_synced_at_v1';

export interface RemotePoseTemplate extends PoseTemplate {
  accessLevel?: 'public' | 'vip' | 'hidden';
  isActive?: boolean;
  sortOrder?: number;
  isRemote?: boolean;
}

function getRemotePosesDir(): Directory {
  const dir = new Directory(Paths.document, 'remote_poses');
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

/**
 * Re-resolves a cached remote pose image URI against the current sandbox Documents/remote_poses
 * directory so SideStore IPA reinstalls (rotating container UUID) never break offline thumbnails.
 */
function reResolveRemoteAssetUri(rawUri?: string): string | undefined {
  if (!rawUri) return undefined;
  if (/^https?:\/\//i.test(rawUri)) return rawUri;
  try {
    if (new File(rawUri).exists) return rawUri;
  } catch {
    // Fall through to filename re-resolution
  }
  const marker = '/remote_poses/';
  const idx = rawUri.lastIndexOf(marker);
  if (idx >= 0) {
    const filename = rawUri.slice(idx + marker.length).split('?')[0];
    if (filename) {
      try {
        const candidate = new File(getRemotePosesDir(), filename);
        if (candidate.exists) return candidate.uri;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

async function cacheRemoteAssetLocally(
  remoteUrl: string | undefined,
  poseId: string,
  suffix: string,
  existingLocalUri?: string,
): Promise<string | undefined> {
  if (!remoteUrl) return undefined;
  const safeId = poseId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'pose';
  const destFile = new File(getRemotePosesDir(), `${safeId}_${suffix}`);

  // If already downloaded locally on this device, reuse immediately
  const resolvedExisting = reResolveRemoteAssetUri(existingLocalUri);
  if (resolvedExisting && !/^https?:\/\//i.test(resolvedExisting)) {
    return resolvedExisting;
  }
  try {
    if (destFile.exists) return destFile.uri;
  } catch {
    // Continue to download
  }

  if (!/^https?:\/\//i.test(remoteUrl)) return remoteUrl;

  try {
    const downloaded = await File.downloadFileAsync(remoteUrl, destFile, {
      idempotent: true,
    });
    return downloaded.uri;
  } catch {
    // Fall back to remote URL so UI still has a valid source when online later
    return remoteUrl;
  }
}

export async function hasSyncedRemotePoses(): Promise<boolean> {
  try {
    const ts = await AsyncStorage.getItem(REMOTE_POSES_SYNCED_AT_KEY);
    return Boolean(ts);
  } catch {
    return false;
  }
}

export async function loadCachedRemotePoses(): Promise<RemotePoseTemplate[]> {
  try {
    const raw = await AsyncStorage.getItem(REMOTE_POSES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as RemotePoseTemplate[]).map((p) => ({
      ...p,
      demoUri: reResolveRemoteAssetUri(p.demoUri),
      silhouetteUri: reResolveRemoteAssetUri(p.silhouetteUri),
      sketchUri: reResolveRemoteAssetUri(p.sketchUri),
    }));
  } catch {
    return [];
  }
}

/**
 * Fetches published Admin poses from GET /v1/poses (Cloudflare D1 + R2 asset URLs),
 * downloads all images locally into Documents/remote_poses/ for 100% offline, 0-latency use,
 * and caches metadata + local URIs in AsyncStorage.
 */
export async function syncRemotePoses(
  proxyUrl: string,
  options?: { includeVip?: boolean; forceRedownload?: boolean },
): Promise<{
  poses: RemotePoseTemplate[];
  d1Connected: boolean;
  r2Connected: boolean;
}> {
  const base = proxyUrl.trim().replace(/\/+$/, '');
  if (!base) {
    return { poses: [], d1Connected: false, r2Connected: false };
  }

  const query = options?.includeVip ? '?include_vip=1' : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(`${base}/v1/poses${query}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      poses?: unknown;
      d1Connected?: boolean;
      r2Connected?: boolean;
    };
    const rawPoses = Array.isArray(data.poses)
      ? (data.poses as RemotePoseTemplate[]).filter(
          (p) => p && typeof p.id === 'string' && typeof p.name === 'string',
        )
      : [];

    const existingList = options?.forceRedownload ? [] : await loadCachedRemotePoses();
    const existingById = new Map<string, RemotePoseTemplate>();
    for (const ep of existingList) existingById.set(ep.id, ep);

    // Download/cache R2 images offline in parallel (bounded naturally by pose count)
    const localizedPoses: RemotePoseTemplate[] = await Promise.all(
      rawPoses.map(async (p) => {
        const prev = existingById.get(p.id);
        const [demoUri, silhouetteUri, sketchUri] = await Promise.all([
          cacheRemoteAssetLocally(p.demoUri, p.id, 'demo.jpg', prev?.demoUri),
          cacheRemoteAssetLocally(p.silhouetteUri, p.id, 'sil.png', prev?.silhouetteUri),
          cacheRemoteAssetLocally(p.sketchUri, p.id, 'sketch.png', prev?.sketchUri),
        ]);
        return {
          ...p,
          demoUri,
          silhouetteUri,
          sketchUri,
        };
      }),
    );

    await AsyncStorage.setItem(REMOTE_POSES_CACHE_KEY, JSON.stringify(localizedPoses));
    await AsyncStorage.setItem(REMOTE_POSES_SYNCED_AT_KEY, new Date().toISOString());
    return {
      poses: localizedPoses,
      d1Connected: Boolean(data.d1Connected),
      r2Connected: Boolean(data.r2Connected),
    };
  } finally {
    clearTimeout(timer);
  }
}
