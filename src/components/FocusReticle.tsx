import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface FocusReticleProps {
  /** Pixel coordinates on camera stage */
  x: number;
  y: number;
  visible: boolean;
  /** Exposure compensation preview value from -2.0 to +2.0 EV */
  evValue: number;
  locked: boolean;
  stageWidth: number;
  onChangeEV: (nextEv: number) => void;
  onToggleLock: () => void;
  onInteractionStart: () => void;
  onInteractionEnd: () => void;
}

const BOX_SIZE = 72;
const SLIDER_HEIGHT = 116;

export const FocusReticle: React.FC<FocusReticleProps> = ({
  x,
  y,
  visible,
  evValue,
  locked,
  stageWidth,
  onChangeEV,
  onToggleLock,
  onInteractionStart,
  onInteractionEnd,
}) => {
  const scaleAnim = useRef(new Animated.Value(1.3)).current;
  const evRef = useRef(evValue);
  const startEvRef = useRef(evValue);

  useEffect(() => {
    evRef.current = evValue;
  }, [evValue]);

  useEffect(() => {
    if (!visible) return;
    scaleAnim.setValue(1.32);
    Animated.spring(scaleAnim, {
      toValue: 1,
      friction: 6,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [scaleAnim, visible, x, y]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startEvRef.current = evRef.current;
          onInteractionStart();
        },
        onPanResponderMove: (_evt, gesture) => {
          // Drag up => brighten (+EV), drag down => darken (-EV)
          const deltaEv = (-gesture.dy / SLIDER_HEIGHT) * 3.0;
          const clamped = Math.max(-2, Math.min(2, startEvRef.current + deltaEv));
          onChangeEV(Math.round(clamped * 10) / 10);
        },
        onPanResponderRelease: () => {
          onInteractionEnd();
        },
        onPanResponderTerminate: () => {
          onInteractionEnd();
        },
      }),
    [onChangeEV, onInteractionEnd, onInteractionStart],
  );

  if (!visible) return null;

  const placeSliderOnLeft = x > stageWidth - 110;
  const sunRatio = 1 - (evValue + 2) / 4; // 0 = top (+2 EV), 1 = bottom (-2 EV)
  const sunTop = sunRatio * (SLIDER_HEIGHT - 22);
  const evLabel = `${evValue > 0 ? '+' : ''}${evValue.toFixed(1)} EV`;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.anchor,
        {
          left: x - BOX_SIZE / 2,
          top: y - BOX_SIZE / 2,
        },
      ]}
    >
      {/* Yellow Focus Square */}
      <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
        <Pressable
          onPress={onToggleLock}
          style={[styles.focusBox, locked && styles.focusBoxLocked]}
        >
          <View style={[styles.tick, styles.tickTop]} />
          <View style={[styles.tick, styles.tickBottom]} />
          <View style={[styles.tick, styles.tickLeft]} />
          <View style={[styles.tick, styles.tickRight]} />
        </Pressable>
      </Animated.View>

      {/* EV Exposure Metering Slider next to reticle */}
      <View
        style={[
          styles.sliderWrap,
          placeSliderOnLeft ? { left: -34 } : { left: BOX_SIZE + 12 },
        ]}
        {...panResponder.panHandlers}
      >
        <View style={styles.track} />
        <View style={[styles.sunHandle, { top: sunTop }]}>
          <Ionicons name="sunny" size={18} color="#F5C451" />
        </View>
      </View>

      {/* Status pill directly above box */}
      <View style={styles.evPill}>
        <Text style={styles.evPillText}>
          {locked ? 'KHÓA AE/AF · ' : ''}
          {evLabel}
        </Text>
      </View>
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
    borderRadius: 4,
    backgroundColor: 'rgba(245,196,81,0.06)',
  },
  focusBoxLocked: {
    borderWidth: 2,
    borderColor: '#FDE047',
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
    width: 26,
    height: SLIDER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    width: 1.5,
    height: SLIDER_HEIGHT - 12,
    backgroundColor: 'rgba(245,196,81,0.6)',
    borderRadius: 1,
  },
  sunHandle: {
    position: 'absolute',
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10,10,14,0.7)',
    borderRadius: 11,
  },
  evPill: {
    position: 'absolute',
    top: -28,
    left: -24,
    right: -24,
    alignItems: 'center',
  },
  evPillText: {
    color: '#F5C451',
    fontSize: 10.5,
    fontWeight: '700',
    backgroundColor: 'rgba(10,10,14,0.72)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
});
