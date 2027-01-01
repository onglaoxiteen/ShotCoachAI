import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { OnDevicePhotoAuditResult } from '../../modules/shotcoach-vision/src';
import { AICoachResult, ContextHint, DraftPhoto } from '../types';

const DRAFTS_KEY = '@shotcoachai/drafts_v1';

function getDraftsDir(): Directory {
  const dir = new Directory(Paths.document, 'drafts');
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

/**
 * Re-resolves a stored draft file URI against the current sandbox Documents/drafts directory
 * so SideStore IPA reinstalls (which rotate the iOS container UUID) never break draft thumbnails.
 */
function reResolveDraftUri(rawUri: string): string | null {
  try {
    if (new File(rawUri).exists) return rawUri;
  } catch {
    // Fall through to filename re-resolution
  }
  const marker = '/drafts/';
  const idx = rawUri.lastIndexOf(marker);
  if (idx >= 0) {
    const filename = rawUri.slice(idx + marker.length).split('?')[0];
    if (filename) {
      try {
        const candidate = new File(getDraftsDir(), filename);
        if (candidate.exists) return candidate.uri;
      } catch {
        return null;
      }
    }
  }
  return null;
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
    let changed = false;
    const valid: DraftPhoto[] = [];
    for (const item of parsed) {
      const resolvedUri = reResolveDraftUri(item.uri);
      if (!resolvedUri) {
        changed = true;
        continue;
      }
      if (resolvedUri !== item.uri) {
        changed = true;
        valid.push({ ...item, uri: resolvedUri });
      } else {
        valid.push(item);
      }
    }
    if (changed) {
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
  poseId?: string | null;
  aspectRatio?: DraftPhoto['aspectRatio'];
  aperture?: DraftPhoto['aperture'];
  source: 'camera' | 'imported';
  aiResult?: AICoachResult | null;
  onDeviceAudit?: OnDevicePhotoAuditResult | null;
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
      poseId: params.poseId ?? null,
      aspectRatio: params.aspectRatio,
      aperture: params.aperture,
      source: params.source,
      aiResult: params.aiResult ?? null,
      onDeviceAudit: params.onDeviceAudit ?? null,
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
    poseId: params.poseId ?? null,
    aspectRatio: params.aspectRatio,
    aperture: params.aperture,
    source: params.source,
    aiResult: params.aiResult ?? null,
    onDeviceAudit: params.onDeviceAudit ?? null,
  };

  const existing = await loadDrafts();
  await persistDraftList([draft, ...existing]);
  return draft;
}

export async function updateDraftInStore(
  id: string,
  patch: Partial<Pick<DraftPhoto, 'savedToLibrary' | 'aiResult' | 'onDeviceAudit' | 'poseId'>>,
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
