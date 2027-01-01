import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AICoachResult, RubricBreakdown } from '../types';

interface ComposeBottomStripProps {
  result: AICoachResult;
  activePoseId: string | null;
  isSpeaking: boolean;
  onSpeakPrompt: () => void;
  onQuickSelectPose: (poseId: string | null) => void;
  onCancelCompose: () => void;
  onOpenDetails: () => void;
}

interface AxisDiagnosis {
  key: keyof RubricBreakdown;
  label: string;
  score: number;
  color: string;
  isWeak: boolean;
  why: string;
  fix: string;
}

function scoreColor(val: number): string {
  if (val >= 20) return '#34D399';
  if (val >= 16) return '#5EEAD4';
  if (val >= 13) return '#F5C451';
  return '#FB7185';
}

function cleanText(text: string | undefined, fallback: string): string {
  const t = (text || '').trim();
  return t.length > 0 ? t : fallback;
}

function buildLightingFix(lightingNote: string, compositionTip: string): string {
  const lower = lightingNote.toLowerCase();
  if (
    lower.includes('ngược sáng') ||
    lower.includes('tối') ||
    lower.includes('thiếu sáng')
  ) {
    return 'Xoay chủ thể đón nguồn sáng cửa sổ/đèn xéo 45° hoặc vuốt tăng nhẹ mặt trời (+0.4 EV).';
  }
  if (lower.includes('cháy') || lower.includes('chói') || lower.includes('gắt')) {
    return 'Chạm vào vùng sáng rồi vuốt giảm nhẹ mặt trời (-0.4 EV) hoặc dịch vào bóng râm dịu.';
  }
  if (lower.includes('tẻ nhạt') || lower.includes('phẳng') || lower.includes('thiếu điểm nhấn')) {
    return 'Đổi góc đón sáng xéo 45° để tạo khối bóng đổ & nhấn giữ chủ thể để khóa nét/đo sáng.';
  }
  // If Gemini's lighting_note already includes an action verb, surface it; otherwise pair with composition_tip
  if (
    lower.includes('hãy') ||
    lower.includes('nên') ||
    lower.includes('xoay') ||
    lower.includes('dịch') ||
    lower.includes('kéo')
  ) {
    return lightingNote;
  }
  return cleanText(
    compositionTip,
    'Xoay góc máy đón ánh sáng mềm chiếu xéo 45° vào mặt chính của chủ thể.',
  );
}

function buildDiagnoses(result: AICoachResult): AxisDiagnosis[] {
  const rubric: RubricBreakdown = result.rubric ?? {
    composition: Math.round(result.composition_score / 4),
    background_clean: Math.round(result.composition_score / 4),
    lighting: Math.round(result.composition_score / 4),
    angle_pose: Math.round(result.composition_score / 4),
  };

  const items: AxisDiagnosis[] = [
    {
      key: 'lighting',
      label: 'Ánh sáng',
      score: rubric.lighting,
      color: scoreColor(rubric.lighting),
      isWeak: rubric.lighting < 18,
      why: cleanText(result.lighting_note, result.one_line_reason),
      fix: buildLightingFix(
        cleanText(result.lighting_note, ''),
        cleanText(result.composition_tip, ''),
      ),
    },
    {
      key: 'background_clean',
      label: 'Hậu cảnh',
      score: rubric.background_clean,
      color: scoreColor(rubric.background_clean),
      isWeak: rubric.background_clean < 18,
      why: cleanText(
        result.avoid_warning || result.rubric_note,
        'Hậu cảnh còn chi tiết thừa làm phân tán sự chú ý khỏi chủ thể.',
      ),
      fix:
        result.recommended_zoom > 1.08
          ? `Zoom lên ${result.recommended_zoom.toFixed(1)}x hoặc tiến gần hơn để cắt gọn đồ rối ở rìa khung.`
          : cleanText(
              result.composition_tip,
              'Dịch nhẹ góc máy sang vùng nền thoáng sạch, loại bỏ đồ thừa ở 4 góc.',
            ),
    },
    {
      key: 'composition',
      label: 'Bố cục',
      score: rubric.composition,
      color: scoreColor(rubric.composition),
      isWeak: rubric.composition < 18,
      why: cleanText(
        result.one_line_reason || result.rubric_note,
        'Vị trí chủ thể chưa nằm đúng điểm nhấn vàng của khung hình.',
      ),
      fix: cleanText(
        result.composition_tip,
        'Đưa chủ thể về giao điểm 1/3 và chừa khoảng thở cân đối.',
      ),
    },
    {
      key: 'angle_pose',
      label: result.has_person ? 'Góc & dáng' : 'Góc máy',
      score: rubric.angle_pose,
      color: scoreColor(rubric.angle_pose),
      isWeak: rubric.angle_pose < 18,
      why: cleanText(
        result.rubric_note || result.one_line_reason,
        `Góc máy hiện tại chưa tôn rõ chiều sâu chủ thể.`,
      ),
      fix: result.has_person
        ? `${cleanText(result.pose_tip, 'Thả lỏng vai tự nhiên')} (${result.recommended_angle_label}).`
        : `${result.recommended_angle_label}: ${cleanText(result.angle_tip, 'Căn thẳng máy theo vòng hướng dẫn.')}`,
    },
  ];

  // Sort ascending so the lowest-scoring axis is always shown first
  items.sort((a, b) => a.score - b.score);

  // Return weak axes (< 19/25), or at least the #1 lowest axis for fine-tuning
  const weakOnes = items.filter((item) => item.score < 19);
  return weakOnes.length > 0 ? weakOnes : [items[0]];
}

