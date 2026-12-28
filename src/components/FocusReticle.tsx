import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface FocusReticleProps {
  /** Pixel coordinates on camera stage */
  x: number;
  y: number;
  visible: boolean;
  /** Continuous exposure compensation value from -2.0 to +2.0 EV */
  evValue: number;
  locked: boolean;
  isAdjustingEv: boolean;
  stageWidth: number;
}

const BOX_SIZE = 74;
const SLIDER_HEIGHT = 124;

/**
 * Pure visual iPhone-style focus square + smooth EV sun indicator.
 * All touch gestures (tap to focus, hold to AE/AF lock, vertical swipe anywhere to adjust EV)
 * are handled by a unified non-recreating stage PanResponder so the sun glides at 60fps without stutter.
 */
export const FocusReticle: React.FC<FocusReticleProps> = ({
  x,
  y,
  visible,
  evValue,
  locked,
  isAdjustingEv,
  stageWidth,
}) => {
  const scaleAnim = useRef(new Animated.Value(1.3)).current;
  const prevLockedRef = useRef(false);

  // Tap-in spring animation on new focus point
  useEffect(() => {
    if (!visible) return;
    scaleAnim.setValue(1.34);
    Animated.spring(scaleAnim, {
      toValue: 1,
      friction: 6,
      tension: 130,
      useNativeDriver: true,
    }).start();
  }, [scaleAnim, visible, x, y]);

  // Signature iPhone double-pulse animation when long-press locks AE/AF
  useEffect(() => {
    if (locked && !prevLockedRef.current && visible) {
      scaleAnim.setValue(1.48);
      Animated.sequence([
        Animated.spring(scaleAnim, {
          toValue: 0.96,
          friction: 5,
          tension: 180,
          useNativeDriver: true,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 6,
          tension: 140,
          useNativeDriver: true,
        }),
      ]).start();
    }
    prevLockedRef.current = locked;
  }, [locked, scaleAnim, visible]);

  if (!visible) return null;

  const placeSliderOnLeft = x > stageWidth - 110;
  // Sub-pixel continuous mapping (no 0.1 stair-step rounding!)
  const clampedEv = Math.max(-2, Math.min(2, evValue));
  const sunRatio = 1 - (clampedEv + 2) / 4; // 0 = top (+2 EV), 1 = bottom (-2 EV)
  const trackTravel = SLIDER_HEIGHT - 24;
  const sunTop = sunRatio * trackTravel;
  const showTrack = isAdjustingEv || Math.abs(clampedEv) > 0.04;
  const showEvNumber = isAdjustingEv || Math.abs(clampedEv) >= 0.08;
  const evLabel = `${clampedEv > 0 ? '+' : ''}${clampedEv.toFixed(1)} EV`;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.anchor,
        {
          left: x - BOX_SIZE / 2,
          top: y - BOX_SIZE / 2,
        },
      ]}
    >
      {/* Yellow Focus Square */}
      <Animated.View
        style={[
          styles.focusBox,
          locked && styles.focusBoxLocked,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <View style={[styles.tick, styles.tickTop]} />
        <View style={[styles.tick, styles.tickBottom]} />
        <View style={[styles.tick, styles.tickLeft]} />
        <View style={[styles.tick, styles.tickRight]} />
      </Animated.View>

      {/* iPhone-style Sun Exposure Indicator next to reticle */}
      <View
        style={[
          styles.sliderWrap,
          placeSliderOnLeft ? { left: -34 } : { left: BOX_SIZE + 10 },
        ]}
      >
        {/* Top track segment above sun */}
        {showTrack && sunTop > 4 && (
          <View style={[styles.trackSegment, { top: 6, height: Math.max(0, sunTop - 6) }]} />
        )}
        {/* Bottom track segment below sun */}
        {showTrack && sunTop < trackTravel - 4 && (
          <View
            style={[
              styles.trackSegment,
              {
                top: sunTop + 24,
                height: Math.max(0, SLIDER_HEIGHT - 6 - (sunTop + 24)),
              },
            ]}
          />
        )}

        <View style={[styles.sunHandle, { top: sunTop }]}>
          <Ionicons name="sunny" size={19} color="#F5C451" />
        </View>
      </View>

      {/* Status pill above reticle only when locked or actively shifting EV */}
      {(locked || showEvNumber) && (
        <View style={styles.evPill}>
          <Text style={[styles.evPillText, locked && styles.evPillLocked]}>
            {locked ? 'KHÓA AE/AF' : ''}
            {locked && showEvNumber ? ' · ' : ''}
            {showEvNumber ? evLabel : ''}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    width: BOX_SIZE,
    height: BOX_SIZE,
    zIndex: 25,
  },
  focusBox: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    borderWidth: 1.5,
    borderColor: '#F5C451',
    borderRadius: 3,
    backgroundColor: 'rgba(245,196,81,0.04)',
  },
  focusBoxLocked: {
    borderWidth: 2,
    borderColor: '#FDE047',
    backgroundColor: 'rgba(245,196,81,0.09)',
  },
  tick: {
    position: 'absolute',
    backgroundColor: '#F5C451',
  },
  tickTop: {
    top: 0,
    left: BOX_SIZE / 2 - 0.75,
    width: 1.5,
    height: 6,
  },
  tickBottom: {
    bottom: 0,
    left: BOX_SIZE / 2 - 0.75,
    width: 1.5,
    height: 6,
  },
  tickLeft: {
    left: 0,
    top: BOX_SIZE / 2 - 0.75,
    width: 6,
    height: 1.5,
  },
  tickRight: {
    right: 0,
    top: BOX_SIZE / 2 - 0.75,
    width: 6,
    height: 1.5,
  },
  sliderWrap: {
    position: 'absolute',
    top: -(SLIDER_HEIGHT - BOX_SIZE) / 2,
    width: 24,
    height: SLIDER_HEIGHT,
    alignItems: 'center',
  },
  trackSegment: {
    position: 'absolute',
    width: 1.5,
    backgroundColor: 'rgba(245,196,81,0.78)',
    borderRadius: 1,
  },
  sunHandle: {
    position: 'absolute',
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  evPill: {
    position: 'absolute',
    top: -27,
    left: -36,
    right: -36,
    alignItems: 'center',
  },
  evPillText: {
    color: '#F5C451',
    fontSize: 10.5,
    fontWeight: '800',
    backgroundColor: 'rgba(10,10,14,0.78)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
    overflow: 'hidden',
    letterSpacing: 0.3,
  },
  evPillLocked: {
    backgroundColor: '#F5C451',
    color: '#111114',
  },
});
