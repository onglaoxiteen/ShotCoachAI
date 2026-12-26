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
import { PhotographerProfile } from '../types';

interface PhotographerPickerModalProps {
  visible: boolean;
  profiles: PhotographerProfile[];
  activeProfileId: string;
  skillsVersion: string;
  syncing?: boolean;
  onSelectProfile: (profile: PhotographerProfile) => void;
  onSyncSkills?: () => void;
  onClose: () => void;
}

const VALID_ICONS = new Set([
  'sparkles',
  'person-circle-outline',
  'accessibility-outline',
  'map-outline',
  'cafe-outline',
  'people-outline',
  'camera-outline',
]);

function safeIconName(name: string): keyof typeof Ionicons.glyphMap {
  if (VALID_ICONS.has(name)) {
    return name as keyof typeof Ionicons.glyphMap;
  }
  return 'camera-outline';
}

export const PhotographerPickerModal: React.FC<PhotographerPickerModalProps> = ({
  visible,
  profiles,
  activeProfileId,
  skillsVersion,
  syncing,
  onSelectProfile,
  onSyncSkills,
  onClose,
}) => {
  const generalProfile = profiles.find((p) => p.isGeneral) ?? profiles[0];
  const specialists = profiles.filter((p) => !p.isGeneral);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.titleRow}>
            <Text style={styles.sheetTitle}>Chọn Chế độ & Nhiếp ảnh gia</Text>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color="rgba(255,255,255,0.8)" />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* General Composition Mode Card */}
            {generalProfile && (() => {
              const selected = generalProfile.id === activeProfileId;
              return (
                <Pressable
                  style={[styles.generalCard, selected && styles.cardSelected]}
                  onPress={() => {
                    onSelectProfile(generalProfile);
                    onClose();
                  }}
                >
                  <View
                    style={[
                      styles.generalIcon,
                      { backgroundColor: `${generalProfile.badgeColor}22` },
                    ]}
                  >
                    <Ionicons
                      name={safeIconName(generalProfile.iconName)}
                      size={24}
                      color={generalProfile.badgeColor}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.generalTitle}>{generalProfile.name}</Text>
                    <Text style={styles.generalSub}>{generalProfile.sceneLabel}</Text>
                  </View>
                  <View
                    style={[
                      styles.radio,
                      selected && { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF' },
                    ]}
                  >
                    {selected && <Ionicons name="checkmark" size={14} color="#111114" />}
                  </View>
                </Pressable>
              );
            })()}

            {/* Specialist AI Photographer Mode */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Chế độ Nhiếp ảnh gia AI</Text>
              <Text style={styles.sectionSub}>
                Mỗi nhiếp ảnh gia chuyên sâu 1 bối cảnh, đồng nhất cả gợi ý lẫn tiêu chuẩn chấm điểm.
              </Text>
            </View>

            {specialists.map((profile) => {
              const selected = profile.id === activeProfileId;
              return (
                <Pressable
                  key={profile.id}
                  style={[
                    styles.profileCard,
                    selected && { borderColor: profile.badgeColor, backgroundColor: `${profile.badgeColor}12` },
                  ]}
                  onPress={() => {
                    onSelectProfile(profile);
                    onClose();
                  }}
                >
                  {/* Illustrated badge avatar */}
                  <View
                    style={[
                      styles.avatarBox,
                      {
                        backgroundColor: `${profile.badgeColor}1F`,
                        borderColor: `${profile.badgeColor}55`,
                      },
                    ]}
                  >
                    <Ionicons
                      name={safeIconName(profile.iconName)}
                      size={36}
                      color={profile.badgeColor}
                    />
                    <View style={[styles.avatarPill, { backgroundColor: profile.badgeColor }]}>
                      <Text style={styles.avatarPillText}>{profile.recommendedRatio}</Text>
                    </View>
                  </View>

                  <View style={styles.profileInfo}>
                    <View style={styles.nameRow}>
                      <Text style={styles.profileName}>{profile.name}</Text>
                      <View
                        style={[
                          styles.rolePill,
                          { backgroundColor: `${profile.badgeColor}20` },
                        ]}
                      >
                        <Text
                          style={[styles.roleText, { color: profile.badgeColor }]}
                          numberOfLines={1}
                        >
                          {profile.role}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.specRow}>
                      <Ionicons name="scan-outline" size={12} color="rgba(255,255,255,0.48)" />
                      <Text style={styles.specKey}>CẢNH</Text>
                      <Text style={styles.specVal} numberOfLines={1}>
                        {profile.sceneLabel}
                      </Text>
                    </View>
                    <View style={styles.specRow}>
                      <Ionicons name="camera-outline" size={12} color="rgba(255,255,255,0.48)" />
                      <Text style={styles.specKey}>MÁY</Text>
                      <Text style={styles.specVal} numberOfLines={1}>
                        {profile.cameraLabel}
                      </Text>
                    </View>
                    <View style={styles.specRow}>
                      <Ionicons name="color-palette-outline" size={12} color="rgba(255,255,255,0.48)" />
                      <Text style={styles.specKey}>GU</Text>
                      <Text style={styles.specVal} numberOfLines={1}>
                        {profile.styleLabel}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.radio,
                      selected && {
                        borderColor: profile.badgeColor,
                        backgroundColor: profile.badgeColor,
                      },
                    ]}
                  >
                    {selected && <Ionicons name="checkmark" size={14} color="#111114" />}
                  </View>
                </Pressable>
              );
            })}

            <View style={styles.footerRow}>
              <Text style={styles.footerText}>Skill Pack v{skillsVersion}</Text>
              {onSyncSkills && (
                <Pressable style={styles.syncMiniBtn} onPress={onSyncSkills} disabled={syncing}>
                  <Ionicons name="refresh" size={12} color="#5EEAD4" />
                  <Text style={styles.syncMiniText}>
                    {syncing ? 'Đang đồng bộ...' : 'Cập nhật mới'}
                  </Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    maxHeight: '82%',
    backgroundColor: '#121218',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 26,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
  },
  closeBtn: {
    position: 'absolute',
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 10,
  },
  generalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1A1A22',
    borderRadius: 18,
    padding: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  cardSelected: {
    borderColor: 'rgba(255,255,255,0.75)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  generalIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  generalTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  generalSub: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12.5,
    marginTop: 2,
  },
  sectionHeader: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 2,
    paddingHorizontal: 10,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  sectionSub: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 3,
    lineHeight: 16.5,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1A1A22',
    borderRadius: 18,
    padding: 11,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  avatarBox: {
    width: 68,
    height: 82,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 10,
  },
  avatarPill: {
    position: 'absolute',
    bottom: 6,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  avatarPillText: {
    color: '#111114',
    fontSize: 9.5,
    fontWeight: '800',
  },
  profileInfo: {
    flex: 1,
    gap: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
    flexWrap: 'wrap',
  },
  profileName: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  rolePill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: '72%',
  },
  roleText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  specRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  specKey: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 10,
    fontWeight: '700',
    width: 34,
  },
  specVal: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12,
    flex: 1,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 6,
  },
  footerText: {
    color: 'rgba(255,255,255,0.42)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  syncMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(94,234,212,0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  syncMiniText: {
    color: '#5EEAD4',
    fontSize: 11,
    fontWeight: '700',
  },
});
