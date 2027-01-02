import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { POSE_CATALOG, POSE_CATEGORIES } from '../data/poseCatalog';
import { POSE_RENDER_MODE_LABELS } from '../services/customPoseStore';
import { PoseCategory, PoseTemplate } from '../types';

type FilterTab = PoseCategory | 'favorites';

interface PosePickerModalProps {
  visible: boolean;
  activePoseId: string | null;
  customPoses: PoseTemplate[];
  favoriteIds: string[];
  opacity: number;
  onSelectPose: (poseId: string | null) => void;
  onToggleFavorite: (poseId: string) => void;
  onOpenAddPose: () => void;
  onStartReferenceMatch?: () => void;
  referenceMatchLoading?: boolean;
  onDeleteCustomPose: (poseId: string) => void;
  onChangeOpacity: (next: number) => void;
  onClose: () => void;
}

const PoseMiniPreview: React.FC<{ pose: PoseTemplate }> = ({ pose }) => {
  if (pose.cutoutUri) {
    return (
      <Image source={{ uri: pose.cutoutUri }} resizeMode="contain" style={styles.thumbSticker} />
    );
  }
  if (pose.demoUri) {
    return (
      <View style={styles.demoThumbWrap}>
        <Image source={{ uri: pose.demoUri }} resizeMode="cover" style={styles.demoThumbImg} />
        {pose.silhouetteUri ? (
          <Image
            source={{ uri: pose.silhouetteUri }}
            resizeMode="contain"
            style={styles.demoThumbOverlay}
          />
        ) : null}
      </View>
    );
  }
  return (
    <Svg width={56} height={86} viewBox="0 0 100 160">
      {pose.shapes.map((shape, idx) => {
        const common = {
          stroke: '#FFFFFF',
          strokeWidth: shape.strokeWidth ?? 2.4,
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
          return (
            <Line
              key={idx}
              x1={shape.x1}
              y1={shape.y1}
              x2={shape.x2}
              y2={shape.y2}
              {...common}
            />
          );
        }
        if (shape.type === 'path' && shape.d) {
          return <Path key={idx} d={shape.d} {...common} />;
        }
        return null;
      })}
    </Svg>
  );
};

const OPACITY_STEPS = [0.3, 0.5, 0.65, 0.85, 1];

