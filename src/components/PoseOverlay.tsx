import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { PoseTemplate } from '../types';

interface PoseOverlayProps {
  pose: PoseTemplate | undefined;
  opacity: number;
  width: number;
  height: number;
  mirrored?: boolean;
}

export const PoseOverlay: React.FC<PoseOverlayProps> = ({
  pose,
  opacity,
  width,
  height,
  mirrored = false,
}) => {
  if (!pose || opacity <= 0.02 || width <= 0 || height <= 0) {
    return null;
  }

  const overlayW = Math.min(width * 0.82, height * 0.56);
  const overlayH = overlayW * 1.55;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.container,
        {
          opacity,
        },
      ]}
    >
      <View
        style={[
          {
            width: overlayW,
            height: overlayH,
          },
          mirrored && { transform: [{ scaleX: -1 }] },
        ]}
      >
        <Svg width="100%" height="100%" viewBox="0 0 100 160">
          {pose.shapes.map((shape, idx) => {
            const common = {
              stroke: '#FFFFFF',
              strokeLinecap: 'round' as const,
              strokeLinejoin: 'round' as const,
              fill: 'none',
            };
            const widthVal = shape.strokeWidth ?? 2;

            if (shape.type === 'circle' && shape.cx !== undefined && shape.cy !== undefined && shape.r !== undefined) {
              return (
                <React.Fragment key={idx}>
                  <Circle
                    cx={shape.cx}
                    cy={shape.cy}
                    r={shape.r}
                    {...common}
                    stroke="rgba(0,0,0,0.45)"
                    strokeWidth={widthVal + 1.8}
                  />
                  <Circle
                    cx={shape.cx}
                    cy={shape.cy}
                    r={shape.r}
                    {...common}
                    strokeWidth={widthVal}
                    strokeDasharray="4 2.2"
                  />
                </React.Fragment>
              );
            }

            if (
              shape.type === 'line' &&
              shape.x1 !== undefined &&
              shape.y1 !== undefined &&
              shape.x2 !== undefined &&
              shape.y2 !== undefined
            ) {
              return (
                <React.Fragment key={idx}>
                  <Line
                    x1={shape.x1}
                    y1={shape.y1}
                    x2={shape.x2}
                    y2={shape.y2}
                    {...common}
                    stroke="rgba(0,0,0,0.45)"
                    strokeWidth={widthVal + 1.6}
                  />
                  <Line
                    x1={shape.x1}
                    y1={shape.y1}
                    x2={shape.x2}
                    y2={shape.y2}
                    {...common}
                    strokeWidth={widthVal}
                    strokeDasharray="4 2.2"
                  />
                </React.Fragment>
              );
            }

            if (shape.type === 'path' && shape.d) {
              return (
                <React.Fragment key={idx}>
                  <Path
                    d={shape.d}
                    {...common}
                    stroke="rgba(0,0,0,0.45)"
                    strokeWidth={widthVal + 1.8}
                  />
                  <Path
                    d={shape.d}
                    {...common}
                    strokeWidth={widthVal}
                    strokeDasharray="4 2.2"
                  />
                </React.Fragment>
              );
            }

            return null;
          })}
        </Svg>
      </View>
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 28,
  },
});
