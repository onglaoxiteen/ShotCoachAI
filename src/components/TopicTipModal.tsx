import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getApertureMeta } from '../data/photoSkills';
import {
  AperturePreset,
  AspectRatioOption,
  GridMode,
  PhotographerProfile,
  RecommendedLens,
} from '../types';

interface TopicTipModalProps {
  visible: boolean;
  profile: PhotographerProfile;
  onClose: () => void;
  onApplyPreset: (preset: {
    ratio: AspectRatioOption;
    aperture: AperturePreset;
    lens: RecommendedLens;
    grid: GridMode;
  }) => void;
}

export const TopicTipModal: React.FC<TopicTipModalProps> = ({
  visible,
  profile,
  onClose,
  onApplyPreset,
}) => {
  const apertureMeta = getApertureMeta(profile.recommendedAperture);
  const w = profile.rubricWeights;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.header}>
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: `${profile.badgeColor}24` },
              ]}
            >
              <Ionicons name="bulb-outline" size={20} color={profile.badgeColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.kicker, { color: profile.badgeColor }]}>
                {profile.name.toUpperCase()} · {profile.role.toUpperCase()}
              </Text>
              <Text style={styles.title}>{profile.sceneLabel}</Text>
            </View>
            <Pressable style={styles.closeIcon} onPress={onClose}>
              <Ionicons name="close" size={20} color="rgba(255,255,255,0.7)" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View style={styles.presetRow}>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Khung</Text>
                <Text style={styles.presetVal}>{profile.recommendedRatio}</Text>
              </View>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Khẩu độ</Text>
                <Text style={styles.presetVal}>{apertureMeta.label}</Text>
              </View>
              <View style={styles.presetChip}>
                <Text style={styles.presetLabel}>Lens</Text>
                <Text style={styles.presetVal}>{profile.recommendedLens}</Text>
              </View>
            </View>

            <View style={styles.ruleList}>
              {profile.rules.map((rule, idx) => (
                <View key={idx} style={styles.ruleRow}>
                  <View
                    style={[
                      styles.ruleNum,
                      { backgroundColor: `${profile.badgeColor}26` },
                    ]}
                  >
                    <Text style={[styles.ruleNumText, { color: profile.badgeColor }]}>
                      {idx + 1}
                    </Text>
                  </View>
                  <Text style={styles.ruleText}>{rule}</Text>
                </View>
              ))}
            </View>

            <View style={styles.weightBox}>
              <Text style={styles.weightTitle}>
                Trọng số chấm Rubric của {profile.name} (đồng nhất với mẹo trên):
              </Text>
              <Text style={styles.weightLine}>
                Bố cục {w.composition}% · Hậu cảnh {w.background_clean}% · Ánh sáng {w.lighting}% ·
                Góc & dáng {w.angle_pose}%
              </Text>
            </View>

            <View style={styles.avoidBox}>
              <Ionicons name="alert-circle-outline" size={16} color="#FB7185" />
              <Text style={styles.avoidText}>{profile.avoid}</Text>
            </View>
          </ScrollView>

          <Pressable
            style={[styles.applyBtn, { backgroundColor: profile.badgeColor }]}
            onPress={() => {
              onApplyPreset({
                ratio: profile.recommendedRatio,
                aperture: profile.recommendedAperture,
                lens: profile.recommendedLens,
                grid: profile.recommendedGrid,
              });
              onClose();
            }}
          >
            <Ionicons name="sparkles" size={17} color="#111114" />
            <Text style={styles.applyText}>
              Áp dụng {profile.recommendedRatio} · {apertureMeta.label} · {profile.recommendedLens}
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
    maxHeight: '80%',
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16,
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
    gap: 11,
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
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  ruleNumText: {
    fontSize: 11,
    fontWeight: '800',
  },
  ruleText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13.5,
    lineHeight: 19,
    flex: 1,
  },
  weightBox: {
    backgroundColor: 'rgba(94,234,212,0.08)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.2)',
    gap: 2,
  },
  weightTitle: {
    color: '#5EEAD4',
    fontSize: 11,
    fontWeight: '700',
  },
  weightLine: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
    fontWeight: '600',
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
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 14,
    paddingVertical: 13,
  },
  applyText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '800',
  },
});
