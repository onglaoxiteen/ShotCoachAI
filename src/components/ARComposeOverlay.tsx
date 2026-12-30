import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gyroscope } from 'expo-sensors';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { VisionTrackedSubject } from '../../modules/shotcoach-vision/src';
import { AICoachResult, AIComposePhase } from '../types';

interface ARComposeOverlayProps {
  phase: AIComposePhase;
  result: AICoachResult | null;
  width: number;
  height: number;
  livePitchDeg: number;
  trackedSubject?: VisionTrackedSubject | null;
  onAimLocked: () => void;
  onZoomFrameDone: () => void;
}

const LOCK_RADIUS_PX = 26;

export const ARComposeOverlay: React.FC<ARComposeOverlayProps> = ({
  phase,
  result,
  width,
  height,
  livePitchDeg,
  trackedSubject,
  onAimLocked,
  onZoomFrameDone,
}) => {
  // Dynamic subject/wrist-tracking offset from target center (in pixels)
  const [ringOffset, setRingOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef({ x: 0, y: 0 });
  const lockedFiredRef = useRef(false);
  const visionActiveRef = useRef(false);
  const visionHoldSinceRef = useRef<number | null>(null);
  const frameAnim = useRef(new Animated.Value(0)).current;
  const clutterFade = useRef(new Animated.Value(0.85)).current;

  // Live 25fps Apple Vision VNTrackObjectRequest subject lock during aim_ring
  useEffect(() => {
    if (
      phase !== 'aim_ring' ||
      lockedFiredRef.current ||
      width <= 0 ||
      height <= 0 ||
      !trackedSubject ||
      trackedSubject.confidence < 0.28
    ) {
      visionActiveRef.current = false;
      return;
    }

    visionActiveRef.current = true;
    const tx = (trackedSubject.center.x / 1000 - 0.5) * width;
    const ty = (trackedSubject.center.y / 1000 - 0.5) * height;
    const clampedX = Math.max(-width * 0.44, Math.min(width * 0.44, tx));
    const clampedY = Math.max(-height * 0.38, Math.min(height * 0.38, ty));

    offsetRef.current = { x: clampedX, y: clampedY };
    setRingOffset({ x: clampedX, y: clampedY });

    const d = Math.hypot(clampedX, clampedY);
    const now = Date.now();
    if (d <= LOCK_RADIUS_PX) {
      if (visionHoldSinceRef.current === null) {
        visionHoldSinceRef.current = now;
      } else if (now - visionHoldSinceRef.current >= 220 && !lockedFiredRef.current) {
        lockedFiredRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onAimLocked();
      }
    } else {
      visionHoldSinceRef.current = null;
    }
  }, [height, onAimLocked, phase, trackedSubject, width]);

  // Initialize target ring offset whenever entering aim_ring (with Gyroscope fallback if Vision isn't locked)
  useEffect(() => {
    if (phase !== 'aim_ring' || !result || width <= 0 || height <= 0) return;

    const cropCx = ((result.best_crop.xmin + result.best_crop.xmax) / 2) / 1000;
    const cropCy = ((result.best_crop.ymin + result.best_crop.ymax) / 2) / 1000;
    const initX = (cropCx - 0.5) * width * 0.85;
    const initY = (cropCy - 0.5) * height * 0.65;
    offsetRef.current = { x: initX, y: initY };
    setRingOffset({ x: initX, y: initY });
    lockedFiredRef.current = false;
    visionHoldSinceRef.current = null;

    const dist = Math.hypot(initX, initY);
    if (dist <= LOCK_RADIUS_PX) {
      lockedFiredRef.current = true;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const t = setTimeout(onAimLocked, 260);
      return () => clearTimeout(t);
    }

    let mounted = true;
    let sub: { remove: () => void } | null = null;
    let lastTs = Date.now();
    let holdSince: number | null = null;

    Gyroscope.isAvailableAsync()
      .then((available) => {
        if (!mounted || !available) return;
        Gyroscope.setUpdateInterval(33);
        sub = Gyroscope.addListener(({ x, y }) => {
          // Yield to real Apple Vision pixel tracking whenever active!
          if (!mounted || lockedFiredRef.current || visionActiveRef.current) return;
          const now = Date.now();
          const dt = Math.min(0.1, (now - lastTs) / 1000);
          lastTs = now;

          const sensitivity = Math.max(width, height) * 0.42;
          const nextX = Math.max(
            -width * 0.42,
            Math.min(width * 0.42, offsetRef.current.x + y * dt * sensitivity),
          );
          const nextY = Math.max(
            -height * 0.34,
            Math.min(height * 0.34, offsetRef.current.y + x * dt * sensitivity),
          );

          offsetRef.current = { x: nextX, y: nextY };
          setRingOffset({ x: nextX, y: nextY });

          const d = Math.hypot(nextX, nextY);
          if (d <= LOCK_RADIUS_PX) {
            if (holdSince === null) holdSince = now;
            if (now - holdSince >= 240 && !lockedFiredRef.current) {
              lockedFiredRef.current = true;
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              onAimLocked();
            }
          } else {
            holdSince = null;
          }
        });
      })
      .catch(() => {});

    return () => {
      mounted = false;
      sub?.remove();
    };
  }, [height, onAimLocked, phase, result, width]);

  // Animate crop box expansion during zoom_frame
  useEffect(() => {
    if (phase !== 'zoom_frame') return;
    frameAnim.setValue(0);
    clutterFade.setValue(0.9);
    Animated.parallel([
      Animated.timing(frameAnim, {
        toValue: 1,
        duration: 1150,
        useNativeDriver: true,
      }),
      Animated.timing(clutterFade, {
        toValue: 0,
        duration: 2100,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) onZoomFrameDone();
    });
  }, [clutterFade, frameAnim, onZoomFrameDone, phase]);

  if (!result || width <= 0 || height <= 0 || phase === 'idle' || phase === 'scanning') {
    return null;
  }

  const dist = Math.hypot(ringOffset.x, ringOffset.y);
  const ringAligned = dist <= LOCK_RADIUS_PX + 10;

  // Pitch Target Gauge (right side indicator during aim_ring & ready)
  const showPitchGauge = phase === 'aim_ring' || phase === 'ready';
  const pitchDiff = result.target_pitch_deg - livePitchDeg;
  const pitchAligned = Math.abs(pitchDiff) <= 6;
  const normCurrentPitch = Math.max(-45, Math.min(45, livePitchDeg)) / 45;
  const normTargetPitch = Math.max(-45, Math.min(45, result.target_pitch_deg)) / 45;

  const cropLeft = (result.best_crop.xmin / 1000) * width;
  const cropTop = (result.best_crop.ymin / 1000) * height;
  const cropW = ((result.best_crop.xmax - result.best_crop.xmin) / 1000) * width;
  const cropH = ((result.best_crop.ymax - result.best_crop.ymin) / 1000) * height;

  const scaleX = frameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, Math.min(1.8, width / Math.max(cropW, width * 0.45))],
  });
  const scaleY = frameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, Math.min(1.8, height / Math.max(cropH, height * 0.45))],
  });

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {/* STEP 2: Camera Angle Guide (+ crosshair & glowing cyan target ring) */}
      {phase === 'aim_ring' && (
        <>
          <View pointerEvents="none" style={styles.centerCrosshair}>
            <View style={[styles.crossH, ringAligned && styles.crossAligned]} />
            <View style={[styles.crossV, ringAligned && styles.crossAligned]} />
          </View>

          <View
            pointerEvents="none"
            style={[
              styles.targetRing,
              {
                transform: [{ translateX: ringOffset.x }, { translateY: ringOffset.y }],
                borderColor: ringAligned ? '#34D399' : '#5EEAD4',
                backgroundColor: ringAligned
                  ? 'rgba(52,211,153,0.18)'
                  : 'rgba(94,234,212,0.1)',
              },
            ]}
          >
            <Ionicons
              name={ringAligned ? 'checkmark' : 'add'}
              size={22}
              color={ringAligned ? '#34D399' : '#5EEAD4'}
            />
          </View>

          <View style={styles.guideCardWrap}>
            <View style={styles.guideCard}>
              <View style={styles.guideTextCol}>
                <View style={styles.guideTitleRow}>
                  <Ionicons name="scan-outline" size={14} color="#5EEAD4" />
                  <Text style={styles.guideTitle}>Căn góc máy</Text>
                </View>
                <Text style={styles.guideSub}>
                  Xoay cổ tay đưa dấu + vào vòng tròn xanh
                </Text>
              </View>
              <View style={styles.guideDiagram}>
                <View style={styles.phoneMini} />
                <Ionicons name="arrow-forward" size={12} color="#5EEAD4" />
                <View style={styles.ringMini} />
              </View>
            </View>

            <Pressable style={styles.skipBtn} onPress={onAimLocked}>
              <Text style={styles.skipBtnText}>Bỏ qua → Xem khung</Text>
            </Pressable>
          </View>
        </>
      )}

      {/* STEP 3: Glowing Crop Frame expanding + Clutter Red Highlight */}
      {phase === 'zoom_frame' && (
        <View pointerEvents="none" style={styles.fill}>
          {result.clutter_boxes.map((box, idx) => (
            <Animated.View
              key={idx}
              style={[
                styles.clutterBox,
                {
                  opacity: clutterFade,
                  left: (box.xmin / 1000) * width,
                  top: (box.ymin / 1000) * height,
                  width: ((box.xmax - box.xmin) / 1000) * width,
                  height: ((box.ymax - box.ymin) / 1000) * height,
                },
              ]}
            >
              <Text style={styles.clutterTag}>{box.label || 'Rìa rối'}</Text>
            </Animated.View>
          ))}

          <Animated.View
            style={[
              styles.glowCropBox,
              {
                left: cropLeft,
                top: cropTop,
                width: cropW,
                height: cropH,
                transform: [{ scaleX }, { scaleY }],
              },
            ]}
          />

          <View style={styles.zoomBadgeWrap}>
            <View style={styles.zoomBadge}>
              <Ionicons name="expand-outline" size={14} color="#5EEAD4" />
              <Text style={styles.zoomBadgeText}>
                {result.recommended_zoom > 1.15
                  ? `Đang căn khung · Zoom ${result.recommended_zoom.toFixed(1)}x`
                  : 'Đang khóa bố cục đẹp...'}
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* STEP 4: Ready Glow Border + Live 25fps ANE Subject Tracking Reticle */}
      {phase === 'ready' && (
        <View pointerEvents="none" style={styles.fill}>
          <Svg width={width} height={height} style={styles.fill}>
            <Defs>
              <LinearGradient id="readyGlow" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#5EEAD4" stopOpacity="0.85" />
                <Stop offset="0.5" stopColor="#818CF8" stopOpacity="0.65" />
                <Stop offset="1" stopColor="#F5C451" stopOpacity="0.8" />
              </LinearGradient>
            </Defs>
            <Rect
              x={3}
              y={3}
              width={width - 6}
              height={height - 6}
              rx={22}
              ry={22}
              stroke="url(#readyGlow)"
              strokeWidth={3}
              fill="none"
            />
          </Svg>

          {trackedSubject && trackedSubject.confidence >= 0.3 && (
            <View
              style={[
                styles.trackedReticle,
                {
                  left: Math.max(
                    10,
                    Math.min(width - 66, (trackedSubject.center.x / 1000) * width - 28),
                  ),
                  top: Math.max(
                    10,
                    Math.min(height - 66, (trackedSubject.center.y / 1000) * height - 28),
                  ),
                },
              ]}
            >
              <View style={styles.trackedDot} />
            </View>
          )}
        </View>
      )}

      {/* Vertical Pitch Target Gauge (right edge) */}
      {showPitchGauge && (
        <View pointerEvents="none" style={styles.pitchGauge}>
          <View style={styles.pitchTrack}>
            <View
              style={[
                styles.pitchTargetBand,
                { top: `${(1 - normTargetPitch) * 44 + 4}%` },
              ]}
            />
            <View
              style={[
                styles.pitchCurrentDot,
                {
                  top: `${(1 - normCurrentPitch) * 44 + 4}%`,
                  backgroundColor: pitchAligned ? '#34D399' : '#F5C451',
                },
              ]}
            />
          </View>
          <Ionicons
            name={
              pitchAligned
                ? 'checkmark-circle'
                : pitchDiff > 0
                  ? 'arrow-up'
                  : 'arrow-down'
            }
            size={14}
            color={pitchAligned ? '#34D399' : '#F5C451'}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  centerCrosshair: {
    position: 'absolute',
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossH: {
    position: 'absolute',
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  crossV: {
    position: 'absolute',
    width: 2,
    height: 24,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  crossAligned: {
    backgroundColor: '#34D399',
  },
  targetRing: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5EEAD4',
    shadowOpacity: 0.75,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
  },
  guideCardWrap: {
    position: 'absolute',
    top: '13%',
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 8,
  },
  guideCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(10,12,16,0.82)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.38)',
    maxWidth: 340,
  },
  guideTextCol: {
    flex: 1,
  },
  guideTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  guideTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  guideSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    lineHeight: 16,
  },
  guideDiagram: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  phoneMini: {
    width: 14,
    height: 22,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  ringMini: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#5EEAD4',
  },
  skipBtn: {
    backgroundColor: 'rgba(10,12,16,0.7)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  skipBtnText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  clutterBox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#FB7185',
    backgroundColor: 'rgba(251,113,133,0.14)',
    borderRadius: 10,
    padding: 4,
  },
  clutterTag: {
    color: '#FECDD3',
    fontSize: 10,
    fontWeight: '700',
  },
  glowCropBox: {
    position: 'absolute',
    borderWidth: 2.5,
    borderColor: '#5EEAD4',
    borderRadius: 20,
    shadowColor: '#818CF8',
    shadowOpacity: 0.9,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  zoomBadgeWrap: {
    position: 'absolute',
    top: '14%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  zoomBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(10,12,16,0.8)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.45)',
  },
  zoomBadgeText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  pitchGauge: {
    position: 'absolute',
    right: 12,
    top: '34%',
    alignItems: 'center',
    gap: 4,
  },
  pitchTrack: {
    width: 6,
    height: 116,
    borderRadius: 3,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  pitchTargetBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 16,
    borderRadius: 3,
    backgroundColor: 'rgba(52,211,153,0.45)',
  },
  pitchCurrentDot: {
    position: 'absolute',
    left: -1,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  trackedReticle: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 1.4,
    borderColor: 'rgba(52,211,153,0.75)',
    backgroundColor: 'rgba(52,211,153,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackedDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#34D399',
  },
});
