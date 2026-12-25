import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

interface DotScanOverlayProps {
  visible: boolean;
  width: number;
  height: number;
}

/**
 * Doka-inspired dot-matrix sweeping overlay displayed while Cloud AI analyzes the scene.
 * Keeps the viewfinder completely visible so the user sees what to hold still on.
 */
export const DotScanOverlay: React.FC<DotScanOverlayProps> = ({ visible, width, height }) => {
  const pulse = useRef(new Animated.Value(0.35)).current;
  const sweep = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;

    const pulseAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 650, useNativeDriver: true }),
      ]),
    );
    const sweepAnim = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 1300, useNativeDriver: true }),
    );
    pulseAnim.start();
    sweepAnim.start();

    return () => {
      pulseAnim.stop();
      sweepAnim.stop();
      sweep.setValue(0);
    };
  }, [pulse, sweep, visible]);

  const dots = useMemo(() => {
    if (width <= 0 || height <= 0) return [];
    const cols = 11;
    const rows = 15;
    const stepX = width / (cols + 1);
    const stepY = height / (rows + 1);
    const list: { key: string; cx: number; cy: number; cyan: boolean }[] = [];
    for (let r = 1; r <= rows; r += 1) {
      for (let c = 1; c <= cols; c += 1) {
        list.push({
          key: `${r}-${c}`,
          cx: c * stepX,
          cy: r * stepY,
          cyan: (r + c) % 3 === 0,
        });
      }
    }
    return list;
  }, [height, width]);

  if (!visible || width <= 0 || height <= 0) return null;

  const translateY = sweep.interpolate({
    inputRange: [0, 1],
    outputRange: [0, height],
  });

  return (
    <View pointerEvents="none" style={styles.container}>
      <Animated.View style={[styles.dotLayer, { opacity: pulse }]}>
        <Svg width={width} height={height}>
          {dots.map((dot) => (
            <Circle
              key={dot.key}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.cyan ? 2.4 : 1.7}
              fill={dot.cyan ? 'rgba(94, 234, 212, 0.9)' : 'rgba(255, 255, 255, 0.65)'}
            />
          ))}
        </Svg>
      </Animated.View>

      <Animated.View
        style={[
          styles.scanLine,
          {
            transform: [{ translateY }],
          },
        ]}
      />

      <View style={styles.badgeWrap}>
        <View style={styles.badge}>
          <Text style={styles.badgeTitle}>AI đang quét bố cục</Text>
          <Text style={styles.badgeSub}>Giữ yên máy trong giây lát</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  dotLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  scanLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: 'rgba(94, 234, 212, 0.85)',
    shadowColor: '#5EEAD4',
    shadowOpacity: 0.9,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
  },
  badgeWrap: {
    position: 'absolute',
    top: '14%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: 'rgba(10,12,16,0.78)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.45)',
    alignItems: 'center',
  },
  badgeTitle: {
    color: '#5EEAD4',
    fontSize: 13.5,
    fontWeight: '700',
  },
  badgeSub: {
    color: '#F5C451',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
});