export const PosePickerModal: React.FC<PosePickerModalProps> = ({
  visible,
  activePoseId,
  customPoses,
  favoriteIds,
  opacity,
  onSelectPose,
  onToggleFavorite,
  onOpenAddPose,
  onStartReferenceMatch,
  referenceMatchLoading = false,
  onDeleteCustomPose,
  onChangeOpacity,
  onClose,
}) => {
  const [filter, setFilter] = useState<FilterTab>('all');
  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const filterList = (list: PoseTemplate[]) => {
    if (filter === 'all') return list;
    if (filter === 'favorites') return list.filter((p) => favSet.has(p.id));
    return list.filter((p) => p.category === filter);
  };

  const filteredCustom = useMemo(() => filterList(customPoses), [customPoses, filter, favSet]);
  const filteredBuiltIn = useMemo(() => filterList(POSE_CATALOG), [filter, favSet]);

  const confirmDelete = (pose: PoseTemplate) => {
    Alert.alert(
      'Xóa khung dáng?',
      `Bạn muốn xóa "${pose.name}" khỏi thư viện cá nhân?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => onDeleteCustomPose(pose.id),
        },
      ],
    );
  };

  const renderCard = (pose: PoseTemplate) => {
    const selected = pose.id === activePoseId;
    const isFav = favSet.has(pose.id);
    const modeLabel = pose.isCustom && pose.defaultRenderMode
      ? POSE_RENDER_MODE_LABELS[pose.defaultRenderMode]
      : null;

    return (
      <Pressable
        key={pose.id}
        style={[styles.card, selected && styles.cardSelected]}
        onPress={() => {
          onSelectPose(pose.id);
          onClose();
        }}
        onLongPress={() => {
          if (pose.isCustom) {
            Haptics.selectionAsync().catch(() => {});
            confirmDelete(pose);
          }
        }}
      >
        <View style={styles.previewBox}>
          <PoseMiniPreview pose={pose} />
          <Pressable
            hitSlop={8}
            style={styles.heartBtn}
            onPress={(e) => {
              e.stopPropagation();
              Haptics.selectionAsync().catch(() => {});
              onToggleFavorite(pose.id);
            }}
          >
            <Ionicons
              name={isFav ? 'heart' : 'heart-outline'}
              size={14}
              color={isFav ? '#FB7185' : 'rgba(255,255,255,0.72)'}
            />
          </Pressable>
          {pose.isCustom && !(pose as { isRemote?: boolean }).isRemote && (
            <Pressable
              hitSlop={8}
              style={styles.deleteBtn}
              onPress={(e) => {
                e.stopPropagation();
                confirmDelete(pose);
              }}
            >
              <Ionicons name="trash-outline" size={11} color="rgba(255,255,255,0.72)" />
            </Pressable>
          )}
        </View>
        <Text style={styles.cardName} numberOfLines={2}>
          {pose.name}
        </Text>
        <Text style={styles.cardMeta} numberOfLines={1}>
          {modeLabel ? `${modeLabel} · ${pose.peopleCount}` : `${pose.peopleCount} · ${pose.recommendedLens}`}
        </Text>
        {pose.tags && pose.tags.length > 0 && (
          <Text style={styles.cardTags} numberOfLines={1}>
            {pose.tags.slice(0, 2).map((t) => `#${t}`).join(' ')}
          </Text>
        )}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Thư viện khung dáng</Text>
            <View style={styles.headerActions}>
              {activePoseId && (
                <Pressable
                  style={styles.clearBtn}
                  onPress={() => {
                    onSelectPose(null);
                    onClose();
                  }}
                >
                  <Ionicons name="eye-off-outline" size={14} color="#FB7185" />
                  <Text style={styles.clearText}>Tắt</Text>
                </Pressable>
              )}
              {onStartReferenceMatch && (
                <Pressable
                  style={[styles.refBtn, referenceMatchLoading && { opacity: 0.7 }]}
                  disabled={referenceMatchLoading}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onStartReferenceMatch();
                  }}
                >
                  {referenceMatchLoading ? (
                    <ActivityIndicator size="small" color="#5EEAD4" />
                  ) : (
                    <Ionicons name="sparkles-outline" size={14} color="#5EEAD4" />
                  )}
                  <Text style={styles.refText}>Ảnh mẫu</Text>
                </Pressable>
              )}
              <Pressable
                style={styles.addBtn}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  onOpenAddPose();
                }}
              >
                <Ionicons name="add" size={16} color="#111114" />
                <Text style={styles.addText}>Thêm dáng</Text>
              </Pressable>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.categoryScroll}
            contentContainerStyle={styles.categoryRow}
          >
            <Pressable
              style={[styles.catChip, filter === 'favorites' && styles.catChipFavActive]}
              onPress={() => setFilter('favorites')}
            >
              <Ionicons
                name={filter === 'favorites' ? 'heart' : 'heart-outline'}
                size={12.5}
                color={filter === 'favorites' ? '#FFFFFF' : '#FB7185'}
              />
              <Text style={[styles.catText, filter === 'favorites' && { color: '#FFFFFF' }]}>
                Yêu thích{favoriteIds.length > 0 ? ` (${favoriteIds.length})` : ''}
              </Text>
            </Pressable>

            {POSE_CATEGORIES.map((cat) => {
              const active = cat.id === filter;
              return (
                <Pressable
                  key={cat.id}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setFilter(cat.id)}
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

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            {filteredCustom.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>Dáng của bạn ({filteredCustom.length})</Text>
                <View style={styles.grid}>{filteredCustom.map(renderCard)}</View>
              </View>
            )}

            {filteredBuiltIn.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>Có sẵn ({filteredBuiltIn.length})</Text>
                <View style={styles.grid}>{filteredBuiltIn.map(renderCard)}</View>
              </View>
            )}

            {filteredCustom.length === 0 && filteredBuiltIn.length === 0 && (
              <View style={styles.emptyBox}>
                <Ionicons
                  name={filter === 'favorites' ? 'heart-outline' : 'sparkles-outline'}
                  size={28}
                  color="rgba(255,255,255,0.38)"
                />
                <Text style={styles.emptyText}>
                  {filter === 'favorites'
                    ? 'Chưa có dáng yêu thích nào — bấm trái tim ở góc thẻ để lưu!'
                    : 'Chưa có khung dáng ở chủ đề này — bấm "+ Thêm dáng" từ ảnh mẫu nhé!'}
                </Text>
              </View>
            )}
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
    height: '78%',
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17.5,
    fontWeight: '700',
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5.5,
    borderRadius: 999,
    backgroundColor: 'rgba(251,113,133,0.14)',
  },
  clearText: {
    color: '#FB7185',
    fontSize: 12,
    fontWeight: '600',
  },
  refBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 999,
    backgroundColor: 'rgba(94,234,212,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.48)',
  },
  refText: {
    color: '#99F6E4',
    fontSize: 11.5,
    fontWeight: '700',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: 999,
    backgroundColor: '#F5C451',
  },
  addText: {
    color: '#111114',
    fontSize: 12,
    fontWeight: '700',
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  catChipActive: {
    backgroundColor: '#F5C451',
  },
  catChipFavActive: {
    backgroundColor: '#E11D48',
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
  scrollContent: {
    paddingBottom: 26,
    gap: 14,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionTitle: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  card: {
    width: '31.2%',
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderRadius: 14,
    padding: 7,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  cardSelected: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245,196,81,0.1)',
  },
  previewBox: {
    width: '100%',
    height: 98,
    borderRadius: 10,
    backgroundColor: 'rgba(9,9,11,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbSticker: {
    width: '92%',
    height: '92%',
  },
  demoThumbWrap: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  demoThumbImg: {
    width: '100%',
    height: '100%',
  },
  demoThumbOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  heartBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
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
  cardTags: {
    color: 'rgba(245,196,81,0.82)',
    fontSize: 9.5,
    fontWeight: '600',
    marginTop: 2,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.56)',
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
});
