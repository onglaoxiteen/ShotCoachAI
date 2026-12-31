import { useEffect, useRef, useState } from 'react';
import { Accelerometer } from 'expo-sensors';
import * as Haptics from 'expo-haptics';

export type PhysicalOrientation = 'portrait' | 'landscapeLeft' | 'landscapeRight';

export interface CameraSensorState {
  /** Horizon tilt in degrees. 0 = perfectly level, positive = tilted right. */
  rollDeg: number;
  /** Vertical angle in degrees. 0 = vertical/eye level, positive = tilted up, negative = tilted down. */
  pitchDeg: number;
  /** True when |rollDeg| <= 1.2 */
  isLevel: boolean;
  /** Physical orientation even when iOS UI is locked to portrait (for auto-rotating pose guides). */
  deviceOrientation: PhysicalOrientation;
  /** Friendly Vietnamese camera-angle classification */
  angleLabel: string;
  available: boolean;
}

const EMA_ALPHA = 0.22;

function classifyAngle(pitchDeg: number): string {
  if (pitchDeg < -55) return 'Chụp từ trên xuống (Flat-lay)';
  if (pitchDeg < -18) return 'Góc cao';
  if (pitchDeg > 14) return 'Góc thấp (kéo chân)';
  return 'Ngang tầm mắt';
}

export function useCameraSensors(enabled: boolean): CameraSensorState {
  const [state, setState] = useState<CameraSensorState>({
    rollDeg: 0,
    pitchDeg: 0,
    isLevel: true,
    deviceOrientation: 'portrait',
    angleLabel: 'Ngang tầm mắt',
    available: false,
  });

  const smoothRollRef = useRef(0);
  const smoothPitchRef = useRef(0);
  const wasLevelRef = useRef(true);
  const orientationRef = useRef<PhysicalOrientation>('portrait');

  useEffect(() => {
    if (!enabled) return;

    let mounted = true;
    let subscription: { remove: () => void } | null = null;

    const start = async () => {
      try {
        const isAvailable = await Accelerometer.isAvailableAsync();
        if (!mounted || !isAvailable) return;

        Accelerometer.setUpdateInterval(80);
        subscription = Accelerometer.addListener(({ x, y, z }) => {
          if (!mounted) return;
          const xyMag = Math.sqrt(x * x + y * y);
          // z > 0 means phone top tilts away/down toward ground when holding camera facing forward
          const rawPitch = Math.atan2(z, xyMag) * (180 / Math.PI);
          const clampPitch = Math.max(-90, Math.min(90, Number.isFinite(rawPitch) ? rawPitch : 0));
          const isSteepTopDown = Math.abs(clampPitch) > 55;

          // Physical orientation detection with hysteresis (ignore when phone is held flat top-down)
          const prevOrientation = orientationRef.current;
          if (!isSteepTopDown) {
            if (x < -0.68 && Math.abs(y) < 0.55) {
              orientationRef.current = 'landscapeLeft';
            } else if (x > 0.68 && Math.abs(y) < 0.55) {
              orientationRef.current = 'landscapeRight';
            } else if (Math.abs(y) > 0.68) {
              orientationRef.current = 'portrait';
            }
          }
          const curOrientation = orientationRef.current;

          // Re-anchor gravity roll axis to match the active physical orientation
          let rawRoll: number;
          if (curOrientation === 'landscapeLeft') {
            rawRoll = Math.atan2(-y, -x) * (180 / Math.PI);
          } else if (curOrientation === 'landscapeRight') {
            rawRoll = Math.atan2(y, x) * (180 / Math.PI);
          } else {
            rawRoll = Math.atan2(x, -y) * (180 / Math.PI);
          }
          const clampRoll = Math.max(-45, Math.min(45, Number.isFinite(rawRoll) ? rawRoll : 0));

          if (curOrientation !== prevOrientation) {
            // Snap immediately on axis switch so the level doesn't sweep from ±45°
            smoothRollRef.current = clampRoll;
          } else {
            smoothRollRef.current =
              EMA_ALPHA * clampRoll + (1 - EMA_ALPHA) * smoothRollRef.current;
          }
          smoothPitchRef.current =
            EMA_ALPHA * clampPitch + (1 - EMA_ALPHA) * smoothPitchRef.current;

          const rollDeg = Math.round(smoothRollRef.current * 10) / 10;
          const pitchDeg = Math.round(smoothPitchRef.current);
          const stableIsSteepTopDown = Math.abs(pitchDeg) > 55;
          // At steep top-down angles gravity is nearly perpendicular to screen, making roll undefined
          const stableRollDeg = stableIsSteepTopDown ? 0 : rollDeg;
          const isLevel = stableIsSteepTopDown || Math.abs(stableRollDeg) <= 1.2;

          // Subtle haptic tick when snapping into level (avoid spamming)
          if (isLevel && !wasLevelRef.current && !stableIsSteepTopDown) {
            Haptics.selectionAsync().catch(() => {});
          }
          wasLevelRef.current = isLevel;

          setState({
            rollDeg: stableRollDeg,
            pitchDeg,
            isLevel,
            deviceOrientation: curOrientation,
            angleLabel: classifyAngle(pitchDeg),
            available: true,
          });
        });
      } catch {
        // Sensor unavailable (e.g. simulator or denied motion permission)
      }
    };

    start();

    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, [enabled]);

  return state;
}
