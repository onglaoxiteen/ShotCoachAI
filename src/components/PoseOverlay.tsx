import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { PoseJointPath, PoseRenderMode, PoseTemplate } from '../types';
import { resolveEffectiveRenderMode } from '../services/customPoseStore';
import { PhysicalOrientation } from '../hooks/useCameraSensors';

interface PoseOverlayProps {
  pose: PoseTemplate | undefined;
  opacity: number;
  strokeWidth?: number;
  poseScale?: number;
  width: number;
  height: number;
  mirrored?: boolean;
  renderModeOverride?: PoseRenderMode | null;
  deviceOrientation?: PhysicalOrientation;
  showDemoThumb?: boolean;
  accentColor?: string;
  headAccentColor?: string;
  bodyAccentColor?: string;
}

interface ScaledPathResult {
  d: string;
  joints: Array<{ x: number; y: number }>;
}

function scalePathAndExtractJoints(
  rawD: string,
  sx: number,
  sy: number,
): ScaledPathResult {
  const tokens = rawD.match(/[MLQC]|-?\d+(?:\.\d+)?/gi);
  if (!tokens || tokens.length < 3) {
    return { d: '', joints: [] };
  }

  const out: string[] = [];
  const joints: Array<{ x: number; y: number }> = [];
  let i = 0;
  let cmd = 'M';

  const readNum = (): number | null => {
    if (i >= tokens.length) return null;
    const v = Number(tokens[i]);
    if (Number.isNaN(v)) return null;
    i += 1;
    return v;
  };

  const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[MLQC]$/i.test(tok)) {
      cmd = tok.toUpperCase();
      i += 1;
    }

    if (cmd === 'M') {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      const px = x * sx;
      const py = y * sy;
      out.push(`M ${fmt(px)} ${fmt(py)}`);
      joints.push({ x: px, y: py });
      cmd = 'L';
    } else if (cmd === 'L') {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      const px = x * sx;
      const py = y * sy;
      out.push(`L ${fmt(px)} ${fmt(py)}`);
      joints.push({ x: px, y: py });
    } else if (cmd === 'Q') {
      const cx = readNum();
      const cy = readNum();
      const x = readNum();
      const y = readNum();
      if (cx === null || cy === null || x === null || y === null) break;
      const px = x * sx;
      const py = y * sy;
      out.push(`Q ${fmt(cx * sx)} ${fmt(cy * sy)} ${fmt(px)} ${fmt(py)}`);
      joints.push({ x: px, y: py });
    } else if (cmd === 'C') {
      const c1x = readNum();
      const c1y = readNum();
      const c2x = readNum();
      const c2y = readNum();
      const x = readNum();
      const y = readNum();
      if (
        c1x === null ||
        c1y === null ||
        c2x === null ||
        c2y === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const px = x * sx;
      const py = y * sy;
      out.push(
        `C ${fmt(c1x * sx)} ${fmt(c1y * sy)} ${fmt(c2x * sx)} ${fmt(c2y * sy)} ${fmt(px)} ${fmt(py)}`,
      );
      joints.push({ x: px, y: py });
    } else {
      i += 1;
    }
  }

  return { d: out.join(' '), joints };
}

