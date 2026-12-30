import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';
import { CameraType, LensInfo } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { NativeCameraHardwareInfo } from '../../modules/shotcoach-vision/src';

export interface LensPresetOption {
  value: number;
  label: string;
  mmLabel: string;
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
  nativeHardware?: NativeCameraHardwareInfo | null,
): HardwareZoomResolution {
  if (nativeHardware && nativeHardware.facing === facing) {
    const minZoom = nativeHardware.minZoom;
    const maxZoom = nativeHardware.maxZoom;
    const z = clamp(zoomMultiplier, minZoom, maxZoom);
    const teleBase = nativeHardware.teleOpticalZoom ?? null;
    const presets: LensPresetOption[] = (nativeHardware.opticalPresets || [1]).map((val) => ({
      value: val,
      label: Number.isInteger(val) ? String(val) : val.toFixed(1),
      mmLabel: `${Math.round(val * 24)}MM`,
      isOptical: val === 0.5 || val === 1 || (teleBase !== null && Math.abs(val - teleBase) < 0.1),
    }));

    let physicalKey: HardwareZoomResolution['physicalKey'] = 'wide';
    let activePhysicalLabel = 'Cam chính';
    if (facing === 'front') {
      physicalKey = 'front';
      activePhysicalLabel = 'Cam trước';
    } else if (nativeHardware.hasUltraWide && z < 0.995) {
      physicalKey = 'ultrawide';
      activePhysicalLabel = 'Cam siêu rộng';
    } else if (teleBase && nativeHardware.hasTelephoto && z >= teleBase - 0.02) {
      physicalKey = 'tele';
      activePhysicalLabel = `Cam Tele ${teleBase}x`;
    }

    return {
      selectedLens: undefined,
      cameraZoom: 0,
      activePhysicalLabel,
      physicalKey,
      presets,
      minZoom,
      maxZoom,
      teleOpticalBase: teleBase,
      detectedBackPhysicalCount: nativeHardware.physicalLensCount,
    };
  }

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
        { value: 1, label: '1', mmLabel: '24MM', isOptical: true },
        { value: 1.5, label: '1.5', mmLabel: '36MM', isOptical: false },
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
    presets.push({ value: 0.5, label: '0.5', mmLabel: '13MM', isOptical: true });
  }
  presets.push({ value: 1, label: '1', mmLabel: '24MM', isOptical: true });
  presets.push({ value: 2, label: '2', mmLabel: '48MM', isOptical: teleOpticalBase === 2 });
  if (teleOpticalBase && teleOpticalBase > 2) {
    presets.push({
      value: teleOpticalBase,
      label: String(teleOpticalBase),
      mmLabel: teleOpticalBase === 5 ? '120MM' : '77MM',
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
      activePhysicalLabel: 'Cam siêu rộng',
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
    activePhysicalLabel: 'Cam chính',
    physicalKey: 'wide',
    presets,
    minZoom,
    maxZoom,
    teleOpticalBase,
    detectedBackPhysicalCount,
  };
}

function formatZoomNumber(z: number, withX = false): string {
  const rounded = Math.round(z * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.04 && rounded >= 1) {
    return `${Math.round(rounded)}${withX ? 'x' : ''}`;
  }
  return `${rounded.toFixed(1)}${withX ? 'x' : ''}`;
}

function toFocalLengthMm(z: number): number {
  return Math.round(clamp(z, 0.5, 20) * 24);
}

// Geometry constants for iPhone-style curved semi-circular zoom wheel
const SCREEN_W = Dimensions.get('window').width;
const ARC_SVG_W = Math.min(SCREEN_W, 430);
const ARC_SVG_H = 148;
const ARC_RADIUS = Math.round(ARC_SVG_W * 0.49);
const ARC_CX = ARC_SVG_W / 2;
const ARC_CY = ARC_RADIUS + 20;
const DEG_PER_OCTAVE = 32; // Each doubling of zoom (0.5 -> 1 -> 2 -> 4) spans 32 degrees on the wheel

interface ZoomDialControlProps {
  facing: CameraType;
  availableLenses: LensInfo[];
  nativeHardware?: NativeCameraHardwareInfo | null;
  zoomMultiplier: number;
  onChangeZoom: (nextMultiplier: number) => void;
  onFlipCamera: () => void;
  showFlipButton?: boolean;
}

export const ZoomDialControl: React.FC<ZoomDialControlProps> = ({
  facing,
  availableLenses,
  nativeHardware,
  zoomMultiplier,
  onChangeZoom,
  onFlipCamera,
  showFlipButton = true,
}) => {
  const [dialOpen, setDialOpen] = useState(false);
  const [mountDial, setMountDial] = useState(false);
  const dialAnim = useRef(new Animated.Value(0)).current;

  const hardware = useMemo(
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

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clusterWidthRef = useRef(136);

  const stateRef = useRef({
    facing,
    availableLenses,
    nativeHardware,
    zoomMultiplier,
    hardware,
    onChangeZoom,
  });
  stateRef.current = {
    facing,
    availableLenses,
    nativeHardware,
    zoomMultiplier,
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

  // Smooth spring entrance & crisp exit animation for the curved iPhone zoom wheel
  useEffect(() => {
    if (dialOpen) {
      setMountDial(true);
      Animated.spring(dialAnim, {
        toValue: 1,
        friction: 8,
        tension: 120,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(dialAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMountDial(false);
      });
    }
  }, [dialAnim, dialOpen]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setDialOpen(false);
  }, [facing]);

  const emitSmoothZoom = useCallback((rawNext: number) => {
    const {
      hardware: hw,
      onChangeZoom: emit,
      facing: curFacing,
      availableLenses: curLenses,
      nativeHardware: curNativeHw,
    } = stateRef.current;
    let next = clamp(rawNext, hw.minZoom, hw.maxZoom);

    // Subtle magnetic detent at optical preset stops
    let snappedTo: number | null = null;
    for (const preset of hw.presets) {
      const snapRadius = preset.value < 1 ? 0.022 : preset.value <= 2 ? 0.04 : 0.075;
      if (Math.abs(next - preset.value) <= snapRadius) {
        next = preset.value;
        snappedTo = preset.value;
        break;
      }
    }

    const nextRes = resolveHardwareLensAndZoom(
      next,
      curFacing,
      curLenses,
      undefined,
      curNativeHw,
    );
    if (nextRes.physicalKey !== gestureRef.current.lastPhysicalKey) {
      gestureRef.current.lastPhysicalKey = nextRes.physicalKey;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (snappedTo !== null && snappedTo !== gestureRef.current.lastSnappedPreset) {
      Haptics.selectionAsync().catch(() => {});
    }
    gestureRef.current.lastSnappedPreset = snappedTo;

    emit(Number(next.toFixed(2)));
  }, []);

  // Unified PanResponder:
  // - Quick tap selects the tapped preset (0.5, 1x, 2, 3)
  // - Hold (>=145ms) OR horizontal drag (>5px) opens the curved iPhone zoom wheel
  // - Releasing the finger immediately hides the zoom wheel smoothly!
  const clusterPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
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
        }, 145);
      },
      onPanResponderMove: (_evt, gesture) => {
        if (!gestureRef.current.isSliding && Math.abs(gesture.dx) > 5) {
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          gestureRef.current.isSliding = true;
          setDialOpen(true);
          Haptics.selectionAsync().catch(() => {});
        }
        if (gestureRef.current.isSliding) {
          // Swipe left to zoom in (wheel rotates left, matching real iPhone Camera!)
          const factor = Math.pow(2, -gesture.dx / 66);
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
          gestureRef.current.isSliding = false;
          setDialOpen(false);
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
            stateRef.current.onChangeZoom(presets[idx].value);
            Haptics.selectionAsync().catch(() => {});
          }
        }
      },
      onPanResponderTerminate: () => {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        gestureRef.current.isSliding = false;
        setDialOpen(false);
      },
    }),
  ).current;

  const handleClusterLayout = (e: LayoutChangeEvent) => {
    clusterWidthRef.current = e.nativeEvent.layout.width;
  };

  // Determine active preset pill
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

  // Build radial ticks along the logarithmic arc relative to current zoomMultiplier
  const arcTicks = useMemo(() => {
    const ticks: { angle: number; isMajor: boolean; label?: string; mm?: string; value: number }[] = [];
    const totalSubTicks = 12; // per octave (2x zoom step)
    const minLog = Math.log2(hardware.minZoom);
    const maxLog = Math.log2(hardware.maxZoom);
    const curLog = Math.log2(clamp(zoomMultiplier, hardware.minZoom, hardware.maxZoom));

    const startStep = Math.round(minLog * totalSubTicks);
    const endStep = Math.round(maxLog * totalSubTicks);

    for (let s = startStep; s <= endStep; s += 1) {
      const valLog = s / totalSubTicks;
      const angle = (valLog - curLog) * DEG_PER_OCTAVE;
      if (Math.abs(angle) > 68) continue;
      const val = Math.pow(2, valLog);
      const isMajor = hardware.presets.some((p) => Math.abs(Math.log2(p.value) - valLog) < 0.045);
      ticks.push({
        angle,
        isMajor,
        value: val,
      });
    }
    return ticks;
  }, [hardware, zoomMultiplier]);

  const arcLabels = useMemo(() => {
    const curLog = Math.log2(clamp(zoomMultiplier, hardware.minZoom, hardware.maxZoom));
    return hardware.presets
      .map((preset) => {
        const angle = (Math.log2(preset.value) - curLog) * DEG_PER_OCTAVE;
        if (Math.abs(angle) > 58) return null;
        const isActive = Math.abs(zoomMultiplier - preset.value) < 0.08;
        return {
          ...preset,
          angle,
          isActive,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [hardware, zoomMultiplier]);

  const arcTranslateY = dialAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [44, 0],
  });
  const arcScale = dialAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.9, 1],
  });
  const compactOpacity = dialAnim.interpolate({
    inputRange: [0, 0.65],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  // Arc dome SVG path spanning left to right across the bottom
  const domePath = useMemo(() => {
    const startAngle = (-76 * Math.PI) / 180;
    const endAngle = (76 * Math.PI) / 180;
    const x1 = ARC_CX + ARC_RADIUS * Math.sin(startAngle);
    const y1 = ARC_CY - ARC_RADIUS * Math.cos(startAngle);
    const x2 = ARC_CX + ARC_RADIUS * Math.sin(endAngle);
    const y2 = ARC_CY - ARC_RADIUS * Math.cos(endAngle);
    return `M ${x1} ${y1} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${x2} ${y2} L ${ARC_SVG_W} ${ARC_SVG_H} L 0 ${ARC_SVG_H} Z`;
  }, []);

  const rimPath = useMemo(() => {
    const startAngle = (-76 * Math.PI) / 180;
    const endAngle = (76 * Math.PI) / 180;
    const x1 = ARC_CX + ARC_RADIUS * Math.sin(startAngle);
    const y1 = ARC_CY - ARC_RADIUS * Math.cos(startAngle);
    const x2 = ARC_CX + ARC_RADIUS * Math.sin(endAngle);
    const y2 = ARC_CY - ARC_RADIUS * Math.cos(endAngle);
    return `M ${x1} ${y1} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${x2} ${y2}`;
  }, []);

  const showFloatingZoomValue =
    !hardware.presets.some((p) => Math.abs(zoomMultiplier - p.value) < 0.08);

  return (
    <View style={styles.rootWrap} pointerEvents="box-none">
      {/* Curved iPhone-style Animated Zoom Wheel (floats above controls only while holding/sliding!) */}
      {mountDial && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.arcOverlay,
            {
              opacity: dialAnim,
              transform: [{ translateY: arcTranslateY }, { scale: arcScale }],
            },
          ]}
        >
          {showFloatingZoomValue && (
            <View style={styles.liveReadoutPill}>
              <Text style={styles.liveReadoutZoom}>{formatZoomNumber(zoomMultiplier, true)}</Text>
              <Text style={styles.liveReadoutSep}>·</Text>
              <Text style={styles.liveReadoutMm}>{toFocalLengthMm(zoomMultiplier)}MM</Text>
            </View>
          )}

          <Svg width={ARC_SVG_W} height={ARC_SVG_H}>
            {/* Frosted dark dome matching iPhone Camera zoom arc */}
            <Path d={domePath} fill="rgba(18,18,22,0.72)" />
            <Path d={rimPath} stroke="rgba(255,255,255,0.2)" strokeWidth={1} fill="none" />

            {/* Radial fine tick marks */}
            {arcTicks.map((t, i) => {
              const rad = (t.angle * Math.PI) / 180;
              const outerR = ARC_RADIUS - 7;
              const innerR = outerR - (t.isMajor ? 16 : 9);
              const x1 = ARC_CX + outerR * Math.sin(rad);
              const y1 = ARC_CY - outerR * Math.cos(rad);
              const x2 = ARC_CX + innerR * Math.sin(rad);
              const y2 = ARC_CY - innerR * Math.cos(rad);
              return (
                <Line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={t.isMajor ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.34)'}
                  strokeWidth={t.isMajor ? 1.5 : 0.9}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Curved optical focal length labels (0.5 / 13MM, 1x / 24MM, 2, 3 / 77MM) */}
            {arcLabels.map((item) => {
              const rad = (item.angle * Math.PI) / 180;
              const textR = ARC_RADIUS - 42;
              const tx = ARC_CX + textR * Math.sin(rad);
              const ty = ARC_CY - textR * Math.cos(rad);
              const mmR = ARC_RADIUS - 57;
              const mx = ARC_CX + mmR * Math.sin(rad);
              const my = ARC_CY - mmR * Math.cos(rad);
              const color = item.isActive ? '#F5C451' : 'rgba(255,255,255,0.9)';
              const mmColor = item.isActive ? 'rgba(245,196,81,0.88)' : 'rgba(255,255,255,0.52)';
              const display = item.isActive ? `${item.label}x` : item.label;
              return (
                <G key={item.value}>
                  <SvgText
                    x={tx}
                    y={ty}
                    fill={color}
                    fontSize={item.isActive ? 14.5 : 13}
                    fontWeight={item.isActive ? '500' : '400'}
                    textAnchor="middle"
                    transform={`rotate(${item.angle}, ${tx}, ${ty})`}
                  >
                    {display}
                  </SvgText>
                  {item.isOptical && (
                    <SvgText
                      x={mx}
                      y={my}
                      fill={mmColor}
                      fontSize={9}
                      fontWeight="400"
                      letterSpacing={0.6}
                      textAnchor="middle"
                      transform={`rotate(${item.angle}, ${mx}, ${my})`}
                    >
                      {item.mmLabel}
                    </SvgText>
                  )}
                </G>
              );
            })}

            {/* Fixed top-center yellow pointer needle */}
            <Polygon
              points={`${ARC_CX - 3.5},${ARC_CY - ARC_RADIUS + 4} ${ARC_CX + 3.5},${ARC_CY - ARC_RADIUS + 4} ${ARC_CX},${ARC_CY - ARC_RADIUS + 14}`}
              fill="#F5C451"
            />
          </Svg>
        </Animated.View>
      )}

      {/* Always-visible compact transparent lens row (sits cleanly as tier 2 over viewfinder!) */}
      <View
        style={[
          styles.compactRow,
          !showFlipButton && styles.compactRowCentered,
        ]}
        pointerEvents="box-none"
      >
        {showFlipButton && <View style={styles.utilSpacer} pointerEvents="none" />}

        <Animated.View
          style={[styles.lensCluster, { opacity: compactOpacity }]}
          onLayout={handleClusterLayout}
          {...clusterPanResponder.panHandlers}
        >
          {hardware.presets.map((item, idx) => {
            const active = idx === activePresetIdx;
            const label = active ? formatZoomNumber(zoomMultiplier, true) : item.label;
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
        </Animated.View>

        {showFlipButton && (
          <Animated.View style={{ opacity: compactOpacity }}>
            <Pressable style={styles.utilCircle} onPress={onFlipCamera}>
              <Ionicons name="camera-reverse-outline" size={19} color="rgba(255,255,255,0.92)" />
            </Pressable>
          </Animated.View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  rootWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  compactRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  compactRowCentered: {
    justifyContent: 'center',
  },
  utilCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilSpacer: {
    width: 34,
    height: 34,
  },
  lensCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 999,
    paddingVertical: 1,
    paddingHorizontal: 2,
    gap: 6,
  },
  lensBtn: {
    minWidth: 26,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensBtnActive: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 7,
  },
  lensText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11.5,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.72)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  lensTextActive: {
    color: '#F5C451',
    fontSize: 11.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  arcOverlay: {
    position: 'absolute',
    bottom: -10,
    alignItems: 'center',
    justifyContent: 'flex-end',
    zIndex: 40,
  },
  liveReadoutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(14,14,18,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.38)',
  },
  liveReadoutZoom: {
    color: '#F5C451',
    fontSize: 12.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  liveReadoutSep: {
    color: 'rgba(255,255,255,0.38)',
    fontSize: 11,
  },
  liveReadoutMm: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11,
    fontWeight: '400',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
});
