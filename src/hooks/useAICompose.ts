import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import {
  NativeCameraHardwareInfo,
  ShotCoachVisionViewRef,
  VisionTelemetryPayload,
  VisionTrackedSubject,
} from '../../modules/shotcoach-vision/src';
import { analyzeCameraFrame, OnDeviceVisionSnapshot } from '../services/aiCoach';
import {
  ActiveShotRecipe,
  AICoachResult,
  AIComposePhase,
  AperturePreset,
  AspectRatioOption,
  ContextHint,
  GridMode,
  NormalizedBox,
  NormalizedPoint,
  PhotographerProfile,
  PoseRenderMode,
  PoseTemplate,
  SkillsBundle,
  TasteProfile,
} from '../types';

export interface UseAIComposeOptions {
  composePhase: AIComposePhase;
  setComposePhase: React.Dispatch<React.SetStateAction<AIComposePhase>>;
  isNativeVisionAvailable: boolean;
  visionCameraRef: React.MutableRefObject<ShotCoachVisionViewRef | null>;
  cameraRef: React.MutableRefObject<CameraView | null>;
  latestTelemetryRef: React.MutableRefObject<VisionTelemetryPayload | null>;
  nativeHardware: NativeCameraHardwareInfo | null;
  minZoom: number;
  maxZoom: number;
  zoomMultiplier: number;
  setZoomMultiplier: React.Dispatch<React.SetStateAction<number>>;
  aperture: AperturePreset;
  setAperture: React.Dispatch<React.SetStateAction<AperturePreset>>;
  gridMode: GridMode;
  setGridMode: React.Dispatch<React.SetStateAction<GridMode>>;
  aspectRatio: AspectRatioOption;
  contextHint: ContextHint;
  activeProfile: PhotographerProfile;
  skillsBundle: SkillsBundle;
  tasteProfile: TasteProfile;
  proxyUrl: string;
  voiceEnabled: boolean;
  rollDeg: number;
  pitchDeg: number;
  focusNormalized: NormalizedPoint | null;
  manualSubjectBox: NormalizedBox | null;
  trackedSubject: VisionTrackedSubject | null;
  setTrackedSubject: React.Dispatch<React.SetStateAction<VisionTrackedSubject | null>>;
  setFocusVisible: React.Dispatch<React.SetStateAction<boolean>>;
  setShowCoachSheet: React.Dispatch<React.SetStateAction<boolean>>;
  activePoseId: string | null;
  activePose: PoseTemplate | undefined;
  activePoseRenderMode: PoseRenderMode | null;
  setActivePoseId: React.Dispatch<React.SetStateAction<string | null>>;
  setActivePoseRenderMode: React.Dispatch<React.SetStateAction<PoseRenderMode | null>>;
  customPoses: PoseTemplate[];
  favoritePoseIds: string[];
}

export interface UseAIComposeResult {
  composePhase: AIComposePhase;
  isComposeMode: boolean;
  aiResult: AICoachResult | null;
  activeShotRecipe: ActiveShotRecipe | null;
  setActiveShotRecipe: React.Dispatch<React.SetStateAction<ActiveShotRecipe | null>>;
  isSpeaking: boolean;
  speakVietnamese: (text: string) => Promise<void>;
  smoothZoomToMultiplier: (targetMult: number) => void;
  handleAimLocked: () => void;
  handleZoomFrameDone: () => void;
  runLiveCompose: () => Promise<void>;
  handleApplyComposeRecipe: () => void;
  handleCancelCompose: () => void;
}

/**
 * Manages the 4-phase AI Compose workflow:
 * idle -> scanning -> aim_ring -> zoom_frame -> ready
 * plus ActiveShotRecipe state, smooth zoom ramp, Vietnamese TTS prompts,
 * and Apply vs Cancel transitions.
 */
