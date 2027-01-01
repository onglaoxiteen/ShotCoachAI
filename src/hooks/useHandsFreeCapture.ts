import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { VisionTelemetryPayload } from '../../modules/shotcoach-vision/src';
import { HandsFreeBannerState } from '../components/LiveVisionOverlay';
import { evaluateLivePoseMatch } from '../services/poseMatcher';
import { PoseRenderMode, PoseTemplate } from '../types';
import { PhysicalOrientation } from './useCameraSensors';

export interface UseHandsFreeCaptureOptions {
  activePose: PoseTemplate | undefined;
  activePoseRenderMode: PoseRenderMode | null;
  cameraActive: boolean;
  isComposeMode: boolean;
  isNativeVisionAvailable: boolean;
  countdown: number | null;
  viewSize: { width: number; height: number };
  poseScale: number;
  poseMirrored: boolean;
  deviceOrientation: PhysicalOrientation;
  voiceEnabled: boolean;
  latestTelemetryRef: React.MutableRefObject<VisionTelemetryPayload | null>;
  latestTelemetryTimestampRef: React.MutableRefObject<number>;
  onCapturePhoto: () => Promise<void>;
}

export interface UseHandsFreeCaptureResult {
  handsFreeEnabled: boolean;
  setHandsFreeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  toggleHandsFree: () => void;
  handsFreeBanner: HandsFreeBannerState | null;
  poseOverlayAccentColor: string;
  poseOverlayHeadAccentColor: string;
  poseOverlayBodyAccentColor: string;
}

const LOCK_DURATION_MS = 1100;
const COOLDOWN_MS = 3800;

/**
 * Manages real-time Hands-free Capture: matches live Apple Vision skeletons against the active
 * pose overlay every 150ms, requires stillness + open eyes (!eyesClosed), holds lock for 1.1s,
 * fires capture, announces "Đã chụp" when voice is enabled, and waits 3.8s cooldown.
 */
export function useHandsFreeCapture({
  activePose,
  activePoseRenderMode,
  cameraActive,
  isComposeMode,
  isNativeVisionAvailable,
  countdown,
  viewSize,
  poseScale,
  poseMirrored,
  deviceOrientation,
  voiceEnabled,
  latestTelemetryRef,
  latestTelemetryTimestampRef,
  onCapturePhoto,
}: UseHandsFreeCaptureOptions): UseHandsFreeCaptureResult {
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [handsFreeBanner, setHandsFreeBanner] = useState<HandsFreeBannerState | null>(null);

  const handsFreeAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const handsFreeLockMsRef = useRef(0);
  const handsFreeLastTickRef = useRef(0);
  const handsFreeCooldownUntilRef = useRef(0);
  const handsFreeShootingRef = useRef(false);
  const handsFreeHalfTickedRef = useRef(false);

  // Turn off Hands-free automatically when user clears the active pose
  useEffect(() => {
    if (!activePose && handsFreeEnabled) {
      setHandsFreeEnabled(false);
    }
    handsFreeLockMsRef.current = 0;
    handsFreeHalfTickedRef.current = false;
    handsFreeAnchorRef.current = null;
  }, [activePose, handsFreeEnabled]);

  useEffect(() => {
    if (
      !handsFreeEnabled ||
      !activePose ||
      !cameraActive ||
      isComposeMode ||
      !isNativeVisionAvailable
    ) {
      handsFreeLockMsRef.current = 0;
      handsFreeLastTickRef.current = 0;
      handsFreeHalfTickedRef.current = false;
      setHandsFreeBanner(null);
      return;
    }

    const tick = () => {
      const now = Date.now();
      if (countdown !== null || handsFreeShootingRef.current) return;

      if (now < handsFreeCooldownUntilRef.current) {
        handsFreeLockMsRef.current = 0;
        handsFreeHalfTickedRef.current = false;
        handsFreeLastTickRef.current = now;
        setHandsFreeBanner({
          score: 100,
          headMatched: true,
          bodyMatched: true,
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
        deviceOrientation,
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
          headMatched: true,
          bodyMatched: true,
          lockProgress: 1,
          cooldownActive: true,
          tone: 'locked',
          hint: 'Đã tự chụp',
        });

        onCapturePhoto()
          .then(() => {
            if (voiceEnabled) {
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
        headMatched: evalRes.headMatched,
        bodyMatched: evalRes.bodyMatched,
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
    deviceOrientation,
    handsFreeEnabled,
    isComposeMode,
    isNativeVisionAvailable,
    latestTelemetryRef,
    latestTelemetryTimestampRef,
    onCapturePhoto,
    poseMirrored,
    poseScale,
    viewSize.height,
    viewSize.width,
    voiceEnabled,
  ]);

  const poseOverlayAccentColor = useMemo(() => {
    if (!handsFreeEnabled || !handsFreeBanner) return '#FFFFFF';
    if (handsFreeBanner.cooldownActive || handsFreeBanner.tone === 'locked') return '#34D399';
    if (handsFreeBanner.tone === 'eyes_closed') return '#FB7185';
    if (handsFreeBanner.tone === 'warm') return '#F5C451';
    return '#FFFFFF';
  }, [handsFreeBanner, handsFreeEnabled]);

  const poseOverlayHeadAccentColor = useMemo(() => {
    if (!handsFreeEnabled || !handsFreeBanner) return '#FFFFFF';
    if (handsFreeBanner.cooldownActive || handsFreeBanner.tone === 'locked') return '#34D399';
    if (handsFreeBanner.tone === 'eyes_closed') return '#FB7185';
    if (handsFreeBanner.headMatched) return '#34D399';
    if (handsFreeBanner.tone === 'warm') return '#F5C451';
    return '#FFFFFF';
  }, [handsFreeBanner, handsFreeEnabled]);

  const poseOverlayBodyAccentColor = useMemo(() => {
    if (!handsFreeEnabled || !handsFreeBanner) return '#FFFFFF';
    if (handsFreeBanner.cooldownActive || handsFreeBanner.tone === 'locked') return '#34D399';
    if (handsFreeBanner.bodyMatched) return '#34D399';
    if (handsFreeBanner.tone === 'warm' || handsFreeBanner.tone === 'eyes_closed') return '#F5C451';
    return '#FFFFFF';
  }, [handsFreeBanner, handsFreeEnabled]);

  const toggleHandsFree = useCallback(() => {
    setHandsFreeEnabled((prev) => {
      const next = !prev;
      handsFreeCooldownUntilRef.current = 0;
      handsFreeLockMsRef.current = 0;
      handsFreeHalfTickedRef.current = false;
      if (next) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        Haptics.selectionAsync().catch(() => {});
      }
      return next;
    });
  }, []);

  return {
    handsFreeEnabled,
    setHandsFreeEnabled,
    toggleHandsFree,
    handsFreeBanner,
    poseOverlayAccentColor,
    poseOverlayHeadAccentColor,
    poseOverlayBodyAccentColor,
  };
}
