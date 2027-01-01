import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AvailableLenses,
  CameraType,
  CameraView,
  FlashMode,
  FocusMode,
  LensInfo,
  useCameraPermissions,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as Speech from 'expo-speech';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';

import { CompositionGrid } from './src/components/CompositionGrid';
import { HorizonLevel } from './src/components/HorizonLevel';
import { PoseOverlay } from './src/components/PoseOverlay';
import { DotScanOverlay } from './src/components/DotScanOverlay';
import { ARComposeOverlay } from './src/components/ARComposeOverlay';
import {
  HandsFreeBannerState,
  LiveVisionOverlay,
  VisionStatusPill,
} from './src/components/LiveVisionOverlay';
import { evaluateLivePoseMatch } from './src/services/poseMatcher';
import { SubjectDrawOverlay, SubjectSelectIcon } from './src/components/SubjectDrawOverlay';
import { FocusReticle } from './src/components/FocusReticle';
import { ComposeBottomStrip } from './src/components/ComposeBottomStrip';
import { ZoomDialControl, resolveHardwareLensAndZoom } from './src/components/ZoomDialControl';
import { FloatingTabBar } from './src/components/FloatingTabBar';
import { AlbumScreen } from './src/components/AlbumScreen';
import { ProfileSettingsScreen } from './src/components/ProfileSettingsScreen';
import { AIConsentModal } from './src/components/AIConsentModal';
import { CoachSuggestionSheet } from './src/components/CoachSuggestionSheet';
import { PosePickerModal } from './src/components/PosePickerModal';
import { AddCustomPoseModal } from './src/components/AddCustomPoseModal';
import { TopicTipModal } from './src/components/TopicTipModal';
import { PhotographerPickerModal } from './src/components/PhotographerPickerModal';
import {
  IS_NATIVE_VISION_AVAILABLE,
  NativeCameraHardwareInfo,
  ShotCoachVisionView,
  ShotCoachVisionViewRef,
  VisionTelemetryPayload,
  VisionTrackedSubject,
} from './modules/shotcoach-vision/src';
import { BlurWheelPicker } from './src/components/BlurWheelPicker';
import {
  ASPECT_RATIO_OPTIONS,
  DEFAULT_SKILLS_BUNDLE,
  findProfileById,
  getAspectRatioMeta,
  getBlurChipLabel,
  getCoreImageBlurAperture,
} from './src/data/photoSkills';
import { getPoseById } from './src/data/poseCatalog';
import {
  deleteCustomPose,
  getAvailableRenderModes,
  loadCustomPoses,
  loadFavoritePoseIds,
  loadPoseTags,
  mergeUniqueTags,
  POSE_RENDER_MODE_LABELS,
  resolveEffectiveRenderMode,
  saveFavoritePoseIds,
} from './src/services/customPoseStore';
import { useCameraSensors } from './src/hooks/useCameraSensors';
import { analyzeCameraFrame, OnDeviceVisionSnapshot } from './src/services/aiCoach';
import {
  deleteDraftsFromStore,
  loadDrafts,
  saveDraftFromTempUri,
  updateDraftInStore,
} from './src/services/draftStore';
import { loadCachedSkills, syncRemoteSkills } from './src/services/skillsSync';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './src/services/storage';
import {
  DEFAULT_TASTE_PROFILE,
  loadTasteProfile,
  recordTopicSaved,
  recordTopicShot,
  resetTasteCounts,
  updateTastePreferences,
} from './src/services/tasteProfile';
import {
  ActiveShotRecipe,
  AICoachResult,
  AIComposePhase,
  AperturePreset,
  AppSettings,
  AppTab,
  AspectRatioOption,
  ContextHint,
  DraftPhoto,
  GridMode,
  NormalizedBox,
  NormalizedPoint,
  PhotographerProfile,
  PoseRenderMode,
  PoseTemplate,
  RecommendedLens,
  SkillsBundle,
  TasteProfile,
} from './src/types';

async function cropPhotoToAspectRatio(
  uri: string,
  width: number | undefined,
  height: number | undefined,
  targetAspect: AspectRatioOption,
): Promise<string> {
  // Native iPhone sensor capture is already 3:4 portrait — avoid unnecessary re-encode
  if (targetAspect === '3:4' || !width || !height || width <= 0 || height <= 0) {
    return uri;
  }
  const targetRatio = getAspectRatioMeta(targetAspect).ratio;
  const imgRatio = width / height;
  if (Math.abs(imgRatio - targetRatio) < 0.02) {
    return uri;
  }
  let cropW = width;
  let cropH = height;
  if (imgRatio > targetRatio) {
    cropW = Math.round(height * targetRatio);
  } else {
    cropH = Math.round(width / targetRatio);
  }
  const originX = Math.max(0, Math.floor((width - cropW) / 2));
  const originY = Math.max(0, Math.floor((height - cropH) / 2));
  const ctx = ImageManipulator.manipulate(uri);
  ctx.crop({ originX, originY, width: cropW, height: cropH });
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.92,
  });
  return saved.uri;
}

const GRID_ORDER: GridMode[] = ['thirds', 'golden', 'diagonal', 'off'];
const GRID_LABELS: Record<GridMode, string> = {
  thirds: '1/3',
  golden: 'Vàng',
  diagonal: 'Chéo',
  off: 'Tắt',
};

function lensPresetToMultiplier(preset: RecommendedLens): number {
  if (preset === '0.5x') return 0.5;
  if (preset === '2x') return 2.0;
  return 1.0;
}

