import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { POSE_CATALOG, POSE_CATEGORIES } from '../data/poseCatalog';
import { PoseCategory, PoseTemplate } from '../types';

interface PosePickerModalProps {
  visible: boolean;
  activePoseId: string | null;
  opacity: number;
  onSelectPose: (poseId: string | null) => void;
  onChangeOpacity: (next: number) => void;
  onClose: () => void;
}

const PoseMiniPreview: React.FC<{ pose: PoseTemplate }> = ({ pose }) => (
  <Svg width={56} height={86} viewBox="0 0 100 160">
    {pose.shapes.map((shape, idx) => {
      const common = {
        stroke: '#FFFFFF',
        strokeWidth: shape.strokeWidth ?? 2.4,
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

const OPACITY_STEPS = [0.3, 0.5, 0.65, 0.85, 1];

export const PosePickerModal: React.FC<PosePickerModalProps> = ({
  visible,
  activePoseId,
  opacity,
  onSelectPose,
  onChangeOpacity,
  onClose,
}) => {
  const [category, setCategory] = useState<PoseCategory>('all');

  const filtered = useMemo(() => {
    if (category === 'all') return POSE_CATALOG;
    return POSE_CATALOG.filter((p) => p.category === category);
  }, [category]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Thư viện khung dáng</Text>
            {activePoseId && (
              <Pressable
                style={styles.clearBtn}
                onPress={() => {
                  onSelectPose(null);
                  onClose();
                }}
              >
                <Ionicons name="eye-off-outline" size={14} color="#FB7185" />
                <Text style={styles.clearText}>Tắt khung</Text>
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.categoryScroll}
            contentContainerStyle={styles.categoryRow}
          >
            {POSE_CATEGORIES.map((cat) => {
              const active = cat.id === category;
              return (
                <Pressable
                  key={cat.id}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setCategory(cat.id)}
                >
                  <Text style={[styles.catText, active && styles.catTextActive]}>{cat.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.opacityRow}>
            <Text style={styles.opacityLabel}>Độ mờ khung nét</Text>
            <View style={styles.opacitySteps}>
              {OPACITY_STEPS.map((step) => {
                const selected = Math.abs(opacity - step) < 0.08;
                return (
                  <Pressable
                    key={step}
                    style={[styles.stepBtn, selected && styles.stepBtnActive]}
                    onPress={() => onChangeOpacity(step)}
                  >
                    <Text style={[styles.stepText, selected && styles.stepTextActive]}>
                      {Math.round(step * 100)}%
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
            {filtered.map((pose) => {
              const selected = pose.id === activePoseId;
              return (
                <Pressable
                  key={pose.id}
                  style={[styles.card, selected && styles.cardSelected]}
                  onPress={() => {
                    onSelectPose(pose.id);
                    onClose();
                  }}
                >
                  <View style={styles.previewBox}>
                    <PoseMiniPreview pose={pose} />
                  </View>
                  <Text style={styles.cardName} numberOfLines={2}>
                    {pose.name}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {pose.peopleCount} · {pose.recommendedLens}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  dismiss: {
    flex: 1,
  },
  sheet: {
    height: '74%',
    backgroundColor: '#131318',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(251,113,133,0.12)',
  },
  clearText: {
    color: '#FB7185',
    fontSize: 12,
    fontWeight: '600',
  },
  categoryScroll: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 10,
  },
  categoryRow: {
    gap: 8,
    alignItems: 'center',
  },
  catChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  catChipActive: {
    backgroundColor: '#F5C451',
  },
  catText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  catTextActive: {
    color: '#111114',
  },
  opacityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  opacityLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  opacitySteps: {
    flexDirection: 'row',
    gap: 6,
  },
  stepBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  stepBtnActive: {
    backgroundColor: '#F5C451',
  },
  stepText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11,
    fontWeight: '600',
  },
  stepTextActive: {
    color: '#111114',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingBottom: 20,
  },
  card: {
    width: '31.3%',
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  cardSelected: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245,196,81,0.1)',
  },
  previewBox: {
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  cardName: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  cardMeta: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 10,
    marginTop: 2,
  },
});
