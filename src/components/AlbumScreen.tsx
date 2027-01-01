import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Image,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import Svg from 'react-native-svg';
import {
  buildColorMatrix,
  BUILTIN_FILTERS,
  FilterParams,
  interpolateFilter,
  NEUTRAL_FILTER,
} from '../data/photoFilters';
import {
  auditPhotoOnDeviceAsync,
  OnDevicePhotoAuditResult,
} from '../../modules/shotcoach-vision/src';
import { DEFAULT_SKILLS_BUNDLE, getApertureMeta } from '../data/photoSkills';
import { DraftPhoto, getScoreTier, SkillStyleOption } from '../types';
import { CropEditorOverlay } from './CropEditorOverlay';
import { exportFilteredSvgToJpeg, FilteredPhotoView } from './FilteredPhotoView';
import { AIDebugCard } from './AIDebugCard';
import { RubricBreakdownCard } from './RubricBreakdownCard';

interface AlbumScreenProps {
  drafts: DraftPhoto[];
  skillStyles?: SkillStyleOption[];
  analyzingDraftId: string | null;
  savingIds: string[];
  isSpeaking: boolean;
  onImportFromLibrary: () => void;
  onAnalyzeDraft: (draft: DraftPhoto) => void;
  onSaveDraftsToPhotos: (ids: string[]) => void;
  onSaveFilteredDraft: (
    sourceDraft: DraftPhoto,
    filteredTempUri: string,
    filterLabel: string,
    keepAiResult?: boolean,
  ) => Promise<DraftPhoto>;
  onDeleteDrafts: (ids: string[]) => void;
  onSpeakPrompt: (text: string) => void;
  onGoToCamera: () => void;
  onDetailVisibilityChange: (open: boolean) => void;
}

const { width: SCREEN_W } = Dimensions.get('window');
const GRID_GAP = 3;
const TILE_SIZE = Math.floor((SCREEN_W - GRID_GAP * 2) / 3);
const PAGE_GAP = 14;
const PAGE_STEP = SCREEN_W + PAGE_GAP;

interface ImageDims {
  w: number;
  h: number;
}

/**
 * Computes the exact rendered rectangle of a resizeMode="contain" image inside a container.
 * Guarantees AI crop/clutter boxes never spill into black letterbox margins.
 */
function getContainedRect(
  containerW: number,
  containerH: number,
  imgW: number,
  imgH: number,
) {
  if (containerW <= 0 || containerH <= 0 || imgW <= 0 || imgH <= 0) {
    return { x: 0, y: 0, width: containerW, height: containerH };
  }
  const containerRatio = containerW / containerH;
  const imgRatio = imgW / imgH;
  if (imgRatio > containerRatio) {
    const width = containerW;
    const height = containerW / imgRatio;
    return { x: 0, y: (containerH - height) / 2, width, height };
  }
  const height = containerH;
  const width = containerH * imgRatio;
  return { x: (containerW - width) / 2, y: 0, width, height };
}

interface PhotoSlideProps {
  draft: DraftPhoto;
  stageW: number;
  stageH: number;
  showOverlay: boolean;
  colorMatrix?: string | null;
  svgRef?: React.RefObject<Svg | null>;
  imageDims: ImageDims | undefined;
  onImageLoaded: (id: string, w: number, h: number) => void;
}

const PhotoSlide: React.FC<PhotoSlideProps> = React.memo(
  ({
    draft,
    stageW,
    stageH,
    showOverlay,
    colorMatrix,
    svgRef,
    imageDims,
    onImageLoaded,
  }) => {
    const result = draft.aiResult ?? null;
    const rect = getContainedRect(
      stageW,
      stageH,
      imageDims?.w ?? 3,
      imageDims?.h ?? 4,
    );

    return (
      <View style={[styles.slidePage, { width: SCREEN_W, height: stageH }]}>
        <Image
          source={{ uri: draft.uri }}
          style={[styles.detailImage, colorMatrix ? { opacity: 0 } : undefined]}
          resizeMode="contain"
          fadeDuration={0}
          onLoad={(e) => {
            const { width, height } = e.nativeEvent.source;
            if (width > 0 && height > 0) {
              onImageLoaded(draft.id, width, height);
            }
          }}
        />

        {colorMatrix && svgRef && rect.width > 0 && rect.height > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
            }}
          >
            <FilteredPhotoView
              uri={draft.uri}
              width={rect.width}
              height={rect.height}
              colorMatrix={colorMatrix}
              svgRef={svgRef}
            />
          </View>
        )}

        {result && showOverlay && !colorMatrix && stageW > 0 && stageH > 0 && imageDims && (
          <View
            pointerEvents="none"
            style={[
              styles.exactOverlayFrame,
              {
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              },
            ]}
          >
            {result.clutter_boxes.map((box, idx) => (
              <View
                key={idx}
                style={[
                  styles.clutterBox,
                  {
                    left: (box.xmin / 1000) * rect.width,
                    top: (box.ymin / 1000) * rect.height,
                    width: ((box.xmax - box.xmin) / 1000) * rect.width,
                    height: ((box.ymax - box.ymin) / 1000) * rect.height,
                  },
                ]}
              >
                <Text style={styles.clutterText} numberOfLines={1}>
                  {box.label || 'Rìa rối'}
                </Text>
              </View>
            ))}

            {result.best_crop.xmax - result.best_crop.xmin < 940 ||
            result.best_crop.ymax - result.best_crop.ymin < 940 ? (
              <View
                style={[
                  styles.cropBox,
                  {
                    left: (result.best_crop.xmin / 1000) * rect.width,
                    top: (result.best_crop.ymin / 1000) * rect.height,
                    width: ((result.best_crop.xmax - result.best_crop.xmin) / 1000) * rect.width,
                    height: ((result.best_crop.ymax - result.best_crop.ymin) / 1000) * rect.height,
                  },
                ]}
              />
            ) : null}
          </View>
        )}
      </View>
    );
  },
);

