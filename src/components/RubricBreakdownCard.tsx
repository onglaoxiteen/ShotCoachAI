import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RubricBreakdown } from '../types';

interface RubricBreakdownCardProps {
  rubric: RubricBreakdown;
  weights?: RubricBreakdown;
  rubricNote?: string;
}

function barColor(score: number): string {
  if (score >= 21) return '#34D399';
  if (score >= 17) return '#5EEAD4';
  if (score >= 13) return '#F5C451';
  return '#FB7185';
}

const AXES: { key: keyof RubricBreakdown; label: string }[] = [
  { key: 'composition', label: 'Bố cục' },
  { key: 'background_clean', label: 'Hậu cảnh' },
  { key: 'lighting', label: 'Ánh sáng' },
  { key: 'angle_pose', label: 'Góc & dáng' },
];

export const RubricBreakdownCard: React.FC<RubricBreakdownCardProps> = ({
  rubric,
  weights,
  rubricNote,
}) => {
  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {AXES.map((axis) => {
          const val = rubric[axis.key];
          const w = weights?.[axis.key];
          const pct = Math.max(0, Math.min(100, (val / 25) * 100));
          const color = barColor(val);
          return (
            <View key={axis.key} style={styles.item}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>
                  {axis.label}
                  {typeof w === 'number' ? ` (${w}%)` : ''}
                </Text>
                <Text style={[styles.score, { color }]}>{val}/25</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
              </View>
            </View>
          );
        })}
      </View>
      {rubricNote ? <Text style={styles.note}>{rubricNote}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 6,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 6,
    columnGap: 10,
  },
  item: {
    width: '47%',
    gap: 3,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  score: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
  note: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11.5,
    lineHeight: 15.5,
  },
});