/**
 * Focused AI Compose bottom coaching bar:
 * - Main card directly tells the user WHICH rubric axis scored lowest, WHY, and HOW to improve right now.
 * - Single compact icon button on the right opens the full CoachSuggestionSheet.
 */
export const ComposeBottomStrip: React.FC<ComposeBottomStripProps> = ({
  result,
  activePoseId,
  isSpeaking,
  onSpeakPrompt,
  onQuickSelectPose,
  onCancelCompose,
  onOpenDetails,
}) => {
  const diagnoses = useMemo(() => buildDiagnoses(result), [result]);
  const [diagIdx, setDiagIdx] = useState(0);

  useEffect(() => {
    setDiagIdx(0);
  }, [result.analyzed_at]);

  const active = diagnoses[diagIdx % diagnoses.length] ?? diagnoses[0];
  const hasMultiple = diagnoses.length > 1;
  const totalTierColor =
    result.composition_score >= 85
      ? '#34D399'
      : result.composition_score >= 73
        ? '#5EEAD4'
        : result.composition_score >= 58
          ? '#F5C451'
          : '#FB7185';

  const topPose = result.has_person ? result.suggested_poses[0] : undefined;
  const activeSuggestedPose =
    result.has_person && activePoseId
      ? result.suggested_poses.find((p) => p.pose_id === activePoseId)
      : undefined;
  const chipPose = activeSuggestedPose ?? topPose;
  const isChipPoseActive = Boolean(chipPose && activePoseId === chipPose.pose_id);

  return (
    <View style={styles.row}>
      <View style={[styles.coachCard, { borderColor: `${active.color}55` }]}>
        <Pressable
          onPress={() => {
            if (hasMultiple) {
              setDiagIdx((prev) => (prev + 1) % diagnoses.length);
              Haptics.selectionAsync().catch(() => {});
            } else {
              onOpenDetails();
            }
          }}
        >
          <View style={styles.headerRow}>
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.totalScorePill,
                  { borderColor: totalTierColor, backgroundColor: `${totalTierColor}20` },
                ]}
              >
                <Text style={[styles.totalScoreText, { color: totalTierColor }]}>
                  {result.composition_score}
                </Text>
              </View>
              <View style={[styles.axisBadge, { backgroundColor: `${active.color}22` }]}>
                <Ionicons
                  name={active.isWeak ? 'alert-circle' : 'sparkles'}
                  size={11}
                  color={active.color}
                />
                <Text style={[styles.axisBadgeText, { color: active.color }]} numberOfLines={1}>
                  {active.label} {active.score}/25
                </Text>
              </View>
            </View>

            <Text style={styles.metaHint} numberOfLines={1}>
              {hasMultiple
                ? `${(diagIdx % diagnoses.length) + 1}/${diagnoses.length} ↻`
                : result.recommended_angle_label}
            </Text>
          </View>

          <Text style={styles.whyText} numberOfLines={1}>
            <Text style={styles.whyLabel}>Vì sao: </Text>
            {active.why}
          </Text>

          <Text style={styles.fixText} numberOfLines={2}>
            <Text style={styles.fixLabel}>→ Cải thiện: </Text>
            {active.fix}
          </Text>
        </Pressable>

        {chipPose && (
          <View style={styles.quickChipRow}>
            <Pressable
              style={[styles.quickPoseChip, isChipPoseActive && styles.quickPoseChipActive]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onQuickSelectPose(isChipPoseActive ? null : chipPose.pose_id);
              }}
            >
              <Ionicons
                name={isChipPoseActive ? 'checkmark-circle' : 'body-outline'}
                size={13}
                color={isChipPoseActive ? '#34D399' : '#F5C451'}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.quickPoseChipText,
                  isChipPoseActive && styles.quickPoseChipTextActive,
                ]}
              >
                {isChipPoseActive ? `Đã gắn: ${chipPose.label}` : `Gắn dáng: ${chipPose.label}`}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.rightBtns}>
        {result.has_person && Boolean(result.subject_voice_prompt) && (
          <Pressable style={styles.iconBtnVoice} onPress={onSpeakPrompt}>
            <Ionicons
              name={isSpeaking ? 'volume-high' : 'mic-outline'}
              size={17}
              color="#F5C451"
            />
          </Pressable>
        )}

        <Pressable style={styles.iconBtnDetail} onPress={onOpenDetails}>
          <Ionicons name="options-outline" size={18} color="#FFFFFF" />
        </Pressable>

        <Pressable style={styles.iconBtnCancel} onPress={onCancelCompose}>
          <Ionicons name="close" size={17} color="#FB7185" />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.14)',
  },
  coachCard: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    gap: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  totalScorePill: {
    minWidth: 26,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalScoreText: {
    fontSize: 10.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  axisBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  axisBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  metaHint: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 10,
    fontWeight: '500',
    flexShrink: 1,
  },
  whyText: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 11.5,
    lineHeight: 15,
  },
  whyLabel: {
    color: 'rgba(255,255,255,0.52)',
    fontWeight: '600',
  },
  fixText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  fixLabel: {
    color: '#5EEAD4',
    fontWeight: '700',
  },
  quickChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 2,
  },
  quickPoseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(245,196,81,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.45)',
  },
  quickPoseChipActive: {
    backgroundColor: 'rgba(52,211,153,0.16)',
    borderColor: 'rgba(52,211,153,0.55)',
  },
  quickPoseChipText: {
    color: '#FDE68A',
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  quickPoseChipTextActive: {
    color: '#6EE7B7',
  },
  rightBtns: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  iconBtnVoice: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(245,196,81,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDetail: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnCancel: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(251,113,133,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
