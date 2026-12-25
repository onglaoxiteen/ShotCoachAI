import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { getPoseById } from '../data/poseCatalog';
import { AICoachResult, PoseTemplate } from '../types';

interface ComposeBottomStripProps {
  result: AICoachResult;
  activePoseId: string | null;
  isSpeaking: boolean;
  onSelectPose: (poseId: string) => void;
  onSpeakPrompt: () => void;
  onOpenDetails: () => void;
}

const MiniPoseThumb: React.FC<{ pose: PoseTemplate | undefined; active: boolean }> = ({
  pose,
  active,
}) => {
  if (!pose) return null;
  return (
    <Svg width={28} height={44} viewBox="0 0 100 160">
      {pose.shapes.map((shape, idx) => {
        const common = {
          stroke: active ? '#F5C451' : '#FFFFFF',
          strokeWidth: 4.5,
          strokeLinecap: 'round' as const,
          strokeLinejoin: 'round' as const,
          fill: 'none',
        };
        if (
          shape.type === 'circle' &&
          shape.cx !== undefined &&
          shape.cy !== undefined &&
          shape.r !== undefined
        ) {
          return <Circle key={idx} cx={shape.cx} cy={shape.cy} r={shape.r} {...common} />;
        }
        if (
          shape.type === 'line' &&
          shape.x1 !== undefined &&
          shape.y1 !== undefined &&
          shape.x2 !== undefined &&
          shape.y2 !== undefined
        ) {
          return <Line key={idx} x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} {...common} />;
        }
        if (shape.type === 'path' && shape.d) {
          return <Path key={idx} d={shape.d} {...common} />;
        }
        return null;
      })}
    </Svg>
  );
};

/**
 * High-contrast compact horizontal strip in focused AI Compose mode.
 * Adapts automatically: shows pose thumbnails & voice prompt when a person is detected,
 * or clean angle/composition cards for objects, food, and landscapes.
 */
export const ComposeBottomStrip: React.FC<ComposeBottomStripProps> = ({
  result,
  activePoseId,
  isSpeaking,
  onSelectPose,
  onSpeakPrompt,
  onOpenDetails,
}) => {
  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {result.has_person ? (
          <>
            <Pressable style={styles.voiceCard} onPress={onSpeakPrompt}>
              <Ionicons
                name={isSpeaking ? 'volume-high' : 'mic-outline'}
                size={18}
                color="#F5C451"
              />
              <Text style={styles.voiceLabel}>Đọc mẫu</Text>
            </Pressable>

            {result.suggested_poses.map((item) => {
              const pose = getPoseById(item.pose_id);
              const selected = activePoseId === item.pose_id;
              return (
                <Pressable
                  key={item.pose_id}
                  style={[styles.poseCard, selected && styles.poseCardActive]}
                  onPress={() => onSelectPose(item.pose_id)}
                >
                  <MiniPoseThumb pose={pose} active={selected} />
                  <View style={styles.poseTextCol}>
                    <Text
                      style={[styles.poseName, selected && { color: '#F5C451' }]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    <Text style={styles.poseMeta} numberOfLines={1}>
                      {pose?.peopleCount || 'Dáng gợi ý'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        ) : (
          <>
            <Pressable style={styles.infoCard} onPress={onOpenDetails}>
              <Ionicons name="videocam-outline" size={16} color="#5EEAD4" />
              <View style={styles.poseTextCol}>
                <Text style={styles.infoLabel}>GÓC MÁY</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {result.recommended_angle_label}
                </Text>
              </View>
            </Pressable>

            <Pressable style={styles.infoCard} onPress={onOpenDetails}>
              <Ionicons name="grid-outline" size={16} color="#60A5FA" />
              <View style={styles.poseTextCol}>
                <Text style={styles.infoLabel}>BỐ CỤC</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {result.recommended_lens} · {result.recommended_zoom.toFixed(1)}x
                </Text>
              </View>
            </Pressable>
          </>
        )}

        <Pressable style={styles.detailCard} onPress={onOpenDetails}>
          <Ionicons name="list-outline" size={18} color="#FFFFFF" />
          <Text style={styles.detailLabel}>Chi tiết</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
  },
  scroll: {
    gap: 8,
    paddingHorizontal: 2,
    alignItems: 'center',
  },
  voiceCard: {
    height: 54,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(18,16,10,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  voiceLabel: {
    color: '#FDE68A',
    fontSize: 10.5,
    fontWeight: '700',
  },
  poseCard: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(14,16,22,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    maxWidth: 170,
  },
  poseCardActive: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(24,22,12,0.94)',
  },
  infoCard: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(14,16,22,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    maxWidth: 195,
  },
  infoLabel: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  infoValue: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  poseTextCol: {
    flexShrink: 1,
  },
  poseName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  poseMeta: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 10,
    marginTop: 1,
  },
  detailCard: {
    height: 54,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(14,16,22,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  detailLabel: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '600',
  },
});