export const AlbumScreen: React.FC<AlbumScreenProps> = ({
  drafts,
  skillStyles,
  analyzingDraftId,
  savingIds,
  isSpeaking,
  onImportFromLibrary,
  onAnalyzeDraft,
  onSaveDraftsToPhotos,
  onSaveFilteredDraft,
  onDeleteDrafts,
  onSpeakPrompt,
  onGoToCamera,
  onDetailVisibilityChange,
}) => {
  const effectiveStyles =
    skillStyles && skillStyles.length > 0 ? skillStyles : DEFAULT_SKILLS_BUNDLE.styles;
  const allFilterPresets = useMemo(() => {
    const originalPreset = BUILTIN_FILTERS.find((f) => f.id === 'original') ?? BUILTIN_FILTERS[0];
    const stylePresets = effectiveStyles
      .filter((s) => Boolean(s.filterParams))
      .map((s) => ({
        id: `style:${s.id}`,
        label: s.label,
        swatchColor: '#5EEAD4',
        params: s.filterParams as FilterParams,
        editTips: s.editTips || s.shortDesc,
        isSkillStyle: true,
      }));
    const builtinRest = BUILTIN_FILTERS.filter((f) => f.id !== 'original').map((f) => ({
      ...f,
      editTips: undefined as string | undefined,
      isSkillStyle: false,
    }));
    return [
      { ...originalPreset, editTips: undefined as string | undefined, isSkillStyle: false },
      ...stylePresets,
      ...builtinRest,
    ];
  }, [effectiveStyles]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [showOverlay, setShowOverlay] = useState(true);
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [filterMode, setFilterMode] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [selectedFilterId, setSelectedFilterId] = useState<string>('original');
  const [filterIntensity, setFilterIntensity] = useState<number>(1.0);
  const [exportingFilter, setExportingFilter] = useState(false);
  const [stageSize, setStageSize] = useState({ width: SCREEN_W, height: 420 });
  const [imageDimsMap, setImageDimsMap] = useState<Record<string, ImageDims>>({});
  const [filterThumbMap, setFilterThumbMap] = useState<Record<string, string>>({});
  const [onDeviceAuditMap, setOnDeviceAuditMap] = useState<
    Record<string, OnDevicePhotoAuditResult>
  >({});
  const svgRef = useRef<Svg | null>(null);

  const isClosingRef = useRef(false);
  const isAnimatingPageRef = useRef(false);
  const gestureAxisRef = useRef<'none' | 'vertical' | 'horizontal'>('none');

  // Native-driver animations (60 FPS silky gestures)
  const openProgress = useRef(new Animated.Value(0)).current;
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;

  const selectedIndex = useMemo(
    () => (selectedId ? drafts.findIndex((d) => d.id === selectedId) : -1),
    [drafts, selectedId],
  );
  const activeDraft = selectedIndex >= 0 ? drafts[selectedIndex] : null;
  const prevDraft = selectedIndex > 0 ? drafts[selectedIndex - 1] : null;
  const nextDraft =
    selectedIndex >= 0 && selectedIndex < drafts.length - 1
      ? drafts[selectedIndex + 1]
      : null;

  // Keep latest state in ref for PanResponder closures
  const navRef = useRef({ drafts, selectedIndex, canPrev: false, canNext: false });
  navRef.current = {
    drafts,
    selectedIndex,
    canPrev: selectedIndex > 0,
    canNext: selectedIndex >= 0 && selectedIndex < drafts.length - 1,
  };

  // Snap dragX back to 0 synchronously before paint right after selectedId changes to avoid any 1-frame jump
  useLayoutEffect(() => {
    if (selectedId && isAnimatingPageRef.current) {
      dragX.setValue(0);
      isAnimatingPageRef.current = false;
    }
    setSelectedFilterId('original');
    setFilterIntensity(1.0);
  }, [dragX, selectedId]);

  // Run instant ~40ms offline Apple Neural Engine technical audit ("Bạn gái Audit")
  useEffect(() => {
    if (!activeDraft || activeDraft.onDeviceAudit || onDeviceAuditMap[activeDraft.id]) return;
    let cancelled = false;
    auditPhotoOnDeviceAsync(activeDraft.uri).then((audit) => {
      if (!cancelled && audit) {
        setOnDeviceAuditMap((prev) => ({ ...prev, [activeDraft.id]: audit }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeDraft, onDeviceAuditMap]);

  // Build tiny 160px thumbnail for instant filter card previews
  useEffect(() => {
    if (!filterMode || !activeDraft) return;
    if (filterThumbMap[activeDraft.id]) return;
    let cancelled = false;
    const ctx = ImageManipulator.manipulate(activeDraft.uri);
    ctx.resize({ width: 160 });
    ctx
      .renderAsync()
      .then((rendered) =>
        rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.72 }),
      )
      .then((saved) => {
        if (!cancelled) {
          setFilterThumbMap((prev) => ({ ...prev, [activeDraft.id]: saved.uri }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDraft, filterMode, filterThumbMap]);

  const handleImageLoaded = useCallback((id: string, w: number, h: number) => {
    setImageDimsMap((prev) => {
      const existing = prev[id];
      if (existing && existing.w === w && existing.h === h) return prev;
      return { ...prev, [id]: { w, h } };
    });
  }, []);

  const openDetail = (id: string) => {
    isClosingRef.current = false;
    isAnimatingPageRef.current = false;
    dragX.setValue(0);
    dragY.setValue(0);
    openProgress.setValue(0);
    setSelectedId(id);
    setPanelExpanded(true);
    setFilterMode(false);
    setCropMode(false);
    setSelectedFilterId('original');
    setFilterIntensity(1.0);
    onDetailVisibilityChange(true);

    Animated.spring(openProgress, {
      toValue: 1,
      friction: 9,
      tension: 95,
      useNativeDriver: true,
    }).start();
  };

  const closeDetailAnimated = () => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    Animated.timing(openProgress, {
      toValue: 0,
      duration: 210,
      useNativeDriver: true,
    }).start(() => {
      setSelectedId(null);
      onDetailVisibilityChange(false);
      isClosingRef.current = false;
      dragX.setValue(0);
      dragY.setValue(0);
    });
  };

  const commitPageSwitch = (direction: 'next' | 'prev') => {
    const { drafts: list, selectedIndex: idx } = navRef.current;
    const targetIdx = direction === 'next' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= list.length) {
      Animated.spring(dragX, {
        toValue: 0,
        friction: 8,
        tension: 120,
        useNativeDriver: true,
      }).start();
      return;
    }

    isAnimatingPageRef.current = true;
    const targetX = direction === 'next' ? -PAGE_STEP : PAGE_STEP;
    const nextId = list[targetIdx].id;

    Animated.timing(dragX, {
      toValue: targetX,
      duration: 200,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setSelectedId(nextId);
      } else {
        isAnimatingPageRef.current = false;
        dragX.setValue(0);
      }
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) => {
          if (isClosingRef.current || isAnimatingPageRef.current) return false;
          const horizontal = Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.1;
          const verticalDown = g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15;
          return horizontal || verticalDown;
        },
        onPanResponderGrant: () => {
          gestureAxisRef.current = 'none';
        },
        onPanResponderMove: (_evt, g) => {
          if (gestureAxisRef.current === 'none') {
            gestureAxisRef.current =
              Math.abs(g.dy) > Math.abs(g.dx) && g.dy > 0 ? 'vertical' : 'horizontal';
          }
          if (gestureAxisRef.current === 'vertical') {
            dragY.setValue(Math.max(0, g.dy));
            dragX.setValue(0);
          } else {
            const { canPrev, canNext } = navRef.current;
            const atEdge = (g.dx > 0 && !canPrev) || (g.dx < 0 && !canNext);
            dragX.setValue(atEdge ? g.dx * 0.25 : g.dx);
          }
        },
        onPanResponderRelease: (_evt, g) => {
          const axis = gestureAxisRef.current;
          gestureAxisRef.current = 'none';

          if (axis === 'vertical') {
            if (g.dy > 105 || g.vy > 0.72) {
              closeDetailAnimated();
            } else {
              Animated.spring(dragY, {
                toValue: 0,
                friction: 8,
                tension: 110,
                useNativeDriver: true,
              }).start();
            }
            return;
          }

          if (g.dx < -SCREEN_W * 0.2 || g.vx < -0.45) {
            commitPageSwitch('next');
          } else if (g.dx > SCREEN_W * 0.2 || g.vx > 0.45) {
            commitPageSwitch('prev');
          } else {
            Animated.spring(dragX, {
              toValue: 0,
              friction: 8,
              tension: 120,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          gestureAxisRef.current = 'none';
          Animated.parallel([
            Animated.spring(dragX, { toValue: 0, useNativeDriver: true }),
            Animated.spring(dragY, { toValue: 0, useNativeDriver: true }),
          ]).start();
        },
      }),
    [],
  );

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleBatchDelete = () => {
    if (checkedIds.length === 0) return;
    Alert.alert(
      `Xóa ${checkedIds.length} ảnh?`,
      'Các ảnh chưa lưu vào Ảnh iPhone sẽ bị xóa khỏi Thư viện app.',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => {
            onDeleteDrafts(checkedIds);
            setCheckedIds([]);
            setSelectMode(false);
          },
        },
      ],
    );
  };

  const handleStageLayout = (e: LayoutChangeEvent) => {
    setStageSize({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
  };

  // Smooth zoom/fade animations (no wrong-tile jumping!)
  const dragDismissScale = dragY.interpolate({
    inputRange: [0, 320],
    outputRange: [1, 0.72],
    extrapolate: 'clamp',
  });
  const openScale = openProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.84, 1],
  });
  const backdropOpacity = Animated.multiply(
    openProgress,
    dragY.interpolate({
      inputRange: [0, 260],
      outputRange: [1, 0.1],
      extrapolate: 'clamp',
    }),
  );
  const chromeOpacity = Animated.multiply(
    openProgress.interpolate({
      inputRange: [0, 0.35, 1],
      outputRange: [0, 0, 1],
    }),
    dragY.interpolate({
      inputRange: [0, 110],
      outputRange: [1, 0],
      extrapolate: 'clamp',
    }),
  );
  const combinedScale = Animated.multiply(openScale, dragDismissScale);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      {/* GRID VIEW */}
      <View style={styles.header}>
        <View>
          <Text style={styles.pageTitle}>Thư viện</Text>
          <Text style={styles.pageSub}>{drafts.length} ảnh · chọn tấm đẹp để lưu vào máy</Text>
        </View>
        <View style={styles.headerBtns}>
          <Pressable style={styles.smallPill} onPress={onImportFromLibrary}>
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={styles.smallPillText}>Nhập</Text>
          </Pressable>
          {drafts.length > 0 && (
            <Pressable
              style={[styles.smallPill, selectMode && styles.smallPillActive]}
              onPress={() => {
                setSelectMode((prev) => !prev);
                setCheckedIds([]);
              }}
            >
              <Text style={[styles.smallPillText, selectMode && { color: '#111114' }]}>
                {selectMode ? 'Xong' : 'Chọn'}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {drafts.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={styles.emptyIcon}>
            <Ionicons name="images-outline" size={38} color="rgba(255,255,255,0.45)" />
          </View>
          <Text style={styles.emptyTitle}>Chưa có ảnh nào</Text>
          <Text style={styles.emptySub}>
            Mỗi lần bấm chụp, ảnh sẽ lưu tại đây để bạn xem lại, chấm điểm AI rồi mới lưu những tấm
            ưng ý vào Ảnh iPhone.
          </Text>
          <Pressable style={styles.emptyCta} onPress={onGoToCamera}>
            <Ionicons name="camera" size={18} color="#111114" />
            <Text style={styles.emptyCtaText}>Mở Camera chụp ngay</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
          {drafts.map((draft) => {
            const checked = checkedIds.includes(draft.id);
            const score = draft.aiResult?.composition_score;
            const audit = draft.onDeviceAudit ?? onDeviceAuditMap[draft.id];
            const auditWarnLabel = audit?.hasIssue
              ? audit.eyesClosed
                ? 'Nhắm mắt'
                : audit.sharpnessScore < 45
                  ? 'Mờ rung'
                  : audit.exposureState === 'underexposed'
                    ? 'Thiếu sáng'
                    : audit.exposureState === 'overexposed'
                      ? 'Dư sáng'
                      : 'Lưu ý'
              : null;
            return (
              <Pressable
                key={draft.id}
                style={styles.tile}
                onPress={() => (selectMode ? toggleCheck(draft.id) : openDetail(draft.id))}
              >
                <Image source={{ uri: draft.uri }} style={styles.tileImg} />
                {auditWarnLabel && (
                  <View style={styles.tileWarn}>
                    <Ionicons name="alert-circle" size={9.5} color="#FDA4AF" />
                    <Text style={styles.tileWarnText} numberOfLines={1}>
                      {auditWarnLabel}
                    </Text>
                  </View>
                )}
                {score !== undefined && (
                  <View style={styles.tileScore}>
                    <Text style={styles.tileScoreText}>{score}</Text>
                  </View>
                )}
                {draft.savedToLibrary && (
                  <View style={styles.tileSaved}>
                    <Ionicons name="checkmark" size={11} color="#111114" />
                  </View>
                )}
                {selectMode && (
                  <View style={[styles.tileCheck, checked && styles.tileCheckActive]}>
                    {checked && <Ionicons name="checkmark" size={14} color="#111114" />}
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {selectMode && checkedIds.length > 0 && (
        <View style={styles.batchBar}>
          <Pressable style={styles.batchDeleteBtn} onPress={handleBatchDelete}>
            <Ionicons name="trash-outline" size={18} color="#FB7185" />
            <Text style={styles.batchDeleteText}>Xóa ({checkedIds.length})</Text>
          </Pressable>
          <Pressable
            style={styles.batchSaveBtn}
            onPress={() => {
              onSaveDraftsToPhotos(checkedIds);
              setSelectMode(false);
              setCheckedIds([]);
            }}
          >
            <Ionicons name="download-outline" size={18} color="#111114" />
            <Text style={styles.batchSaveText}>Lưu vào Ảnh ({checkedIds.length})</Text>
          </Pressable>
        </View>
      )}

      {/* SEAMLESS 3-SLOT CAROUSEL DETAIL VIEW */}
      {activeDraft && (() => {
        const result = activeDraft.aiResult ?? null;
        const isAnalyzing = analyzingDraftId === activeDraft.id;
        const isSaving = savingIds.includes(activeDraft.id);
        const tierMeta = result ? getScoreTier(result.composition_score) : null;
        const scoreColor = tierMeta?.color ?? '#F5C451';
        const draftApertureLabel =
          activeDraft.aperture && activeDraft.aperture !== 'off'
            ? getApertureMeta(activeDraft.aperture).label
            : null;
        const draftMetaBits = [
          activeDraft.aspectRatio ?? null,
          draftApertureLabel,
        ]
          .filter(Boolean)
          .join(' · ');

        const aiFilter = result?.recommended_filter;
        const selectedPreset = allFilterPresets.find((f) => f.id === selectedFilterId);
        let rawFilterParams: FilterParams = NEUTRAL_FILTER;
        let activeFilterLabel = 'Gốc';
        let activeEditTip: string | undefined;
        if (selectedFilterId === 'ai_suggest' && aiFilter) {
          rawFilterParams = aiFilter;
          activeFilterLabel = aiFilter.name;
          activeEditTip = aiFilter.reason;
        } else if (selectedPreset && selectedPreset.id !== 'original') {
          rawFilterParams = selectedPreset.params;
          activeFilterLabel = selectedPreset.label;
          activeEditTip = selectedPreset.editTips;
        }
        const isNeutralFilter =
          selectedFilterId === 'original' || (selectedFilterId === 'ai_suggest' && !aiFilter);
        const activeColorMatrix =
          filterMode && !isNeutralFilter
            ? buildColorMatrix(interpolateFilter(rawFilterParams, filterIntensity))
            : null;

        const handleSaveFilteredCopy = async () => {
          if (!activeColorMatrix || exportingFilter) return;
          setExportingFilter(true);
          try {
            const dims = imageDimsMap[activeDraft.id] ?? { w: 900, h: 1200 };
            const exportedUri = await exportFilteredSvgToJpeg(svgRef.current, dims.w, dims.h);
            const savedDraft = await onSaveFilteredDraft(
              activeDraft,
              exportedUri,
              activeFilterLabel,
            );
            setFilterMode(false);
            setSelectedFilterId('original');
            setSelectedId(savedDraft.id);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Không thể xuất ảnh đã chỉnh màu.';
            Alert.alert('Lỗi lưu màu ảnh', msg);
          } finally {
            setExportingFilter(false);
          }
        };

        return (
          <View style={styles.detailOverlayRoot}>
            <StatusBar barStyle="light-content" />
            <Animated.View style={[styles.detailBackdrop, { opacity: backdropOpacity }]} />

            <SafeAreaView edges={['top', 'bottom']} style={styles.detailSafe}>
              {/* Header */}
              <Animated.View style={[styles.detailHeader, { opacity: chromeOpacity }]}>
                <Pressable style={styles.headerIconBtn} onPress={closeDetailAnimated}>
                  <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
                </Pressable>
                <View style={styles.counterCol}>
                  <Text style={styles.detailCounter}>
                    {selectedIndex + 1} / {drafts.length}
                  </Text>
                  <Text style={styles.swipeHint}>
                    {draftMetaBits ? `${draftMetaBits} · ` : ''}Vuốt xuống đóng · Vuốt ngang đổi ảnh
                  </Text>
                </View>
                <View style={styles.detailHeaderRight}>
                  <Pressable
                    style={styles.overlayToggle}
                    onPress={() => {
                      setFilterMode(false);
                      setCropMode(true);
                    }}
                  >
                    <Ionicons
                      name="crop-outline"
                      size={16}
                      color="rgba(255,255,255,0.85)"
                    />
                  </Pressable>
                  <Pressable
                    style={[styles.overlayToggle, filterMode && styles.filterToggleActive]}
                    onPress={() => {
                      setFilterMode((v) => !v);
                    }}
                  >
                    <Ionicons
                      name="color-wand-outline"
                      size={16}
                      color={filterMode ? '#F5C451' : aiFilter ? '#5EEAD4' : 'rgba(255,255,255,0.75)'}
                    />
                  </Pressable>
                  {result && !filterMode && (
                    <Pressable
                      style={[styles.overlayToggle, showOverlay && styles.overlayToggleActive]}
                      onPress={() => setShowOverlay((v) => !v)}
                    >
                      <Ionicons
                        name="scan-outline"
                        size={16}
                        color={showOverlay ? '#5EEAD4' : 'rgba(255,255,255,0.65)'}
                      />
                    </Pressable>
                  )}
                  <Pressable
                    style={styles.headerIconBtn}
                    onPress={() => {
                      Alert.alert('Xóa ảnh này?', 'Ảnh sẽ bị xóa khỏi Thư viện app.', [
                        { text: 'Hủy', style: 'cancel' },
                        {
                          text: 'Xóa',
                          style: 'destructive',
                          onPress: () => {
                            const nextCandidate =
                              drafts[selectedIndex + 1]?.id ?? drafts[selectedIndex - 1]?.id ?? null;
                            onDeleteDrafts([activeDraft.id]);
                            if (nextCandidate) {
                              setSelectedId(nextCandidate);
                            } else {
                              closeDetailAnimated();
                            }
                          },
                        },
                      ]);
                    }}
                  >
                    <Ionicons name="trash-outline" size={20} color="#FB7185" />
                  </Pressable>
                </View>
              </Animated.View>

              {/* 3-slot Adjacent Carousel (NO black gap when swiping!) */}
              <View
                style={styles.previewStage}
                onLayout={handleStageLayout}
                {...panResponder.panHandlers}
              >
                <Animated.View
                  style={[
                    styles.carouselTrack,
                    {
                      opacity: openProgress,
                      transform: [
                        { translateX: dragX },
                        { translateY: dragY },
                        { scale: combinedScale },
                      ],
                    },
                  ]}
                >
                  {[
                    prevDraft ? { draft: prevDraft, offset: -PAGE_STEP } : null,
                    { draft: activeDraft, offset: 0 },
                    nextDraft ? { draft: nextDraft, offset: PAGE_STEP } : null,
                  ]
                    .filter((item): item is { draft: DraftPhoto; offset: number } => item !== null)
                    .map(({ draft, offset }) => (
                      <View
                        key={draft.id}
                        style={[
                          styles.slot,
                          { left: offset, width: SCREEN_W, height: stageSize.height },
                        ]}
                      >
                        <PhotoSlide
                          draft={draft}
                          stageW={SCREEN_W}
                          stageH={stageSize.height}
                          showOverlay={showOverlay}
                          colorMatrix={draft.id === activeDraft.id ? activeColorMatrix : null}
                          svgRef={draft.id === activeDraft.id ? svgRef : undefined}
                          imageDims={imageDimsMap[draft.id]}
                          onImageLoaded={handleImageLoaded}
                        />
                      </View>
                    ))}
                </Animated.View>
              </View>

              {/* Inline Filter Strip OR AI Coaching Panel */}
              <Animated.View style={[styles.aiPanel, { opacity: chromeOpacity }]}>
                {filterMode ? (
                  <View style={styles.filterPanel}>
                    <View style={styles.filterTopRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.filterTitle} numberOfLines={1}>
                          {selectedFilterId === 'ai_suggest' && aiFilter
                            ? `AI Gợi ý: ${aiFilter.name}`
                            : selectedPreset?.isSkillStyle
                              ? `Style: ${activeFilterLabel}`
                              : `Bộ lọc: ${activeFilterLabel}`}
                        </Text>
                        <Text style={styles.filterSub} numberOfLines={2}>
                          {activeEditTip
                            ? activeEditTip
                            : 'Chọn màu có sẵn hoặc dùng màu AI gợi ý riêng cho ảnh'}
                        </Text>
                      </View>
                      {!isNeutralFilter && (
                        <View style={styles.intensityRow}>
                          {[0.5, 0.8, 1].map((lvl) => {
                            const activeLvl = Math.abs(filterIntensity - lvl) < 0.05;
                            return (
                              <Pressable
                                key={lvl}
                                style={[styles.intensityBtn, activeLvl && styles.intensityBtnActive]}
                                onPress={() => setFilterIntensity(lvl)}
                              >
                                <Text
                                  style={[
                                    styles.intensityText,
                                    activeLvl && styles.intensityTextActive,
                                  ]}
                                >
                                  {Math.round(lvl * 100)}%
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      )}
                    </View>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.filterStrip}
                    >
                      {/* AI Recommended Filter Card */}
                      <Pressable
                        style={[
                          styles.filterChip,
                          styles.filterChipAi,
                          selectedFilterId === 'ai_suggest' && styles.filterChipSelectedAi,
                        ]}
                        onPress={() => {
                          if (!aiFilter) {
                            onAnalyzeDraft(activeDraft);
                          }
                          setSelectedFilterId('ai_suggest');
                        }}
                      >
                        <View style={styles.filterThumbBox}>
                          {aiFilter && filterThumbMap[activeDraft.id] ? (
                            <FilteredPhotoView
                              uri={filterThumbMap[activeDraft.id]}
                              width={56}
                              height={56}
                              colorMatrix={buildColorMatrix(aiFilter)}
                            />
                          ) : (
                            <Image
                              source={{ uri: filterThumbMap[activeDraft.id] ?? activeDraft.uri }}
                              style={styles.filterThumbImg}
                              resizeMode="cover"
                            />
                          )}
                          <View style={styles.aiThumbBadge}>
                            {isAnalyzing ? (
                              <ActivityIndicator size="small" color="#111114" />
                            ) : (
                              <Ionicons name="sparkles" size={11} color="#111114" />
                            )}
                          </View>
                        </View>
                        <Text
                          style={[
                            styles.filterChipLabel,
                            selectedFilterId === 'ai_suggest' && { color: '#5EEAD4' },
                          ]}
                          numberOfLines={1}
                        >
                          {aiFilter ? aiFilter.name : 'AI Gợi ý'}
                        </Text>
                      </Pressable>

                      {/* Skill Styles (from JSON/backend) + Built-in Presets with Real Photo Previews */}
                      {allFilterPresets.map((preset) => {
                        const active = selectedFilterId === preset.id;
                        const thumbUri = filterThumbMap[activeDraft.id];
                        const previewMatrix =
                          preset.id === 'original' ? null : buildColorMatrix(preset.params);
                        return (
                          <Pressable
                            key={preset.id}
                            style={[styles.filterChip, active && styles.filterChipSelected]}
                            onPress={() => setSelectedFilterId(preset.id)}
                          >
                            <View style={styles.filterThumbBox}>
                              {thumbUri && previewMatrix ? (
                                <FilteredPhotoView
                                  uri={thumbUri}
                                  width={56}
                                  height={56}
                                  colorMatrix={previewMatrix}
                                />
                              ) : (
                                <Image
                                  source={{ uri: thumbUri ?? activeDraft.uri }}
                                  style={styles.filterThumbImg}
                                  resizeMode="cover"
                                />
                              )}
                            </View>
                            <Text
                              style={[
                                styles.filterChipLabel,
                                active && { color: '#F5C451' },
                              ]}
                              numberOfLines={1}
                            >
                              {preset.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : isAnalyzing ? (
                  <View style={styles.analyzingRow}>
                    <ActivityIndicator size="small" color="#F5C451" />
                    <Text style={styles.analyzingText}>AI đang chấm điểm Rubric 4 trục...</Text>
                  </View>
                ) : result ? (
                  <>
                    <Pressable
                      style={styles.resultHeader}
                      onPress={() => setPanelExpanded((v) => !v)}
                    >
                      <View style={[styles.scoreRing, { borderColor: scoreColor }]}>
                        <Text style={[styles.scoreText, { color: scoreColor }]}>
                          {result.composition_score}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.resultBadges}>
                          {tierMeta && (
                            <Text style={[styles.sourceTag, { color: tierMeta.color }]}>
                              {tierMeta.label}
                            </Text>
                          )}
                          {result.profile_name && (
                            <Text style={[styles.metaTag, { color: '#5EEAD4' }]}>
                              · {result.profile_name}
                            </Text>
                          )}
                          <Text
                            style={[
                              styles.metaTag,
                              { color: result.source === 'cloud_ai' ? '#34D399' : '#F5C451' },
                            ]}
                          >
                            {result.source === 'cloud_ai' ? '· AI' : '· Demo'}
                          </Text>
                          <Text style={styles.metaTag}>
                            {result.recommended_lens}
                            {result.recommended_aperture && result.recommended_aperture !== 'off'
                              ? ` · Xóa phông ${getApertureMeta(result.recommended_aperture).label.toLowerCase()}`
                              : ''}
                          </Text>
                        </View>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {result.scene_detected}
                        </Text>
                      </View>
                      <Ionicons
                        name={panelExpanded ? 'chevron-down' : 'chevron-up'}
                        size={20}
                        color="rgba(255,255,255,0.7)"
                      />
                    </Pressable>

                    {panelExpanded && (
                      <ScrollView
                        style={styles.resultScroll}
                        contentContainerStyle={styles.resultBody}
                        showsVerticalScrollIndicator={false}
                      >
                        {(activeDraft.onDeviceAudit ?? onDeviceAuditMap[activeDraft.id]) && (() => {
                          const detailAudit =
                            activeDraft.onDeviceAudit ?? onDeviceAuditMap[activeDraft.id];
                          return (
                            <View
                              style={[
                                styles.aneAuditPill,
                                detailAudit.hasIssue && styles.aneAuditPillWarn,
                              ]}
                            >
                              <Ionicons
                                name={
                                  detailAudit.hasIssue
                                    ? 'alert-circle-outline'
                                    : 'hardware-chip-outline'
                                }
                                size={14}
                                color={detailAudit.hasIssue ? '#FB7185' : '#34D399'}
                              />
                              <Text style={styles.aneAuditText} numberOfLines={2}>
                                Chip iPhone: {detailAudit.summary}
                              </Text>
                            </View>
                          );
                        })()}
                        {result.rubric && (
                          <RubricBreakdownCard
                            rubric={result.rubric}
                            weights={result.rubric_weights}
                            rubricNote={result.rubric_note}
                          />
                        )}
                        {result.topic_tip ? (
                          <View style={styles.tipItem}>
                            <Ionicons name="bulb-outline" size={14} color="#F5C451" />
                            <Text style={styles.tipText}>
                              <Text style={styles.tipBold}>Mẹo chủ đề: </Text>
                              {result.topic_tip}
                            </Text>
                          </View>
                        ) : null}
                        <View style={styles.tipItem}>
                          <Ionicons name="videocam-outline" size={14} color="#5EEAD4" />
                          <Text style={styles.tipText}>
                            <Text style={styles.tipBold}>Góc máy: </Text>
                            {result.angle_tip}
                          </Text>
                        </View>
                        <View style={styles.tipItem}>
                          <Ionicons name="grid-outline" size={14} color="#60A5FA" />
                          <Text style={styles.tipText}>
                            <Text style={styles.tipBold}>Bố cục: </Text>
                            {result.composition_tip}
                          </Text>
                        </View>
                        <View style={styles.tipItem}>
                          <Ionicons name="sunny-outline" size={14} color="#F5C451" />
                          <Text style={styles.tipText}>
                            <Text style={styles.tipBold}>Ánh sáng: </Text>
                            {result.lighting_note}
                          </Text>
                        </View>
                        {result.has_person && (
                          <Pressable
                            style={styles.voiceBox}
                            onPress={() => onSpeakPrompt(result.subject_voice_prompt)}
                          >
                            <Ionicons
                              name={isSpeaking ? 'volume-high' : 'mic-outline'}
                              size={15}
                              color="#F5C451"
                            />
                            <Text style={styles.voiceText}>
                              "{result.subject_voice_prompt}"
                            </Text>
                          </Pressable>
                        )}
                        <View style={styles.warnRow}>
                          <Ionicons name="warning-outline" size={14} color="#FB7185" />
                          <Text style={styles.warnText}>{result.avoid_warning}</Text>
                        </View>
                        <AIDebugCard result={result} />
                      </ScrollView>
                    )}
                  </>
                ) : (
                  <View style={{ gap: 6 }}>
                    {(activeDraft.onDeviceAudit ?? onDeviceAuditMap[activeDraft.id]) && (() => {
                      const detailAudit =
                        activeDraft.onDeviceAudit ?? onDeviceAuditMap[activeDraft.id];
                      return (
                        <View
                          style={[
                            styles.aneAuditPill,
                            detailAudit.hasIssue && styles.aneAuditPillWarn,
                          ]}
                        >
                          <Ionicons
                            name={
                              detailAudit.hasIssue
                                ? 'alert-circle-outline'
                                : 'hardware-chip-outline'
                            }
                            size={14}
                            color={detailAudit.hasIssue ? '#FB7185' : '#34D399'}
                          />
                          <Text style={styles.aneAuditText} numberOfLines={2}>
                            Audit nhanh trên chip: {detailAudit.summary}
                          </Text>
                        </View>
                      );
                    })()}
                    <Text style={styles.unscoredHint}>
                      Ảnh chưa được chấm điểm. Chạm "Chấm điểm AI" bên dưới để phân tích sâu bố cục & gợi ý lọc màu.
                    </Text>
                  </View>
                )}
              </Animated.View>

              {/* Detail Bottom Actions */}
              <Animated.View style={[styles.detailActions, { opacity: chromeOpacity }]}>
                {filterMode ? (
                  <>
                    <Pressable
                      style={styles.cancelFilterBtn}
                      onPress={() => {
                        setFilterMode(false);
                        setSelectedFilterId('original');
                      }}
                      disabled={exportingFilter}
                    >
                      <Text style={styles.cancelFilterText}>Đóng màu</Text>
                    </Pressable>

                    <Pressable
                      style={[
                        styles.saveBtn,
                        (!activeColorMatrix || exportingFilter) && { opacity: 0.55 },
                      ]}
                      onPress={handleSaveFilteredCopy}
                      disabled={!activeColorMatrix || exportingFilter}
                    >
                      {exportingFilter ? (
                        <ActivityIndicator size="small" color="#111114" />
                      ) : (
                        <Ionicons name="checkmark-done" size={18} color="#111114" />
                      )}
                      <Text style={styles.saveBtnText}>
                        {exportingFilter ? 'Đang xuất...' : 'Lưu bản màu mới'}
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      style={styles.analyzeBtn}
                      onPress={() => onAnalyzeDraft(activeDraft)}
                      disabled={isAnalyzing}
                    >
                      {isAnalyzing ? (
                        <ActivityIndicator size="small" color="#F5C451" />
                      ) : (
                        <Ionicons name="sparkles" size={18} color="#F5C451" />
                      )}
                      <Text style={styles.analyzeBtnText}>
                        {result ? 'Chấm lại AI' : 'Chấm điểm AI'}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={[styles.saveBtn, activeDraft.savedToLibrary && styles.savedBtn]}
                      onPress={() => onSaveDraftsToPhotos([activeDraft.id])}
                      disabled={isSaving || activeDraft.savedToLibrary}
                    >
                      {isSaving ? (
                        <ActivityIndicator size="small" color="#111114" />
                      ) : (
                        <Ionicons
                          name={activeDraft.savedToLibrary ? 'checkmark-circle' : 'download-outline'}
                          size={18}
                          color="#111114"
                        />
                      )}
                      <Text style={styles.saveBtnText}>
                        {activeDraft.savedToLibrary ? 'Đã lưu vào Ảnh' : 'Lưu vào Ảnh'}
                      </Text>
                    </Pressable>
                  </>
                )}
              </Animated.View>
            </SafeAreaView>

            {cropMode && (
              <CropEditorOverlay
                draft={activeDraft}
                onCancel={() => setCropMode(false)}
                onSaveCropped={async (sourceDraft, croppedUri) => {
                  const savedDraft = await onSaveFilteredDraft(
                    sourceDraft,
                    croppedUri,
                    'Cắt/Xoay',
                    false,
                  );
                  setCropMode(false);
                  setSelectedId(savedDraft.id);
                }}
              />
            )}
          </View>
        );
      })()}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  pageTitle: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '800',
  },
  pageSub: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    marginTop: 2,
  },
  headerBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  smallPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  smallPillActive: {
    backgroundColor: '#F5C451',
  },
  smallPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
    paddingBottom: 110,
  },
  tile: {
    width: TILE_SIZE,
    height: TILE_SIZE * 1.25,
    backgroundColor: '#16161C',
  },
  tileImg: {
    width: '100%',
    height: '100%',
  },
  tileWarn: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(32,12,18,0.84)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.58)',
    maxWidth: '68%',
  },
  tileWarnText: {
    color: '#FECDD3',
    fontSize: 9,
    fontWeight: '700',
  },
  tileScore: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(10,12,16,0.8)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#F5C451',
  },
  tileScoreText: {
    color: '#F5C451',
    fontSize: 10.5,
    fontWeight: '800',
  },
  tileSaved: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileCheck: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileCheckActive: {
    borderColor: '#F5C451',
    backgroundColor: '#F5C451',
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingBottom: 90,
  },
  emptyIcon: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptySub: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#F5C451',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 999,
  },
  emptyCtaText: {
    color: '#111114',
    fontSize: 14.5,
    fontWeight: '700',
  },
  batchBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 84,
    flexDirection: 'row',
    gap: 10,
  },
  batchDeleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1E161A',
    borderRadius: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.45)',
  },
  batchDeleteText: {
    color: '#FB7185',
    fontSize: 14,
    fontWeight: '700',
  },
  batchSaveBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 12,
  },
  batchSaveText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '700',
  },
  // Seamless Detail Carousel
  detailOverlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 40,
  },
  detailBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#09090B',
  },
  detailSafe: {
    flex: 1,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterCol: {
    alignItems: 'center',
  },
  detailCounter: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  swipeHint: {
    color: 'rgba(255,255,255,0.48)',
    fontSize: 10,
    marginTop: 1,
  },
  detailHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  overlayToggle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  overlayToggleActive: {
    backgroundColor: 'rgba(94,234,212,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.5)',
  },
  previewStage: {
    flex: 1,
    overflow: 'hidden',
  },
  carouselTrack: {
    flex: 1,
  },
  slot: {
    position: 'absolute',
    top: 0,
  },
  slidePage: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  detailImage: {
    width: '100%',
    height: '100%',
  },
  exactOverlayFrame: {
    position: 'absolute',
    overflow: 'hidden',
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#5EEAD4',
    borderRadius: 10,
  },
  clutterBox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#FB7185',
    backgroundColor: 'rgba(251,113,133,0.16)',
    borderRadius: 8,
    padding: 3,
  },
  clutterText: {
    color: '#FECDD3',
    fontSize: 9.5,
    fontWeight: '700',
  },
  aiPanel: {
    backgroundColor: '#14141B',
    marginHorizontal: 10,
    marginBottom: 4,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxHeight: 268,
  },
  analyzingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  analyzingText: {
    color: '#FDE68A',
    fontSize: 13.5,
    fontWeight: '600',
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  scoreRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontSize: 15,
    fontWeight: '800',
  },
  resultBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sourceTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  metaTag: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11,
    fontWeight: '600',
  },
  resultTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    marginTop: 1,
  },
  resultScroll: {
    marginTop: 8,
  },
  resultBody: {
    gap: 6,
    paddingBottom: 4,
  },
  tipItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  tipText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12.5,
    lineHeight: 17,
    flex: 1,
  },
  tipBold: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  voiceBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(245,196,81,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.32)',
    marginTop: 2,
  },
  voiceText: {
    color: '#FDE68A',
    fontSize: 12.5,
    fontStyle: 'italic',
    flex: 1,
  },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  warnText: {
    color: '#FECDD3',
    fontSize: 12,
    flex: 1,
  },
  unscoredHint: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12.5,
    textAlign: 'center',
    paddingVertical: 4,
    lineHeight: 18,
  },
  detailActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: '#09090B',
  },
  analyzeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(245,196,81,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.4)',
  },
  analyzeBtnText: {
    color: '#FDE68A',
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: '#F5C451',
  },
  savedBtn: {
    backgroundColor: '#34D399',
  },
  saveBtnText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '700',
  },
  filterToggleActive: {
    backgroundColor: 'rgba(245,196,81,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.55)',
  },
  filterPanel: {
    gap: 10,
    paddingVertical: 2,
  },
  filterTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  filterSub: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11.5,
    marginTop: 1,
  },
  intensityRow: {
    flexDirection: 'row',
    gap: 4,
  },
  intensityBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  intensityBtnActive: {
    backgroundColor: '#F5C451',
  },
  intensityText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11,
    fontWeight: '700',
  },
  intensityTextActive: {
    color: '#111114',
  },
  filterStrip: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    width: 68,
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  filterChipAi: {
    borderColor: 'rgba(94,234,212,0.4)',
    backgroundColor: 'rgba(94,234,212,0.08)',
  },
  filterChipSelected: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245,196,81,0.14)',
  },
  filterChipSelectedAi: {
    borderColor: '#5EEAD4',
    backgroundColor: 'rgba(94,234,212,0.18)',
  },
  filterThumbBox: {
    width: 56,
    height: 56,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#1E1E26',
  },
  filterThumbImg: {
    width: '100%',
    height: '100%',
  },
  aiThumbBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#5EEAD4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipLabel: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  cancelFilterBtn: {
    flex: 0.9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  cancelFilterText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  aneAuditPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(52,211,153,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.32)',
  },
  aneAuditPillWarn: {
    backgroundColor: 'rgba(251,113,133,0.12)',
    borderColor: 'rgba(251,113,133,0.42)',
  },
  aneAuditText: {
    flex: 1,
    color: '#F4F4F5',
    fontSize: 11.5,
    fontWeight: '600',
  },
});
