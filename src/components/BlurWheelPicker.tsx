import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { AperturePreset } from '../types';
import {
  BLUR_WHEEL_ORDER,
  getApertureMeta,
  normalizeBlurPresetToWheel,
} from '../data/photoSkills';

interface BlurWheelPickerProps {
  value: AperturePreset;
  onChange: (next: AperturePreset) => void;
  /** True when native iPhone Depth Map (LiDAR / Dual-Pixel) is available for real bokeh. */
  hasNativeDepth?: boolean;
  /** True when running inside native IPA build vs Expo Go. */
  isNativeCamera?: boolean;
}

const STEP_WIDTH = 72;
const SUB_TICKS_PER_STEP = 4;

export const BlurWheelPicker: React.FC<BlurWheelPickerProps> = ({
  value,
  onChange,
  hasNativeDepth = false,
  isNativeCamera = false,
}) => {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const [containerWidth, setContainerWidth] = useState(288);
  const lastIndexRef = useRef<number>(0);
  const isUserScrollingRef = useRef(false);

  const normalizedValue = useMemo(() => normalizeBlurPresetToWheel(value), [value]);
  const activeIndex = Math.max(0, BLUR_WHEEL_ORDER.indexOf(normalizedValue));
  const activeMeta = getApertureMeta(normalizedValue);

  const sidePadding = Math.max(0, (containerWidth - STEP_WIDTH) / 2);

  useEffect(() => {
    lastIndexRef.current = activeIndex;
    if (!isUserScrollingRef.current && containerWidth > 0) {
      scrollRef.current?.scrollTo({
        x: activeIndex * STEP_WIDTH,
        animated: true,
      });
    }
  }, [activeIndex, containerWidth]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 40) {
      setContainerWidth(w);
    }
  }, []);

  const commitIndex = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(BLUR_WHEEL_ORDER.length - 1, idx));
      if (clamped !== lastIndexRef.current) {
        lastIndexRef.current = clamped;
        const nextPreset = BLUR_WHEEL_ORDER[clamped];
        onChange(nextPreset);
        Haptics.selectionAsync().catch(() => {});
      }
    },
    [onChange],
  );

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const idx = Math.round(x / STEP_WIDTH);
      commitIndex(idx);
    },
    [commitIndex],
  );

  const handleMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      isUserScrollingRef.current = false;
      const x = e.nativeEvent.contentOffset.x;
      commitIndex(Math.round(x / STEP_WIDTH));
    },
    [commitIndex],
  );

  const statusTag = useMemo(() => {
    if (normalizedValue === 'off') return '';
    if (isNativeCamera && hasNativeDepth) return ' · Depth thật';
    if (isNativeCamera && !hasNativeDepth) return ' · Ống này chưa có Depth (dùng gợi ý AI)';
    return ' · Gợi ý AI (cần IPA để bokeh thật)';
  }, [hasNativeDepth, isNativeCamera, normalizedValue]);

  const ticks = useMemo(() => {
    const items: Array<{ key: string; isMajor: boolean; preset?: AperturePreset; label?: string }> =
      [];
    BLUR_WHEEL_ORDER.forEach((preset, idx) => {
      const meta = getApertureMeta(preset);
      items.push({
        key: `major-${preset}`,
        isMajor: true,
        preset,
        label: meta.label,
      });
      if (idx < BLUR_WHEEL_ORDER.length - 1) {
        for (let s = 1; s < SUB_TICKS_PER_STEP; s += 1) {
          items.push({
            key: `minor-${preset}-${s}`,
            isMajor: false,
          });
        }
      }
    });
    return items;
  }, []);

  const tickGap = STEP_WIDTH / SUB_TICKS_PER_STEP;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.titleText}>Xóa phông</Text>
        <Text style={styles.valueBadge}>
          {activeMeta.label}
          <Text style={styles.valueSub}> · {activeMeta.blurLabel}</Text>
        </Text>
      </View>

      <View style={styles.rulerWrap} onLayout={handleLayout}>
        {/* Fixed center gold needle like UIKit Camera Wheel Picker */}
        <View pointerEvents="none" style={styles.centerNeedleWrap}>
          <View style={styles.centerNeedle} />
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={STEP_WIDTH}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScrollBeginDrag={() => {
            isUserScrollingRef.current = true;
          }}
          onScroll={handleScroll}
          onScrollEndDrag={(e) => {
            // If user lifts finger cleanly without momentum, release scrolling flag
            const vx = e.nativeEvent.velocity?.x ?? 0;
            if (Math.abs(vx) < 0.05) {
              isUserScrollingRef.current = false;
            }
          }}
          onMomentumScrollEnd={handleMomentumEnd}
          contentContainerStyle={{
            paddingHorizontal: sidePadding,
            alignItems: 'flex-end',
          }}
        >
          {ticks.map((tick) => {
            if (tick.isMajor && tick.preset) {
              const isSelected = tick.preset === normalizedValue;
              const targetIdx = BLUR_WHEEL_ORDER.indexOf(tick.preset);
              return (
                <Pressable
                  key={tick.key}
                  style={[styles.majorSlot, { width: STEP_WIDTH }]}
                  onPress={() => {
                    isUserScrollingRef.current = false;
                    scrollRef.current?.scrollTo({
                      x: targetIdx * STEP_WIDTH,
                      animated: true,
                    });
                    commitIndex(targetIdx);
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.majorLabel, isSelected && styles.majorLabelActive]}
                  >
                    {tick.label}
                  </Text>
                  <View style={[styles.majorTick, isSelected && styles.majorTickActive]} />
                </Pressable>
              );
            }
            return (
              <View
                key={tick.key}
                style={[styles.minorSlot, { width: tickGap, marginLeft: -tickGap * 0.5 }]}
                pointerEvents="none"
              >
                <View style={styles.minorTick} />
              </View>
            );
          })}
        </ScrollView>
      </View>

      <Text style={styles.hintText} numberOfLines={2}>
        {activeMeta.tip}
        {statusTag}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  titleText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  valueBadge: {
    color: '#F5C451',
    fontSize: 12,
    fontWeight: '700',
  },
  valueSub: {
    color: 'rgba(255,255,255,0.78)',
    fontWeight: '500',
  },
  rulerWrap: {
    height: 46,
    justifyContent: 'flex-end',
    position: 'relative',
  },
  centerNeedleWrap: {
    position: 'absolute',
    top: 14,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    zIndex: 10,
  },
  centerNeedle: {
    width: 2.5,
    height: 24,
    borderRadius: 2,
    backgroundColor: '#F5C451',
  },
  majorSlot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: 44,
  },
  majorLabel: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  majorLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  majorTick: {
    width: 1.8,
    height: 16,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  majorTickActive: {
    backgroundColor: 'transparent',
  },
  minorSlot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: 18,
  },
  minorTick: {
    width: 1,
    height: 8,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  hintText: {
    marginTop: 6,
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 15,
  },
});
