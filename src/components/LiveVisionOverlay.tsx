import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  VisionPoseJoint,
  VisionTelemetryPayload,
} from '../../modules/shotcoach-vision/src';

import { PoseMatchTone } from '../services/poseMatcher';

export interface HandsFreeBannerState {
  score: number;
  lockProgress: number; // 0..1
  cooldownActive: boolean;
  tone: PoseMatchTone;
  hint: string;
}

interface LiveVisionOverlayProps {
  telemetry: VisionTelemetryPayload | null;
  width: number;
  height: number;
  isComposeMode: boolean;
  blurActive?: boolean;
  skeletonOpacity?: number;
  showGuides?: boolean;
  handsFreeBanner?: HandsFreeBannerState | null;
}

interface VisionStatusPillProps {
  telemetry: VisionTelemetryPayload | null;
  blurActive?: boolean;
  showGuides: boolean;
  onToggleGuides: () => void;
}

export const VisionStatusPill: React.FC<VisionStatusPillProps> = ({
  telemetry,
  blurActive = false,
  showGuides,
  onToggleGuides,
}) => {
  if (!telemetry) return null;

  const faceCount = telemetry.faceCount ?? 0;
  const skeletonsCount = telemetry.poseSkeletons?.length ?? (telemetry.poseJoints?.length ? 1 : 0);
  const personCount = Math.max(telemetry.personCount ?? 0, faceCount, skeletonsCount);
  const isLowLight = Boolean(telemetry.isLowLight);
  const iso = telemetry.iso ?? 0;
  const showDepthIcon =
    blurActive || Boolean(telemetry.activePhysicalLens?.toLowerCase().includes('depth'));
  const personIconName =
    personCount >= 2 ? 'people' : personCount === 1 ? 'person' : telemetry.salientBox ? 'cube-outline' : 'scan-outline';

  return (
    <Pressable
      style={[
        styles.anePill,
        isLowLight && styles.anePillLowLight,
      ]}
      onPress={() => {
        onToggleGuides();
        Haptics.selectionAsync().catch(() => {});
      }}
    >
      <View
        style={[
          styles.liveDot,
          { backgroundColor: isLowLight ? '#F5C451' : '#34D399' },
        ]}
      />
      <View style={styles.pillDivider} />
      <View style={styles.pillItem}>
        <Ionicons name={personIconName} size={12} color="#F4F4F5" />
        {personCount > 0 && <Text style={styles.aneText}>{personCount}</Text>}
      </View>
      {showDepthIcon && (
        <>
          <View style={styles.pillDivider} />
          <Ionicons name="layers-outline" size={12} color="#FDE68A" />
        </>
      )}
      {isLowLight && (
        <>
          <View style={styles.pillDivider} />
          <View style={styles.pillItem}>
            <Ionicons name="moon" size={11} color="#F5C451" />
            <Text style={[styles.aneText, { color: '#FEF3C7' }]}>
              {iso ? `${iso}` : 'Tối'}
            </Text>
          </View>
        </>
      )}
      <View style={styles.pillDivider} />
      <Ionicons
        name={showGuides ? 'eye-outline' : 'eye-off-outline'}
        size={12}
        color={showGuides ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.45)'}
      />
    </Pressable>
  );
};

const BONE_PAIRS: [string, string][] = [
  ['nose', 'neck'],
  ['neck', 'leftShoulder'],
  ['neck', 'rightShoulder'],
  ['leftShoulder', 'rightShoulder'],
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftWrist'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightWrist'],
  ['leftShoulder', 'leftHip'],
  ['rightShoulder', 'rightHip'],
  ['leftHip', 'rightHip'],
  ['leftHip', 'leftKnee'],
  ['leftKnee', 'leftAnkle'],
  ['rightHip', 'rightKnee'],
  ['rightKnee', 'rightAnkle'],
];

