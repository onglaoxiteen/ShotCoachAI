import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SKILLS_BUNDLE } from '../data/photoSkills';
import { SkillsBundle } from '../types';

const SKILLS_CACHE_KEY = '@shotcoachai/remote_skills_v1';

function isValidBundle(raw: unknown): raw is SkillsBundle {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<SkillsBundle>;
  return (
    typeof b.version === 'string' &&
    Array.isArray(b.profiles) &&
    b.profiles.length > 0 &&
    Array.isArray(b.styles)
  );
}

export async function loadCachedSkills(): Promise<SkillsBundle> {
  try {
    const raw = await AsyncStorage.getItem(SKILLS_CACHE_KEY);
    if (!raw) return DEFAULT_SKILLS_BUNDLE;
    const parsed = JSON.parse(raw) as unknown;
    return isValidBundle(parsed) ? parsed : DEFAULT_SKILLS_BUNDLE;
  } catch {
    return DEFAULT_SKILLS_BUNDLE;
  }
}

export interface SyncSkillsResult {
  bundle: SkillsBundle;
  source: 'remote' | 'cache' | 'default';
  updated: boolean;
}

/**
 * Fetches live photographer skill profiles from Cloudflare KV via GET /v1/skills.
 * Falls back cleanly to cached bundle or built-in defaultSkills.json when offline.
 */
export async function syncRemoteSkills(
  proxyUrl: string,
  currentVersion: string,
): Promise<SyncSkillsResult> {
  const trimmed = proxyUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { bundle: DEFAULT_SKILLS_BUNDLE, source: 'default', updated: false };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${trimmed}/v1/skills`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as unknown;
    if (!isValidBundle(json)) {
      throw new Error('Dữ liệu Skill không hợp lệ.');
    }
    const changed = json.version !== currentVersion;
    await AsyncStorage.setItem(SKILLS_CACHE_KEY, JSON.stringify(json));
    return { bundle: json, source: 'remote', updated: changed };
  } catch {
    const cached = await loadCachedSkills();
    return {
      bundle: cached,
      source: cached.version === DEFAULT_SKILLS_BUNDLE.version ? 'default' : 'cache',
      updated: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}
