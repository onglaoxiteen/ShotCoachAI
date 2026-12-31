import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings } from '../types';

const STORAGE_KEY = '@shotcoachai/settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  proxyUrl: 'https://shotcoach-ai-proxy.onglaoxiteen-cam.workers.dev',
  aiConsentAccepted: null,
  voiceEnabled: true,
  defaultGrid: 'thirds',
  defaultAspectRatio: '3:4',
  defaultAperture: 'off',
  activeProfileId: 'general',
  preferredStyle: 'natural',
  autoPersonalize: true,
  showTopicTips: true,
  poseOpacity: 0.65,
  poseStrokeWidth: 2.0,
  skeletonOpacity: 0.75,
  showHorizon: true,
};

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Non-fatal persistence error
  }
}
