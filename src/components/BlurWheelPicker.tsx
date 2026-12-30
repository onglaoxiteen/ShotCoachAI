import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { AperturePreset } from '../types';
import { BLUR_WHEEL_ORDER, getApertureMeta } from '../data/photoSkills';

interface BlurWheelPickerProps {
  value: AperturePreset;
  onChange: (next: AperturePreset) => void;
  /** Called ~500ms after the user releases their finger so Tier 1 icons return smoothly. */
  onAutoHide?: () => void;
  /** Optional subtle depth availability indicator. */
  hasNativeDepth?: boolean;
  isNativeCamera?: boolean;
}

const STEP_PX = 44; // Snappy distance per stop (~44px so a tiny flick swaps stops)
const SUB_TICKS = 4; // Minor tick marks between each major stop
const LAST_INDEX = BLUR_WHEEL_ORDER.length - 1;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function presetToIndex(preset: AperturePreset): number {
  if (preset === 'f8.0') return 1; // Nhẹ
  if (preset === 'f2.0') return 2; // Vừa
  const idx = BLUR_WHEEL_ORDER.indexOf(preset);
  return idx >= 0 ? idx : 0;
}

export const BlurWheelPicker: React.FC<BlurWheelPickerProps> = ({
  value,
  onChange,
  onAutoHide,
  hasNativeDepth = false,
  isNativeCamera = false,
}) => {
  const initialIndex = presetToIndex(value);
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  // Smooth translation of the tick ruler relative to the fixed center gold needle
  const translateX = useRef(new Animated.Value(-initialIndex * STEP_PX)).current;
  const activeIndexRef = useRef(initialIndex);
  const dragStartIndexRef = useRef(initialIndex);
  const isDraggingRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onAutoHideRef = useRef(onAutoHide);
  onAutoHideRef.current = onAutoHide;

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleAutoHide = (delayMs = 550) => {
    clearHideTimer();
    if (!onAutoHideRef.current) return;
    hideTimerRef.current = setTimeout(() => {
      onAutoHideRef.current?.();
    }, delayMs);
  };

  // Start an idle auto-hide timer when first opened so it never stays stuck open
  useEffect(() => {
    scheduleAutoHide(2400);
    return clearHideTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep synced if parent changes preset externally
  useEffect(() => {
    const nextIdx = presetToIndex(value);
    if (!isDraggingRef.current && nextIdx !== activeIndexRef.current) {
      activeIndexRef.current = nextIdx;
      setActiveIndex(nextIdx);
      Animated.spring(translateX, {
        toValue: -nextIdx * STEP_PX,
        tension: 240,
        friction: 26,
        useNativeDriver: true,
      }).start();
    }
  }, [translateX, value]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          isDraggingRef.current = true;
          clearHideTimer();
          dragStartIndexRef.current = activeIndexRef.current;
        },
        onPanResponderMove: (_evt, gs) => {
          // Swiping left increases index (Tắt -> Nhẹ -> Vừa -> Mạnh), like Camera ruler
          const rawFloat = dragStartIndexRef.current - gs.dx / STEP_PX;
          const clampedFloat = clamp(rawFloat, 0, LAST_INDEX);
          translateX.setValue(-clampedFloat * STEP_PX);

          const snapped = Math.round(clampedFloat);
          if (snapped !== activeIndexRef.current) {
            activeIndexRef.current = snapped;
            setActiveIndex(snapped);
            onChangeRef.current(BLUR_WHEEL_ORDER[snapped]);
            Haptics.selectionAsync().catch(() => {});
          }
        },
        onPanResponderRelease: (_evt, gs) => {
          isDraggingRef.current = false;
          const isTap = Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6;
          if (isTap) {
            // Quick tap while open nudges forward one step cleanly (cycles off->nhẹ->vừa->mạnh->off)
            const nextIdx = (activeIndexRef.current + 1) % BLUR_WHEEL_ORDER.length;
            activeIndexRef.current = nextIdx;
            setActiveIndex(nextIdx);
            onChangeRef.current(BLUR_WHEEL_ORDER[nextIdx]);
            Haptics.selectionAsync().catch(() => {});
          }
          Animated.spring(translateX, {
            toValue: -activeIndexRef.current * STEP_PX,
            tension: 260,
            friction: 24,
            useNativeDriver: true,
          }).start();
          scheduleAutoHide(550);
        },
        onPanResponderTerminate: () => {
          isDraggingRef.current = false;
          Animated.spring(translateX, {
            toValue: -activeIndexRef.current * STEP_PX,
            tension: 260,
            friction: 24,
            useNativeDriver: true,
          }).start();
          scheduleAutoHide(450);
        },
      }),
    [translateX],
  );

  const ticks = useMemo(() => {
    const arr: Array<{ key: string; offset: number; isMajor: boolean; idx?: number; label?: string }> = [];
    const totalSubSteps = LAST_INDEX * SUB_TICKS;
    const subGap = STEP_PX / SUB_TICKS;
    for (let i = 0; i <= totalSubSteps; i += 1) {
      const isMajor = i % SUB_TICKS === 0;
      const majorIdx = Math.floor(i / SUB_TICKS);
      arr.push({
        key: `t-${i}`,
        offset: i * subGap,
        isMajor,
        idx: isMajor ? majorIdx : undefined,
        label: isMajor ? getApertureMeta(BLUR_WHEEL_ORDER[majorIdx]).label : undefined,
      });
    }
    return arr;
  }, []);

  const dotColor =
    activeIndex === 0
      ? 'rgba(255,255,255,0.35)'
      : isNativeCamera && hasNativeDepth
        ? '#34D399'
        : '#F5C451';

  return (
    <View style={styles.root} {...panResponder.panHandlers}>
      {/* Compact inline depth dot hint (green = real Depth Map, gold = AI hint) */}
      <View pointerEvents="none" style={[styles.modeDot, { backgroundColor: dotColor }]} />

      {/* Center gold indicator needle */}
      <View pointerEvents="none" style={styles.centerNeedleWrap}>
        <View style={styles.centerNeedle} />
      </View>

      {/* Moving ruler track centered on x = 0 */}
      <View pointerEvents="none" style={styles.trackClip}>
        <Animated.View
          style={[
            styles.trackInner,
            {
              width: LAST_INDEX * STEP_PX + 80,
              transform: [{ translateX }],
            },
          ]}
        >
          {ticks.map((t) => {
            const isSelected = t.isMajor && t.idx === activeIndex;
            return (
              <View
                key={t.key}
                style={[
                  styles.tickAnchor,
                  { left: 40 + t.offset },
                ]}
              >
                {t.isMajor && (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.majorLabel,
                      isSelected && styles.majorLabelActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                )}
                <View
                  style={[
                    t.isMajor ? styles.majorTick : styles.minorTick,
                    isSelected && styles.majorTickHidden,
                  ]}
                />
              </View>
            );
          })}
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    height: 36,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  modeDot: {
    position: 'absolute',
    left: 10,
    width: 6,
    height: 6,
    borderRadius: 3,
    zIndex: 6,
  },
  centerNeedleWrap: {
    position: 'absolute',
    bottom: 2,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 5,
  },
  centerNeedle: {
    width: 2.5,
    height: 15,
    borderRadius: 2,
    backgroundColor: '#F5C451',
  },
  trackClip: {
    height: 36,
    width: 0,
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
    overflow: 'visible',
  },
  trackInner: {
    height: 36,
    marginLeft: -40,
    position: 'relative',
  },
  tickAnchor: {
    position: 'absolute',
    bottom: 3,
    width: 44,
    marginLeft: -22,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  majorLabel: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 10.5,
    fontWeight: '600',
    marginBottom: 4,
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  majorLabelActive: {
    color: '#FDE68A',
    fontWeight: '800',
    fontSize: 11,
  },
  majorTick: {
    width: 1.5,
    height: 11,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  majorTickHidden: {
    backgroundColor: 'transparent',
  },
  minorTick: {
    width: 1,
    height: 6,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
});
