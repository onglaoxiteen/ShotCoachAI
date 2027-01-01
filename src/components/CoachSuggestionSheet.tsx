import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getApertureMeta } from '../data/photoSkills';
import { AICoachResult, getScoreTier, GridMode, RecommendedLens } from '../types';
import { AIDebugCard } from './AIDebugCard';
import { RubricBreakdownCard } from './RubricBreakdownCard';

interface CoachSuggestionSheetProps {
  visible: boolean;
  result: AICoachResult | null;
  activePoseId: string | null;
  isSpeaking: boolean;
  onClose: () => void;
  onSelectPose: (poseId: string) => void;
  onApplyLensAndGrid: (lens: RecommendedLens, grid: GridMode) => void;
  onSpeakPrompt: (text: string) => void;
  onApplyRecipe?: () => void;
  onCancelCompose?: () => void;
}

export const CoachSuggestionSheet: React.FC<CoachSuggestionSheetProps> = ({
  visible,
  result,
  activePoseId,
  isSpeaking,
  onClose,
  onSelectPose,
  onApplyLensAndGrid,
  onSpeakPrompt,
  onApplyRecipe,
  onCancelCompose,
}) => {
  if (!result) return null;

  const tierMeta = getScoreTier(result.composition_score);
  const scoreColor = tierMeta.color;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.sourceBadge,
                    result.source === 'cloud_ai' ? styles.sourceCloud : styles.sourceDemo,
                  ]}
                >
                  <Ionicons
                    name={result.source === 'cloud_ai' ? 'cloud-done' : 'flask-outline'}
                    size={12}
                    color={result.source === 'cloud_ai' ? '#34D399' : '#F5C451'}
                  />
                  <Text
                    style={[
                      styles.sourceText,
                      { color: result.source === 'cloud_ai' ? '#34D399' : '#F5C451' },
                    ]}
                  >
                    {result.profile_name ? `${result.profile_name} · ` : ''}
                    {result.source === 'cloud_ai' ? 'Cloud AI' : 'Thử nghiệm'}
                  </Text>
                </View>
                <Text style={styles.lensTag}>
                  {result.recommended_lens}
                  {result.recommended_aperture && result.recommended_aperture !== 'off'
                    ? ` · Xóa phông ${getApertureMeta(result.recommended_aperture).label.toLowerCase()}`
                    : ''}
                </Text>
              </View>
              <Text style={styles.sceneTitle}>{result.scene_detected}</Text>
            </View>

            <View style={[styles.scoreRing, { borderColor: scoreColor }]}>
              <Text style={[styles.scoreNumber, { color: scoreColor }]}>
                {result.composition_score}
              </Text>
              <Text style={[styles.scoreLabel, { color: scoreColor }]}>{tierMeta.label}</Text>
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {result.rubric && (
              <RubricBreakdownCard
                rubric={result.rubric}
                weights={result.rubric_weights}
                rubricNote={result.rubric_note}
              />
            )}

            {/* Quick apply lens & grid */}
            <Pressable
              style={styles.applyBanner}
              onPress={() => onApplyLensAndGrid(result.recommended_lens, result.recommended_grid)}
            >
              <Ionicons name="aperture-outline" size={18} color="#111114" />
              <Text style={styles.applyBannerText}>
                Áp dụng nhanh: Lens {result.recommended_lens} + Lưới{' '}
                {result.recommended_grid === 'thirds'
                  ? '1/3'
                  : result.recommended_grid === 'golden'
                    ? 'Tỉ lệ vàng'
                    : result.recommended_grid === 'diagonal'
                      ? 'Đường chéo'
                      : 'Tắt'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color="#111114" />
            </Pressable>

            {result.topic_tip ? (
              <View style={styles.tipCard}>
                <View style={styles.tipHeader}>
                  <Ionicons name="bulb-outline" size={16} color="#F5C451" />
                  <Text style={styles.tipLabel}>MẸO THEO CHỦ ĐỀ</Text>
                </View>
                <Text style={styles.tipBody}>{result.topic_tip}</Text>
              </View>
            ) : null}

            {/* 3 Pillars: Camera Angle, Composition, Pose */}
            <View style={styles.tipCard}>
              <View style={styles.tipHeader}>
                <Ionicons name="videocam-outline" size={16} color="#F5C451" />
                <Text style={styles.tipLabel}>GÓC MÁY · {result.recommended_angle_label}</Text>
              </View>
              <Text style={styles.tipBody}>{result.angle_tip}</Text>
            </View>

            <View style={styles.tipCard}>
              <View style={styles.tipHeader}>
                <Ionicons name="grid-outline" size={16} color="#60A5FA" />
                <Text style={styles.tipLabel}>BỐ CỤC & ÁNH SÁNG</Text>
              </View>
              <Text style={styles.tipBody}>{result.composition_tip}</Text>
              <Text style={styles.tipSub}>{result.lighting_note}</Text>
            </View>

            <View style={styles.tipCard}>
              <View style={styles.tipHeader}>
                <Ionicons name="body-outline" size={16} color="#34D399" />
                <Text style={styles.tipLabel}>TẠO DÁNG & LỜI NHẮC MẪU</Text>
              </View>
              <Text style={styles.tipBody}>{result.pose_tip}</Text>
              <Pressable
                style={styles.voiceBtn}
                onPress={() => onSpeakPrompt(result.subject_voice_prompt)}
              >
                <Ionicons
                  name={isSpeaking ? 'volume-high' : 'mic-outline'}
                  size={16}
                  color="#F5C451"
                />
                <Text style={styles.voicePromptText} numberOfLines={2}>
                  "{result.subject_voice_prompt}"
                </Text>
              </Pressable>
            </View>

            <View style={styles.warningBox}>
              <Ionicons name="warning-outline" size={15} color="#FB7185" />
              <Text style={styles.warningText}>{result.avoid_warning}</Text>
            </View>

            {/* Suggested Pose Overlays */}
            <Text style={styles.sectionTitle}>Chạm để đặt khung dáng lên camera</Text>
            <View style={styles.poseList}>
              {result.suggested_poses.map((pose) => {
                const selected = pose.pose_id === activePoseId;
                return (
                  <Pressable
                    key={pose.pose_id}
                    style={[styles.poseItem, selected && styles.poseItemSelected]}
                    onPress={() => onSelectPose(pose.pose_id)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.poseName, selected && { color: '#F5C451' }]}>
                        {pose.label}
                      </Text>
                      <Text style={styles.poseReason}>{pose.reason}</Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'add-circle-outline'}
                      size={22}
                      color={selected ? '#F5C451' : 'rgba(255,255,255,0.6)'}
                    />
                  </Pressable>
                );
              })}
            </View>

            <AIDebugCard result={result} />
          </ScrollView>

          {onApplyRecipe ? (
            <View style={styles.footerActions}>
              <Pressable
                style={styles.cancelComposeBtn}
                onPress={() => {
                  if (onCancelCompose) onCancelCompose();
                  else onClose();
                }}
              >
                <Text style={styles.cancelComposeText}>Huỷ AI</Text>
              </Pressable>
              <Pressable style={styles.applyRecipeBtn} onPress={onApplyRecipe}>
                <Ionicons name="checkmark-circle" size={18} color="#09090B" />
                <Text style={styles.applyRecipeText}>Áp dụng & Chụp</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeBtnText}>Đóng & Chụp ngay</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    maxHeight: '78%',
    backgroundColor: '#131318',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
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
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sourceCloud: {
    backgroundColor: 'rgba(52,211,153,0.14)',
  },
  sourceDemo: {
    backgroundColor: 'rgba(245,196,81,0.14)',
  },
  sourceText: {
    fontSize: 11,
    fontWeight: '600',
  },
  lensTag: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11,
    fontWeight: '600',
  },
  sceneTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  scoreRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreNumber: {
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 20,
  },
  scoreLabel: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 9,
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 12,
  },
  applyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F5C451',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  applyBannerText: {
    color: '#111114',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  tipCard: {
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  tipHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 5,
  },
  tipLabel: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  tipBody: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 20,
  },
  tipSub: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 12.5,
    marginTop: 4,
    lineHeight: 18,
  },
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    backgroundColor: 'rgba(245,196,81,0.1)',
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.28)',
  },
  voicePromptText: {
    color: '#FDE68A',
    fontSize: 13,
    fontStyle: 'italic',
    flex: 1,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(251,113,133,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.25)',
  },
  warningText: {
    color: '#FECDD3',
    fontSize: 12.5,
    flex: 1,
    lineHeight: 17,
  },
  sectionTitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  poseList: {
    gap: 8,
  },
  poseItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  poseItemSelected: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245,196,81,0.08)',
  },
  poseName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  poseReason: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12.5,
    lineHeight: 17,
  },
  closeBtn: {
    marginTop: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  footerActions: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cancelComposeBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(251,113,133,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelComposeText: {
    color: '#FDA4AF',
    fontSize: 14,
    fontWeight: '700',
  },
  applyRecipeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#34D399',
    borderRadius: 14,
    paddingVertical: 13,
  },
  applyRecipeText: {
    color: '#09090B',
    fontSize: 15,
    fontWeight: '800',
  },
});
