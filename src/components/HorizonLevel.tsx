import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PhysicalOrientation } from '../hooks/useCameraSensors';

interface HorizonLevelProps {
  rollDeg: number;
  pitchDeg: number;
  isLevel: boolean;
  angleLabel: string;
  visible: boolean;
  deviceOrientation?: PhysicalOrientation;
}

export const HorizonLevel: React.FC<HorizonLevelProps> = ({
  rollDeg,
  pitchDeg,
  isLevel,
  angleLabel,
  visible,
  deviceOrientation = 'portrait',
}) => {
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const targetDeg =
    deviceOrientation === 'landscapeLeft'
      ? 90
      : deviceOrientation === 'landscapeRight'
        ? -90
        : 0;

  useEffect(() => {
    Animated.timing(rotateAnim, {
      toValue: targetDeg,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [rotateAnim, targetDeg]);

  if (!visible) return null;

  const accent = isLevel ? '#34D399' : '#F5C451';
  const clampedDisplayRoll = Math.max(-20, Math.min(20, rollDeg));
  const rotateStr = rotateAnim.interpolate({
    inputRange: [-90, 0, 90],
    outputRange: ['-90deg', '0deg', '90deg'],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrapper,
        { transform: [{ rotate: rotateStr }] },
      ]}
    >
      <View style={styles.gaugeRow}>
        <View style={[styles.wing, { borderColor: isLevel ? '#34D399' : 'rgba(255,255,255,0.4)' }]} />
        <View style={styles.centerBarWrap}>
          <View
            style={[
              styles.rotatingBar,
              {
                backgroundColor: accent,
                transform: [{ rotate: `${-clampedDisplayRoll}deg` }],
              },
            ]}
          />
          <View style={[styles.centerDot, { backgroundColor: accent }]} />
        </View>
        <View style={[styles.wing, { borderColor: isLevel ? '#34D399' : 'rgba(255,255,255,0.4)' }]} />
      </View>

      <View style={styles.pill}>
        <View style={[styles.levelDot, { backgroundColor: accent }]} />
        <Text style={[styles.pillText, { color: accent }]}>
          {Math.abs(pitchDeg) > 55
            ? '90°'
            : isLevel
              ? '0°'
              : `${rollDeg > 0 ? '+' : ''}${rollDeg.toFixed(1)}°`}
        </Text>
        <Text style={styles.divider}>•</Text>
        <Ionicons
          name={
            Math.abs(pitchDeg) > 55
              ? 'arrow-down-circle-outline'
              : pitchDeg > 18
                ? 'arrow-up-outline'
                : pitchDeg < -18
                  ? 'arrow-down-outline'
                  : 'eye-outline'
          }
          size={12}
          color="rgba(255,255,255,0.88)"
        />
        <Text style={styles.angleText}>
          {pitchDeg > 0 ? '+' : ''}
          {pitchDeg}°
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: 112,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  gaugeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 100,
  },
  wing: {
    width: 14,
    borderTopWidth: 1.5,
  },
  centerBarWrap: {
    width: 58,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotatingBar: {
    width: 48,
    height: 2,
    borderRadius: 2,
  },
  centerDot: {
    position: 'absolute',
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(10,10,14,0.62)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  levelDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  divider: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 10,
  },
  angleText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11,
    fontWeight: '500',
  },
});
