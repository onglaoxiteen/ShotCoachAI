import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { AICoachResult, ContextHint, DraftPhoto } from '../types';

const DRAFTS_KEY = '@shotcoachai/drafts_v1';

function getDraftsDir(): Directory {
  const dir = new Directory(Paths.document, 'drafts');
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

async function persistDraftList(list: DraftPhoto[]): Promise<void> {
  await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(list));
}

export async function loadDrafts(): Promise<DraftPhoto[]> {
  try {
    const raw = await AsyncStorage.getItem(DRAFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DraftPhoto[];
    if (!Array.isArray(parsed)) return [];
    // Filter out any deleted files
    const valid = parsed.filter((item) => {
      try {
        return new File(item.uri).exists;
      } catch {
        return false;
      }
    });
    if (valid.length !== parsed.length) {
      await persistDraftList(valid);
    }
    return valid;
  } catch {
    return [];
  }
}

export async function saveDraftFromTempUri(params: {
  tempUri: string;
  contextHint: ContextHint;
  profileId?: string;
  aspectRatio?: DraftPhoto['aspectRatio'];
  aperture?: DraftPhoto['aperture'];
  source: 'camera' | 'imported';
  aiResult?: AICoachResult | null;
}): Promise<DraftPhoto> {
  const id = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const draftsDir = getDraftsDir();
  const destFile = new File(draftsDir, `${id}.jpg`);

  try {
    const srcFile = new File(params.tempUri);
    await srcFile.copy(destFile);
  } catch {
    // Fallback if copy fails on unusual picker URIs: keep original temp URI
    const draftFallback: DraftPhoto = {
      id,
      uri: params.tempUri,
      createdAt: new Date().toISOString(),
      savedToLibrary: params.source === 'imported',
      contextHint: params.contextHint,
      profileId: params.profileId,
      aspectRatio: params.aspectRatio,
      aperture: params.aperture,
      source: params.source,
      aiResult: params.aiResult ?? null,
    };
    const existing = await loadDrafts();
    await persistDraftList([draftFallback, ...existing]);
    return draftFallback;
  }

  const draft: DraftPhoto = {
    id,
    uri: destFile.uri,
    createdAt: new Date().toISOString(),
    savedToLibrary: params.source === 'imported',
    contextHint: params.contextHint,
    profileId: params.profileId,
    aspectRatio: params.aspectRatio,
    aperture: params.aperture,
    source: params.source,
    aiResult: params.aiResult ?? null,
  };

  const existing = await loadDrafts();
  await persistDraftList([draft, ...existing]);
  return draft;
}

export async function updateDraftInStore(
  id: string,
  patch: Partial<Pick<DraftPhoto, 'savedToLibrary' | 'aiResult'>>,
): Promise<DraftPhoto[]> {
  const existing = await loadDrafts();
  const next = existing.map((item) => (item.id === id ? { ...item, ...patch } : item));
  await persistDraftList(next);
  return next;
}

export async function deleteDraftsFromStore(ids: string[]): Promise<DraftPhoto[]> {
  const idSet = new Set(ids);
  const existing = await loadDrafts();
  const keep: DraftPhoto[] = [];

  for (const item of existing) {
    if (idSet.has(item.id)) {
      try {
        const f = new File(item.uri);
        if (f.exists) f.delete();
      } catch {
        // Ignore deletion errors for missing files
      }
    } else {
      keep.push(item);
    }
  }

  await persistDraftList(keep);
  return keep;
}
