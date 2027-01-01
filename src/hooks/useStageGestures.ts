import { useCallback, useEffect, useRef, useState } from 'react';
import { PanResponder, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { FocusMode } from 'expo-camera';
import { ShotCoachVisionViewRef } from '../../modules/shotcoach-vision/src';
import { AIComposePhase, NormalizedPoint } from '../types';

export interface UseStageGesturesOptions {
  composePhase: AIComposePhase;
  isComposeMode: boolean;
  viewSize: { width: number; height: number };
  activePoseId: string | null;
  poseScale: number;
  setPoseScale: React.Dispatch<React.SetStateAction<number>>;
  isNativeVisionAvailable: boolean;
  visionCameraRef: React.MutableRefObject<ShotCoachVisionViewRef | null>;
  setAutofocusMode: React.Dispatch<React.SetStateAction<FocusMode>>;
}

export interface UseStageGesturesResult {
  focusTap: { x: number; y: number } | null;
  focusNormalized: NormalizedPoint | null;
  focusVisible: boolean;
  setFocusVisible: React.Dispatch<React.SetStateAction<boolean>>;
  focusLocked: boolean;
  evValue: number;
  isAdjustingEv: boolean;
  stagePanResponder: ReturnType<typeof PanResponder.create>;
}

/**
 * Unified camera viewfinder touch handler:
 * - Single tap: focus & spot meter, unlock AE/AF if locked, auto-hide after 3.6s
 * - Long press (460ms): Lock AE/AF at touch point
 * - Vertical drag: Smooth 60fps EV exposure bias (-2.0..+2.0)
 * - Two-finger pinch (when pose active): Resize poseScale (0.35x..2.2x)
 */
export function useStageGestures({
  composePhase,
  isComposeMode,
  viewSize,
  activePoseId,
  poseScale,
  setPoseScale,
  isNativeVisionAvailable,
  visionCameraRef,
  setAutofocusMode,
}: UseStageGesturesOptions): UseStageGesturesResult {
  const [focusTap, setFocusTap] = useState<{ x: number; y: number } | null>(null);
  const [focusNormalized, setFocusNormalized] = useState<NormalizedPoint | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);
  const [focusLocked, setFocusLocked] = useState(false);
  const [evValue, setEvValue] = useState(0);
  const [isAdjustingEv, setIsAdjustingEv] = useState(false);

  const focusHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAdjustingEvRef = useRef(false);

  useEffect(() => {
    return () => {
      if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
      if (stageHoldTimerRef.current) clearTimeout(stageHoldTimerRef.current);
      if (afUnlockTimerRef.current) clearTimeout(afUnlockTimerRef.current);
    };
  }, []);

  const scheduleFocusHide = useCallback(
    (locked: boolean) => {
      if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
      if (locked || isAdjustingEvRef.current) return;
      focusHideTimerRef.current = setTimeout(() => {
        setFocusVisible(false);
        setFocusNormalized(null);
        setEvValue(0);
        if (isNativeVisionAvailable) {
          visionCameraRef.current?.resetFocus().catch(() => {});
        }
      }, 3600);
    },
    [isNativeVisionAvailable, visionCameraRef],
  );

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
    isNativeVisionAvailable,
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
    isNativeVisionAvailable,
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
          const { viewSize: vs, isNativeVisionAvailable: nativeAvail } = stageStateRef.current;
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

          if (nativeAvail) {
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
          const {
            viewSize: vs,
            scheduleFocusHide: sched,
            isNativeVisionAvailable: nativeAvail,
          } = stageStateRef.current;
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

          if (nativeAvail) {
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

  return {
    focusTap,
    focusNormalized,
    focusVisible,
    setFocusVisible,
    focusLocked,
    evValue,
    isAdjustingEv,
    stagePanResponder,
  };
}