function ShotCoachMainApp() {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView | null>(null);
  const visionCameraRef = useRef<ShotCoachVisionViewRef | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  // Main Doka-style 3-tab shell: Camera | Album | Me
  const [activeTab, setActiveTab] = useState<AppTab>('camera');
  const [albumDetailOpen, setAlbumDetailOpen] = useState(false);

  // Persistent Draft Library
  const [drafts, setDrafts] = useState<DraftPhoto[]>([]);
  const [analyzingDraftId, setAnalyzingDraftId] = useState<string | null>(null);
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [savedToast, setSavedToast] = useState(false);

  // Settings & Camera Controls
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [tasteProfile, setTasteProfile] = useState<TasteProfile>(DEFAULT_TASTE_PROFILE);
  const [skillsBundle, setSkillsBundle] = useState<SkillsBundle>(DEFAULT_SKILLS_BUNDLE);
  const [skillsSource, setSkillsSource] = useState<'remote' | 'cache' | 'default'>('default');
  const [syncingSkills, setSyncingSkills] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState<string>('general');
  const [showPhotographerPicker, setShowPhotographerPicker] = useState(false);
  const [gridMode, setGridMode] = useState<GridMode>('thirds');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('3:4');
  const [aperture, setAperture] = useState<AperturePreset>('off');
  const [showApertureBar, setShowApertureBar] = useState(false);
  const [showTopicTip, setShowTopicTip] = useState(false);
  const [contextHint, setContextHint] = useState<ContextHint>('auto');
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [availableLenses, setAvailableLenses] = useState<LensInfo[]>([]);
  const [backLensesCache, setBackLensesCache] = useState<LensInfo[]>([]);
  const [nativeHardware, setNativeHardware] = useState<NativeCameraHardwareInfo | null>(null);
  const [backNativeHardwareCache, setBackNativeHardwareCache] =
    useState<NativeCameraHardwareInfo | null>(null);
  const [visionTelemetry, setVisionTelemetry] = useState<VisionTelemetryPayload | null>(null);
  const [showVisionGuides, setShowVisionGuides] = useState(true);
  const [leftHudW, setLeftHudW] = useState(0);
  const [trackedSubject, setTrackedSubject] = useState<VisionTrackedSubject | null>(null);
  const latestTelemetryRef = useRef<VisionTelemetryPayload | null>(null);
  const latestTelemetryTimestampRef = useRef<number>(0);
  const [zoomMultiplier, setZoomMultiplier] = useState<number>(1.0);
  const preComposeStateRef = useRef<{
    zoom: number;
    poseId: string | null;
    poseRenderMode: PoseRenderMode | null;
    aperture: AperturePreset;
    grid: GridMode;
  }>({
    zoom: 1.0,
    poseId: null,
    poseRenderMode: null,
    aperture: 'off',
    grid: 'thirds',
  });
  const [autofocusMode, setAutofocusMode] = useState<FocusMode>('off');
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Tap-to-focus, Long-press AE/AF Lock & Smooth EV Metering state
  const [focusTap, setFocusTap] = useState<{ x: number; y: number } | null>(null);
  const [focusNormalized, setFocusNormalized] = useState<NormalizedPoint | null>(null);
  const [isDrawSubjectMode, setIsDrawSubjectMode] = useState(false);
  const [manualSubjectBox, setManualSubjectBox] = useState<NormalizedBox | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);
  const [focusLocked, setFocusLocked] = useState(false);
  const [evValue, setEvValue] = useState(0);
  const [isAdjustingEv, setIsAdjustingEv] = useState(false);
  const focusHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAdjustingEvRef = useRef(false);

  // Subtle dark shutter blink
  const shutterBlink = useRef(new Animated.Value(0)).current;

  // Focused 4-step AI Compose state & ActiveShotRecipe
  const [composePhase, setComposePhase] = useState<AIComposePhase>('idle');
  const [activeShotRecipe, setActiveShotRecipe] = useState<ActiveShotRecipe | null>(null);
  const zoomAnimTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [activePoseId, setActivePoseId] = useState<string | null>(null);
  const [activePoseRenderMode, setActivePoseRenderMode] = useState<PoseRenderMode | null>(null);
  const [customPoses, setCustomPoses] = useState<PoseTemplate[]>([]);
  const [favoritePoseIds, setFavoritePoseIds] = useState<string[]>([]);
  const [savedPoseTags, setSavedPoseTags] = useState<string[]>([]);
  const [showAddPoseModal, setShowAddPoseModal] = useState(false);
  const [poseMirrored, setPoseMirrored] = useState(false);
  const [poseScale, setPoseScale] = useState(1.0);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [handsFreeBanner, setHandsFreeBanner] = useState<HandsFreeBannerState | null>(null);
  const handsFreeAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const handsFreeLockMsRef = useRef(0);
  const handsFreeLastTickRef = useRef(0);
  const handsFreeCooldownUntilRef = useRef(0);
  const handsFreeShootingRef = useRef(false);
  const handsFreeHalfTickedRef = useRef(false);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 });

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [aiResult, setAiResult] = useState<AICoachResult | null>(null);
  const [showCoachSheet, setShowCoachSheet] = useState(false);
  const [showPosePicker, setShowPosePicker] = useState(false);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [pendingConsentAction, setPendingConsentAction] = useState<
    { kind: 'compose' } | { kind: 'draft'; draft: DraftPhoto } | null
  >(null);

  const isComposeMode = composePhase !== 'idle';
  const cameraActive =
    activeTab === 'camera' && !showPosePicker && !showAddPoseModal;
  const sensors = useCameraSensors(
    cameraActive && (settings.showHorizon || isComposeMode || Boolean(activePoseId)),
  );
  const activePose = useMemo(
    () =>
      (activePoseId ? customPoses.find((p) => p.id === activePoseId) : undefined) ??
      getPoseById(activePoseId),
    [activePoseId, customPoses],
  );
  const activeProfile = useMemo(
    () => findProfileById(skillsBundle, activeProfileId),
    [activeProfileId, skillsBundle],
  );

  const savedCount = useMemo(
    () => drafts.filter((d) => d.savedToLibrary).length,
    [drafts],
  );

  const handleSyncSkills = useCallback(
    async (explicitUrl?: string, currentVer?: string) => {
      const targetUrl = explicitUrl ?? settings.proxyUrl;
      if (!targetUrl.trim()) return;
      setSyncingSkills(true);
      try {
        const res = await syncRemoteSkills(targetUrl, currentVer ?? skillsBundle.version);
        setSkillsBundle(res.bundle);
        setSkillsSource(res.source);
      } finally {
        setSyncingSkills(false);
      }
    },
    [settings.proxyUrl, skillsBundle.version],
  );

  useEffect(() => {
    Promise.all([
      loadSettings(),
      loadCachedSkills(),
      loadTasteProfile(),
      loadDrafts(),
      loadCustomPoses(),
      loadFavoritePoseIds(),
      loadPoseTags(),
    ]).then(
      ([
        loadedSettings,
        cachedBundle,
        loadedTaste,
        loadedDrafts,
        loadedCustomPoses,
        loadedFavs,
        loadedTags,
      ]) => {
        const safeAspect = ASPECT_RATIO_OPTIONS.some(
          (o) => o.id === loadedSettings.defaultAspectRatio,
        )
          ? loadedSettings.defaultAspectRatio
          : '3:4';
        const normalizedSettings =
          safeAspect === loadedSettings.defaultAspectRatio
            ? loadedSettings
            : { ...loadedSettings, defaultAspectRatio: safeAspect };
        setSettings(normalizedSettings);
        setGridMode(normalizedSettings.defaultGrid);
        setAspectRatio(safeAspect);
        setAperture(normalizedSettings.defaultAperture);
        setActiveProfileId(normalizedSettings.activeProfileId || 'general');
        setSkillsBundle(cachedBundle);
        setSkillsSource(
          cachedBundle.version === DEFAULT_SKILLS_BUNDLE.version ? 'default' : 'cache',
        );
        setTasteProfile(loadedTaste);
        setDrafts(loadedDrafts);
        setCustomPoses(loadedCustomPoses);
        setFavoritePoseIds(loadedFavs);
        setSavedPoseTags(loadedTags);
        if (normalizedSettings.proxyUrl.trim()) {
          handleSyncSkills(normalizedSettings.proxyUrl, cachedBundle.version);
        }
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
      if (stageHoldTimerRef.current) clearTimeout(stageHoldTimerRef.current);
      if (afUnlockTimerRef.current) clearTimeout(afUnlockTimerRef.current);
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const persistSettings = useCallback((next: AppSettings) => {
    const safeAspect = ASPECT_RATIO_OPTIONS.some((o) => o.id === next.defaultAspectRatio)
      ? next.defaultAspectRatio
      : '3:4';
    const normalized =
      safeAspect === next.defaultAspectRatio ? next : { ...next, defaultAspectRatio: safeAspect };
    setSettings(normalized);
    setGridMode(normalized.defaultGrid);
    setAspectRatio(safeAspect);
    setAperture(normalized.defaultAperture);
    setActiveProfileId(normalized.activeProfileId || 'general');
    saveSettings(normalized).catch(() => {});
    setTasteProfile((prev) => {
      if (
        prev.preferredStyle === next.preferredStyle &&
        prev.autoPersonalize === next.autoPersonalize
      ) {
        return prev;
      }
      updateTastePreferences(prev, {
        preferredStyle: next.preferredStyle,
        autoPersonalize: next.autoPersonalize,
      }).then(setTasteProfile);
      return {
        ...prev,
        preferredStyle: next.preferredStyle,
        autoPersonalize: next.autoPersonalize,
      };
    });
  }, []);

  const handleViewportLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setViewportSize({ width, height });
  };

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setViewSize({ width, height });
  };

  // Exact WYSIWYG frame matching selected aspect ratio (3:4, 1:1, 9:16)
  const stageFrame = useMemo(() => {
    const { width: vw, height: vh } = viewportSize;
    if (vw <= 0 || vh <= 0) return null;
    const targetRatio = getAspectRatioMeta(aspectRatio).ratio;
    if (vw / vh > targetRatio) {
      const height = vh;
      return { width: height * targetRatio, height };
    }
    const width = vw;
    return { width, height: width / targetRatio };
  }, [aspectRatio, viewportSize]);

  const stageAnimW = useRef(new Animated.Value(0)).current;
  const stageAnimH = useRef(new Animated.Value(0)).current;
  const stageAnimInitRef = useRef(false);

  useEffect(() => {
    if (!stageFrame) return;
    if (!stageAnimInitRef.current) {
      stageAnimInitRef.current = true;
      stageAnimW.setValue(stageFrame.width);
      stageAnimH.setValue(stageFrame.height);
      return;
    }
    Animated.parallel([
      Animated.timing(stageAnimW, {
        toValue: stageFrame.width,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(stageAnimH, {
        toValue: stageFrame.height,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [stageAnimH, stageAnimW, stageFrame]);

  const syncAvailableLenses = useCallback(
    (lenses: LensInfo[]) => {
      if (!Array.isArray(lenses) || lenses.length === 0) return;
      setAvailableLenses(lenses);
      if (facing === 'back') {
        setBackLensesCache(lenses);
      }
    },
    [facing],
  );

  const handleCameraReady = useCallback(async () => {
    if (Platform.OS !== 'ios' || !cameraRef.current) return;
    try {
      const lenses = await cameraRef.current.getAvailableLensesAsync();
      syncAvailableLenses(lenses);
    } catch {
      // Graceful fallback
    }
  }, [syncAvailableLenses]);

  const handleAvailableLensesChanged = useCallback(
    (event: AvailableLenses) => {
      if (event?.lenses) {
        syncAvailableLenses(event.lenses);
      }
    },
    [syncAvailableLenses],
  );

  // Refresh available lenses whenever user flips between front & back camera
  useEffect(() => {
    if (Platform.OS !== 'ios' || !cameraRef.current) return;
    const id = setTimeout(() => {
      cameraRef.current
        ?.getAvailableLensesAsync()
        .then(syncAvailableLenses)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(id);
  }, [facing, syncAvailableLenses]);

  const handleNativeHardwareInfo = useCallback(
    (event: { nativeEvent: NativeCameraHardwareInfo }) => {
      const info = event.nativeEvent;
      if (!info) return;
      setNativeHardware(info);
      if (info.facing === 'back') {
        setBackNativeHardwareCache(info);
      }
    },
    [],
  );

  const handleVisionTelemetry = useCallback(
    (event: { nativeEvent: VisionTelemetryPayload }) => {
      const payload = event.nativeEvent;
      if (!payload) return;
      if (payload.trackingOnly) {
        setTrackedSubject(payload.trackedSubject ?? null);
        if (latestTelemetryRef.current) {
          latestTelemetryRef.current = {
            ...latestTelemetryRef.current,
            trackedSubject: payload.trackedSubject,
            iso: payload.iso ?? latestTelemetryRef.current.iso,
            exposureMs: payload.exposureMs ?? latestTelemetryRef.current.exposureMs,
            isLowLight: payload.isLowLight ?? latestTelemetryRef.current.isLowLight,
            activePhysicalLens:
              payload.activePhysicalLens ?? latestTelemetryRef.current.activePhysicalLens,
          };
        }
        return;
      }
      latestTelemetryRef.current = payload;
      latestTelemetryTimestampRef.current = Date.now();
      setVisionTelemetry(payload);
      setTrackedSubject(payload.trackedSubject ?? null);
    },
    [],
  );

  const hardwareZoom = useMemo(
    () =>
      resolveHardwareLensAndZoom(
        zoomMultiplier,
        facing,
        availableLenses,
        undefined,
        nativeHardware,
      ),
    [availableLenses, facing, nativeHardware, zoomMultiplier],
  );

  const detectedCamerasSummary = useMemo(() => {
    if (IS_NATIVE_VISION_AVAILABLE && backNativeHardwareCache) {
      const presetsLabel = (backNativeHardwareCache.opticalPresets || [1])
        .map((z) => `${z}x`)
        .join(' · ');
      const lidarTag = backNativeHardwareCache.hasLiDAR ? ' · LiDAR' : '';
      return `Hybrid ANE · ${backNativeHardwareCache.physicalLensCount} ống kính (${presetsLabel}${lidarTag})`;
    }
    const sourceLenses = backLensesCache.length > 0 ? backLensesCache : availableLenses;
    if (Platform.OS !== 'ios' || sourceLenses.length === 0) {
      return undefined;
    }
    const backResolution = resolveHardwareLensAndZoom(1, 'back', sourceLenses);
    const parts: string[] = [];
    if (sourceLenses.some((l) => l.deviceType === 'AVCaptureDeviceTypeBuiltInUltraWideCamera')) {
      parts.push('0.5x Siêu rộng');
    }
    if (sourceLenses.some((l) => l.deviceType === 'AVCaptureDeviceTypeBuiltInWideAngleCamera')) {
      parts.push('1x Chính');
    }
    if (sourceLenses.some((l) => l.deviceType === 'AVCaptureDeviceTypeBuiltInTelephotoCamera')) {
      parts.push(`${backResolution.teleOpticalBase ?? 3}x Tele`);
    }
    if (sourceLenses.some((l) => l.deviceType === 'AVCaptureDeviceTypeBuiltInLiDARDepthCamera')) {
      parts.push('LiDAR');
    }
    if (parts.length === 0) return undefined;
    return `${backResolution.detectedBackPhysicalCount} ống kính sau (${parts.join(' · ')})`;
  }, [availableLenses, backLensesCache, backNativeHardwareCache]);

  const applyLens = useCallback(
    (nextLens: RecommendedLens) => {
      const target = lensPresetToMultiplier(nextLens);
      const clamped = Math.max(hardwareZoom.minZoom, Math.min(hardwareZoom.maxZoom, target));
      setZoomMultiplier(clamped);
    },
    [hardwareZoom.maxZoom, hardwareZoom.minZoom],
  );

  const scheduleFocusHide = useCallback((locked: boolean) => {
    if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
    if (locked || isAdjustingEvRef.current) return;
    focusHideTimerRef.current = setTimeout(() => {
      setFocusVisible(false);
      setFocusNormalized(null);
      setEvValue(0);
      if (IS_NATIVE_VISION_AVAILABLE) {
        visionCameraRef.current?.resetFocus().catch(() => {});
      }
    }, 3600);
  }, []);

  // Keep latest values in a ref so stagePanResponder is created ONCE and never drops frames mid-drag
  const stageStateRef = useRef({
    composePhase,
    isComposeMode,
    viewSize,
    focusVisible,
    focusLocked,
    evValue,
    activePoseId,
    poseScale,
    scheduleFocusHide,
  });
  stageStateRef.current = {
    composePhase,
    isComposeMode,
    viewSize,
    focusVisible,
    focusLocked,
    evValue,
    activePoseId,
    poseScale,
    scheduleFocusHide,
  };

  const stageGestureRef = useRef({
    grantX: 0,
    grantY: 0,
    startEv: 0,
    didLockOnHold: false,
    isDraggingEv: false,
    isPinchingPose: false,
    pinchStartDist: 0,
    pinchStartScale: 1.0,
    ignoreTouch: false,
  });

  const stagePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => {
        const {
          composePhase: phase,
          isComposeMode: compose,
          viewSize: vs,
          activePoseId: poseId,
        } = stageStateRef.current;
        if (phase === 'scanning' || vs.width <= 0 || vs.height <= 0) return false;
        if (poseId && (evt.nativeEvent.touches?.length ?? 0) >= 2) return true;
        const { locationY } = evt.nativeEvent;
        // Leave bottom strip inside viewfinder free for ZoomDialControl & flip button
        if (!compose && locationY > vs.height - 54) return false;
        if (locationY < 10 || locationY > vs.height - 10) return false;
        return true;
      },
      onMoveShouldSetPanResponder: (evt, gesture) => {
        const {
          composePhase: phase,
          focusVisible: vis,
          activePoseId: poseId,
        } = stageStateRef.current;
        if (phase === 'scanning') return false;
        if (poseId && (evt.nativeEvent.touches?.length ?? 0) >= 2) return true;
        return vis && Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 0.8;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        if (stageHoldTimerRef.current) {
          clearTimeout(stageHoldTimerRef.current);
          stageHoldTimerRef.current = null;
        }
        const touches = evt.nativeEvent.touches ?? [];
        if (stageStateRef.current.activePoseId && touches.length >= 2) {
          const dist = Math.hypot(
            touches[1].pageX - touches[0].pageX,
            touches[1].pageY - touches[0].pageY,
          );
          stageGestureRef.current = {
            grantX: 0,
            grantY: 0,
            startEv: stageStateRef.current.evValue,
            didLockOnHold: false,
            isDraggingEv: false,
            isPinchingPose: true,
            pinchStartDist: Math.max(24, dist),
            pinchStartScale: stageStateRef.current.poseScale,
            ignoreTouch: true,
          };
          Haptics.selectionAsync().catch(() => {});
          return;
        }

        const { locationX, locationY } = evt.nativeEvent;
        stageGestureRef.current = {
          grantX: locationX,
          grantY: locationY,
          startEv: stageStateRef.current.evValue,
          didLockOnHold: false,
          isDraggingEv: false,
          isPinchingPose: false,
          pinchStartDist: 0,
          pinchStartScale: stageStateRef.current.poseScale,
          ignoreTouch: false,
        };

        // Hold for 460ms (iPhone Camera style) -> Lock AE/AF at touch point!
        stageHoldTimerRef.current = setTimeout(() => {
          if (
            stageGestureRef.current.isDraggingEv ||
            stageGestureRef.current.isPinchingPose
          ) {
            return;
          }
          const { viewSize: vs } = stageStateRef.current;
          if (vs.width <= 0 || vs.height <= 0) return;

          stageGestureRef.current.didLockOnHold = true;
          stageGestureRef.current.startEv = 0;

          if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
          if (afUnlockTimerRef.current) clearTimeout(afUnlockTimerRef.current);

          setFocusTap({ x: locationX, y: locationY });
          setFocusNormalized({
            x: Math.round((locationX / vs.width) * 1000),
            y: Math.round((locationY / vs.height) * 1000),
          });
          setFocusVisible(true);
          setFocusLocked(true);
          setEvValue(0);

          if (IS_NATIVE_VISION_AVAILABLE) {
            visionCameraRef.current
              ?.focusAtPoint(locationX / vs.width, locationY / vs.height, true)
              .catch(() => {});
          } else if (Platform.OS === 'ios') {
            setAutofocusMode('on');
          }
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        }, 460);
      },
      onPanResponderMove: (evt, gesture) => {
        const touches = evt.nativeEvent.touches ?? [];
        if (stageStateRef.current.activePoseId && touches.length >= 2) {
          if (stageHoldTimerRef.current) {
            clearTimeout(stageHoldTimerRef.current);
            stageHoldTimerRef.current = null;
          }
          if (stageGestureRef.current.isDraggingEv) {
            stageGestureRef.current.isDraggingEv = false;
            isAdjustingEvRef.current = false;
            setIsAdjustingEv(false);
          }
          const dist = Math.hypot(
            touches[1].pageX - touches[0].pageX,
            touches[1].pageY - touches[0].pageY,
          );
          if (!stageGestureRef.current.isPinchingPose || stageGestureRef.current.pinchStartDist <= 0) {
            stageGestureRef.current.isPinchingPose = true;
            stageGestureRef.current.pinchStartDist = Math.max(24, dist);
            stageGestureRef.current.pinchStartScale = stageStateRef.current.poseScale;
            Haptics.selectionAsync().catch(() => {});
          } else {
            const ratio = dist / stageGestureRef.current.pinchStartDist;
            const nextScale = Math.max(
              0.35,
              Math.min(2.2, stageGestureRef.current.pinchStartScale * ratio),
            );
            setPoseScale(Number(nextScale.toFixed(2)));
          }
          return;
        }

        if (stageGestureRef.current.isPinchingPose) {
          return;
        }

        const moved = Math.hypot(gesture.dx, gesture.dy);
        if (!stageGestureRef.current.didLockOnHold && moved > 9 && stageHoldTimerRef.current) {
          clearTimeout(stageHoldTimerRef.current);
          stageHoldTimerRef.current = null;
        }

        const canAdjustEv =
          stageStateRef.current.focusVisible || stageGestureRef.current.didLockOnHold;
        if (!canAdjustEv) return;

        if (
          stageGestureRef.current.isDraggingEv ||
          (Math.abs(gesture.dy) > 7 && Math.abs(gesture.dy) >= Math.abs(gesture.dx) * 0.75)
        ) {
          if (!stageGestureRef.current.isDraggingEv) {
            stageGestureRef.current.isDraggingEv = true;
            stageGestureRef.current.startEv = stageStateRef.current.evValue;
            isAdjustingEvRef.current = true;
            setIsAdjustingEv(true);
            if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
          }

          // Smooth 60fps continuous EV sensitivity: ~62px swipe = 1.0 EV (drag up = +EV, down = -EV)
          const deltaEv = (-gesture.dy / 124) * 2.0;
          const nextEv = Math.max(
            -2,
            Math.min(2, stageGestureRef.current.startEv + deltaEv),
          );
          setEvValue(Number(nextEv.toFixed(3)));
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (stageHoldTimerRef.current) {
          clearTimeout(stageHoldTimerRef.current);
          stageHoldTimerRef.current = null;
        }

        if (stageGestureRef.current.isPinchingPose) {
          stageGestureRef.current.isPinchingPose = false;
          stageGestureRef.current.pinchStartDist = 0;
          return;
        }

        if (stageGestureRef.current.isDraggingEv) {
          isAdjustingEvRef.current = false;
          setIsAdjustingEv(false);
          stageStateRef.current.scheduleFocusHide(stageStateRef.current.focusLocked);
          return;
        }

        if (stageGestureRef.current.didLockOnHold) {
          isAdjustingEvRef.current = false;
          setIsAdjustingEv(false);
          return;
        }

        // Quick tap (<460ms, minimal movement): set focus point & unlock AE/AF if previously locked
        if (Math.hypot(gesture.dx, gesture.dy) <= 10) {
          const { viewSize: vs, scheduleFocusHide: sched } = stageStateRef.current;
          if (vs.width <= 0 || vs.height <= 0) return;
          const { grantX, grantY } = stageGestureRef.current;

          setFocusTap({ x: grantX, y: grantY });
          setFocusNormalized({
            x: Math.round((grantX / vs.width) * 1000),
            y: Math.round((grantY / vs.height) * 1000),
          });
          setFocusVisible(true);
          setFocusLocked(false);
          setEvValue(0);
          Haptics.selectionAsync().catch(() => {});

          if (IS_NATIVE_VISION_AVAILABLE) {
            visionCameraRef.current
              ?.focusAtPoint(grantX / vs.width, grantY / vs.height, false)
              .catch(() => {});
          } else if (Platform.OS === 'ios') {
            if (afUnlockTimerRef.current) clearTimeout(afUnlockTimerRef.current);
            setAutofocusMode('on');
            afUnlockTimerRef.current = setTimeout(() => {
              if (!stageStateRef.current.focusLocked) {
                setAutofocusMode('off');
              }
            }, 260);
          }
          sched(false);
        }
      },
      onPanResponderTerminate: () => {
        if (stageHoldTimerRef.current) {
          clearTimeout(stageHoldTimerRef.current);
          stageHoldTimerRef.current = null;
        }
        stageGestureRef.current.isPinchingPose = false;
        stageGestureRef.current.pinchStartDist = 0;
        if (stageGestureRef.current.isDraggingEv) {
          isAdjustingEvRef.current = false;
          setIsAdjustingEv(false);
          stageStateRef.current.scheduleFocusHide(stageStateRef.current.focusLocked);
        }
      },
    }),
  ).current;

  const stopComposeTransientEffects = useCallback(() => {
    if (zoomAnimTimerRef.current) {
      clearInterval(zoomAnimTimerRef.current);
      zoomAnimTimerRef.current = null;
    }
    Speech.stop().catch(() => {});
    setIsSpeaking(false);
  }, []);

  /**
   * Apply Recipe: exits AR scan overlay while preserving activePoseId, zoomMultiplier,
   * aperture, and gridMode so user can shoot immediately or toggle Hands-free Capture.
   */
  const handleApplyComposeRecipe = useCallback(() => {
    stopComposeTransientEffects();
    if (aiResult) {
      const nextAperture = aiResult.recommended_aperture ?? aperture;
      if (aiResult.recommended_aperture) {
        setAperture(aiResult.recommended_aperture);
      }
      setActiveShotRecipe({
        source: 'ai_compose',
        sceneName: aiResult.scene_detected,
        profileId: aiResult.profile_id ?? activeProfile.id,
        poseId: activePoseId,
        poseLabel: activePose?.name,
        recommendedLens: aiResult.recommended_lens,
        recommendedZoom: zoomMultiplier,
        recommendedAperture: nextAperture,
        recommendedGrid: gridMode,
        targetPitchDeg: aiResult.target_pitch_deg,
        lightingTip: aiResult.lighting_note,
        poseTip: aiResult.pose_tip,
        filterRecommendation: aiResult.recommended_filter,
        createdAt: new Date().toISOString(),
      });
    }
    setShowCoachSheet(false);
    setComposePhase('idle');
    setAiResult(null);
    setTrackedSubject(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [
    activePose?.name,
    activePoseId,
    activeProfile.id,
    aiResult,
    aperture,
    gridMode,
    stopComposeTransientEffects,
    zoomMultiplier,
  ]);

  /**
   * Cancel Compose: discards temporary AI adjustments and restores pre-compose zoom/pose/aperture/grid.
   */
  const handleCancelCompose = useCallback(() => {
    stopComposeTransientEffects();
    const prev = preComposeStateRef.current;
    setShowCoachSheet(false);
    setComposePhase('idle');
    setAiResult(null);
    setTrackedSubject(null);
    setActiveShotRecipe(null);
    setZoomMultiplier(prev.zoom);
    setActivePoseId(prev.poseId);
    setActivePoseRenderMode(prev.poseRenderMode);
    setAperture(prev.aperture);
    setGridMode(prev.grid);
    Haptics.selectionAsync().catch(() => {});
  }, [stopComposeTransientEffects]);

  const smoothZoomToMultiplier = useCallback(
    (targetMult: number) => {
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
      const start = zoomMultiplier;
      const end = Math.max(
        hardwareZoom.minZoom,
        Math.min(hardwareZoom.maxZoom, Number(targetMult.toFixed(2))),
      );
      if (Math.abs(end - start) < 0.03) {
        setZoomMultiplier(end);
        return;
      }
      let step = 0;
      const totalSteps = 18;
      zoomAnimTimerRef.current = setInterval(() => {
        step += 1;
        const t = step / totalSteps;
        const eased = 1 - (1 - t) * (1 - t);
        setZoomMultiplier(Number((start + (end - start) * eased).toFixed(2)));
        if (step >= totalSteps && zoomAnimTimerRef.current) {
          clearInterval(zoomAnimTimerRef.current);
          zoomAnimTimerRef.current = null;
        }
      }, 28);
    },
    [hardwareZoom.maxZoom, hardwareZoom.minZoom, zoomMultiplier],
  );

  const handleAimLocked = useCallback(() => {
    setComposePhase('zoom_frame');
    if (aiResult) {
      setGridMode(aiResult.recommended_grid);
      if (aiResult.recommended_aperture) {
        setAperture(aiResult.recommended_aperture);
      }
      // Respect exact continuous zoom recommended by AI (e.g. 0.8x, 1.0x, 1.4x, 2.3x, 2.5x)
      smoothZoomToMultiplier(aiResult.recommended_zoom);
    }
  }, [aiResult, smoothZoomToMultiplier]);

  const handleZoomFrameDone = useCallback(() => {
    setComposePhase('ready');
    if (aiResult && settings.voiceEnabled && aiResult.has_person && aiResult.subject_voice_prompt) {
      Speech.speak(aiResult.subject_voice_prompt, {
        language: 'vi-VN',
        rate: 0.96,
        onStart: () => setIsSpeaking(true),
        onDone: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  }, [aiResult, settings.voiceEnabled]);

  const speakVietnamese = useCallback(async (text: string) => {
    try {
      const speaking = await Speech.isSpeakingAsync();
      if (speaking) {
        await Speech.stop();
        setIsSpeaking(false);
        return;
      }
      setIsSpeaking(true);
      Speech.speak(text, {
        language: 'vi-VN',
        rate: 0.96,
        onDone: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    } catch {
      setIsSpeaking(false);
    }
  }, []);

  const runLiveCompose = useCallback(async () => {
    if (!isComposeMode) {
      preComposeStateRef.current = {
        zoom: zoomMultiplier,
        poseId: activePoseId,
        poseRenderMode: activePoseRenderMode,
        aperture,
        grid: gridMode,
      };
    }
    setComposePhase('scanning');
    setFocusVisible(false);
    try {
      let frameUri: string | undefined;
      if (IS_NATIVE_VISION_AVAILABLE) {
        if (!visionCameraRef.current) {
          setComposePhase('idle');
          Alert.alert('Chưa sẵn sàng', 'Hãy mở camera để AI quét khung cảnh.');
          return;
        }
        try {
          const fast = await visionCameraRef.current.captureFastFrame();
          frameUri = fast?.uri;
        } catch {
          const fallbackShot = await visionCameraRef.current.capturePhoto(0.65, true);
          frameUri = fallbackShot?.uri;
        }
      } else {
        if (!cameraRef.current) {
          setComposePhase('idle');
          Alert.alert('Chưa sẵn sàng', 'Hãy mở camera để AI quét khung cảnh.');
          return;
        }
        const frame = await cameraRef.current.takePictureAsync({
          quality: 0.5,
          skipProcessing: true,
        });
        frameUri = frame?.uri;
      }

      if (!frameUri) throw new Error('Không lấy được khung hình từ camera.');

      const tele = latestTelemetryRef.current;
      const onDeviceVision: OnDeviceVisionSnapshot | null = tele
        ? {
            face_count: tele.faceCount ?? 0,
            faces: (tele.faces ?? []).map((f) => ({
              xmin: f.xmin,
              ymin: f.ymin,
              xmax: f.xmax,
              ymax: f.ymax,
              eyes_closed: f.eyesClosed,
            })),
            eye_line_y: tele.eyeLineY,
            eyes_closed: tele.eyesClosed,
            pose_joints: (tele.poseJoints ?? []).map((j) => ({
              name: j.name,
              x: j.x,
              y: j.y,
            })),
            salient_box: tele.salientBox ?? null,
            warnings: tele.warnings,
            iso: tele.iso,
            exposure_ms: tele.exposureMs,
            is_low_light: tele.isLowLight,
            active_physical_lens: tele.activePhysicalLens,
            available_optical_zooms: nativeHardware?.opticalPresets,
          }
        : null;

      const activeSubjectBox: NormalizedBox | null = manualSubjectBox
        ? IS_NATIVE_VISION_AVAILABLE && trackedSubject?.box
          ? trackedSubject.box
          : manualSubjectBox
        : null;
      const effectiveFocusPoint: NormalizedPoint | null = activeSubjectBox
        ? {
            x: Math.round((activeSubjectBox.xmin + activeSubjectBox.xmax) / 2),
            y: Math.round((activeSubjectBox.ymin + activeSubjectBox.ymax) / 2),
          }
        : focusNormalized;

      const result = await analyzeCameraFrame({
        imageUri: frameUri,
        contextHint,
        photographerProfileId: activeProfile.id,
        skillsBundle,
        aspectRatio,
        desiredAperture: aperture,
        tasteProfile,
        rollDeg: sensors.rollDeg,
        pitchDeg: sensors.pitchDeg,
        proxyUrl: settings.proxyUrl,
        focusPoint: effectiveFocusPoint,
        focusBox: activeSubjectBox,
        activePoseId,
        customPoses,
        favoritePoseIds,
        onDeviceVision,
      });

      setAiResult(result);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setComposePhase('aim_ring');
    } catch (err) {
      setComposePhase('idle');
      const message =
        err instanceof Error ? err.message : 'Không thể phân tích khung hình lúc này.';
      Alert.alert('Lỗi AI gợi ý', message);
    }
  }, [
    activePoseId,
    activePoseRenderMode,
    activeProfile.id,
    aperture,
    aspectRatio,
    contextHint,
    customPoses,
    favoritePoseIds,
    focusNormalized,
    gridMode,
    isComposeMode,
    manualSubjectBox,
    nativeHardware?.opticalPresets,
    sensors.pitchDeg,
    sensors.rollDeg,
    settings.proxyUrl,
    skillsBundle,
    tasteProfile,
    trackedSubject,
    zoomMultiplier,
  ]);

  const runDraftAnalysis = useCallback(
    async (draft: DraftPhoto) => {
      setAnalyzingDraftId(draft.id);
      try {
        const result = await analyzeCameraFrame({
          imageUri: draft.uri,
          contextHint: draft.contextHint,
          photographerProfileId: draft.profileId ?? activeProfile.id,
          skillsBundle,
          aspectRatio: draft.aspectRatio ?? aspectRatio,
          desiredAperture: draft.aperture ?? aperture,
          tasteProfile,
          rollDeg: 0,
          pitchDeg: 0,
          proxyUrl: settings.proxyUrl,
          customPoses,
          favoritePoseIds,
        });
        const updated = await updateDraftInStore(draft.id, { aiResult: result });
        setDrafts(updated);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể chấm điểm ảnh lúc này.';
        Alert.alert('Lỗi chấm điểm AI', msg);
      } finally {
        setAnalyzingDraftId(null);
      }
    },
    [
      activeProfile.id,
      aperture,
      aspectRatio,
      customPoses,
      favoritePoseIds,
      settings.proxyUrl,
      skillsBundle,
      tasteProfile,
    ],
  );

  const ensureConsentThenRun = useCallback(
    (action: { kind: 'compose' } | { kind: 'draft'; draft: DraftPhoto }) => {
      if (settings.aiConsentAccepted === null) {
        setPendingConsentAction(action);
        setShowConsentModal(true);
        return;
      }
      if (settings.aiConsentAccepted === false && settings.proxyUrl.trim()) {
        Alert.alert(
          'Đang ở chế độ offline',
          'Bạn đã chọn không gửi ảnh lên AI bên thứ ba. Mở tab "Tôi" để bật lại.',
          [
            { text: 'Đóng', style: 'cancel' },
            { text: 'Mở tab Tôi', onPress: () => setActiveTab('me') },
          ],
        );
        return;
      }
      if (action.kind === 'compose') {
        runLiveCompose();
      } else {
        runDraftAnalysis(action.draft);
      }
    },
    [runDraftAnalysis, runLiveCompose, settings.aiConsentAccepted, settings.proxyUrl],
  );

  const handleComposeButton = () => {
    if (isComposeMode) {
      if (composePhase === 'ready') {
        handleApplyComposeRecipe();
      } else {
        handleCancelCompose();
      }
      return;
    }
    ensureConsentThenRun({ kind: 'compose' });
  };

  // Shutter silently saves into the in-app Draft Library so user can keep shooting smoothly
  const takePhotoNow = useCallback(async () => {
    if (IS_NATIVE_VISION_AVAILABLE ? !visionCameraRef.current : !cameraRef.current) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      shutterBlink.setValue(0);
      Animated.sequence([
        Animated.timing(shutterBlink, { toValue: 0.42, duration: 55, useNativeDriver: true }),
        Animated.timing(shutterBlink, { toValue: 0, duration: 110, useNativeDriver: true }),
      ]).start();

      const photo = IS_NATIVE_VISION_AVAILABLE
        ? await visionCameraRef.current!.capturePhoto(0.93, false)
        : await cameraRef.current!.takePictureAsync({
            quality: 0.92,
          });
      if (photo?.uri) {
        const croppedUri = await cropPhotoToAspectRatio(
          photo.uri,
          photo.width,
          photo.height,
          aspectRatio,
        );
        const draft = await saveDraftFromTempUri({
          tempUri: croppedUri,
          contextHint,
          profileId: activeShotRecipe?.profileId ?? activeProfile.id,
          aspectRatio,
          aperture,
          source: 'camera',
          // Never attach pre-shot AI Compose overlays/score to the newly captured photo;
          // user can tap "Chấm điểm AI" in Album to analyze the actual saved shot.
          aiResult: null,
        });
        setDrafts((prev) => [draft, ...prev]);
        recordTopicShot(tasteProfile, contextHint).then(setTasteProfile);

        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setSavedToast(true);
        toastTimerRef.current = setTimeout(() => setSavedToast(false), 1400);
      }
    } catch {
      shutterBlink.setValue(0);
      Alert.alert('Không chụp được ảnh', 'Vui lòng thử lại.');
    }
  }, [
    activeProfile.id,
    activeShotRecipe?.profileId,
    aperture,
    aspectRatio,
    contextHint,
    shutterBlink,
    tasteProfile,
  ]);

  // Reset pinch scale to 1.0 whenever user picks a different pose
  useEffect(() => {
    setPoseScale(1.0);
  }, [activePoseId]);

  // Turn off Hands-free automatically when user clears the active pose
  useEffect(() => {
    if (!activePose && handsFreeEnabled) {
      setHandsFreeEnabled(false);
    }
    handsFreeLockMsRef.current = 0;
    handsFreeHalfTickedRef.current = false;
    handsFreeAnchorRef.current = null;
  }, [activePose, handsFreeEnabled]);

  // Real-time Hands-free Capture loop: matches live ANE skeleton to active pose + requires !eyesClosed
  useEffect(() => {
    if (
      !handsFreeEnabled ||
      !activePose ||
      !cameraActive ||
      isComposeMode ||
      !IS_NATIVE_VISION_AVAILABLE
    ) {
      handsFreeLockMsRef.current = 0;
      handsFreeLastTickRef.current = 0;
      handsFreeHalfTickedRef.current = false;
      setHandsFreeBanner(null);
      return;
    }

    const LOCK_DURATION_MS = 1100;
    const COOLDOWN_MS = 3800;

    const tick = () => {
      const now = Date.now();
      if (countdown !== null || handsFreeShootingRef.current) return;

      if (now < handsFreeCooldownUntilRef.current) {
        handsFreeLockMsRef.current = 0;
        handsFreeHalfTickedRef.current = false;
        handsFreeLastTickRef.current = now;
        setHandsFreeBanner({
          score: 100,
          lockProgress: 1,
          cooldownActive: true,
          tone: 'locked',
          hint: 'Đã tự chụp',
        });
        return;
      }

      const freshTelemetry =
        now - latestTelemetryTimestampRef.current <= 1600
          ? latestTelemetryRef.current
          : null;

      const evalRes = evaluateLivePoseMatch({
        pose: activePose,
        telemetry: freshTelemetry,
        stageWidth: viewSize.width,
        stageHeight: viewSize.height,
        poseScale,
        mirrored: poseMirrored,
        renderModeOverride: activePoseRenderMode,
        deviceOrientation: sensors.deviceOrientation,
        prevAnchor: handsFreeAnchorRef.current,
      });
      handsFreeAnchorRef.current = evalRes.anchor;

      const dt =
        handsFreeLastTickRef.current > 0
          ? Math.min(280, Math.max(40, now - handsFreeLastTickRef.current))
          : 150;
      handsFreeLastTickRef.current = now;

      if (evalRes.isReadyToLock) {
        handsFreeLockMsRef.current = Math.min(
          LOCK_DURATION_MS,
          handsFreeLockMsRef.current + dt,
        );
        if (
          handsFreeLockMsRef.current >= LOCK_DURATION_MS * 0.5 &&
          !handsFreeHalfTickedRef.current
        ) {
          handsFreeHalfTickedRef.current = true;
          Haptics.selectionAsync().catch(() => {});
        }
      } else if (evalRes.eyesClosed) {
        // Gentle decay during a natural blink — never triggers shutter while eyes are closed
        handsFreeLockMsRef.current = Math.max(0, handsFreeLockMsRef.current - dt * 0.5);
      } else {
        handsFreeLockMsRef.current = Math.max(0, handsFreeLockMsRef.current - dt * 1.35);
        if (handsFreeLockMsRef.current < 260) {
          handsFreeHalfTickedRef.current = false;
        }
      }

      const lockProgress = Math.min(1, handsFreeLockMsRef.current / LOCK_DURATION_MS);

      if (handsFreeLockMsRef.current >= LOCK_DURATION_MS && !evalRes.eyesClosed) {
        handsFreeLockMsRef.current = 0;
        handsFreeHalfTickedRef.current = false;
        handsFreeCooldownUntilRef.current = now + COOLDOWN_MS;
        handsFreeShootingRef.current = true;

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setHandsFreeBanner({
          score: 100,
          lockProgress: 1,
          cooldownActive: true,
          tone: 'locked',
          hint: 'Đã tự chụp',
        });

        takePhotoNow()
          .then(() => {
            if (settings.voiceEnabled) {
              Speech.speak('Đã chụp', { language: 'vi-VN', rate: 1.06 });
            }
          })
          .finally(() => {
            handsFreeShootingRef.current = false;
          });
        return;
      }

      setHandsFreeBanner({
        score: evalRes.score,
        lockProgress,
        cooldownActive: false,
        tone: evalRes.tone,
        hint: evalRes.hint,
      });
    };

    tick();
    const timer = setInterval(tick, 150);
    return () => clearInterval(timer);
  }, [
    activePose,
    activePoseRenderMode,
    cameraActive,
    countdown,
    handsFreeEnabled,
    isComposeMode,
    poseMirrored,
    poseScale,
    sensors.deviceOrientation,
    settings.voiceEnabled,
    takePhotoNow,
    viewSize.height,
    viewSize.width,
  ]);

  const poseOverlayAccentColor = useMemo(() => {
    if (!handsFreeEnabled || !handsFreeBanner) return '#FFFFFF';
    if (handsFreeBanner.cooldownActive || handsFreeBanner.tone === 'locked') return '#34D399';
    if (handsFreeBanner.tone === 'eyes_closed') return '#FB7185';
    if (handsFreeBanner.tone === 'warm') return '#F5C451';
    return '#FFFFFF';
  }, [handsFreeBanner, handsFreeEnabled]);

  const handleShutterPress = () => {
    if (countdown !== null || composePhase === 'scanning') return;
    if (timerSec === 0) {
      takePhotoNow();
      return;
    }
    let remaining = timerSec;
    setCountdown(remaining);
    Haptics.selectionAsync().catch(() => {});
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCountdown(null);
        takePhotoNow();
      } else {
        setCountdown(remaining);
        Haptics.selectionAsync().catch(() => {});
      }
    }, 1000);
  };

  const handleImportFromLibrary = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.88,
    });
    if (picked.canceled || !picked.assets[0]?.uri) return;
    const draft = await saveDraftFromTempUri({
      tempUri: picked.assets[0].uri,
      contextHint,
      source: 'imported',
    });
    setDrafts((prev) => [draft, ...prev]);
    setActiveTab('album');
  };

  const handleSaveDraftsToPhotos = async (ids: string[]) => {
    const targets = drafts.filter((d) => ids.includes(d.id) && !d.savedToLibrary);
    if (targets.length === 0) return;
    setSavingIds((prev) => Array.from(new Set([...prev, ...targets.map((t) => t.id)])));
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) {
        Alert.alert('Cần quyền Thư viện Ảnh', 'Hãy cho phép ứng dụng lưu ảnh vào iPhone.');
        return;
      }
      let nextList = drafts;
      let nextTaste = tasteProfile;
      for (const item of targets) {
        await MediaLibrary.Asset.create(item.uri);
        nextList = await updateDraftInStore(item.id, { savedToLibrary: true });
        nextTaste = await recordTopicSaved(nextTaste, item.contextHint);
      }
      setDrafts(nextList);
      setTasteProfile(nextTaste);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (targets.length > 1) {
        Alert.alert('Đã lưu', `Đã lưu ${targets.length} ảnh vào thư viện Ảnh iPhone.`);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Lỗi không xác định.';
      Alert.alert('Lưu thất bại', `Không thể lưu ảnh vào thư viện: ${detail}`);
    } finally {
      setSavingIds((prev) => prev.filter((id) => !ids.includes(id)));
    }
  };

  const handleDeleteDrafts = async (ids: string[]) => {
    const next = await deleteDraftsFromStore(ids);
    setDrafts(next);
  };

  const handleClearSavedDrafts = async () => {
    const savedIds = drafts.filter((d) => d.savedToLibrary).map((d) => d.id);
    if (savedIds.length === 0) return;
    await handleDeleteDrafts(savedIds);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  const cycleAspectRatio = () => {
    const idx = ASPECT_RATIO_OPTIONS.findIndex((item) => item.id === aspectRatio);
    const nextRatio = ASPECT_RATIO_OPTIONS[(idx + 1) % ASPECT_RATIO_OPTIONS.length].id;
    setAspectRatio(nextRatio);
    persistSettings({ ...settings, defaultAspectRatio: nextRatio });
    Haptics.selectionAsync().catch(() => {});
  };

  const cycleGrid = () => {
    const nextGrid = GRID_ORDER[(GRID_ORDER.indexOf(gridMode) + 1) % GRID_ORDER.length];
    setGridMode(nextGrid);
    persistSettings({ ...settings, defaultGrid: nextGrid });
    Haptics.selectionAsync().catch(() => {});
  };

  const cycleFlash = () => {
    const order: FlashMode[] = ['off', 'auto', 'on'];
    setFlash(order[(order.indexOf(flash) + 1) % order.length]);
    Haptics.selectionAsync().catch(() => {});
  };

  const cycleTimer = () => {
    const order: (0 | 3 | 5)[] = [0, 3, 5];
    setTimerSec(order[(order.indexOf(timerSec) + 1) % order.length]);
    Haptics.selectionAsync().catch(() => {});
  };

  const evOverlayOpacity = Math.abs(evValue) * 0.14;
  const evOverlayColor = evValue >= 0 ? 'rgba(255,255,245,1)' : 'rgba(0,0,0,1)';

  const showFloatingTabBar =
    !(activeTab === 'camera' && isComposeMode) &&
    !(activeTab === 'album' && albumDetailOpen);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />

      {/* TAB 1: CAMERA */}
      {activeTab === 'camera' && (
        !permission ? (
          <View style={styles.permissionScreen}>
            <ActivityIndicator size="large" color="#F5C451" />
          </View>
        ) : !permission.granted ? (
          <SafeAreaView style={styles.permissionScreen}>
            <View style={styles.permissionCard}>
              <View style={styles.permIcon}>
                <Ionicons name="camera" size={34} color="#F5C451" />
              </View>
              <Text style={styles.permTitle}>ShotCoach AI cần quyền Camera</Text>
              <Text style={styles.permDesc}>
                Mở camera để sử dụng AI căn góc trực quan, chạm lấy nét/đo sáng và
                chấm điểm chọn ảnh đẹp trong Thư viện.
              </Text>
              <Pressable style={styles.permPrimaryBtn} onPress={requestPermission}>
                <Text style={styles.permPrimaryText}>Cho phép dùng Camera</Text>
              </Pressable>
              <Pressable style={styles.permSecondaryBtn} onPress={handleImportFromLibrary}>
                <Ionicons name="images-outline" size={18} color="#FFFFFF" />
                <Text style={styles.permSecondaryText}>Hoặc nhập ảnh từ thư viện để chấm điểm</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        ) : (
          <View style={styles.root}>
            {/* Balanced WYSIWYG Viewfinder Viewport seated cleanly between top HUD and bottom deck */}
            <View
              style={[
                styles.cameraViewport,
                isComposeMode
                  ? {
                      paddingTop: insets.top + 8,
                      paddingBottom:
                        insets.bottom + (composePhase === 'ready' && aiResult ? 228 : 172),
                    }
                  : {
                      paddingTop: insets.top + 78,
                      paddingBottom: insets.bottom + 188,
                    },
              ]}
            >
              <View style={styles.stageBounds} onLayout={handleViewportLayout}>
              <Animated.View
                style={[
                  styles.cameraStage,
                  stageFrame
                    ? { width: stageAnimW, height: stageAnimH }
                    : styles.cameraStageFallback,
                ]}
                onLayout={handleLayout}
              >
              {IS_NATIVE_VISION_AVAILABLE && ShotCoachVisionView ? (
                <ShotCoachVisionView
                  ref={visionCameraRef}
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  flash={flash === 'screen' ? 'off' : flash}
                  active={cameraActive}
                  zoomMultiplier={zoomMultiplier}
                  exposureEv={evValue}
                  blurAperture={getCoreImageBlurAperture(aperture) ?? 0}
                  visionEnabled={cameraActive}
                  trackingTarget={
                    manualSubjectBox
                      ? manualSubjectBox
                      : isComposeMode && aiResult
                        ? {
                            xmin: aiResult.best_crop.xmin,
                            ymin: aiResult.best_crop.ymin,
                            xmax: aiResult.best_crop.xmax,
                            ymax: aiResult.best_crop.ymax,
                          }
                        : null
                  }
                  onHardwareInfo={handleNativeHardwareInfo}
                  onVisionTelemetry={handleVisionTelemetry}
                />
              ) : (
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  flash={flash}
                  zoom={hardwareZoom.cameraZoom}
                  autofocus={autofocusMode}
                  selectedLens={hardwareZoom.selectedLens}
                  animateShutter={false}
                  active={cameraActive}
                  onCameraReady={handleCameraReady}
                  onAvailableLensesChanged={handleAvailableLensesChanged}
                />
              )}

              {!IS_NATIVE_VISION_AVAILABLE && focusVisible && Math.abs(evValue) > 0.04 && (
                <View
                  pointerEvents="none"
                  style={[
                    styles.absFill,
                    { backgroundColor: evOverlayColor, opacity: evOverlayOpacity },
                  ]}
                />
              )}

              {/* Unified touch layer: Tap = Focus, Hold = AE/AF Lock, Vertical Swipe = 60fps EV */}
              <View style={styles.absFill} {...stagePanResponder.panHandlers} />

              <CompositionGrid mode={gridMode} width={viewSize.width} height={viewSize.height} />

              <PoseOverlay
                pose={activePose}
                opacity={settings.poseOpacity}
                strokeWidth={settings.poseStrokeWidth ?? 2.0}
                poseScale={poseScale}
                width={viewSize.width}
                height={viewSize.height}
                mirrored={poseMirrored}
                renderModeOverride={activePoseRenderMode}
                deviceOrientation={sensors.deviceOrientation}
                accentColor={poseOverlayAccentColor}
              />

              {IS_NATIVE_VISION_AVAILABLE && (
                <LiveVisionOverlay
                  telemetry={visionTelemetry}
                  width={viewSize.width}
                  height={viewSize.height}
                  isComposeMode={isComposeMode}
                  blurActive={aperture !== 'off'}
                  skeletonOpacity={settings.skeletonOpacity ?? 0.75}
                  showGuides={showVisionGuides}
                  handsFreeBanner={handsFreeEnabled && activePose ? handsFreeBanner : null}
                />
              )}

              <DotScanOverlay
                visible={composePhase === 'scanning'}
                width={viewSize.width}
                height={viewSize.height}
              />

              <ARComposeOverlay
                phase={composePhase}
                result={aiResult}
                width={viewSize.width}
                height={viewSize.height}
                livePitchDeg={sensors.pitchDeg}
                trackedSubject={trackedSubject}
                onAimLocked={handleAimLocked}
                onZoomFrameDone={handleZoomFrameDone}
              />

              <SubjectDrawOverlay
                width={viewSize.width}
                height={viewSize.height}
                drawingEnabled={isDrawSubjectMode}
                lockedBox={manualSubjectBox}
                trackedBox={
                  IS_NATIVE_VISION_AVAILABLE && manualSubjectBox
                    ? trackedSubject?.box ?? null
                    : null
                }
                isNativeTracking={IS_NATIVE_VISION_AVAILABLE}
                onBoxCommitted={(box) => {
                  setManualSubjectBox(box);
                  setIsDrawSubjectMode(false);
                }}
                onClearBox={() => setManualSubjectBox(null)}
                onCancelDraw={() => setIsDrawSubjectMode(false)}
              />

              {focusTap && (
                <FocusReticle
                  x={focusTap.x}
                  y={focusTap.y}
                  visible={focusVisible}
                  evValue={evValue}
                  locked={focusLocked}
                  isAdjustingEv={isAdjustingEv}
                  stageWidth={viewSize.width}
                />
              )}

              <Animated.View
                pointerEvents="none"
                style={[styles.shutterBlink, { opacity: shutterBlink }]}
              />

              {countdown !== null && (
                <View style={styles.countdownOverlay}>
                  <Text style={styles.countdownText}>{countdown}</Text>
                </View>
              )}

              {/* Subtle toast when photo saved to in-app drafts */}
              {savedToast && (
                <View pointerEvents="none" style={styles.draftToastWrap}>
                  <View style={styles.draftToast}>
                    <Ionicons name="checkmark-circle" size={14} color="#34D399" />
                    <Text style={styles.draftToastText}>Đã lưu vào Thư viện</Text>
                  </View>
                </View>
              )}

              {/* Landscape HorizonLevel anchored cleanly along physical top edge */}
              {!isComposeMode &&
                settings.showHorizon &&
                sensors.deviceOrientation !== 'portrait' && (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.landscapeHorizonWrap,
                      sensors.deviceOrientation === 'landscapeLeft'
                        ? styles.landscapeHorizonRight
                        : styles.landscapeHorizonLeft,
                    ]}
                  >
                    <HorizonLevel
                      rollDeg={sensors.rollDeg}
                      pitchDeg={sensors.pitchDeg}
                      isLevel={sensors.isLevel}
                      angleLabel={sensors.angleLabel}
                      visible={true}
                      deviceOrientation={sensors.deviceOrientation}
                    />
                  </View>
                )}

              </Animated.View>
              </View>
            </View>

            {/* Floating Top HUD: pushed snug under Dynamic Island, with ANE pill & HorizonLevel OUTSIDE viewfinder */}
            <View
              style={[styles.topSafe, { top: Math.max(4, insets.top - 5) }]}
              pointerEvents="box-none"
            >
              {!isComposeMode ? (
                <>
                  <View style={styles.photographerBar}>
                    <Pressable
                      style={[
                        styles.photographerPill,
                        { borderColor: `${activeProfile.badgeColor}66` },
                      ]}
                      onPress={() => {
                        setShowPhotographerPicker(true);
                        Haptics.selectionAsync().catch(() => {});
                      }}
                    >
                      <View
                        style={[
                          styles.photographerDot,
                          { backgroundColor: activeProfile.badgeColor },
                        ]}
                      />
                      <Text style={styles.photographerName} numberOfLines={1}>
                        {activeProfile.name}:
                      </Text>
                      <Text style={styles.photographerRole} numberOfLines={1}>
                        {activeProfile.isGeneral
                          ? 'Mọi bối cảnh'
                          : activeProfile.role.replace('Nhiếp ảnh gia ', '')}
                      </Text>
                      <Ionicons name="chevron-down" size={13} color="rgba(255,255,255,0.7)" />
                    </Pressable>
                  </View>

                  <View style={styles.topHudRow} pointerEvents="box-none">
                    <View
                      style={styles.topHudLeft}
                      pointerEvents="box-none"
                      onLayout={(e) => {
                        const w = Math.round(e.nativeEvent.layout.width);
                        if (w !== leftHudW) setLeftHudW(w);
                      }}
                    >
                      {IS_NATIVE_VISION_AVAILABLE && (
                        <VisionStatusPill
                          telemetry={visionTelemetry}
                          showGuides={showVisionGuides}
                          onToggleGuides={() => setShowVisionGuides((v) => !v)}
                        />
                      )}
                    </View>

                    <View style={styles.horizonWrap} pointerEvents="none">
                      <HorizonLevel
                        rollDeg={sensors.rollDeg}
                        pitchDeg={sensors.pitchDeg}
                        isLevel={sensors.isLevel}
                        angleLabel={sensors.angleLabel}
                        visible={
                          settings.showHorizon &&
                          sensors.deviceOrientation === 'portrait'
                        }
                        deviceOrientation={sensors.deviceOrientation}
                      />
                    </View>

                    <View
                      pointerEvents="none"
                      style={{ width: leftHudW, flexShrink: 1 }}
                    />
                  </View>
                </>
              ) : null}
            </View>

            {/* Floating Translucent Camera Controls Deck (floatingInfo stacked cleanly above pills!) */}
            <SafeAreaView
              edges={['bottom']}
              style={[
                styles.bottomDeck,
                isComposeMode ? styles.bottomDeckFocused : styles.bottomDeckWithTab,
              ]}
              pointerEvents="box-none"
            >
              <View style={styles.floatingInfo} pointerEvents="box-none">
                {activePose && (() => {
                  const availModes = getAvailableRenderModes(activePose);
                  const curMode = resolveEffectiveRenderMode(activePose, activePoseRenderMode);
                  return (
                    <View style={styles.poseControlPill}>
                      {availModes.length > 1 && (
                        <Pressable
                          style={[styles.miniAction, { backgroundColor: 'rgba(245,196,81,0.2)' }]}
                          onPress={() => {
                            const idx = availModes.indexOf(curMode);
                            const next = availModes[(idx + 1) % availModes.length];
                            setActivePoseRenderMode(next);
                            Haptics.selectionAsync().catch(() => {});
                          }}
                        >
                          <Text style={[styles.miniOpacityText, { color: '#FDE68A' }]}>
                            {POSE_RENDER_MODE_LABELS[curMode]}
                          </Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={[
                          styles.miniAction,
                          handsFreeEnabled && styles.miniActionHandsFreeActive,
                        ]}
                        onPress={() => {
                          if (!IS_NATIVE_VISION_AVAILABLE) {
                            Alert.alert(
                              'Cần bản .ipa Native',
                              'Tự chụp rảnh tay dùng chip Apple Vision Neural Engine trực tiếp trên iPhone (cài qua bản .ipa).',
                            );
                            return;
                          }
                          setHandsFreeEnabled((prev) => {
                            const next = !prev;
                            handsFreeCooldownUntilRef.current = 0;
                            handsFreeLockMsRef.current = 0;
                            handsFreeHalfTickedRef.current = false;
                            if (next) {
                              Haptics.notificationAsync(
                                Haptics.NotificationFeedbackType.Success,
                              ).catch(() => {});
                            } else {
                              Haptics.selectionAsync().catch(() => {});
                            }
                            return next;
                          });
                        }}
                      >
                        <Ionicons
                          name={handsFreeEnabled ? 'hand-left' : 'hand-left-outline'}
                          size={14}
                          color={handsFreeEnabled ? '#34D399' : '#FFFFFF'}
                        />
                      </Pressable>
                      <Pressable style={styles.miniAction} onPress={() => setPoseMirrored((v) => !v)}>
                        <Ionicons name="swap-horizontal" size={15} color="#FFFFFF" />
                      </Pressable>
                      {Math.abs(poseScale - 1.0) >= 0.03 && (
                        <Pressable
                          style={[styles.miniAction, { backgroundColor: 'rgba(94,234,212,0.18)' }]}
                          onPress={() => {
                            setPoseScale(1.0);
                            Haptics.selectionAsync().catch(() => {});
                          }}
                        >
                          <Text style={[styles.miniOpacityText, { color: '#5EEAD4' }]}>
                            {poseScale.toFixed(2).replace(/0$/, '')}x
                          </Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.miniAction}
                        onPress={() => {
                          const next =
                            settings.poseOpacity >= 0.85 ? 0.35 : settings.poseOpacity + 0.25;
                          persistSettings({
                            ...settings,
                            poseOpacity: Math.min(1, Number(next.toFixed(2))),
                          });
                        }}
                      >
                        <Text style={styles.miniOpacityText}>
                          {Math.round(settings.poseOpacity * 100)}%
                        </Text>
                      </Pressable>
                      <Pressable
                        style={styles.miniAction}
                        onPress={() => {
                          setActivePoseId(null);
                          setActivePoseRenderMode(null);
                          setHandsFreeEnabled(false);
                          setPoseScale(1.0);
                        }}
                      >
                        <Ionicons name="close" size={15} color="#FB7185" />
                      </Pressable>
                    </View>
                  );
                })()}

                {/* Tầng 2 (upper tier): Transparent Lens / Zoom Dial */}
                {(!isComposeMode || composePhase !== 'scanning') && (
                  <ZoomDialControl
                    facing={facing}
                    availableLenses={availableLenses}
                    nativeHardware={nativeHardware}
                    zoomMultiplier={zoomMultiplier}
                    showFlipButton={isComposeMode}
                    onChangeZoom={setZoomMultiplier}
                    onFlipCamera={() => {
                      setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
                      setZoomMultiplier(1.0);
                      Haptics.selectionAsync().catch(() => {});
                    }}
                  />
                )}

                {/* Tầng 1 (lower tier): Transparent Camera Controls OR inline BlurWheelPicker (auto-hides on release) */}
                {!isComposeMode && (
                  showApertureBar ? (
                    <View style={[styles.transparentControlsBar, { paddingHorizontal: 6 }]}>
                      <BlurWheelPicker
                        value={aperture}
                        onChange={(nextPreset) => {
                          setAperture(nextPreset);
                          persistSettings({ ...settings, defaultAperture: nextPreset });
                        }}
                        onAutoHide={() => setShowApertureBar(false)}
                        isNativeCamera={IS_NATIVE_VISION_AVAILABLE}
                        hasNativeDepth={Boolean(nativeHardware?.hasDepthSupport)}
                      />
                    </View>
                  ) : (
                    <View style={styles.transparentControlsBar}>
                      <Pressable style={[styles.topChip, styles.slotIcon]} onPress={cycleFlash}>
                        <Ionicons
                          name={
                            flash === 'on'
                              ? 'flash'
                              : flash === 'auto'
                                ? 'flash-outline'
                                : 'flash-off'
                          }
                          size={17}
                          color={flash === 'off' ? 'rgba(255,255,255,0.85)' : '#F5C451'}
                          style={styles.controlIconShadow}
                        />
                      </Pressable>

                      <Pressable style={[styles.topChip, styles.slotRatio]} onPress={cycleAspectRatio}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.topChipText,
                            aspectRatio !== '3:4' && { color: '#5EEAD4' },
                          ]}
                        >
                          {aspectRatio}
                        </Text>
                      </Pressable>

                      <Pressable
                        style={[
                          styles.topChip,
                          styles.slotAperture,
                          aperture !== 'off' && styles.topChipActive,
                        ]}
                        onPress={() => {
                          setShowApertureBar(true);
                          Haptics.selectionAsync().catch(() => {});
                        }}
                      >
                        <Ionicons
                          name="aperture-outline"
                          size={15}
                          color={aperture !== 'off' ? '#F5C451' : '#FFFFFF'}
                          style={styles.controlIconShadow}
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.topChipText,
                            aperture !== 'off' && { color: '#F5C451' },
                          ]}
                        >
                          {getBlurChipLabel(aperture)}
                        </Text>
                      </Pressable>

                      <Pressable style={[styles.topChip, styles.slotGrid]} onPress={cycleGrid}>
                        <Ionicons
                          name="grid-outline"
                          size={15}
                          color="#FFFFFF"
                          style={styles.controlIconShadow}
                        />
                        <Text numberOfLines={1} style={styles.topChipText}>
                          {GRID_LABELS[gridMode]}
                        </Text>
                      </Pressable>

                      <Pressable style={[styles.topChip, styles.slotTimer]} onPress={cycleTimer}>
                        <Ionicons
                          name="timer-outline"
                          size={15}
                          color={timerSec > 0 ? '#F5C451' : '#FFFFFF'}
                          style={styles.controlIconShadow}
                        />
                        <Text
                          numberOfLines={1}
                          style={[styles.topChipText, timerSec > 0 && { color: '#F5C451' }]}
                        >
                          {timerSec === 0 ? '0s' : `${timerSec}s`}
                        </Text>
                      </Pressable>

                      <Pressable
                        style={[
                          styles.topChip,
                          styles.slotIcon,
                          (isDrawSubjectMode || manualSubjectBox) && styles.topChipActive,
                        ]}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setIsDrawSubjectMode((prev) => !prev);
                        }}
                      >
                        <SubjectSelectIcon
                          size={17}
                          color={
                            isDrawSubjectMode || manualSubjectBox
                              ? '#F5C451'
                              : '#FFFFFF'
                          }
                          active={Boolean(isDrawSubjectMode || manualSubjectBox)}
                        />
                      </Pressable>

                      <Pressable
                        style={[styles.topChip, styles.slotIcon]}
                        onPress={() =>
                          persistSettings({ ...settings, showHorizon: !settings.showHorizon })
                        }
                      >
                        <Ionicons
                          name="analytics-outline"
                          size={16}
                          color={settings.showHorizon ? '#34D399' : 'rgba(255,255,255,0.72)'}
                          style={styles.controlIconShadow}
                        />
                      </Pressable>

                      <Pressable
                        style={[styles.topChip, styles.slotIcon]}
                        onPress={() => {
                          setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
                          setZoomMultiplier(1.0);
                          Haptics.selectionAsync().catch(() => {});
                        }}
                      >
                        <Ionicons
                          name="camera-reverse-outline"
                          size={18}
                          color="#FFFFFF"
                          style={styles.controlIconShadow}
                        />
                      </Pressable>
                    </View>
                  )
                )}
              </View>
              <BlurView intensity={48} tint="dark" style={styles.bottomGlassCard}>
                {!isComposeMode ? null : composePhase === 'ready' && aiResult ? (
                  <ComposeBottomStrip
                    result={aiResult}
                    activePoseId={activePoseId}
                    isSpeaking={isSpeaking}
                    onSpeakPrompt={() => speakVietnamese(aiResult.subject_voice_prompt)}
                    onQuickSelectPose={(nextPoseId) => {
                      setActivePoseId(nextPoseId);
                      setActivePoseRenderMode(null);
                    }}
                    onCancelCompose={handleCancelCompose}
                    onOpenDetails={() => setShowCoachSheet(true)}
                  />
                ) : (
                  <View style={styles.composeLensBar}>
                    <Text style={styles.composeZoomLabel}>
                      {composePhase === 'scanning'
                        ? 'Đang phân tích khung hình...'
                        : composePhase === 'aim_ring'
                          ? 'Căn vòng tròn vào chủ thể'
                          : composePhase === 'zoom_frame'
                            ? 'Đang căn khung đề xuất...'
                            : 'Chế độ AI Compose'}
                    </Text>
                  </View>
                )}

                <View style={styles.shutterRow}>
                  {isComposeMode ? (
                    aiResult?.has_person ? (
                      <Pressable style={styles.sideAction} onPress={() => setShowPosePicker(true)}>
                        <View style={styles.sideIconCircle}>
                          <Ionicons name="body-outline" size={22} color="#FFFFFF" />
                        </View>
                        <Text style={styles.sideLabel}>Khung dáng</Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        style={styles.sideAction}
                        onPress={() => runLiveCompose()}
                        disabled={composePhase === 'scanning'}
                      >
                        <View style={styles.sideIconCircle}>
                          <Ionicons name="refresh" size={22} color="#5EEAD4" />
                        </View>
                        <Text style={styles.sideLabel}>Quét lại</Text>
                      </Pressable>
                    )
                  ) : (
                    <Pressable style={styles.sideAction} onPress={() => setShowPosePicker(true)}>
                      <View style={styles.sideIconCircle}>
                        <Ionicons name="body-outline" size={22} color="#FFFFFF" />
                      </View>
                      <Text style={styles.sideLabel}>Khung dáng</Text>
                    </Pressable>
                  )}

                  <Pressable
                    style={styles.shutterOuter}
                    onPress={handleShutterPress}
                    disabled={composePhase === 'scanning'}
                  >
                    <View style={styles.shutterInner} />
                  </Pressable>

                  <Pressable
                    style={styles.sideAction}
                    onPress={handleComposeButton}
                    disabled={composePhase === 'scanning'}
                  >
                    <View
                      style={[
                        styles.sideIconCircle,
                        !isComposeMode
                          ? styles.aiIconCircle
                          : composePhase === 'ready'
                            ? styles.applyAiCircle
                            : styles.exitAiCircle,
                      ]}
                    >
                      {composePhase === 'scanning' ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Ionicons
                          name={
                            !isComposeMode
                              ? 'scan-outline'
                              : composePhase === 'ready'
                                ? 'checkmark'
                                : 'close'
                          }
                          size={23}
                          color={
                            !isComposeMode || composePhase === 'ready' ? '#111114' : '#FFFFFF'
                          }
                        />
                      )}
                    </View>
                    <Text
                      style={[
                        styles.sideLabel,
                        {
                          color: !isComposeMode
                            ? '#F5C451'
                            : composePhase === 'ready'
                              ? '#34D399'
                              : 'rgba(255,255,255,0.9)',
                        },
                      ]}
                    >
                      {!isComposeMode
                        ? 'AI Compose'
                        : composePhase === 'ready'
                          ? 'Áp dụng'
                          : 'Huỷ AI'}
                    </Text>
                  </Pressable>
                </View>
              </BlurView>
            </SafeAreaView>
          </View>
        )
      )}

      {/* TAB 2: DRAFT LIBRARY & INLINE AI REVIEW */}
      {activeTab === 'album' && (
        <AlbumScreen
          drafts={drafts}
          skillStyles={skillsBundle.styles}
          analyzingDraftId={analyzingDraftId}
          savingIds={savingIds}
          isSpeaking={isSpeaking}
          onImportFromLibrary={handleImportFromLibrary}
          onAnalyzeDraft={(draft) => ensureConsentThenRun({ kind: 'draft', draft })}
          onSaveDraftsToPhotos={handleSaveDraftsToPhotos}
          onSaveFilteredDraft={async (sourceDraft, filteredTempUri, _label, keepAiResult = true) => {
            const created = await saveDraftFromTempUri({
              tempUri: filteredTempUri,
              contextHint: sourceDraft.contextHint,
              profileId: sourceDraft.profileId,
              aspectRatio: sourceDraft.aspectRatio,
              aperture: sourceDraft.aperture,
              source: 'camera',
              aiResult: keepAiResult ? sourceDraft.aiResult ?? null : null,
            });
            setDrafts((prev) => [created, ...prev]);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            return created;
          }}
          onDeleteDrafts={handleDeleteDrafts}
          onSpeakPrompt={speakVietnamese}
          onGoToCamera={() => setActiveTab('camera')}
          onDetailVisibilityChange={setAlbumDetailOpen}
        />
      )}

      {/* TAB 3: ME / SETTINGS */}
      {activeTab === 'me' && (
        <ProfileSettingsScreen
          settings={settings}
          tasteProfile={tasteProfile}
          draftCount={drafts.length}
          savedCount={savedCount}
          skillsVersion={skillsBundle.version}
          skillsSource={skillsSource}
          syncingSkills={syncingSkills}
          detectedCamerasSummary={detectedCamerasSummary}
          onSyncSkills={() => {
            handleSyncSkills();
          }}
          onUpdateSettings={persistSettings}
          onResetTaste={() => {
            resetTasteCounts(tasteProfile).then(setTasteProfile);
          }}
          onClearSavedDrafts={handleClearSavedDrafts}
        />
      )}

      {/* Doka-style Floating 3-Tab Pill */}
      {showFloatingTabBar && (
        <SafeAreaView
          edges={['bottom']}
          style={styles.tabDockOverlay}
          pointerEvents="box-none"
        >
          <FloatingTabBar
            activeTab={activeTab}
            latestDraftUri={drafts[0]?.uri ?? null}
            draftCount={drafts.length}
            onSelectTab={(tab) => {
              if (tab !== 'album') setAlbumDetailOpen(false);
              setActiveTab(tab);
              Haptics.selectionAsync().catch(() => {});
            }}
          />
        </SafeAreaView>
      )}

      {/* Modals used ONLY from main Camera screen (never stacked over Album detail!) */}
      <PhotographerPickerModal
        visible={showPhotographerPicker}
        profiles={skillsBundle.profiles}
        activeProfileId={activeProfile.id}
        skillsVersion={skillsBundle.version}
        syncing={syncingSkills}
        onSelectProfile={(profile: PhotographerProfile) => {
          const safeRatio = getAspectRatioMeta(profile.recommendedRatio).id;
          setActiveProfileId(profile.id);
          setContextHint(profile.contextHint);
          setAspectRatio(safeRatio);
          setAperture(profile.recommendedAperture);
          setGridMode(profile.recommendedGrid);
          applyLens(profile.recommendedLens);
          persistSettings({
            ...settings,
            activeProfileId: profile.id,
            defaultAspectRatio: safeRatio,
            defaultAperture: profile.recommendedAperture,
            defaultGrid: profile.recommendedGrid,
          });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }}
        onSyncSkills={() => {
          handleSyncSkills();
        }}
        onClose={() => setShowPhotographerPicker(false)}
      />

      <TopicTipModal
        visible={showTopicTip}
        profile={activeProfile}
        onClose={() => setShowTopicTip(false)}
        onApplyPreset={({ ratio, aperture: nextAperture, lens: nextLens, grid: nextGrid }) => {
          const safeRatio = getAspectRatioMeta(ratio).id;
          setAspectRatio(safeRatio);
          setAperture(nextAperture);
          setGridMode(nextGrid);
          applyLens(nextLens);
          persistSettings({
            ...settings,
            defaultAspectRatio: safeRatio,
            defaultAperture: nextAperture,
            defaultGrid: nextGrid,
          });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }}
      />

      <PosePickerModal
        visible={showPosePicker}
        activePoseId={activePoseId}
        customPoses={customPoses}
        favoriteIds={favoritePoseIds}
        opacity={settings.poseOpacity}
        onSelectPose={(id) => {
          setActivePoseId(id);
          setActivePoseRenderMode(null);
          Haptics.selectionAsync().catch(() => {});
        }}
        onToggleFavorite={(poseId) => {
          setFavoritePoseIds((prev) => {
            const next = prev.includes(poseId)
              ? prev.filter((id) => id !== poseId)
              : [poseId, ...prev];
            saveFavoritePoseIds(next).catch(() => {});
            return next;
          });
        }}
        onOpenAddPose={() => {
          setShowPosePicker(false);
          setTimeout(() => setShowAddPoseModal(true), 220);
        }}
        onDeleteCustomPose={(poseId) => {
          deleteCustomPose(poseId)
            .then((nextList) => {
              setCustomPoses(nextList);
              setFavoritePoseIds((prev) => {
                const filtered = prev.filter((id) => id !== poseId);
                saveFavoritePoseIds(filtered).catch(() => {});
                return filtered;
              });
              if (activePoseId === poseId) {
                setActivePoseId(null);
                setActivePoseRenderMode(null);
              }
            })
            .catch(() => {});
        }}
        onChangeOpacity={(next) => persistSettings({ ...settings, poseOpacity: next })}
        onClose={() => setShowPosePicker(false)}
      />

      <AddCustomPoseModal
        visible={showAddPoseModal}
        availableTags={savedPoseTags}
        onClose={() => setShowAddPoseModal(false)}
        onSaved={(newPose) => {
          setCustomPoses((prev) => [newPose, ...prev]);
          if (newPose.tags && newPose.tags.length > 0) {
            setSavedPoseTags((prev) => mergeUniqueTags(newPose.tags, prev));
          }
          setActivePoseId(newPose.id);
          setActivePoseRenderMode(null);
          setShowAddPoseModal(false);
        }}
      />

      <CoachSuggestionSheet
        visible={showCoachSheet}
        result={aiResult}
        activePoseId={activePoseId}
        isSpeaking={isSpeaking}
        onClose={() => setShowCoachSheet(false)}
        onSelectPose={(id) => {
          setActivePoseId(id);
          setActivePoseRenderMode(null);
          Haptics.selectionAsync().catch(() => {});
          setShowCoachSheet(false);
        }}
        onApplyLensAndGrid={(nextLens, nextGrid) => {
          applyLens(nextLens);
          setGridMode(nextGrid);
          setShowCoachSheet(false);
        }}
        onSpeakPrompt={speakVietnamese}
        onApplyRecipe={handleApplyComposeRecipe}
        onCancelCompose={handleCancelCompose}
      />

      <AIConsentModal
        visible={showConsentModal}
        hasProxyConfigured={!!settings.proxyUrl.trim()}
        onAccept={() => {
          persistSettings({ ...settings, aiConsentAccepted: true });
          setShowConsentModal(false);
          const pending = pendingConsentAction;
          setPendingConsentAction(null);
          if (pending?.kind === 'compose') {
            runLiveCompose();
          } else if (pending?.kind === 'draft') {
            runDraftAnalysis(pending.draft);
          }
        }}
        onDecline={() => {
          persistSettings({ ...settings, aiConsentAccepted: false });
          setShowConsentModal(false);
          setPendingConsentAction(null);
        }}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ShotCoachMainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  absFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cameraViewport: {
    flex: 1,
    backgroundColor: '#000000',
  },
  stageBounds: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraStage: {
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: '#000000',
  },
  cameraStageFallback: {
    width: '100%',
    aspectRatio: 3 / 4,
  },
  stageTopOverlay: {
    position: 'absolute',
    top: 14,
    left: 12,
    right: 12,
    alignItems: 'center',
    gap: 8,
  },
  shutterBlink: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
  },
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  countdownText: {
    color: '#FFFFFF',
    fontSize: 96,
    fontWeight: '800',
  },
  draftToastWrap: {
    position: 'absolute',
    top: '22%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  draftToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12,14,18,0.88)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.45)',
  },
  draftToastText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  topSafe: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 12,
    paddingTop: 0,
    gap: 6,
  },
  transparentControlsBar: {
    width: '100%',
    maxWidth: 356,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 2,
    backgroundColor: 'transparent',
  },
  topChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'transparent',
  },
  slotIcon: {
    width: 32,
  },
  slotRatio: {
    width: 42,
  },
  slotAperture: {
    width: 58,
  },
  slotGrid: {
    width: 58,
  },
  slotTimer: {
    width: 42,
  },
  topChipActive: {
    backgroundColor: 'rgba(245,196,81,0.18)',
  },
  topChipText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.72)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  controlIconShadow: {
    textShadowColor: 'rgba(0,0,0,0.72)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  topicTipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12,12,16,0.78)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.32)',
    maxWidth: '94%',
  },
  topicTipText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  aperturePanel: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginHorizontal: 14,
    borderRadius: 14,
    paddingVertical: 7,
    paddingHorizontal: 8,
    gap: 5,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.28)',
  },
  apertureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aperturePill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  aperturePillActive: {
    backgroundColor: '#F5C451',
  },
  apertureText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '700',
  },
  apertureTextActive: {
    color: '#111114',
  },
  apertureHint: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11,
    paddingHorizontal: 2,
  },
  topHudRow: {
    width: '100%',
    minHeight: 42,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topHudLeft: {
    flexShrink: 0,
    justifyContent: 'center',
    zIndex: 2,
  },
  horizonWrap: {
    flexShrink: 0,
    marginHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  landscapeHorizonWrap: {
    position: 'absolute',
    top: '50%',
    marginTop: -21,
    width: 112,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 8,
  },
  landscapeHorizonRight: {
    right: -25,
  },
  landscapeHorizonLeft: {
    left: -25,
  },
  composeTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  composeBadgePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(10,12,16,0.82)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.38)',
  },
  composeBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  composeTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  composeMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(10,12,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
    maxWidth: '94%',
    backgroundColor: 'rgba(10,12,16,0.8)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.35)',
  },
  readyScoreBadge: {
    backgroundColor: 'rgba(52,211,153,0.18)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#34D399',
  },
  readyScoreText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '800',
  },
  readyPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
    flexShrink: 1,
  },
  floatingInfo: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
  },
  poseControlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(14,14,18,0.86)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.35)',
    maxWidth: '95%',
  },
  miniAction: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  miniActionHandsFreeActive: {
    backgroundColor: 'rgba(16,185,129,0.22)',
    borderColor: 'rgba(52,211,153,0.65)',
  },
  miniOpacityText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  tipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12,12,16,0.78)',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    maxWidth: '94%',
  },
  tipPillText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  bottomDeck: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    gap: 8,
  },
  bottomDeckWithTab: {
    paddingBottom: 62,
  },
  bottomDeckFocused: {
    paddingBottom: 10,
  },
  bottomGlassCard: {
    marginHorizontal: 10,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: 'rgba(18,18,24,0.46)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingTop: 8,
    paddingBottom: 8,
    gap: 6,
  },
  composeLensBar: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  composeZoomLabel: {
    color: 'rgba(94,234,212,0.92)',
    fontSize: 12,
    fontWeight: '700',
  },
  photographerBar: {
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  photographerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12,12,16,0.58)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderWidth: 1,
    maxWidth: '92%',
  },
  photographerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  photographerName: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  photographerRole: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '500',
    flexShrink: 1,
  },
  viewfinderLensRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  utilCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(12,12,16,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilSpacer: {
    width: 36,
    height: 36,
  },
  lensCluster: {
    flexDirection: 'row',
    backgroundColor: 'rgba(12,12,16,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 999,
    padding: 3,
    gap: 4,
  },
  lensBtn: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  lensBtnActive: {
    backgroundColor: '#1E1E24',
  },
  lensText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 12,
    fontWeight: '700',
  },
  lensTextActive: {
    color: '#F5C451',
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
    paddingTop: 2,
    paddingBottom: 2,
  },
  sideAction: {
    alignItems: 'center',
    gap: 3,
    width: 82,
  },
  sideIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiIconCircle: {
    backgroundColor: '#F5C451',
  },
  applyAiCircle: {
    backgroundColor: '#34D399',
  },
  exitAiCircle: {
    backgroundColor: 'rgba(251,113,133,0.28)',
    borderWidth: 1.5,
    borderColor: '#FB7185',
  },
  sideLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#FFFFFF',
  },
  tabDockCamera: {
    backgroundColor: '#09090B',
    paddingTop: 2,
  },
  tabDockOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  permissionScreen: {
    flex: 1,
    backgroundColor: '#09090B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permissionCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#15151B',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  permIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  permDesc: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  permPrimaryBtn: {
    width: '100%',
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  permPrimaryText: {
    color: '#111114',
    fontSize: 15,
    fontWeight: '700',
  },
  permSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  permSecondaryText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13.5,
    fontWeight: '500',
  },
});
