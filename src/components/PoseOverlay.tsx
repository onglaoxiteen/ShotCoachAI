import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { PoseJointPath, PoseRenderMode, PoseTemplate } from '../types';
import { resolveEffectiveRenderMode } from '../services/customPoseStore';
import { PhysicalOrientation } from '../hooks/useCameraSensors';

interface PoseOverlayProps {
  pose: PoseTemplate | undefined;
  opacity: number;
  strokeWidth?: number;
  width: number;
  height: number;
  mirrored?: boolean;
  renderModeOverride?: PoseRenderMode | null;
  deviceOrientation?: PhysicalOrientation;
  showDemoThumb?: boolean;
  accentColor?: string;
}

const PoseSvgShapes: React.FC<{
  shapes: PoseJointPath[];
  dashed?: boolean;
  strokeWidthBoost?: number;
  strokeColor?: string;
}> = ({ shapes, dashed = true, strokeWidthBoost = 0, strokeColor = '#FFFFFF' }) => (
  <Svg width="100%" height="100%" viewBox="0 0 100 160">
    {shapes.map((shape, idx) => {
      const common = {
        stroke: strokeColor,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
        fill: 'none',
      };
      const widthVal = (shape.strokeWidth ?? 2) + strokeWidthBoost;
      const dash = dashed ? '4 2.4' : undefined;

      if (
        shape.type === 'circle' &&
        shape.cx !== undefined &&
        shape.cy !== undefined &&
        shape.r !== undefined
      ) {
        return (
          <React.Fragment key={idx}>
            <Circle
              cx={shape.cx}
              cy={shape.cy}
              r={shape.r}
              {...common}
              stroke="rgba(0,0,0,0.45)"
              strokeWidth={widthVal + 1.8}
            />
            <Circle
              cx={shape.cx}
              cy={shape.cy}
              r={shape.r}
              {...common}
              strokeWidth={widthVal}
              strokeDasharray={dash}
            />
          </React.Fragment>
        );
      }

      if (
        shape.type === 'line' &&
        shape.x1 !== undefined &&
        shape.y1 !== undefined &&
        shape.x2 !== undefined &&
        shape.y2 !== undefined
      ) {
        return (
          <React.Fragment key={idx}>
            <Line
              x1={shape.x1}
              y1={shape.y1}
              x2={shape.x2}
              y2={shape.y2}
              {...common}
              stroke="rgba(0,0,0,0.45)"
              strokeWidth={widthVal + 1.6}
            />
            <Line
              x1={shape.x1}
              y1={shape.y1}
              x2={shape.x2}
              y2={shape.y2}
              {...common}
              strokeWidth={widthVal}
              strokeDasharray={dash}
            />
          </React.Fragment>
        );
      }

      if (shape.type === 'path' && shape.d) {
        return (
          <React.Fragment key={idx}>
            <Path
              d={shape.d}
              {...common}
              stroke="rgba(0,0,0,0.45)"
              strokeWidth={widthVal + 1.8}
            />
            <Path
              d={shape.d}
              {...common}
              strokeWidth={widthVal}
              strokeDasharray={dash}
            />
          </React.Fragment>
        );
      }

      return null;
    })}
  </Svg>
);

