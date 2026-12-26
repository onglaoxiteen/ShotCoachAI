import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getApertureMeta, PhotoSkillPlaybook } from '../data/photoSkills';
import { AperturePreset, AspectRatioOption, RecommendedLens } from '../types';

interface TopicTipModalProps {
  visible: boolean;
  skill: PhotoSkillPlaybook;
  onClose: () => void;
  onApplyPreset: (preset: {
    ratio: AspectRatioOption;
    aperture: AperturePreset;
    lens: RecommendedLens;
  }) => void;
}

export const TopicTipModal: React.FC<TopicTipModalProps> = ({
  visible,
  skill,
  onClose,
  onApplyPreset,
}) => {
  const apertureMeta = getApertureMeta(skill.recommendedAperture);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="bulb-outline" size={20} color="#F5C451" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>MẸO NHIẾP ẢNH THEO CHỦ ĐỀ</Text>
              <Text style={styles.title}>{skill.title}</Text>
            </View>
            <Pressable style={styles.closeIcon} onPress={onClose}>
              <Ionicons name="close" size={20} color="rgba(255,255,255,0.7)" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View style={styles.presetRow}>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Khung gợi ý</Text>
                <Text style={styles.presetVal}>{skill.recommendedRatio}</Text>
              </View>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Khẩu độ</Text>
                <Text style={styles.presetVal}>{apertureMeta.label}</Text>
              </View>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Lens</Text>
                <Text style={styles.presetVal}>{skill.recommendedLens}</Text>
              </View>
            </View>

            <View style={styles.ruleList}>
              {skill.rules.map((rule, idx) => (
                <View key={idx} style={styles.ruleRow}>
                  <View style={styles.ruleNum}>
                    <Text style={styles.ruleNumText}>{idx + 1}</Text>
                  </View>
                  <Text style={styles.ruleText}>{rule}</Text>
                </View>
              ))}
            </View>

            <View style={styles.avoidBox}>
              <Ionicons name="alert-circle-outline" size={16} color="#FB7185" />
              <Text style={styles.avoidText}>{skill.avoid}</Text>
            </View>

            <Text style={styles.apertureNote}>
              Ghi chú xóa phông: {apertureMeta.blurLabel} — {apertureMeta.tip}
            </Text>
          </ScrollView>

          <Pressable
            style={styles.applyBtn}
            onPress={() => {
              onApplyPreset({
                ratio: skill.recommendedRatio,
                aperture: skill.recommendedAperture,
                lens: skill.recommendedLens,
              });
              onClose();
            }}
          >
            <Ionicons name="sparkles" size={17} color="#111114" />
            <Text style={styles.applyText}>
              Áp dụng {skill.recommendedRatio} · {apertureMeta.label} · {skill.recommendedLens}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  dismiss: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  card: {
    backgroundColor: '#16161D',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 16,
    maxHeight: '78%',
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: {
    color: '#F5C451',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    marginTop: 1,
  },
  closeIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    gap: 12,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  presetLabel: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  presetVal: {
    color: '#5EEAD4',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  ruleList: {
    gap: 9,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  ruleNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(245,196,81,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  ruleNumText: {
    color: '#F5C451',
    fontSize: 11,
    fontWeight: '800',
  },
  ruleText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13.5,
    lineHeight: 19,
    flex: 1,
  },
  avoidBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(251,113,133,0.12)',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.28)',
  },
  avoidText: {
    color: '#FECDD3',
    fontSize: 12.5,
    lineHeight: 17,
    flex: 1,
  },
  apertureNote: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11.5,
    lineHeight: 16,
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 13,
  },
  applyText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '800',
  },
});