export const AnePoseSvgShapes: React.FC<{
  shapes: PoseJointPath[];
  renderWidth: number;
  renderHeight: number;
  viewBoxW?: number;
  viewBoxH?: number;
  pixelStrokeWidth?: number;
  showJointDots?: boolean;
  accentColor?: string;
  headAccentColor?: string;
  bodyAccentColor?: string;
}> = ({
  shapes,
  renderWidth,
  renderHeight,
  viewBoxW = 100,
  viewBoxH = 160,
  pixelStrokeWidth = 2.0,
  showJointDots = true,
  accentColor = '#FFFFFF',
  headAccentColor,
  bodyAccentColor,
}) => {
  const sx = renderWidth / Math.max(1, viewBoxW);
  const sy = renderHeight / Math.max(1, viewBoxH);
  const boneWidth = Math.max(1.3, Math.min(4.2, pixelStrokeWidth));

  // Match the sleek Apple Vision ANE palette (golden rounded face frame + mint-teal bones + emerald joint dots)
  const effectiveHeadAccent = headAccentColor ?? accentColor;
  const effectiveBodyAccent = bodyAccentColor ?? accentColor;
  const isCustomHeadTone = effectiveHeadAccent !== '#FFFFFF';
  const isCustomBodyTone = effectiveBodyAccent !== '#FFFFFF';
  const boneStroke = !isCustomBodyTone
    ? 'rgba(94,234,212,0.88)'
    : effectiveBodyAccent === '#34D399'
      ? 'rgba(52,211,153,0.96)'
      : effectiveBodyAccent === '#FB7185'
        ? 'rgba(251,113,133,0.92)'
        : 'rgba(245,196,81,0.92)';
  const jointFill = !isCustomBodyTone
    ? '#34D399'
    : effectiveBodyAccent === '#34D399'
      ? '#6EE7B7'
      : effectiveBodyAccent;
  const headStroke = !isCustomHeadTone ? '#F5C451' : effectiveHeadAccent;
  const headFill =
    effectiveHeadAccent === '#34D399'
      ? 'rgba(52,211,153,0.09)'
      : effectiveHeadAccent === '#FB7185'
        ? 'rgba(251,113,133,0.10)'
        : 'rgba(245,196,81,0.06)';

  const { elements, jointDots } = useMemo(() => {
    const els: React.ReactNode[] = [];
    const rawJoints: Array<{ x: number; y: number }> = [];

    shapes.forEach((shape, idx) => {
      if (
        shape.type === 'circle' &&
        shape.cx !== undefined &&
        shape.cy !== undefined &&
        shape.r !== undefined
      ) {
        const cx = shape.cx * sx;
        const cy = shape.cy * sy;
        const rx = shape.r * sx;
        const ry = shape.r * sy;
        const halfW = Math.max(10, (rx + ry) * 0.5);
        const halfH = halfW * 1.1;
        const cornerR = Math.min(10, Math.max(5, halfW * 0.26));

        els.push(
          <React.Fragment key={`head-${idx}`}>
            <Rect
              x={cx - halfW}
              y={cy - halfH}
              width={halfW * 2}
              height={halfH * 2}
              rx={cornerR}
              ry={cornerR}
              stroke="rgba(9,9,11,0.52)"
              strokeWidth={Math.max(1.6, boneWidth * 0.9) + 1.2}
              fill="none"
            />
            <Rect
              x={cx - halfW}
              y={cy - halfH}
              width={halfW * 2}
              height={halfH * 2}
              rx={cornerR}
              ry={cornerR}
              stroke={headStroke}
              strokeWidth={Math.max(1.6, boneWidth * 0.9)}
              fill={headFill}
            />
          </React.Fragment>,
        );
        return;
      }

      if (
        shape.type === 'line' &&
        shape.x1 !== undefined &&
        shape.y1 !== undefined &&
        shape.x2 !== undefined &&
        shape.y2 !== undefined
      ) {
        const x1 = shape.x1 * sx;
        const y1 = shape.y1 * sy;
        const x2 = shape.x2 * sx;
        const y2 = shape.y2 * sy;
        rawJoints.push({ x: x1, y: y1 }, { x: x2, y: y2 });

        els.push(
          <React.Fragment key={`line-${idx}`}>
            <Line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="rgba(9,9,11,0.54)"
              strokeWidth={boneWidth + 1.4}
              strokeLinecap="round"
            />
            <Line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={boneStroke}
              strokeWidth={boneWidth}
              strokeLinecap="round"
            />
          </React.Fragment>,
        );
        return;
      }

      if (shape.type === 'path' && shape.d) {
        const { d, joints } = scalePathAndExtractJoints(shape.d, sx, sy);
        if (!d) return;
        rawJoints.push(...joints);

        els.push(
          <React.Fragment key={`path-${idx}`}>
            <Path
              d={d}
              stroke="rgba(9,9,11,0.54)"
              strokeWidth={boneWidth + 1.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <Path
              d={d}
              stroke={boneStroke}
              strokeWidth={boneWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </React.Fragment>,
        );
      }
    });

    // Deduplicate overlapping vertices so shared shoulder/elbow/hip joints get one crisp dot
    const uniqueJoints: Array<{ x: number; y: number }> = [];
    if (showJointDots) {
      for (const pt of rawJoints) {
        const exists = uniqueJoints.some(
          (u) => Math.hypot(u.x - pt.x, u.y - pt.y) < 4.5,
        );
        if (!exists) {
          uniqueJoints.push(pt);
        }
      }
    }

    return { elements: els, jointDots: uniqueJoints };
  }, [boneStroke, boneWidth, headFill, headStroke, shapes, showJointDots, sx, sy]);

  if (renderWidth <= 0 || renderHeight <= 0) return null;

  const jointR = Math.max(2.7, Math.min(4.6, boneWidth * 1.55));

  return (
    <Svg width={renderWidth} height={renderHeight}>
      {elements}
      {jointDots.map((pt, idx) => (
        <Circle
          key={`jdot-${idx}`}
          cx={pt.x}
          cy={pt.y}
          r={jointR}
          fill={jointFill}
          stroke="#09090B"
          strokeWidth={1.0}
        />
      ))}
    </Svg>
  );
};

export const PoseOverlay: React.FC<PoseOverlayProps> = ({
  pose,
  opacity,
  strokeWidth = 2.0,
  poseScale = 1.0,
  width,
  height,
  mirrored = false,
  renderModeOverride = null,
  deviceOrientation = 'portrait',
  showDemoThumb = true,
  accentColor = '#FFFFFF',
  headAccentColor,
  bodyAccentColor,
}) => {
  const [peekVisible, setPeekVisible] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();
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

  const isLandscape = deviceOrientation !== 'portrait';
  const availW = isLandscape ? height : width;
  const availH = isLandscape ? width : height;
  const clampedScale = Math.max(0.35, Math.min(2.2, poseScale));

  const overlayW = Math.min(availW * 0.82, availH * 0.56) * clampedScale;
  const overlayH = overlayW * 1.55;
  const imgAspect = pose.imageAspect && pose.imageAspect > 0.2 ? pose.imageAspect : 3 / 4;
  const maskBoxW = Math.min(availW * 0.94, availH * 0.94 * imgAspect) * clampedScale;
  const maskBoxH = maskBoxW / imgAspect;

  const customPreviewShapes =
    effectiveMode === 'formation'
      ? pose.previewFormationShapes && pose.previewFormationShapes.length > 0
        ? pose.previewFormationShapes
        : pose.previewAnglesShapes
      : pose.previewAnglesShapes && pose.previewAnglesShapes.length > 0
        ? pose.previewAnglesShapes
        : pose.previewFormationShapes;
  const usingImageAlignedVectors = Boolean(
    pose.isCustom && customPreviewShapes && customPreviewShapes.length > 0,
  );

  const activeShapes = usingImageAlignedVectors
    ? customPreviewShapes!
    : pose.isCustom
      ? effectiveMode === 'formation' && pose.formationShapes && pose.formationShapes.length > 0
        ? pose.formationShapes
        : pose.anglesShapes && pose.anglesShapes.length > 0
          ? pose.anglesShapes
          : pose.shapes
      : pose.shapes;

  let vectorBoxW = overlayW;
  let vectorBoxH = overlayH;
  let vectorVbW = 100;
  let vectorVbH = 160;

  if (usingImageAlignedVectors) {
    vectorBoxW = maskBoxW;
    vectorBoxH = maskBoxH;
    vectorVbW = pose.previewViewBoxW ?? Math.round(100 * imgAspect * 10) / 10;
    vectorVbH = pose.previewViewBoxH ?? 100;
  } else if (pose.isCustom) {
    // Legacy custom pose saved before previewAnglesShapes: fit cleanly inside maskBoxW x maskBoxH
    const fitScale = Math.min(maskBoxW / 100, (maskBoxH * 0.88) / 160);
    vectorBoxW = 100 * fitScale;
    vectorBoxH = 160 * fitScale;
  }

  const maskExtraSpread = strokeWidth >= 2.6 ? Math.min(1.6, (strokeWidth - 2.0) * 0.65) : 0;
  const maskTint = accentColor !== '#FFFFFF' ? accentColor : undefined;

  const rotateStr = rotateAnim.interpolate({
    inputRange: [-90, 0, 90],
    outputRange: ['-90deg', '0deg', '90deg'],
  });

  const transformList = mirrored
    ? [{ rotate: rotateStr }, { scaleX: -1 }]
    : [{ rotate: rotateStr }];

  // Landscape-aware dimensions for the fullscreen demo photo peek modal
  const peekCardW = isLandscape
    ? Math.min(winH - 52, 740)
    : Math.min(winW - 40, 380);
  const peekImgH = isLandscape
    ? Math.max(190, Math.min(winW - 94, 360))
    : Math.min(440, winH * 0.58);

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
                width: vectorBoxW,
                height: vectorBoxH,
                transform: transformList,
              }}
            >
              <AnePoseSvgShapes
                shapes={activeShapes}
                renderWidth={vectorBoxW}
                renderHeight={vectorBoxH}
                viewBoxW={vectorVbW}
                viewBoxH={vectorVbH}
                pixelStrokeWidth={strokeWidth}
                showJointDots={effectiveMode !== 'formation'}
                accentColor={accentColor}
                headAccentColor={headAccentColor}
                bodyAccentColor={bodyAccentColor}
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

      {/* Fullscreen quick peek modal for demo photo — auto-rotates ±90° in landscape! */}
      {pose.demoUri && (
        <Modal
          visible={peekVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPeekVisible(false)}
        >
          <Pressable style={styles.peekBackdrop} onPress={() => setPeekVisible(false)}>
            <Animated.View
              style={[
                styles.peekCard,
                {
                  width: peekCardW,
                  transform: [{ rotate: rotateStr }],
                },
              ]}
            >
              <Image
                source={{ uri: pose.demoUri }}
                resizeMode="contain"
                style={[
                  styles.peekImage,
                  { height: peekImgH },
                  mirrored && { transform: [{ scaleX: -1 }] },
                ]}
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
                {(pose.steps && pose.steps.length > 0) || pose.shortTip ? (
                  <Pressable
                    style={styles.peekSpeak}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      const text =
                        pose.steps && pose.steps.length > 0
                          ? pose.steps.map((s, i) => `Bước ${i + 1}: ${s}`).join('. ')
                          : pose.shortTip;
                      Speech.stop()
                        .catch(() => {})
                        .finally(() => {
                          Speech.speak(text, { language: 'vi-VN', rate: 0.96 });
                        });
                    }}
                  >
                    <Ionicons name="volume-high-outline" size={17} color="#F5C451" />
                  </Pressable>
                ) : null}
                <Pressable style={styles.peekClose} onPress={() => setPeekVisible(false)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>
              {pose.steps && pose.steps.length > 0 && (
                <View style={styles.peekStepsBox}>
                  {pose.steps.slice(0, 3).map((step, idx) => (
                    <View key={idx} style={styles.peekStepRow}>
                      <View style={styles.peekStepBadge}>
                        <Text style={styles.peekStepNum}>{idx + 1}</Text>
                      </View>
                      <Text style={styles.peekStepText}>{step}</Text>
                    </View>
                  ))}
                </View>
              )}
            </Animated.View>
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
    backgroundColor: 'rgba(0,0,0,0.84)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekCard: {
    backgroundColor: '#14141A',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  peekImage: {
    width: '100%',
    backgroundColor: '#09090B',
  },
  peekFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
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
  peekSpeak: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(245,196,81,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekStepsBox: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    paddingTop: 9,
  },
  peekStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  peekStepBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(94,234,212,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  peekStepNum: {
    color: '#5EEAD4',
    fontSize: 10.5,
    fontWeight: '800',
  },
  peekStepText: {
    flex: 1,
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12.5,
    lineHeight: 17,
  },
});
