import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { NormalizedBox } from '../types';

/** Compact viewfinder icon: 4 corner brackets + diagonal drag dots representing subject selection. */
export const SubjectSelectIcon: React.FC<{
  size?: number;
  color?: string;
  active?: boolean;
}> = ({ size = 18, color = '#FFFFFF', active = false }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M4 9V5.5C4 4.67 4.67 4 5.5 4H9M15 4H18.5C19.33 4 20 4.67 20 5.5V9M20 15V18.5C20 19.33 19.33 20 18.5 20H15M9 20H5.5C4.67 20 4 19.33 4 18.5V15"
      stroke={color}
      strokeWidth={active ? 2.2 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Line
      x1={8}
      y1={8}
      x2={16}
      y2={16}
      stroke={color}
      strokeWidth={1.6}
      strokeDasharray="2.5,2.5"
      strokeLinecap="round"
      opacity={active ? 0.95 : 0.78}
    />
    <Circle cx={8} cy={8} r={2} fill={color} />
    <Circle cx={16} cy={16} r={2} fill={color} />
  </Svg>
);

interface SubjectDrawOverlayProps {
  width: number;
  height: number;
  /** True when user toggled "Khoanh chủ thể" mode to draw a diagonal rectangle. */
  drawingEnabled: boolean;
  /** Committed normalized [0..1000] subject box drawn by the user. */
  lockedBox: NormalizedBox | null;
  /** Optional real-time box returned by Apple Vision VNTrackObjectRequest (25fps). */
  trackedBox?: NormalizedBox | null;
  /** Whether tracking is powered by native Apple Vision ANE. */
  isNativeTracking?: boolean;
  onBoxCommitted: (box: NormalizedBox) => void;
  onClearBox: () => void;
  onCancelDraw: () => void;
}

interface PixelDrag {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function buildCornerBracketsPath(
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
): string {
  const a = Math.max(6, Math.min(arm, w * 0.32, h * 0.32));
  const x2 = x + w;
  const y2 = y + h;
  return [
    `M ${x} ${y + a} L ${x} ${y} L ${x + a} ${y}`,
    `M ${x2 - a} ${y} L ${x2} ${y} L ${x2} ${y + a}`,
    `M ${x} ${y2 - a} L ${x} ${y2} L ${x + a} ${y2}`,
    `M ${x2 - a} ${y2} L ${x2} ${y2} L ${x2} ${y2 - a}`,
  ].join(' ');
}

export const SubjectDrawOverlay: React.FC<SubjectDrawOverlayProps> = ({
  width,
  height,
  drawingEnabled,
  lockedBox,
  trackedBox = null,
  isNativeTracking = false,
  onBoxCommitted,
  onClearBox,
  onCancelDraw,
}) => {
  const [drag, setDrag] = useState<PixelDrag | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };
  const onCommitRef = useRef(onBoxCommitted);
  onCommitRef.current = onBoxCommitted;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { width: w, height: h } = sizeRef.current;
          const x = clamp(evt.nativeEvent.locationX, 0, Math.max(1, w));
          const y = clamp(evt.nativeEvent.locationY, 0, Math.max(1, h));
          startRef.current = { x, y };
          setDrag({ x0: x, y0: y, x1: x, y1: y });
        },
        onPanResponderMove: (evt) => {
          if (!startRef.current) return;
          const { width: w, height: h } = sizeRef.current;
          const x = clamp(evt.nativeEvent.locationX, 0, Math.max(1, w));
          const y = clamp(evt.nativeEvent.locationY, 0, Math.max(1, h));
          setDrag({
            x0: startRef.current.x,
            y0: startRef.current.y,
            x1: x,
            y1: y,
          });
        },
        onPanResponderRelease: (evt) => {
          const start = startRef.current;
          startRef.current = null;
          setDrag(null);
          if (!start) return;
          const { width: w, height: h } = sizeRef.current;
          if (w <= 10 || h <= 10) return;

          const endX = clamp(evt.nativeEvent.locationX, 0, w);
          const endY = clamp(evt.nativeEvent.locationY, 0, h);
          const minX = Math.min(start.x, endX);
          const maxX = Math.max(start.x, endX);
          const minY = Math.min(start.y, endY);
          const maxY = Math.max(start.y, endY);

          if (maxX - minX < 24 || maxY - minY < 24) {
            return;
          }

          const normalized: NormalizedBox = {
            xmin: Math.round((minX / w) * 1000),
            ymin: Math.round((minY / h) * 1000),
            xmax: Math.round((maxX / w) * 1000),
            ymax: Math.round((maxY / h) * 1000),
          };
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          onCommitRef.current(normalized);
        },
        onPanResponderTerminate: () => {
          startRef.current = null;
          setDrag(null);
        },
      }),
    [],
  );

  if (width <= 0 || height <= 0) {
    return null;
  }

  const displayBox = lockedBox ? trackedBox ?? lockedBox : null;
  const activeRect = drag
    ? {
        x: Math.min(drag.x0, drag.x1),
        y: Math.min(drag.y0, drag.y1),
        w: Math.abs(drag.x1 - drag.x0),
        h: Math.abs(drag.y1 - drag.y0),
      }
    : null;

  const lockedRect = displayBox
    ? {
        x: (displayBox.xmin / 1000) * width,
        y: (displayBox.ymin / 1000) * height,
        w: Math.max(20, ((displayBox.xmax - displayBox.xmin) / 1000) * width),
        h: Math.max(20, ((displayBox.ymax - displayBox.ymin) / 1000) * height),
      }
    : null;

  const badgeTop = lockedRect ? Math.max(8, lockedRect.y - 28) : 0;
  const badgeLeft = lockedRect ? clamp(lockedRect.x, 8, Math.max(8, width - 132)) : 0;

  return (
    <View pointerEvents={drawingEnabled ? 'auto' : 'box-none'} style={styles.root}>
      {/* SVG rendering for locked or live-dragged diagonal rectangle */}
      {(activeRect || lockedRect) && (
        <Svg
          pointerEvents="none"
          width={width}
          height={height}
          style={StyleSheet.absoluteFill}
        >
          {activeRect && activeRect.w > 4 && activeRect.h > 4 && (
            <>
              <Rect
                x={activeRect.x}
                y={activeRect.y}
                width={activeRect.w}
                height={activeRect.h}
                rx={6}
                ry={6}
                fill="rgba(245,196,81,0.14)"
                stroke="#F5C451"
                strokeWidth={1.6}
                strokeDasharray="6,4"
              />
              {drag && (
                <Line
                  x1={drag.x0}
                  y1={drag.y0}
                  x2={drag.x1}
                  y2={drag.y1}
                  stroke="rgba(245,196,81,0.55)"
                  strokeWidth={1.1}
                  strokeDasharray="3,3"
                />
              )}
              <Path
                d={buildCornerBracketsPath(
                  activeRect.x,
                  activeRect.y,
                  activeRect.w,
                  activeRect.h,
                  20,
                )}
                stroke="#FDE68A"
                strokeWidth={2.8}
                strokeLinecap="round"
                fill="none"
              />
            </>
          )}

          {!activeRect && lockedRect && (
            <>
              <Rect
                x={lockedRect.x}
                y={lockedRect.y}
                width={lockedRect.w}
                height={lockedRect.h}
                rx={8}
                ry={8}
                fill="rgba(245,196,81,0.06)"
                stroke="rgba(245,196,81,0.52)"
                strokeWidth={1.2}
                strokeDasharray="5,4"
              />
              <Path
                d={buildCornerBracketsPath(
                  lockedRect.x,
                  lockedRect.y,
                  lockedRect.w,
                  lockedRect.h,
                  22,
                )}
                stroke="#F5C451"
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            </>
          )}
        </Svg>
      )}

      {/* Touch capture plane active only when user enabled draw mode */}
      {drawingEnabled && (
        <View style={styles.drawCaptureLayer} {...panResponder.panHandlers} />
      )}

      {/* Top instruction pill while drawing */}
      {drawingEnabled && (
        <View pointerEvents="box-none" style={styles.hintWrap}>
          <Pressable style={styles.hintPill} onPress={onCancelDraw}>
            <Ionicons name="scan-outline" size={14} color="#F5C451" />
            <Text style={styles.hintText}>
              Kéo 1 đường chéo quanh chủ thể
            </Text>
            <Ionicons name="close-circle" size={15} color="rgba(255,255,255,0.7)" />
          </Pressable>
        </View>
      )}

      {/* Locked subject badge + clear button */}
      {!drawingEnabled && lockedRect && (
        <View
          pointerEvents="box-none"
          style={[
            styles.lockedBadgeWrap,
            {
              top: badgeTop,
              left: badgeLeft,
            },
          ]}
        >
          <View style={styles.lockedBadge}>
            <View
              style={[
                styles.lockedDot,
                { backgroundColor: isNativeTracking && trackedBox ? '#34D399' : '#F5C451' },
              ]}
            />
            <Text style={styles.lockedText}>
              {isNativeTracking && trackedBox ? 'Chủ thể · ANE' : 'Chủ thể'}
            </Text>
            <Pressable
              hitSlop={8}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onClearBox();
              }}
            >
              <Ionicons name="close" size={13} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      )}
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
    zIndex: 8,
  },
  drawCaptureLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(9,9,11,0.14)',
  },
  hintWrap: {
    position: 'absolute',
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.84)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.65)',
  },
  hintText: {
    color: '#FEF3C7',
    fontSize: 12,
    fontWeight: '600',
  },
  lockedBadgeWrap: {
    position: 'absolute',
    zIndex: 12,
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.6)',
  },
  lockedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  lockedText: {
    color: '#FDE68A',
    fontSize: 10.5,
    fontWeight: '700',
  },
});
