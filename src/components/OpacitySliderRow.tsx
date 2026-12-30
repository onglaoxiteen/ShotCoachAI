import React, { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

interface OpacitySliderRowProps {
  title: string;
  subtitle?: string;
  value: number; // 0..1
  onChange: (next: number) => void;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export const OpacitySliderRow: React.FC<OpacitySliderRowProps> = ({
  title,
  subtitle,
  value,
  onChange,
}) => {
  const [trackWidth, setTrackWidth] = useState(240);
  const trackWidthRef = useRef(240);
  trackWidthRef.current = trackWidth;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastEdgeRef = useRef<'min' | 'max' | null>(null);

  const commitFromX = (rawX: number) => {
    const w = Math.max(1, trackWidthRef.current);
    const next = Math.round(clamp01(rawX / w) * 20) / 20; // snap in 5% increments
    onChangeRef.current(next);
    if (next === 0 && lastEdgeRef.current !== 'min') {
      lastEdgeRef.current = 'min';
      Haptics.selectionAsync().catch(() => {});
    } else if (next === 1 && lastEdgeRef.current !== 'max') {
      lastEdgeRef.current = 'max';
      Haptics.selectionAsync().catch(() => {});
    } else if (next > 0 && next < 1) {
      lastEdgeRef.current = null;
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          commitFromX(evt.nativeEvent.locationX);
        },
        onPanResponderMove: (evt) => {
          commitFromX(evt.nativeEvent.locationX);
        },
        onPanResponderRelease: () => {
          lastEdgeRef.current = null;
        },
      }),
    [],
  );

  const safeVal = clamp01(value);
  const percent = Math.round(safeVal * 100);
  const thumbLeft = Math.max(0, Math.min(trackWidth, safeVal * trackWidth));

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 40) setTrackWidth(w);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.sub}>{subtitle}</Text> : null}
        </View>
        <Text style={styles.percent}>{percent === 0 ? 'Ẩn' : `${percent}%`}</Text>
      </View>

      <View
        style={styles.touchArea}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <View pointerEvents="none" style={styles.trackBg}>
          <View style={[styles.trackFill, { width: `${percent}%` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: thumbLeft - 10,
              backgroundColor: percent === 0 ? '#71717A' : '#FFFFFF',
            },
          ]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  sub: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 11.5,
    marginTop: 2,
  },
  percent: {
    color: '#F5C451',
    fontSize: 13.5,
    fontWeight: '700',
    minWidth: 38,
    textAlign: 'right',
  },
  touchArea: {
    height: 28,
    justifyContent: 'center',
    position: 'relative',
  },
  trackBg: {
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#F5C451',
  },
  thumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#09090B',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
});
