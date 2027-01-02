import AsyncStorage from '@react-native-async-storage/async-storage';
import { PoseTemplate } from '../types';

const REMOTE_POSES_CACHE_KEY = '@shotcoachai/remote_poses_v1';

export interface RemotePoseTemplate extends PoseTemplate {
  accessLevel?: 'public' | 'vip' | 'hidden';
  isActive?: boolean;
  sortOrder?: number;
  isRemote?: boolean;
}

export async function loadCachedRemotePoses(): Promise<RemotePoseTemplate[]> {
  try {
    const raw = await AsyncStorage.getItem(REMOTE_POSES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RemotePoseTemplate[]) : [];
  } catch {
    return [];
  }
}

/**
 * Fetches published Admin poses from GET /v1/poses (Cloudflare D1 + R2 asset URLs),
 * caches them locally in AsyncStorage for offline use, and returns the latest list.
 */
export async function syncRemotePoses(
  proxyUrl: string,
  options?: { includeVip?: boolean },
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
  const timer = setTimeout(() => controller.abort(), 12000);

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
    const poses = Array.isArray(data.poses)
      ? (data.poses as RemotePoseTemplate[]).filter(
          (p) => p && typeof p.id === 'string' && typeof p.name === 'string',
        )
      : [];
    await AsyncStorage.setItem(REMOTE_POSES_CACHE_KEY, JSON.stringify(poses));
    return {
      poses,
      d1Connected: Boolean(data.d1Connected),
      r2Connected: Boolean(data.r2Connected),
    };
  } finally {
    clearTimeout(timer);
  }
}