export function useAICompose({
  composePhase,
  setComposePhase,
  isNativeVisionAvailable,
  visionCameraRef,
  cameraRef,
  latestTelemetryRef,
  nativeHardware,
  minZoom,
  maxZoom,
  zoomMultiplier,
  setZoomMultiplier,
  aperture,
  setAperture,
  gridMode,
  setGridMode,
  aspectRatio,
  contextHint,
  activeProfile,
  skillsBundle,
  tasteProfile,
  proxyUrl,
  voiceEnabled,
  rollDeg,
  pitchDeg,
  focusNormalized,
  manualSubjectBox,
  trackedSubject,
  setTrackedSubject,
  setFocusVisible,
  setShowCoachSheet,
  activePoseId,
  activePose,
  activePoseRenderMode,
  setActivePoseId,
  setActivePoseRenderMode,
  customPoses,
  favoritePoseIds,
}: UseAIComposeOptions): UseAIComposeResult {
  const [aiResult, setAiResult] = useState<AICoachResult | null>(null);
  const [activeShotRecipe, setActiveShotRecipe] = useState<ActiveShotRecipe | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const zoomAnimTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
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

  const isComposeMode = composePhase !== 'idle';

  useEffect(() => {
    return () => {
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
    };
  }, []);

  const stopComposeTransientEffects = useCallback(() => {
    if (zoomAnimTimerRef.current) {
      clearInterval(zoomAnimTimerRef.current);
      zoomAnimTimerRef.current = null;
    }
    Speech.stop().catch(() => {});
    setIsSpeaking(false);
  }, []);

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
    setAperture,
    setShowCoachSheet,
    setTrackedSubject,
    stopComposeTransientEffects,
    zoomMultiplier,
  ]);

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
  }, [
    setActivePoseId,
    setActivePoseRenderMode,
    setAperture,
    setGridMode,
    setShowCoachSheet,
    setTrackedSubject,
    setZoomMultiplier,
    stopComposeTransientEffects,
  ]);

  const smoothZoomToMultiplier = useCallback(
    (targetMult: number) => {
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
      const start = zoomMultiplier;
      const end = Math.max(minZoom, Math.min(maxZoom, Number(targetMult.toFixed(2))));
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
    [maxZoom, minZoom, setZoomMultiplier, zoomMultiplier],
  );

  const handleAimLocked = useCallback(() => {
    setComposePhase('zoom_frame');
    if (aiResult) {
      setGridMode(aiResult.recommended_grid);
      if (aiResult.recommended_aperture) {
        setAperture(aiResult.recommended_aperture);
      }
      smoothZoomToMultiplier(aiResult.recommended_zoom);
    }
  }, [aiResult, setAperture, setGridMode, smoothZoomToMultiplier]);

  const handleZoomFrameDone = useCallback(() => {
    setComposePhase('ready');
    if (aiResult && voiceEnabled && aiResult.has_person && aiResult.subject_voice_prompt) {
      Speech.speak(aiResult.subject_voice_prompt, {
        language: 'vi-VN',
        rate: 0.96,
        onStart: () => setIsSpeaking(true),
        onDone: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  }, [aiResult, voiceEnabled]);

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
      if (isNativeVisionAvailable) {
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
        ? isNativeVisionAvailable && trackedSubject?.box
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
        rollDeg,
        pitchDeg,
        proxyUrl,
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
    cameraRef,
    contextHint,
    customPoses,
    favoritePoseIds,
    focusNormalized,
    gridMode,
    isComposeMode,
    isNativeVisionAvailable,
    latestTelemetryRef,
    manualSubjectBox,
    nativeHardware?.opticalPresets,
    pitchDeg,
    proxyUrl,
    rollDeg,
    setFocusVisible,
    skillsBundle,
    tasteProfile,
    trackedSubject,
    visionCameraRef,
    zoomMultiplier,
  ]);

  return {
    composePhase,
    isComposeMode,
    aiResult,
    activeShotRecipe,
    setActiveShotRecipe,
    isSpeaking,
    speakVietnamese,
    smoothZoomToMultiplier,
    handleAimLocked,
    handleZoomFrameDone,
    runLiveCompose,
    handleApplyComposeRecipe,
    handleCancelCompose,
  };
}
