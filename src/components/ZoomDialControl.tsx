import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraType, LensInfo } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';

export interface LensPresetOption {
  value: number;
  label: string;
  isOptical: boolean;
}

export interface HardwareZoomResolution {
  /** AVFoundation deviceType string for CameraView selectedLens prop */
  selectedLens: string | undefined;
  /** Normalized [0..1] zoom prop for expo-camera (linearized against pow(maxZoom, zoom)) */
  cameraZoom: number;
  /** Human-readable active physical lens name in Vietnamese */
  activePhysicalLabel: string;
  /** Short key identifying the active physical lens so callers can trigger haptics on switch */
  physicalKey: 'ultrawide' | 'wide' | 'tele' | 'front';
  /** Detected lens preset buttons (e.g. 0.5, 1, 2, 3/5) */
  presets: LensPresetOption[];
  minZoom: number;
  maxZoom: number;
  teleOpticalBase: number | null;
  detectedBackPhysicalCount: number;
}

const ULTRA_WIDE_TYPE = 'AVCaptureDeviceTypeBuiltInUltraWideCamera';
const WIDE_TYPE = 'AVCaptureDeviceTypeBuiltInWideAngleCamera';
const TELE_TYPE = 'AVCaptureDeviceTypeBuiltInTelephotoCamera';
const LIDAR_TYPE = 'AVCaptureDeviceTypeBuiltInLiDARDepthCamera';

// expo-camera iOS uses: videoZoomFactor = pow(activeFormat.videoMaxZoomFactor, zoom).
// On iPhone .photo preset (4032x3024), videoMaxZoomFactor is ~95-126 (ln ≈ 4.65).
const LN_IOS_PHOTO_MAX_ZOOM = Math.log(105);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function resolveHardwareLensAndZoom(
  zoomMultiplier: number,
  facing: CameraType,
  availableLenses: LensInfo[],
  screenWidth = Dimensions.get('screen').width,
): HardwareZoomResolution {
  if (facing === 'front') {
    const minZoom = 1.0;
    const maxZoom = 3.0;
    const clamped = clamp(zoomMultiplier, minZoom, maxZoom);
    const cameraZoom =
      clamped <= 1.005 ? 0 : clamp(Math.log(clamped) / Math.log(50), 0, 0.45);
    return {
      selectedLens: undefined,
      cameraZoom: Number(cameraZoom.toFixed(4)),
      activePhysicalLabel: 'Cam trước',
      physicalKey: 'front',
      presets: [
        { value: 1, label: '1', isOptical: true },
        { value: 1.5, label: '1.5', isOptical: false },
      ],
      minZoom,
      maxZoom,
      teleOpticalBase: null,
      detectedBackPhysicalCount: 1,
    };
  }

  const hasLensList = Platform.OS === 'ios' && availableLenses.length > 0;
  const hasUltraWide = hasLensList
    ? availableLenses.some((l) => l.deviceType === ULTRA_WIDE_TYPE)
    : Platform.OS === 'ios';
  const hasWide = hasLensList
    ? availableLenses.some((l) => l.deviceType === WIDE_TYPE)
    : true;
  const hasTelephoto = hasLensList
    ? availableLenses.some((l) => l.deviceType === TELE_TYPE)
    : false;
  const hasLiDAR = hasLensList
    ? availableLenses.some((l) => l.deviceType === LIDAR_TYPE)
    : false;

  const detectedBackPhysicalCount =
    (hasUltraWide ? 1 : 0) + (hasWide ? 1 : 0) + (hasTelephoto ? 1 : 0);

  let teleOpticalBase: number | null = null;
  if (hasTelephoto) {
    const roundedW = Math.round(screenWidth);
    // iPhone 16 Pro (402pt) & 16 Pro Max (440pt) feature 5x optical tetraprism telephoto
    if (roundedW === 402 || roundedW === 440) {
      teleOpticalBase = 5;
    } else if (hasLiDAR) {
      // iPhone 12/13/14/15 Pro family with LiDAR + Telephoto
      teleOpticalBase = 3;
    } else {
      // iPhone X / XS / 11 Pro optical 2x telephoto
      teleOpticalBase = 2;
    }
  }

  const presets: LensPresetOption[] = [];
  if (hasUltraWide) {
    presets.push({ value: 0.5, label: '0.5', isOptical: true });
  }
  presets.push({ value: 1, label: '1', isOptical: true });
  presets.push({ value: 2, label: '2', isOptical: teleOpticalBase === 2 });
  if (teleOpticalBase && teleOpticalBase > 2) {
    presets.push({
      value: teleOpticalBase,
      label: String(teleOpticalBase),
      isOptical: true,
    });
  }

  const minZoom = hasUltraWide ? 0.5 : 1.0;
  const maxZoom = hasTelephoto ? Math.max(10, (teleOpticalBase ?? 3) * 3) : 6.0;
  const z = clamp(zoomMultiplier, minZoom, maxZoom);

  // Automatic physical camera handoff across focal thresholds:
  // [0.5x .. <1.0x) -> Ultra Wide physical lens
  // [1.0x .. <teleOpticalBase) -> Wide 1x physical lens
  // [teleOpticalBase .. maxZoom] -> Telephoto physical lens
  if (hasUltraWide && z < 0.995) {
    const rel = Math.max(1.0, z / 0.5);
    const camZoom = rel <= 1.01 ? 0 : clamp(Math.log(rel) / LN_IOS_PHOTO_MAX_ZOOM, 0, 0.35);
    return {
      selectedLens: hasLensList ? ULTRA_WIDE_TYPE : undefined,
      cameraZoom: Number(camZoom.toFixed(4)),
      activePhysicalLabel: 'Cam siêu rộng 0.5x',
      physicalKey: 'ultrawide',
      presets,
      minZoom,
      maxZoom,
      teleOpticalBase,
      detectedBackPhysicalCount,
    };
  }

  if (teleOpticalBase && hasTelephoto && z >= teleOpticalBase - 0.01) {
    const rel = Math.max(1.0, z / teleOpticalBase);
    const camZoom = rel <= 1.01 ? 0 : clamp(Math.log(rel) / LN_IOS_PHOTO_MAX_ZOOM, 0, 0.5);
    return {
      selectedLens: hasLensList ? TELE_TYPE : undefined,
      cameraZoom: Number(camZoom.toFixed(4)),
      activePhysicalLabel: `Cam Tele ${teleOpticalBase}x`,
      physicalKey: 'tele',
      presets,
      minZoom,
      maxZoom,
      teleOpticalBase,
      detectedBackPhysicalCount,
    };
  }

  const rel = Math.max(1.0, z / 1.0);
  const camZoom =
    Platform.OS === 'ios'
      ? rel <= 1.01
        ? 0
        : clamp(Math.log(rel) / LN_IOS_PHOTO_MAX_ZOOM, 0, 0.55)
      : clamp((rel - 1) * 0.18, 0, 0.7);

  return {
    selectedLens: hasLensList && hasWide ? WIDE_TYPE : undefined,
    cameraZoom: Number(camZoom.toFixed(4)),
    activePhysicalLabel: 'Cam chính 1x',
    physicalKey: 'wide',
    presets,
    minZoom,
    maxZoom,
    teleOpticalBase,
    detectedBackPhysicalCount,
  };
}

