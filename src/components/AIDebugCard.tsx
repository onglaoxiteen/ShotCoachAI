import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AICoachResult } from '../types';

interface AIDebugCardProps {
  result: AICoachResult;
}

/**
 * Shared AI Debug card rendered identically in both AI Compose detail (CoachSuggestionSheet)
 * and Album photo review (AlbumScreen) so the user can inspect scoring criteria and tune skills.
 */
export const AIDebugCard: React.FC<AIDebugCardProps> = ({ result }) => {
  return (
    <View style={styles.debugCard}>
      <View style={styles.debugHeader}>
        <Ionicons name="bug-outline" size={14} color="#A78BFA" />
        <Text style={styles.debugTitle}>AI Debug · Cơ sở chấm điểm</Text>
        <Text style={styles.debugMeta}>
          {result.profile_id || 'auto'} · v{result.skills_version || 'local'}
        </Text>
      </View>

      {result.scoring_debug ? (
        <View style={styles.debugBody}>
          <View style={styles.debugRow}>
            <Text style={styles.debugKey}>Bố cục nhận diện</Text>
            <Text style={styles.debugStyleTag}>
              {result.scoring_debug.composition_style}
            </Text>
          </View>

          {result.scoring_debug.composition_reason ? (
            <Text style={styles.debugLine}>
              <Text style={styles.debugLabel}>
                • Bố cục ({result.rubric?.composition ?? '-'}/25):{' '}
              </Text>
              {result.scoring_debug.composition_reason}
            </Text>
          ) : null}

          {result.scoring_debug.background_reason ? (
            <Text style={styles.debugLine}>
              <Text style={styles.debugLabel}>
                • Hậu cảnh ({result.rubric?.background_clean ?? '-'}/25):{' '}
              </Text>
              {result.scoring_debug.background_reason}
            </Text>
          ) : null}

          {result.scoring_debug.lighting_reason ? (
            <Text style={styles.debugLine}>
              <Text style={styles.debugLabel}>
                • Ánh sáng ({result.rubric?.lighting ?? '-'}/25):{' '}
              </Text>
              {result.scoring_debug.lighting_reason}
            </Text>
          ) : null}

          {result.scoring_debug.angle_pose_reason ? (
            <Text style={styles.debugLine}>
              <Text style={styles.debugLabel}>
                • Góc & dáng ({result.rubric?.angle_pose ?? '-'}/25):{' '}
              </Text>
              {result.scoring_debug.angle_pose_reason}
            </Text>
          ) : null}

          <Text style={styles.debugLine}>
            <Text style={[styles.debugLabel, { color: '#FB7185' }]}>
              • Luật trừ cứng:{' '}
            </Text>
            {result.scoring_debug.penalties_applied}
          </Text>

          <Text style={styles.debugLine}>
            <Text style={[styles.debugLabel, { color: '#5EEAD4' }]}>
              • Lý do zoom/crop ({result.recommended_zoom.toFixed(1)}x):{' '}
            </Text>
            {result.scoring_debug.zoom_crop_reason ||
              `Khung [${result.best_crop.xmin},${result.best_crop.ymin},${result.best_crop.xmax},${result.best_crop.ymax}]`}
          </Text>
        </View>
      ) : (
        <Text style={styles.debugEmpty}>
          Bản phân tích này chưa có scoring_debug (cần deploy Worker mới hoặc bấm Chấm lại AI / Quét lại).
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  debugCard: {
    marginTop: 6,
    backgroundColor: 'rgba(17,17,24,0.9)',
    borderRadius: 14,
    padding: 11,
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.3)',
    gap: 7,
  },
  debugHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  debugTitle: {
    color: '#DDD6FE',
    fontSize: 11.5,
    fontWeight: '700',
    flex: 1,
  },
  debugMeta: {
    color: 'rgba(255,255,255,0.48)',
    fontSize: 10,
    fontWeight: '600',
  },
  debugBody: {
    gap: 4.5,
  },
  debugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  debugKey: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 11,
    fontWeight: '600',
  },
  debugStyleTag: {
    color: '#C4B5FD',
    backgroundColor: 'rgba(167,139,250,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.35)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontSize: 10.5,
    fontWeight: '700',
    overflow: 'hidden',
  },
  debugLine: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11.5,
    lineHeight: 16,
  },
  debugLabel: {
    color: 'rgba(255,255,255,0.92)',
    fontWeight: '700',
  },
  debugEmpty: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 11,
    fontStyle: 'italic',
    lineHeight: 15.5,
  },
});