export const LiveVisionOverlay: React.FC<LiveVisionOverlayProps> = ({
  telemetry,
  width,
  height,
  isComposeMode,
  blurActive = false,
  skeletonOpacity = 0.75,
  showGuides = true,
  handsFreeBanner = null,
}) => {
  if ((!telemetry && !handsFreeBanner) || width <= 0 || height <= 0) {
    return null;
  }

  const faces = telemetry?.faces ?? [];
  const joints = telemetry?.poseJoints ?? [];
  const skeletons: VisionPoseJoint[][] =
    telemetry?.poseSkeletons && telemetry.poseSkeletons.length > 0
      ? telemetry.poseSkeletons
      : joints.length > 0
        ? [joints]
        : [];
  const warnings = telemetry?.warnings ?? [];

  let distanceHint: { text: string; tone: 'good' | 'warn' } | null = null;
  if (blurActive && !isComposeMode && telemetry) {
    const primaryFace = faces[0];
    if (primaryFace) {
      const faceSpan = (primaryFace.xmax - primaryFace.xmin) / 1000;
      if (faceSpan > 0.42) {
        distanceHint = {
          text: 'Lùi nhẹ nửa bước để nét mặt & tách viền sạch',
          tone: 'warn',
        };
      } else if (faceSpan < 0.085) {
        const zoomSuggestion =
          telemetry.displayZoom && telemetry.displayZoom < 1.8
            ? ' (hoặc đổi 2x/3x)'
            : '';
        distanceHint = {
          text: `Lại gần hơn${zoomSuggestion} để xóa phông tách nền đẹp`,
          tone: 'warn',
        };
      } else {
        distanceHint = {
          text: 'Khoảng cách đẹp để xóa phông',
          tone: 'good',
        };
      }
    }
  }

  const primaryWarning = warnings[0] ?? null;

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {/* Live Neural Engine Face Boxes, Saliency & 15-Joint Body Skeleton */}
      {telemetry && showGuides && !isComposeMode && skeletonOpacity > 0.02 && (
        <Svg
          pointerEvents="none"
          width={width}
          height={height}
          opacity={skeletonOpacity}
          style={StyleSheet.absoluteFill}
        >
          {/* Face detection boxes */}
          {faces.map((f, idx) => {
            const x = (f.xmin / 1000) * width;
            const y = (f.ymin / 1000) * height;
            const w = Math.max(18, ((f.xmax - f.xmin) / 1000) * width);
            const h = Math.max(18, ((f.ymax - f.ymin) / 1000) * height);
            const stroke = f.eyesClosed ? '#FB7185' : '#F5C451';
            return (
              <Rect
                key={`face-${idx}`}
                x={x}
                y={y}
                width={w}
                height={h}
                rx={8}
                ry={8}
                stroke={stroke}
                strokeWidth={1.6}
                strokeDasharray={f.eyesClosed ? '4,3' : undefined}
                fill={f.eyesClosed ? 'rgba(251,113,133,0.12)' : 'rgba(245,196,81,0.04)'}
              />
            );
          })}

          {/* Salient object box when shooting coffee/food/objects */}
          {faces.length === 0 && joints.length === 0 && telemetry.salientBox && (
            <Rect
              x={(telemetry.salientBox.xmin / 1000) * width}
              y={(telemetry.salientBox.ymin / 1000) * height}
              width={Math.max(
                24,
                ((telemetry.salientBox.xmax - telemetry.salientBox.xmin) / 1000) * width,
              )}
              height={Math.max(
                24,
                ((telemetry.salientBox.ymax - telemetry.salientBox.ymin) / 1000) * height,
              )}
              rx={10}
              ry={10}
              stroke="rgba(94,234,212,0.55)"
              strokeWidth={1.3}
              strokeDasharray="6,4"
              fill="none"
            />
          )}

          {/* Multi-person Apple Vision body pose skeletons */}
          {skeletons.map((skel, sIdx) => {
            const skelMap = new Map<string, VisionPoseJoint>();
            for (const j of skel) {
              skelMap.set(j.name, j);
            }
            const boneColor =
              sIdx === 0 ? 'rgba(94,234,212,0.78)' : 'rgba(94,234,212,0.42)';
            const jointColor = sIdx === 0 ? '#34D399' : '#5EEAD4';
            const jointRadius = sIdx === 0 ? 3.2 : 2.5;
            return (
              <React.Fragment key={`skel-${sIdx}`}>
                {BONE_PAIRS.map(([a, b]) => {
                  const ja = skelMap.get(a);
                  const jb = skelMap.get(b);
                  if (!ja || !jb) return null;
                  return (
                    <Line
                      key={`bone-${sIdx}-${a}-${b}`}
                      x1={(ja.x / 1000) * width}
                      y1={(ja.y / 1000) * height}
                      x2={(jb.x / 1000) * width}
                      y2={(jb.y / 1000) * height}
                      stroke={boneColor}
                      strokeWidth={sIdx === 0 ? 1.8 : 1.3}
                    />
                  );
                })}
                {skel.map((j) => (
                  <Circle
                    key={`joint-${sIdx}-${j.name}`}
                    cx={(j.x / 1000) * width}
                    cy={(j.y / 1000) * height}
                    r={jointRadius}
                    fill={jointColor}
                    stroke="#09090B"
                    strokeWidth={0.9}
                  />
                ))}
              </React.Fragment>
            );
          })}
        </Svg>
      )}

      {/* Centered Reminder / Hands-free Auto-Capture / Guardrail Notification Pill inside Viewfinder */}
      {!isComposeMode && handsFreeBanner ? (
        <View pointerEvents="none" style={styles.noticeWrap}>
          <View
            style={[
              styles.handsFreePill,
              handsFreeBanner.cooldownActive || handsFreeBanner.tone === 'locked'
                ? styles.handsFreePillLocked
                : handsFreeBanner.tone === 'eyes_closed'
                  ? styles.handsFreePillBlink
                  : handsFreeBanner.tone === 'warm'
                    ? styles.handsFreePillWarm
                    : null,
            ]}
          >
            {handsFreeBanner.lockProgress > 0.02 && !handsFreeBanner.cooldownActive && (
              <View
                style={[
                  styles.handsFreeFill,
                  {
                    width: `${Math.min(100, Math.round(handsFreeBanner.lockProgress * 100))}%`,
                  },
                ]}
              />
            )}
            {handsFreeBanner.cooldownActive ? (
              <>
                <Ionicons name="checkmark-circle" size={14} color="#34D399" />
                <Text style={[styles.warningText, { color: '#D1FAE5' }]} numberOfLines={1}>
                  Đã tự chụp · Giữ hoặc đổi dáng tấm tiếp
                </Text>
              </>
            ) : (
              <>
                <Ionicons
                  name={
                    handsFreeBanner.tone === 'eyes_closed'
                      ? 'eye-off-outline'
                      : handsFreeBanner.tone === 'locked'
                        ? 'sparkles'
                        : 'hand-left-outline'
                  }
                  size={13}
                  color={
                    handsFreeBanner.tone === 'eyes_closed'
                      ? '#FB7185'
                      : handsFreeBanner.tone === 'locked'
                        ? '#34D399'
                        : handsFreeBanner.tone === 'warm'
                          ? '#F5C451'
                          : '#E4E4E7'
                  }
                />
                <Text
                  style={[
                    styles.handsFreeScore,
                    {
                      color:
                        handsFreeBanner.tone === 'eyes_closed'
                          ? '#FECDD3'
                          : handsFreeBanner.tone === 'locked'
                            ? '#6EE7B7'
                            : handsFreeBanner.tone === 'warm'
                              ? '#FDE68A'
                              : '#FFFFFF',
                    },
                  ]}
                >
                  {handsFreeBanner.score}%
                </Text>
                <View style={styles.pillDivider} />
                <Text
                  style={[
                    styles.warningText,
                    {
                      color:
                        handsFreeBanner.tone === 'eyes_closed'
                          ? '#FECDD3'
                          : handsFreeBanner.tone === 'locked'
                            ? '#D1FAE5'
                            : '#F4F4F5',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {handsFreeBanner.hint}
                </Text>
              </>
            )}
          </View>
        </View>
      ) : primaryWarning ? (
        <View pointerEvents="none" style={styles.noticeWrap}>
          <View style={styles.warningPill}>
            <Ionicons name="alert-circle" size={14} color="#FB7185" />
            <Text style={styles.warningText} numberOfLines={1}>
              {primaryWarning}
            </Text>
          </View>
        </View>
      ) : distanceHint ? (
        <View pointerEvents="none" style={styles.noticeWrap}>
          <View
            style={[
              styles.warningPill,
              distanceHint.tone === 'good'
                ? { borderColor: 'rgba(52,211,153,0.55)', backgroundColor: 'rgba(6,78,59,0.78)' }
                : { borderColor: 'rgba(245,196,81,0.55)', backgroundColor: 'rgba(69,26,3,0.78)' },
            ]}
          >
            <Ionicons
              name={distanceHint.tone === 'good' ? 'checkmark-circle' : 'move-outline'}
              size={14}
              color={distanceHint.tone === 'good' ? '#34D399' : '#F5C451'}
            />
            <Text
              style={[
                styles.warningText,
                { color: distanceHint.tone === 'good' ? '#D1FAE5' : '#FEF3C7' },
              ]}
              numberOfLines={1}
            >
              {distanceHint.text}
            </Text>
          </View>
        </View>
      ) : null}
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
  },
  noticeWrap: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  anePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.34)',
    maxWidth: '94%',
  },
  anePillLowLight: {
    borderColor: 'rgba(245,196,81,0.45)',
  },
  pillDivider: {
    width: 1,
    height: 11,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  pillItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  aneText: {
    color: '#F4F4F5',
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.15,
    flexShrink: 1,
  },
  warningPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(24,10,14,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.55)',
    maxWidth: '94%',
  },
  warningText: {
    color: '#FECDD3',
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  handsFreePill: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    maxWidth: '94%',
  },
  handsFreePillWarm: {
    borderColor: 'rgba(245,196,81,0.62)',
    backgroundColor: 'rgba(42,26,6,0.82)',
  },
  handsFreePillLocked: {
    borderColor: 'rgba(52,211,153,0.75)',
    backgroundColor: 'rgba(6,78,59,0.84)',
  },
  handsFreePillBlink: {
    borderColor: 'rgba(251,113,133,0.68)',
    backgroundColor: 'rgba(52,12,22,0.84)',
  },
  handsFreeFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(52,211,153,0.34)',
  },
  handsFreeScore: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
