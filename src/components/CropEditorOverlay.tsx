import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { FlipType, ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { DraftPhoto, NormalizedBox } from '../types';

export type CropRatioId = 'free' | 'ai' | 'original' | '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CropEditorOverlayProps {
  draft: DraftPhoto;
  onCancel: () => void;
  onSaveCropped: (sourceDraft: DraftPhoto, croppedTempUri: string) => Promise<void>;
}

const MIN_SIZE = 54;
const HANDLE_HIT = 30;

const RATIO_ITEMS: { id: CropRatioId; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Tự do', ratio: null },
  { id: 'ai', label: 'Theo AI', ratio: null },
  { id: 'original', label: 'Gốc', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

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

function fitRatioBox(stageW: number, stageH: number, ratio: number): CropRect {
  let w = stageW * 0.86;
  let h = w / ratio;
  if (h > stageH * 0.86) {
    h = stageH * 0.86;
    w = h * ratio;
  }
  return {
    x: (stageW - w) / 2,
    y: (stageH - h) / 2,
    w,
    h,
  };
}

function aiBoxToCropRect(box: NormalizedBox, stageW: number, stageH: number): CropRect {
  const x = (box.xmin / 1000) * stageW;
  const y = (box.ymin / 1000) * stageH;
  const w = Math.max(MIN_SIZE, ((box.xmax - box.xmin) / 1000) * stageW);
  const h = Math.max(MIN_SIZE, ((box.ymax - box.ymin) / 1000) * stageH);
  return {
    x: Math.max(0, Math.min(stageW - w, x)),
    y: Math.max(0, Math.min(stageH - h, y)),
    w: Math.min(stageW, w),
    h: Math.min(stageH, h),
  };
}

type DragMode = 'none' | 'move' | 'tl' | 'tr' | 'bl' | 'br';

export const CropEditorOverlay: React.FC<CropEditorOverlayProps> = ({
  draft,
  onCancel,
  onSaveCropped,
}) => {
  const [workingUri, setWorkingUri] = useState(draft.uri);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [ratioId, setRatioId] = useState<CropRatioId>('free');
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, w: 0, h: 0 });
  const [transforming, setTransforming] = useState(false);
  const [saving, setSaving] = useState(false);

  const aiBestCrop = draft.aiResult?.best_crop ?? null;

  // Bake any EXIF orientation into pixels once on mount and get exact ImageManipulator dimensions
  useEffect(() => {
    let cancelled = false;
    setTransforming(true);
    ImageManipulator.manipulate(draft.uri)
      .renderAsync()
      .then((rendered) =>
        rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.96 }),
      )
      .then((saved) => {
        if (cancelled) return;
        setWorkingUri(saved.uri);
        setImgSize({ w: saved.width, h: saved.height });
        setCrop({ x: 0, y: 0, w: 0, h: 0 });
      })
      .catch(() => {
        // Fallback: Image.onLoad will still populate imgSize
      })
      .finally(() => {
        if (!cancelled) setTransforming(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draft.uri]);

  const rect = useMemo(
    () =>
      getContainedRect(
        stageSize.width,
        stageSize.height,
        imgSize.w || 3,
        imgSize.h || 4,
      ),
    [imgSize.h, imgSize.w, stageSize.height, stageSize.width],
  );

  const lockedRatio = useMemo(() => {
    if (ratioId === 'free' || ratioId === 'ai') return null;
    if (ratioId === 'original') {
      return imgSize.w > 0 && imgSize.h > 0 ? imgSize.w / imgSize.h : null;
    }
    return RATIO_ITEMS.find((r) => r.id === ratioId)?.ratio ?? null;
  }, [imgSize.h, imgSize.w, ratioId]);

  // Initialize & clamp crop rectangle strictly inside rect when image & stage dimensions are ready
  useEffect(() => {
    if (rect.width <= 0 || rect.height <= 0 || imgSize.w <= 0) return;
    setCrop((prev) => {
      if (prev.w >= MIN_SIZE && prev.h >= MIN_SIZE) {
        const w = Math.min(prev.w, rect.width);
        const h = Math.min(prev.h, rect.height);
        const x = Math.max(0, Math.min(rect.width - w, prev.x));
        const y = Math.max(0, Math.min(rect.height - h, prev.y));
        return { x, y, w, h };
      }
      return {
        x: rect.width * 0.08,
        y: rect.height * 0.08,
        w: rect.width * 0.84,
        h: rect.height * 0.84,
      };
    });
  }, [imgSize.w, rect.height, rect.width]);

  const dragRef = useRef<{
    mode: DragMode;
    start: CropRect;
    rectW: number;
    rectH: number;
    lockedRatio: number | null;
  }>({
    mode: 'none',
    start: { x: 0, y: 0, w: 0, h: 0 },
    rectW: 0,
    rectH: 0,
    lockedRatio: null,
  });

  const latestRef = useRef({ crop, rect, lockedRatio });
  latestRef.current = { crop, rect, lockedRatio };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { crop: c, rect: r, lockedRatio: lr } = latestRef.current;
          const lx = evt.nativeEvent.locationX;
          const ly = evt.nativeEvent.locationY;

          const corners: { mode: DragMode; cx: number; cy: number }[] = [
            { mode: 'tl', cx: c.x, cy: c.y },
            { mode: 'tr', cx: c.x + c.w, cy: c.y },
            { mode: 'bl', cx: c.x, cy: c.y + c.h },
            { mode: 'br', cx: c.x + c.w, cy: c.y + c.h },
          ];
          let chosen: DragMode = 'none';
          let bestDist = HANDLE_HIT;
          for (const item of corners) {
            const d = Math.hypot(lx - item.cx, ly - item.cy);
            if (d <= bestDist) {
              bestDist = d;
              chosen = item.mode;
            }
          }
          if (
            chosen === 'none' &&
            lx >= c.x &&
            lx <= c.x + c.w &&
            ly >= c.y &&
            ly <= c.y + c.h
          ) {
            chosen = 'move';
          }

          dragRef.current = {
            mode: chosen,
            start: { ...c },
            rectW: r.width,
            rectH: r.height,
            lockedRatio: lr,
          };
        },
        onPanResponderMove: (_evt, g) => {
          const { mode, start, rectW, rectH, lockedRatio: lr } = dragRef.current;
          if (mode === 'none' || rectW <= 0 || rectH <= 0) return;

          if (mode === 'move') {
            const nx = Math.max(0, Math.min(rectW - start.w, start.x + g.dx));
            const ny = Math.max(0, Math.min(rectH - start.h, start.y + g.dy));
            setCrop({ x: nx, y: ny, w: start.w, h: start.h });
            return;
          }

          const rightEdge = start.x + start.w;
          const bottomEdge = start.y + start.h;

          let nx = start.x;
          let ny = start.y;
          let nw = start.w;
          let nh = start.h;

          if (mode === 'br') {
            nw = Math.max(MIN_SIZE, Math.min(rectW - start.x, start.w + g.dx));
            nh = Math.max(MIN_SIZE, Math.min(rectH - start.y, start.h + g.dy));
            if (lr) {
              nh = nw / lr;
              if (start.y + nh > rectH) {
                nh = rectH - start.y;
                nw = nh * lr;
              }
            }
          } else if (mode === 'bl') {
            const candX = Math.max(0, Math.min(rightEdge - MIN_SIZE, start.x + g.dx));
            nw = rightEdge - candX;
            nh = Math.max(MIN_SIZE, Math.min(rectH - start.y, start.h + g.dy));
            if (lr) {
              nh = nw / lr;
              if (start.y + nh > rectH) {
                nh = rectH - start.y;
                nw = nh * lr;
              }
            }
            nx = rightEdge - nw;
          } else if (mode === 'tr') {
            nw = Math.max(MIN_SIZE, Math.min(rectW - start.x, start.w + g.dx));
            const candY = Math.max(0, Math.min(bottomEdge - MIN_SIZE, start.y + g.dy));
            nh = bottomEdge - candY;
            if (lr) {
              nh = nw / lr;
              if (bottomEdge - nh < 0) {
                nh = bottomEdge;
                nw = nh * lr;
              }
            }
            ny = bottomEdge - nh;
          } else if (mode === 'tl') {
            const candX = Math.max(0, Math.min(rightEdge - MIN_SIZE, start.x + g.dx));
            const candY = Math.max(0, Math.min(bottomEdge - MIN_SIZE, start.y + g.dy));
            nw = rightEdge - candX;
            nh = bottomEdge - candY;
            if (lr) {
              nh = nw / lr;
              if (bottomEdge - nh < 0) {
                nh = bottomEdge;
                nw = nh * lr;
              }
            }
            nx = rightEdge - nw;
            ny = bottomEdge - nh;
          }

          if (nw >= MIN_SIZE && nh >= MIN_SIZE) {
            setCrop({ x: nx, y: ny, w: nw, h: nh });
          }
        },
      }),
    [],
  );

  const applyRatioPreset = (nextId: CropRatioId) => {
    setRatioId(nextId);
    if (rect.width <= 0 || rect.height <= 0) return;

    if (nextId === 'free') return;
    if (nextId === 'ai' && aiBestCrop) {
      setCrop(aiBoxToCropRect(aiBestCrop, rect.width, rect.height));
      return;
    }
    const targetRatio =
      nextId === 'original'
        ? imgSize.w > 0 && imgSize.h > 0
          ? imgSize.w / imgSize.h
          : 3 / 4
        : RATIO_ITEMS.find((r) => r.id === nextId)?.ratio ?? 3 / 4;
    setCrop(fitRatioBox(rect.width, rect.height, targetRatio));
  };

  const applyInstantTransform = useCallback(
    async (action: 'rot_left' | 'rot_right' | 'flip_h' | 'flip_v') => {
      if (transforming || saving) return;
      setTransforming(true);
      try {
        const ctx = ImageManipulator.manipulate(workingUri);
        if (action === 'rot_left') ctx.rotate(-90);
        else if (action === 'rot_right') ctx.rotate(90);
        else if (action === 'flip_h') ctx.flip(FlipType.Horizontal);
        else if (action === 'flip_v') ctx.flip(FlipType.Vertical);

        const rendered = await ctx.renderAsync();
        const saved = await rendered.saveAsync({
          format: SaveFormat.JPEG,
          compress: 0.94,
        });
        setWorkingUri(saved.uri);
        setImgSize({ w: saved.width, h: saved.height });
        // Reset crop to full clean bounds on transformed image
        setRatioId('free');
        setCrop({ x: 0, y: 0, w: 0, h: 0 });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể xoay/lật ảnh.';
        Alert.alert('Lỗi xử lý ảnh', msg);
      } finally {
        setTransforming(false);
      }
    },
    [saving, transforming, workingUri],
  );

  const handleReset = () => {
    setWorkingUri(draft.uri);
    setRatioId('free');
    setCrop({ x: 0, y: 0, w: 0, h: 0 });
  };

  const handleSave = async () => {
    if (saving || transforming || rect.width <= 0 || rect.height <= 0 || imgSize.w <= 0) return;
    setSaving(true);
    try {
      const scaleX = imgSize.w / rect.width;
      const scaleY = imgSize.h / rect.height;

      const originX = Math.max(0, Math.min(imgSize.w - 20, Math.round(crop.x * scaleX)));
      const originY = Math.max(0, Math.min(imgSize.h - 20, Math.round(crop.y * scaleY)));
      const width = Math.max(20, Math.min(imgSize.w - originX, Math.round(crop.w * scaleX)));
      const height = Math.max(20, Math.min(imgSize.h - originY, Math.round(crop.h * scaleY)));

      const ctx = ImageManipulator.manipulate(workingUri);
      ctx.crop({ originX, originY, width, height });
      const rendered = await ctx.renderAsync();
      const saved = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.92,
      });
      await onSaveCropped(draft, saved.uri);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể cắt ảnh lúc này.';
      Alert.alert('Lỗi cắt ảnh', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleStageLayout = (e: LayoutChangeEvent) => {
    setStageSize({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable style={styles.headerBtn} onPress={onCancel} disabled={saving}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
          <View style={styles.titleCol}>
            <Text style={styles.title}>Cắt · Xoay · Lật ảnh</Text>
            <Text style={styles.subtitle}>Kéo khung để di chuyển · Kéo 4 góc chỉnh cỡ</Text>
          </View>
          <Pressable style={styles.resetBtn} onPress={handleReset} disabled={transforming || saving}>
            <Text style={styles.resetText}>Đặt lại</Text>
          </Pressable>
        </View>

        {/* Interactive Image + Crop Stage */}
        <View style={styles.stage} onLayout={handleStageLayout}>
          <Image
            source={{ uri: workingUri }}
            style={styles.image}
            resizeMode="contain"
            fadeDuration={0}
            onLoad={(e) => {
              const { width, height } = e.nativeEvent.source;
              if (width > 0 && height > 0) {
                setImgSize((prev) => (prev.w > 0 && prev.h > 0 ? prev : { w: width, h: height }));
              }
            }}
          />

          {rect.width > 0 && rect.height > 0 && crop.w > 0 && (
            <View
              style={[
                styles.cropOverlay,
                {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                },
              ]}
              {...panResponder.panHandlers}
            >
              {/* 4 dark dim masks outside crop box */}
              <View
                pointerEvents="none"
                style={[styles.dim, { top: 0, left: 0, right: 0, height: crop.y }]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.dim,
                  { top: crop.y + crop.h, left: 0, right: 0, bottom: 0 },
                ]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.dim,
                  { top: crop.y, left: 0, width: crop.x, height: crop.h },
                ]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.dim,
                  {
                    top: crop.y,
                    left: crop.x + crop.w,
                    right: 0,
                    height: crop.h,
                  },
                ]}
              />

              {/* Active Crop Box */}
              <View
                pointerEvents="none"
                style={[
                  styles.cropFrame,
                  {
                    left: crop.x,
                    top: crop.y,
                    width: crop.w,
                    height: crop.h,
                  },
                ]}
              >
                {/* Rule of thirds lines */}
                <View style={[styles.gridV, { left: '33.33%' }]} />
                <View style={[styles.gridV, { left: '66.66%' }]} />
                <View style={[styles.gridH, { top: '33.33%' }]} />
                <View style={[styles.gridH, { top: '66.66%' }]} />

                {/* 4 Corner Handles */}
                <View style={[styles.corner, styles.cTL]} />
                <View style={[styles.corner, styles.cTR]} />
                <View style={[styles.corner, styles.cBL]} />
                <View style={[styles.corner, styles.cBR]} />
              </View>
            </View>
          )}

          {transforming && (
            <View style={styles.loadingMask}>
              <ActivityIndicator size="large" color="#F5C451" />
            </View>
          )}
        </View>

        {/* Bottom Controls: Rotate/Flip + Aspect Ratios + Actions */}
        <View style={styles.deck}>
          {/* Rotate & Flip Bar */}
          <View style={styles.transformRow}>
            <Pressable
              style={styles.toolBtn}
              onPress={() => applyInstantTransform('rot_left')}
              disabled={transforming || saving}
            >
              <Ionicons name="refresh-outline" size={18} color="#FFFFFF" style={{ transform: [{ scaleX: -1 }] }} />
              <Text style={styles.toolText}>Xoay -90°</Text>
            </Pressable>

            <Pressable
              style={styles.toolBtn}
              onPress={() => applyInstantTransform('rot_right')}
              disabled={transforming || saving}
            >
              <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
              <Text style={styles.toolText}>Xoay +90°</Text>
            </Pressable>

            <Pressable
              style={styles.toolBtn}
              onPress={() => applyInstantTransform('flip_h')}
              disabled={transforming || saving}
            >
              <Ionicons name="swap-horizontal-outline" size={18} color="#FFFFFF" />
              <Text style={styles.toolText}>Lật ngang</Text>
            </Pressable>

            <Pressable
              style={styles.toolBtn}
              onPress={() => applyInstantTransform('flip_v')}
              disabled={transforming || saving}
            >
              <Ionicons name="swap-vertical-outline" size={18} color="#FFFFFF" />
              <Text style={styles.toolText}>Lật dọc</Text>
            </Pressable>
          </View>

          {/* Aspect Ratio Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.ratioScroll}
            contentContainerStyle={styles.ratioRow}
          >
            {RATIO_ITEMS.map((item) => {
              if (item.id === 'ai' && !aiBestCrop) return null;
              const active = item.id === ratioId;
              return (
                <Pressable
                  key={item.id}
                  style={[
                    styles.ratioChip,
                    item.id === 'ai' && styles.ratioChipAi,
                    active && (item.id === 'ai' ? styles.ratioChipActiveAi : styles.ratioChipActive),
                  ]}
                  onPress={() => applyRatioPreset(item.id)}
                >
                  {item.id === 'ai' && (
                    <Ionicons
                      name="sparkles"
                      size={12}
                      color={active ? '#111114' : '#5EEAD4'}
                    />
                  )}
                  <Text
                    style={[
                      styles.ratioText,
                      item.id === 'ai' && { color: '#5EEAD4' },
                      active && styles.ratioTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Save / Cancel */}
          <View style={styles.actionRow}>
            <Pressable style={styles.cancelBtn} onPress={onCancel} disabled={saving}>
              <Text style={styles.cancelText}>Hủy</Text>
            </Pressable>
            <Pressable
              style={[styles.saveBtn, (saving || transforming) && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={saving || transforming}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#111114" />
              ) : (
                <Ionicons name="crop" size={18} color="#111114" />
              )}
              <Text style={styles.saveText}>
                {saving ? 'Đang cắt...' : 'Lưu bản cắt mới'}
              </Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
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
    backgroundColor: '#09090B',
    zIndex: 60,
  },
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    alignItems: 'center',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 10.5,
    marginTop: 1,
  },
  resetBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  resetText: {
    color: '#F5C451',
    fontSize: 13,
    fontWeight: '700',
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  cropOverlay: {
    position: 'absolute',
  },
  dim: {
    position: 'absolute',
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  cropFrame: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  gridV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  gridH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  corner: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: '#F5C451',
  },
  cTL: { top: -2, left: -2, borderTopWidth: 3.5, borderLeftWidth: 3.5 },
  cTR: { top: -2, right: -2, borderTopWidth: 3.5, borderRightWidth: 3.5 },
  cBL: { bottom: -2, left: -2, borderBottomWidth: 3.5, borderLeftWidth: 3.5 },
  cBR: { bottom: -2, right: -2, borderBottomWidth: 3.5, borderRightWidth: 3.5 },
  loadingMask: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deck: {
    backgroundColor: '#121218',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
  },
  transformRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    gap: 8,
  },
  toolBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  toolText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  ratioScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  ratioRow: {
    paddingHorizontal: 12,
    gap: 7,
    alignItems: 'center',
  },
  ratioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  ratioChipAi: {
    backgroundColor: 'rgba(94,234,212,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.4)',
  },
  ratioChipActive: {
    backgroundColor: '#F5C451',
  },
  ratioChipActiveAi: {
    backgroundColor: '#5EEAD4',
  },
  ratioText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '700',
  },
  ratioTextActive: {
    color: '#111114',
  },
  actionRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    gap: 10,
  },
  cancelBtn: {
    flex: 0.9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  cancelText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: '#F5C451',
  },
  saveText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '800',
  },
});
