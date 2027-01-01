import AsyncStorage from '@react-native-async-storage/async-storage';
import { AestheticStyle, ContextHint, TasteProfile } from '../types';

const TASTE_KEY = '@shotcoachai/taste_v1';

export const DEFAULT_TASTE_PROFILE: TasteProfile = {
  shotCounts: {},
  savedCounts: {},
  savedPoseCounts: {},
  savedProfileCounts: {},
  preferredStyle: 'natural',
  autoPersonalize: true,
};

export async function loadTasteProfile(): Promise<TasteProfile> {
  try {
    const raw = await AsyncStorage.getItem(TASTE_KEY);
    if (!raw) return DEFAULT_TASTE_PROFILE;
    const parsed = JSON.parse(raw) as Partial<TasteProfile>;
    return {
      shotCounts: parsed.shotCounts ?? {},
      savedCounts: parsed.savedCounts ?? {},
      savedPoseCounts: parsed.savedPoseCounts ?? {},
      savedProfileCounts: parsed.savedProfileCounts ?? {},
      preferredStyle: parsed.preferredStyle ?? 'natural',
      autoPersonalize: parsed.autoPersonalize ?? true,
    };
  } catch {
    return DEFAULT_TASTE_PROFILE;
  }
}

async function saveTasteProfile(profile: TasteProfile): Promise<void> {
  try {
    await AsyncStorage.setItem(TASTE_KEY, JSON.stringify(profile));
  } catch {
    // Non-fatal persistence error
  }
}

export async function recordTopicShot(
  profile: TasteProfile,
  contextHint: ContextHint,
): Promise<TasteProfile> {
  const next: TasteProfile = {
    ...profile,
    shotCounts: {
      ...profile.shotCounts,
      [contextHint]: (profile.shotCounts[contextHint] ?? 0) + 1,
    },
  };
  await saveTasteProfile(next);
  return next;
}

export async function recordTopicSaved(
  profile: TasteProfile,
  contextHint: ContextHint,
  extra?: { poseId?: string | null; profileId?: string | null },
): Promise<TasteProfile> {
  const savedPoseCounts = { ...(profile.savedPoseCounts ?? {}) };
  if (extra?.poseId) {
    savedPoseCounts[extra.poseId] = (savedPoseCounts[extra.poseId] ?? 0) + 1;
  }
  const savedProfileCounts = { ...(profile.savedProfileCounts ?? {}) };
  if (extra?.profileId) {
    savedProfileCounts[extra.profileId] = (savedProfileCounts[extra.profileId] ?? 0) + 1;
  }
  const next: TasteProfile = {
    ...profile,
    savedCounts: {
      ...profile.savedCounts,
      [contextHint]: (profile.savedCounts[contextHint] ?? 0) + 1,
    },
    savedPoseCounts,
    savedProfileCounts,
  };
  await saveTasteProfile(next);
  return next;
}

export async function updateTastePreferences(
  profile: TasteProfile,
  patch: { preferredStyle?: AestheticStyle; autoPersonalize?: boolean },
): Promise<TasteProfile> {
  const next: TasteProfile = {
    ...profile,
    ...patch,
  };
  await saveTasteProfile(next);
  return next;
}

export async function resetTasteCounts(profile: TasteProfile): Promise<TasteProfile> {
  const next: TasteProfile = {
    ...profile,
    shotCounts: {},
    savedCounts: {},
    savedPoseCounts: {},
    savedProfileCounts: {},
  };
  await saveTasteProfile(next);
  return next;
}

export interface TopicStat {
  topic: ContextHint;
  shots: number;
  saved: number;
  weight: number;
}

/**
 * Ranks topics user cares about most (saved photos weigh 3x more than shots taken).
 */
export function getTopTopics(profile: TasteProfile, limit = 3): TopicStat[] {
  const keys = new Set<ContextHint>([
    ...(Object.keys(profile.shotCounts) as ContextHint[]),
    ...(Object.keys(profile.savedCounts) as ContextHint[]),
  ]);
  const stats: TopicStat[] = [];
  keys.forEach((topic) => {
    if (topic === 'auto') return;
    const shots = profile.shotCounts[topic] ?? 0;
    const saved = profile.savedCounts[topic] ?? 0;
    const weight = shots + saved * 3;
    if (weight > 0) {
      stats.push({ topic, shots, saved, weight });
    }
  });
  return stats.sort((a, b) => b.weight - a.weight).slice(0, limit);
}