function formatZoomBadge(z: number): string {
  const rounded = Math.round(z * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.04 && rounded >= 1) {
    return `${Math.round(rounded)}x`;
  }
  return `${rounded.toFixed(1)}x`;
}

interface ZoomDialControlProps {
  facing: CameraType;
  availableLenses: LensInfo[];
  zoomMultiplier: number;
  onChangeZoom: (nextMultiplier: number) => void;
  onFlipCamera: () => void;
}

export const ZoomDialControl: React.FC<ZoomDialControlProps> = ({
  facing,
  availableLenses,
  zoomMultiplier,
  onChangeZoom,
  onFlipCamera,
}) => {
  const [dialOpen, setDialOpen] = useState(false);
  const [trackWidth, setTrackWidth] = useState(220);

  const hardware = useMemo(
    () => resolveHardwareLensAndZoom(zoomMultiplier, facing, availableLenses),
    [availableLenses, facing, zoomMultiplier],
  );

  const autoCollapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clusterWidthRef = useRef(140);

  const stateRef = useRef({
    facing,
    availableLenses,
    zoomMultiplier,
    dialOpen,
    trackWidth,
    hardware,
    onChangeZoom,
  });
  stateRef.current = {
    facing,
    availableLenses,
    zoomMultiplier,
    dialOpen,
    trackWidth,
    hardware,
    onChangeZoom,
  };

  const gestureRef = useRef({
    startZoom: 1,
    isSliding: false,
    touchX: 0,
    lastPhysicalKey: hardware.physicalKey,
    lastSnappedPreset: null as number | null,
  });

  const scheduleDialCollapse = useCallback(() => {
    if (autoCollapseTimerRef.current) clearTimeout(autoCollapseTimerRef.current);
    autoCollapseTimerRef.current = setTimeout(() => {
      setDialOpen(false);
    }, 2700);
  }, []);

  useEffect(() => {
    return () => {
      if (autoCollapseTimerRef.current) clearTimeout(autoCollapseTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  // Collapse dial if camera flips front/back
  useEffect(() => {
    setDialOpen(false);
  }, [facing]);

  const emitSmoothZoom = useCallback((rawNext: number) => {
    const {
      hardware: hw,
      onChangeZoom: emit,
      facing: curFacing,
      availableLenses: curLenses,
    } = stateRef.current;
    let next = clamp(rawNext, hw.minZoom, hw.maxZoom);

    // Gentle magnetic snap around optical lens presets so hitting 1.0x / 2.0x / 3.0x is effortless
    let snappedTo: number | null = null;
    for (const preset of hw.presets) {
      const snapRadius = preset.value < 1 ? 0.025 : preset.value <= 2 ? 0.045 : 0.08;
      if (Math.abs(next - preset.value) <= snapRadius) {
        next = preset.value;
        snappedTo = preset.value;
        break;
      }
    }

    const nextRes = resolveHardwareLensAndZoom(next, curFacing, curLenses);
    if (nextRes.physicalKey !== gestureRef.current.lastPhysicalKey) {
      gestureRef.current.lastPhysicalKey = nextRes.physicalKey;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (snappedTo !== null && snappedTo !== gestureRef.current.lastSnappedPreset) {
      Haptics.selectionAsync().catch(() => {});
    }
    gestureRef.current.lastSnappedPreset = snappedTo;

    emit(Number(next.toFixed(2)));
  }, []);

  // PanResponder on the compact pill cluster:
  // - Quick tap selects the tapped preset (0.5x, 1x, 2x, 3x/5x)
  // - Hold (>=165ms) OR horizontal drag (>6px) seamlessly opens the zoom dial and glides zoom continuously!
  const clusterPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        if (autoCollapseTimerRef.current) clearTimeout(autoCollapseTimerRef.current);
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current);

        const locX = evt.nativeEvent.locationX;
        gestureRef.current.touchX = locX;
        gestureRef.current.startZoom = stateRef.current.zoomMultiplier;
        gestureRef.current.isSliding = false;
        gestureRef.current.lastPhysicalKey = stateRef.current.hardware.physicalKey;
        gestureRef.current.lastSnappedPreset = null;

        holdTimerRef.current = setTimeout(() => {
          gestureRef.current.isSliding = true;
          setDialOpen(true);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }, 165);
      },
      onPanResponderMove: (_evt, gesture) => {
        if (!gestureRef.current.isSliding && Math.abs(gesture.dx) > 6) {
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          gestureRef.current.isSliding = true;
          setDialOpen(true);
          Haptics.selectionAsync().catch(() => {});
        }
        if (gestureRef.current.isSliding) {
          // Logarithmic zoom curve: every 68px of finger movement doubles/halves magnification
          const factor = Math.pow(2, gesture.dx / 68);
          const rawNext = gestureRef.current.startZoom * factor;
          emitSmoothZoom(rawNext);
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        if (gestureRef.current.isSliding) {
          scheduleDialCollapse();
          return;
        }
        if (Math.hypot(gesture.dx, gesture.dy) <= 8) {
          const { presets } = stateRef.current.hardware;
          if (presets.length > 0) {
            const w = Math.max(60, clusterWidthRef.current);
            const idx = clamp(
              Math.floor((gestureRef.current.touchX / w) * presets.length),
              0,
              presets.length - 1,
            );
            const target = presets[idx].value;
            stateRef.current.onChangeZoom(target);
            Haptics.selectionAsync().catch(() => {});
          }
        }
      },
      onPanResponderTerminate: () => {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        if (gestureRef.current.isSliding) {
          scheduleDialCollapse();
        }
      },
    }),
  ).current;

  // PanResponder on the expanded ruler track so user can keep dragging directly on the slider
  const rulerPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        if (autoCollapseTimerRef.current) clearTimeout(autoCollapseTimerRef.current);
        const { hardware: hw, trackWidth: tw } = stateRef.current;
        gestureRef.current.lastPhysicalKey = hw.physicalKey;
        gestureRef.current.lastSnappedPreset = null;
        const ratio = clamp(evt.nativeEvent.locationX / Math.max(1, tw), 0, 1);
        const tappedZoom = hw.minZoom * Math.pow(hw.maxZoom / hw.minZoom, ratio);
        gestureRef.current.startZoom = tappedZoom;
        emitSmoothZoom(tappedZoom);
      },
      onPanResponderMove: (evt) => {
        const { hardware: hw, trackWidth: tw } = stateRef.current;
        const ratio = clamp(evt.nativeEvent.locationX / Math.max(1, tw), 0, 1);
        const nextZoom = hw.minZoom * Math.pow(hw.maxZoom / hw.minZoom, ratio);
        emitSmoothZoom(nextZoom);
      },
      onPanResponderRelease: () => {
        scheduleDialCollapse();
      },
      onPanResponderTerminate: () => {
        scheduleDialCollapse();
      },
    }),
  ).current;

  // Ensure emitSmoothZoom reference inside PanResponders stays fresh
  const emitRef = useRef(emitSmoothZoom);
  emitRef.current = emitSmoothZoom;

  const handleClusterLayout = (e: LayoutChangeEvent) => {
    clusterWidthRef.current = e.nativeEvent.layout.width;
  };

  const handleTrackLayout = (e: LayoutChangeEvent) => {
    setTrackWidth(Math.max(120, e.nativeEvent.layout.width));
  };

  // Determine which preset pill is currently active (closest range)
  const activePresetIdx = useMemo(() => {
    const { presets } = hardware;
    let activeIdx = 0;
    for (let i = 0; i < presets.length; i += 1) {
      const curr = presets[i].value;
      const next = presets[i + 1]?.value ?? Infinity;
      if (zoomMultiplier >= curr - 0.03 && zoomMultiplier < next - 0.03) {
        activeIdx = i;
        break;
      }
      if (i === presets.length - 1 && zoomMultiplier >= curr - 0.03) {
        activeIdx = i;
      }
    }
    return activeIdx;
  }, [hardware, zoomMultiplier]);

  const logSpan = Math.log(hardware.maxZoom / hardware.minZoom);
  const progressRatio =
    logSpan > 0
      ? clamp(Math.log(clamp(zoomMultiplier, hardware.minZoom, hardware.maxZoom) / hardware.minZoom) / logSpan, 0, 1)
      : 0;

  if (dialOpen) {
    return (
      <View style={styles.dialContainer} pointerEvents="box-none">
        {/* Live Magnification + Active Physical Camera Badge */}
        <View style={styles.dialBadgeRow} pointerEvents="none">
          <View style={styles.dialBadge}>
            <Text style={styles.dialZoomText}>{formatZoomBadge(zoomMultiplier)}</Text>
            <View style={styles.dialDot} />
            <Text style={styles.dialLensLabel}>{hardware.activePhysicalLabel}</Text>
          </View>
        </View>

        <View style={styles.dialCard}>
          {/* Logarithmic Ruler Slider Track */}
          <View
            style={styles.rulerHitBox}
            onLayout={handleTrackLayout}
            {...rulerPanResponder.panHandlers}
          >
            <View style={styles.rulerTrackBg} pointerEvents="none">
              <View style={[styles.rulerTrackFill, { width: `${progressRatio * 100}%` }]} />
            </View>

            {/* Minor ruler ticks */}
            <View style={styles.minorTicksRow} pointerEvents="none">
              {Array.from({ length: 21 }).map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.minorTick,
                    idx % 5 === 0 && styles.majorTick,
                  ]}
                />
              ))}
            </View>

            {/* Optical switchover markers on track */}
            {hardware.presets.map((preset) => {
              const pRatio =
                logSpan > 0
                  ? clamp(Math.log(preset.value / hardware.minZoom) / logSpan, 0, 1)
                  : 0;
              return (
                <View
                  key={preset.value}
                  pointerEvents="none"
                  style={[
                    styles.presetMarkerDot,
                    { left: `${pRatio * 100}%` },
                    preset.isOptical && styles.presetMarkerOptical,
                  ]}
                />
              );
            })}

            {/* Glowing Thumb */}
            <View
              pointerEvents="none"
              style={[
                styles.rulerThumb,
                { left: clamp(progressRatio * trackWidth - 11, 0, Math.max(0, trackWidth - 22)) },
              ]}
            />
          </View>

          {/* Quick-tap preset pills + close button */}
          <View style={styles.dialPresetsRow}>
            <View style={styles.dialPresetsLeft}>
              {hardware.presets.map((preset) => {
                const isExact = Math.abs(zoomMultiplier - preset.value) < 0.06;
                return (
                  <Pressable
                    key={preset.value}
                    style={[styles.dialChip, isExact && styles.dialChipActive]}
                    onPress={() => {
                      onChangeZoom(preset.value);
                      Haptics.selectionAsync().catch(() => {});
                      scheduleDialCollapse();
                    }}
                  >
                    <Text style={[styles.dialChipText, isExact && styles.dialChipTextActive]}>
                      {preset.label}x
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                style={[
                  styles.dialChip,
                  Math.abs(zoomMultiplier - hardware.maxZoom) < 0.1 && styles.dialChipActive,
                ]}
                onPress={() => {
                  onChangeZoom(hardware.maxZoom);
                  Haptics.selectionAsync().catch(() => {});
                  scheduleDialCollapse();
                }}
              >
                <Text
                  style={[
                    styles.dialChipText,
                    Math.abs(zoomMultiplier - hardware.maxZoom) < 0.1 && styles.dialChipTextActive,
                  ]}
                >
                  {Math.round(hardware.maxZoom)}x
                </Text>
              </Pressable>
            </View>

            <Pressable
              style={styles.dialCloseBtn}
              hitSlop={8}
              onPress={() => setDialOpen(false)}
            >
              <Ionicons name="chevron-down" size={16} color="rgba(255,255,255,0.85)" />
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.compactRow} pointerEvents="box-none">
      <View style={styles.utilSpacer} pointerEvents="none" />

      <View
        style={styles.lensCluster}
        onLayout={handleClusterLayout}
        {...clusterPanResponder.panHandlers}
      >
        {hardware.presets.map((item, idx) => {
          const active = idx === activePresetIdx;
          const label = active ? formatZoomBadge(zoomMultiplier) : item.label;
          return (
            <View
              key={item.value}
              pointerEvents="none"
              style={[styles.lensBtn, active && styles.lensBtnActive]}
            >
              <Text style={[styles.lensText, active && styles.lensTextActive]}>
                {label}
              </Text>
            </View>
          );
        })}
      </View>

      <Pressable style={styles.utilCircle} onPress={onFlipCamera}>
        <Ionicons name="camera-reverse-outline" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  compactRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  utilCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(12,12,16,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilSpacer: {
    width: 36,
    height: 36,
  },
  lensCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(12,12,16,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: 999,
    padding: 3,
    gap: 3,
  },
  lensBtn: {
    minWidth: 34,
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensBtnActive: {
    backgroundColor: 'rgba(34,34,42,0.95)',
    paddingHorizontal: 11,
  },
  lensText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '700',
  },
  lensTextActive: {
    color: '#F5C451',
    fontSize: 12.5,
    fontWeight: '800',
  },
  dialContainer: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
    zIndex: 35,
    gap: 6,
  },
  dialBadgeRow: {
    alignItems: 'center',
  },
  dialBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(10,10,14,0.84)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.45)',
  },
  dialZoomText: {
    color: '#F5C451',
    fontSize: 13,
    fontWeight: '800',
  },
  dialDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  dialLensLabel: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  dialCard: {
    backgroundColor: 'rgba(12,12,18,0.84)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 9,
    gap: 8,
  },
  rulerHitBox: {
    height: 32,
    justifyContent: 'center',
  },
  rulerTrackBg: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  rulerTrackFill: {
    height: '100%',
    backgroundColor: '#F5C451',
  },
  minorTicksRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  minorTick: {
    width: 1,
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  majorTick: {
    height: 11,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  presetMarkerDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    marginLeft: -3,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  presetMarkerOptical: {
    backgroundColor: '#FDE68A',
  },
  rulerThumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#F5C451',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  dialPresetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dialPresetsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dialChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  dialChipActive: {
    backgroundColor: 'rgba(245,196,81,0.22)',
    borderWidth: 1,
    borderColor: '#F5C451',
  },
  dialChipText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11.5,
    fontWeight: '700',
  },
  dialChipTextActive: {
    color: '#F5C451',
  },
  dialCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