export const PoseOverlay: React.FC<PoseOverlayProps> = ({
  pose,
  opacity,
  strokeWidth = 2.0,
  width,
  height,
  mirrored = false,
  renderModeOverride = null,
  deviceOrientation = 'portrait',
  showDemoThumb = true,
  accentColor = '#FFFFFF',
}) => {
  const [peekVisible, setPeekVisible] = useState(false);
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

  if (!pose || width <= 0 || height <= 0) {
    return null;
  }

  const effectiveMode = pose.isCustom
    ? resolveEffectiveRenderMode(pose, renderModeOverride)
    : 'angles';

  const maskUri =
    effectiveMode === 'silhouette'
      ? pose.silhouetteUri
      : effectiveMode === 'sketch'
        ? pose.sketchUri
        : undefined;

  const activeShapes = pose.isCustom
    ? effectiveMode === 'formation' && pose.formationShapes && pose.formationShapes.length > 0
      ? pose.formationShapes
      : pose.anglesShapes && pose.anglesShapes.length > 0
        ? pose.anglesShapes
        : pose.shapes
    : pose.shapes;

  const isLandscape = deviceOrientation !== 'portrait';
  const availW = isLandscape ? height : width;
  const availH = isLandscape ? width : height;

  const overlayW = Math.min(availW * 0.82, availH * 0.56);
  const overlayH = overlayW * 1.55;
  const imgAspect = pose.imageAspect && pose.imageAspect > 0.2 ? pose.imageAspect : 3 / 4;
  const maskBoxW = Math.min(availW * 0.94, availH * 0.94 * imgAspect);
  const maskBoxH = maskBoxW / imgAspect;
  const strokeBoost = strokeWidth - 2.0;
  const maskExtraSpread = strokeWidth >= 2.6 ? Math.min(1.6, (strokeWidth - 2.0) * 0.65) : 0;
  const maskTint = accentColor !== '#FFFFFF' ? accentColor : undefined;

  const rotateStr = rotateAnim.interpolate({
    inputRange: [-90, 0, 90],
    outputRange: ['-90deg', '0deg', '90deg'],
  });

  const transformList = mirrored
    ? [{ rotate: rotateStr }, { scaleX: -1 }]
    : [{ rotate: rotateStr }];

  return (
    <View pointerEvents="box-none" style={styles.container}>
      {opacity > 0.02 && (
        <View
          pointerEvents="none"
          style={[
            styles.overlayCenter,
            {
              opacity,
            },
          ]}
        >
          {maskUri ? (
            <Animated.View
              style={{
                width: maskBoxW,
                height: maskBoxH,
                transform: transformList,
              }}
            >
              {maskExtraSpread > 0 && (
                <>
                  <Image
                    source={{ uri: maskUri }}
                    resizeMode="contain"
                    style={{
                      position: 'absolute',
                      top: -maskExtraSpread,
                      left: -maskExtraSpread,
                      width: maskBoxW,
                      height: maskBoxH,
                      opacity: 0.55,
                      tintColor: maskTint,
                    }}
                  />
                  <Image
                    source={{ uri: maskUri }}
                    resizeMode="contain"
                    style={{
                      position: 'absolute',
                      top: maskExtraSpread,
                      left: maskExtraSpread,
                      width: maskBoxW,
                      height: maskBoxH,
                      opacity: 0.55,
                      tintColor: maskTint,
                    }}
                  />
                </>
              )}
              <Image
                source={{ uri: maskUri }}
                resizeMode="contain"
                style={{ width: maskBoxW, height: maskBoxH, tintColor: maskTint }}
              />
            </Animated.View>
          ) : (
            <Animated.View
              style={{
                width: overlayW,
                height: overlayH,
                transform: transformList,
              }}
            >
              <PoseSvgShapes
                shapes={activeShapes}
                dashed={effectiveMode !== 'formation'}
                strokeWidthBoost={strokeBoost + (effectiveMode === 'angles' && pose.isCustom ? 0.4 : 0)}
                strokeColor={accentColor}
              />
            </Animated.View>
          )}
        </View>
      )}

      {/* Competitor-inspired floating mini demo photo in bottom-left corner of viewfinder */}
      {showDemoThumb && pose.demoUri && (
        <Animated.View
          style={[
            styles.demoThumbWrap,
            { transform: [{ rotate: rotateStr }] },
          ]}
        >
          <Pressable
            style={[styles.demoThumbBtn, mirrored && styles.demoThumbMirrored]}
            onPress={() => setPeekVisible(true)}
          >
            <Image source={{ uri: pose.demoUri }} style={styles.demoThumbImg} />
            <View style={styles.demoThumbPill}>
              <Ionicons name="expand-outline" size={9} color="#FFFFFF" />
            </View>
          </Pressable>
        </Animated.View>
      )}

      {/* Fullscreen quick peek modal for demo photo */}
      {pose.demoUri && (
        <Modal
          visible={peekVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPeekVisible(false)}
        >
          <Pressable style={styles.peekBackdrop} onPress={() => setPeekVisible(false)}>
            <View style={styles.peekCard}>
              <Image
                source={{ uri: pose.demoUri }}
                resizeMode="contain"
                style={[styles.peekImage, mirrored && { transform: [{ scaleX: -1 }] }]}
              />
              <View style={styles.peekFooter}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.peekTitle} numberOfLines={1}>
                    {pose.name}
                  </Text>
                  <Text style={styles.peekTip} numberOfLines={2}>
                    {pose.shortTip}
                  </Text>
                </View>
                <Pressable style={styles.peekClose} onPress={() => setPeekVisible(false)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Modal>
      )}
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
  overlayCenter: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 28,
  },
  demoThumbWrap: {
    position: 'absolute',
    left: 10,
    bottom: 14,
  },
  demoThumbBtn: {
    width: 56,
    height: 74,
    borderRadius: 11,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.72)',
    backgroundColor: '#111114',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  demoThumbMirrored: {
    transform: [{ scaleX: -1 }],
  },
  demoThumbImg: {
    width: '100%',
    height: '100%',
  },
  demoThumbPill: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  peekCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#14141A',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  peekImage: {
    width: '100%',
    height: 440,
    backgroundColor: '#09090B',
  },
  peekFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  peekTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  peekTip: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  peekClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
