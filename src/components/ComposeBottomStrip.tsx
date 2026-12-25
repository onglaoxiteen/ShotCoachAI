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
        if (shape.type === 'circle' && shape.cx !== undefined && shape.cy !== undefined && shape.r !== undefined) {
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
 * Compact horizontal bottom pick strip (keeps camera visible while offering
 * pose thumbnails, one-tap Vietnamese voice prompt, and optional full details).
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
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(245,196,81,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.4)',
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
    backgroundColor: 'rgba(12,12,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    maxWidth: 165,
  },
  poseCardActive: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245,196,81,0.14)',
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
    color: 'rgba(255,255,255,0.58)',
    fontSize: 10,
    marginTop: 1,
  },
  detailCard: {
    height: 54,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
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
