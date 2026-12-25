import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { GridMode } from '../types';

interface CompositionGridProps {
  mode: GridMode;
  width: number;
  height: number;
}

export const CompositionGrid: React.FC<CompositionGridProps> = ({
  mode,
  width,
  height,
}) => {
  if (mode === 'off' || width <= 0 || height <= 0) {
    return null;
  }

  const lineColor = 'rgba(255,255,255,0.34)';
  const pointColor = 'rgba(245,196,81,0.72)';

  const renderLines = () => {
    if (mode === 'thirds') {
      const x1 = width / 3;
      const x2 = (width * 2) / 3;
      const y1 = height / 3;
      const y2 = (height * 2) / 3;

      return (
        <>
          <Line x1={x1} y1={0} x2={x1} y2={height} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={x2} y1={0} x2={x2} y2={height} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={0} y1={y1} x2={width} y2={y1} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={0} y1={y2} x2={width} y2={y2} stroke={lineColor} strokeWidth={0.9} />
          <Circle cx={x1} cy={y1} r={3.5} fill={pointColor} />
          <Circle cx={x2} cy={y1} r={3.5} fill={pointColor} />
          <Circle cx={x1} cy={y2} r={3.5} fill={pointColor} />
          <Circle cx={x2} cy={y2} r={3.5} fill={pointColor} />
        </>
      );
    }

    if (mode === 'golden') {
      const phi = 0.382;
      const x1 = width * phi;
      const x2 = width * (1 - phi);
      const y1 = height * phi;
      const y2 = height * (1 - phi);

      return (
        <>
          <Line x1={x1} y1={0} x2={x1} y2={height} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={x2} y1={0} x2={x2} y2={height} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={0} y1={y1} x2={width} y2={y1} stroke={lineColor} strokeWidth={0.9} />
          <Line x1={0} y1={y2} x2={width} y2={y2} stroke={lineColor} strokeWidth={0.9} />
          <Circle cx={x1} cy={y1} r={4} stroke={pointColor} strokeWidth={1.3} fill="none" />
          <Circle cx={x2} cy={y1} r={4} stroke={pointColor} strokeWidth={1.3} fill="none" />
          <Circle cx={x1} cy={y2} r={4} stroke={pointColor} strokeWidth={1.3} fill="none" />
          <Circle cx={x2} cy={y2} r={4} stroke={pointColor} strokeWidth={1.3} fill="none" />
        </>
      );
    }

    // Diagonal / Dynamic symmetry
    return (
      <>
        <Line x1={0} y1={0} x2={width} y2={height} stroke={lineColor} strokeWidth={0.9} />
        <Line x1={width} y1={0} x2={0} y2={height} stroke={lineColor} strokeWidth={0.9} />
        <Line x1={width / 2} y1={0} x2={width / 2} y2={height} stroke="rgba(255,255,255,0.18)" strokeWidth={0.8} strokeDasharray="4 5" />
        <Line x1={0} y1={height / 2} x2={width} y2={height / 2} stroke="rgba(255,255,255,0.18)" strokeWidth={0.8} strokeDasharray="4 5" />
        <Circle cx={width / 2} cy={height / 2} r={5} stroke={pointColor} strokeWidth={1.2} fill="none" />
      </>
    );
  };

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        {renderLines()}
      </Svg>
    </View>
  );
};
