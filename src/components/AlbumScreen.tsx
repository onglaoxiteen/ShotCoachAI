import React, { useMemo, useRef, useState } from 'react';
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
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { DraftPhoto } from '../types';

interface AlbumScreenProps {
  drafts: DraftPhoto[];
  analyzingDraftId: string | null;
  savingIds: string[];
  isSpeaking: boolean;
  onImportFromLibrary: () => void;
  onAnalyzeDraft: (draft: DraftPhoto) => void;
  onSaveDraftsToPhotos: (ids: string[]) => void;
  onDeleteDrafts: (ids: string[]) => void;
  onSpeakPrompt: (text: string) => void;
  onGoToCamera: () => void;
  onDetailVisibilityChange: (open: boolean) => void;
}

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const GRID_GAP = 3;
const TILE_SIZE = Math.floor((SCREEN_W - GRID_GAP * 2) / 3);

interface OriginOffset {
  dx: number;
  dy: number;
}

export const AlbumScreen: React.FC<AlbumScreenProps> = ({
  drafts,
  analyzingDraftId,
  savingIds,
  isSpeaking,
  onImportFromLibrary,
  onAnalyzeDraft,
  onSaveDraftsToPhotos,
  onDeleteDrafts,
  onSpeakPrompt,
  onGoToCamera,
  onDetailVisibilityChange,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [showOverlay, setShowOverlay] = useState(true);
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });

  // Refs to measure tapped tile screen coordinates for smooth expand/collapse animation
  const tileRefs = useRef<
    Record<
      string,
      { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null
    >
  >({});
  const originRef = useRef<OriginOffset>({ dx: 0, dy: 0 });
  const isClosingRef = useRef(false);
  const gestureAxisRef = useRef<'none' | 'vertical' | 'horizontal'>('none');

  // Animation values (native driver for silky 60 FPS gestures)
  const openProgress = useRef(new Animated.Value(0)).current;
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const originX = useRef(new Animated.Value(0)).current;
  const originY = useRef(new Animated.Value(0)).current;

  const selectedIndex = useMemo(
    () => (selectedId ? drafts.findIndex((d) => d.id === selectedId) : -1),
    [drafts, selectedId],
  );
  const activeDraft = selectedIndex >= 0 ? drafts[selectedIndex] : null;

  // Keep latest navigation state in ref for PanResponder closures
  const navRef = useRef({
    drafts,
    selectedIndex,
    canPrev: false,
    canNext: false,
  });
  navRef.current = {
    drafts,
    selectedIndex,
    canPrev: selectedIndex > 0,
    canNext: selectedIndex >= 0 && selectedIndex < drafts.length - 1,
  };

  const animateOpenFromTile = (id: string) => {
    const tileView = tileRefs.current[id];
    const runOpen = (dx: number, dy: number) => {
      originRef.current = { dx, dy };
      originX.setValue(dx);
      originY.setValue(dy);
      dragX.setValue(0);
      dragY.setValue(0);
      openProgress.setValue(0);
      isClosingRef.current = false;

      setSelectedId(id);
      setPanelExpanded(true);
      onDetailVisibilityChange(true);

      Animated.spring(openProgress, {
        toValue: 1,
        friction: 9,
        tension: 92,
        useNativeDriver: true,
      }).start();
    };

    if (tileView && typeof tileView.measureInWindow === 'function') {
      tileView.measureInWindow((x, y, w, h) => {
        const dx = x + w / 2 - SCREEN_W / 2;
        const dy = y + h / 2 - SCREEN_H * 0.42;
        runOpen(dx, dy);
      });
    } else {
      runOpen(0, 60);
    }
  };

  const closeDetailAnimated = (targetId?: string) => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    const idToMeasure = targetId ?? navRef.current.drafts[navRef.current.selectedIndex]?.id;
    const finish = () => {
      setSelectedId(null);
      onDetailVisibilityChange(false);
      isClosingRef.current = false;
      dragX.setValue(0);
      dragY.setValue(0);
    };

    const runClose = (dx: number, dy: number) => {
      originX.setValue(dx);
      originY.setValue(dy);
      Animated.parallel([
        Animated.timing(openProgress, {
          toValue: 0,
          duration: 210,
          useNativeDriver: true,
        }),
        Animated.timing(dragX, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(dragY, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(() => finish());
    };

    const tileView = idToMeasure ? tileRefs.current[idToMeasure] : null;
    if (tileView && typeof tileView.measureInWindow === 'function') {
      tileView.measureInWindow((x, y, w, h) => {
        if (w === 0 && h === 0) {
          runClose(originRef.current.dx, originRef.current.dy);
          return;
        }
        runClose(x + w / 2 - SCREEN_W / 2, y + h / 2 - SCREEN_H * 0.42);
      });
    } else {
      runClose(originRef.current.dx, originRef.current.dy);
    }
  };

  const switchPhotoAnimated = (direction: 'next' | 'prev') => {
    const { drafts: list, selectedIndex: idx } = navRef.current;
    const targetIdx = direction === 'next' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= list.length) {
      Animated.spring(dragX, {
        toValue: 0,
        friction: 7,
        tension: 120,
        useNativeDriver: true,
      }).start();
      return;
    }

    const outTo = direction === 'next' ? -SCREEN_W : SCREEN_W;
    const enterFrom = direction === 'next' ? SCREEN_W * 0.42 : -SCREEN_W * 0.42;
    const nextId = list[targetIdx].id;

    Animated.timing(dragX, {
      toValue: outTo,
      duration: 150,
      useNativeDriver: true,
    }).start(() => {
      setSelectedId(nextId);
      dragX.setValue(enterFrom);
      Animated.spring(dragX, {
        toValue: 0,
        friction: 9,
        tension: 110,
        useNativeDriver: true,
      }).start();
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) => {
          if (isClosingRef.current) return false;
          // Engage cleanly for intentional horizontal swipe OR downward swipe
          const horizontal = Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.15;
          const verticalDown = g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15;
          return horizontal || verticalDown;
        },
        onPanResponderGrant: () => {
          gestureAxisRef.current = 'none';
        },
        onPanResponderMove: (_evt, g) => {
          if (gestureAxisRef.current === 'none') {
            if (Math.abs(g.dy) > Math.abs(g.dx) && g.dy > 0) {
              gestureAxisRef.current = 'vertical';
            } else {
              gestureAxisRef.current = 'horizontal';
            }
          }

          if (gestureAxisRef.current === 'vertical') {
            dragY.setValue(Math.max(0, g.dy));
            dragX.setValue(g.dx * 0.35);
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
              Animated.parallel([
                Animated.spring(dragX, { toValue: 0, friction: 8, tension: 110, useNativeDriver: true }),
                Animated.spring(dragY, { toValue: 0, friction: 8, tension: 110, useNativeDriver: true }),
              ]).start();
            }
            return;
          }

          // Horizontal swipe prev/next
          if (g.dx < -65 || g.vx < -0.45) {
            switchPhotoAnimated('next');
          } else if (g.dx > 65 || g.vx > 0.45) {
            switchPhotoAnimated('prev');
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

  const handlePreviewLayout = (e: LayoutChangeEvent) => {
    setPreviewSize({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
  };

  // Interpolated transforms for open/close + interactive swipe-down shrink
  const dragDismissScale = dragY.interpolate({
    inputRange: [0, 320],
    outputRange: [1, 0.7],
    extrapolate: 'clamp',
  });
  const dragBackdropOpacity = dragY.interpolate({
    inputRange: [0, 260],
    outputRange: [1, 0.12],
    extrapolate: 'clamp',
  });
  const backdropOpacity = Animated.multiply(openProgress, dragBackdropOpacity);

  const stageOpenScale = openProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.34, 1],
  });
  const stageTranslateX = Animated.add(
    originX.interpolate({
      inputRange: [-SCREEN_W, SCREEN_W],
      outputRange: [-SCREEN_W, SCREEN_W],
    }),
    0,
  );
  const openOffsetX = openProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const openOffsetY = openProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const combinedTranslateX = Animated.add(
    Animated.multiply(stageTranslateX, openOffsetX),
    dragX,
  );
  const combinedTranslateY = Animated.add(
    Animated.multiply(originY, openOffsetY),
    dragY,
  );
  const combinedScale = Animated.multiply(stageOpenScale, dragDismissScale);

  const chromeOpacity = Animated.multiply(
    openProgress.interpolate({
      inputRange: [0, 0.45, 1],
      outputRange: [0, 0, 1],
    }),
    dragY.interpolate({
      inputRange: [0, 120],
      outputRange: [1, 0],
      extrapolate: 'clamp',
    }),
  );

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      {/* GRID VIEW (always mounted underneath for silky zoom-out reveal!) */}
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
            const isHiddenOrigin = activeDraft?.id === draft.id;
            return (
              <View
                key={draft.id}
                ref={(el) => {
                  tileRefs.current[draft.id] = el;
                }}
                collapsable={false}
              >
                <Pressable
                  style={[styles.tile, isHiddenOrigin && { opacity: 0.18 }]}
                  onPress={() =>
                    selectMode ? toggleCheck(draft.id) : animateOpenFromTile(draft.id)
                  }
                >
                  <Image source={{ uri: draft.uri }} style={styles.tileImg} />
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
              </View>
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

      {/* ANIMATED INLINE DETAIL OVERLAY (Swipe down to close · Swipe left/right to browse) */}
      {activeDraft && (() => {
        const result = activeDraft.aiResult ?? null;
        const isAnalyzing = analyzingDraftId === activeDraft.id;
        const isSaving = savingIds.includes(activeDraft.id);
        const scoreColor = result
          ? result.composition_score >= 80
            ? '#34D399'
            : result.composition_score >= 65
              ? '#F5C451'
              : '#FB7185'
          : '#F5C451';

        return (
          <View style={styles.detailOverlayRoot}>
            <Animated.View style={[styles.detailBackdrop, { opacity: backdropOpacity }]} />

            <SafeAreaView edges={['top', 'bottom']} style={styles.detailSafe}>
              {/* Header */}
              <Animated.View style={[styles.detailHeader, { opacity: chromeOpacity }]}>
                <Pressable style={styles.headerIconBtn} onPress={() => closeDetailAnimated()}>
                  <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
                </Pressable>
                <View style={styles.counterCol}>
                  <Text style={styles.detailCounter}>
                    {selectedIndex + 1} / {drafts.length}
                  </Text>
                  <Text style={styles.swipeHint}>Vuốt xuống để đóng · Vuốt ngang chuyển ảnh</Text>
                </View>
                <View style={styles.detailHeaderRight}>
                  {result && (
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

              {/* Gesture-driven Photo Stage */}
              <View
                style={styles.previewStage}
                onLayout={handlePreviewLayout}
                {...panResponder.panHandlers}
              >
                <Animated.View
                  style={[
                    styles.animatedPhotoWrap,
                    {
                      transform: [
                        { translateX: combinedTranslateX },
                        { translateY: combinedTranslateY },
                        { scale: combinedScale },
                      ],
                    },
                  ]}
                >
                  <Image
                    source={{ uri: activeDraft.uri }}
                    style={styles.detailImage}
                    resizeMode="contain"
                  />

                  {result && showOverlay && previewSize.width > 0 && previewSize.height > 0 && (
                    <View pointerEvents="none" style={styles.overlayLayer}>
                      {result.clutter_boxes.map((box, idx) => (
                        <View
                          key={idx}
                          style={[
                            styles.clutterBox,
                            {
                              left: (box.xmin / 1000) * previewSize.width,
                              top: (box.ymin / 1000) * previewSize.height,
                              width: ((box.xmax - box.xmin) / 1000) * previewSize.width,
                              height: ((box.ymax - box.ymin) / 1000) * previewSize.height,
                            },
                          ]}
                        >
                          <Text style={styles.clutterText}>{box.label || 'Rìa rối'}</Text>
                        </View>
                      ))}
                      <View
                        style={[
                          styles.cropBox,
                          {
                            left: (result.best_crop.xmin / 1000) * previewSize.width,
                            top: (result.best_crop.ymin / 1000) * previewSize.height,
                            width:
                              ((result.best_crop.xmax - result.best_crop.xmin) / 1000) *
                              previewSize.width,
                            height:
                              ((result.best_crop.ymax - result.best_crop.ymin) / 1000) *
                              previewSize.height,
                          },
                        ]}
                      />
                    </View>
                  )}
                </Animated.View>
              </View>

              {/* Inline AI Coaching Panel */}
              <Animated.View style={[styles.aiPanel, { opacity: chromeOpacity }]}>
                {isAnalyzing ? (
                  <View style={styles.analyzingRow}>
                    <ActivityIndicator size="small" color="#F5C451" />
                    <Text style={styles.analyzingText}>AI đang chấm điểm & phân tích bố cục...</Text>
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
                          <Text
                            style={[
                              styles.sourceTag,
                              { color: result.source === 'cloud_ai' ? '#34D399' : '#F5C451' },
                            ]}
                          >
                            {result.source === 'cloud_ai' ? '● Cloud AI thật' : '● Thử nghiệm'}
                          </Text>
                          <Text style={styles.metaTag}>
                            {result.recommended_lens} · {result.recommended_zoom.toFixed(1)}x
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
                      </ScrollView>
                    )}
                  </>
                ) : (
                  <Text style={styles.unscoredHint}>
                    Chạm "Chấm điểm AI" bên dưới để xem điểm bố cục, vùng cần tránh và gợi ý.
                  </Text>
                )}
              </Animated.View>

              {/* Detail Bottom Actions */}
              <Animated.View style={[styles.detailActions, { opacity: chromeOpacity }]}>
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
              </Animated.View>
            </SafeAreaView>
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
  // Animated Detail Overlay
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
    justifyContent: 'center',
  },
  animatedPhotoWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  detailImage: {
    width: '100%',
    height: '100%',
  },
  overlayLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#5EEAD4',
    borderRadius: 12,
  },
  clutterBox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#FB7185',
    backgroundColor: 'rgba(251,113,133,0.14)',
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
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxHeight: 230,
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
});
