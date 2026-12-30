import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { AppTab } from '../types';

interface FloatingTabBarProps {
  activeTab: AppTab;
  latestDraftUri: string | null;
  draftCount: number;
  onSelectTab: (tab: AppTab) => void;
}

/**
 * Doka-inspired floating bottom capsule: Camera | Latest Draft Thumbnail (Album) | Me
 */
export const FloatingTabBar: React.FC<FloatingTabBarProps> = ({
  activeTab,
  latestDraftUri,
  draftCount,
  onSelectTab,
}) => {
  return (
    <View style={styles.outer} pointerEvents="box-none">
      <BlurView intensity={48} tint="dark" style={styles.capsule}>
        <Pressable
          style={[styles.tabBtn, activeTab === 'camera' && styles.tabBtnActive]}
          onPress={() => onSelectTab('camera')}
        >
          <Text
            style={[styles.tabText, activeTab === 'camera' && styles.tabTextActive]}
          >
            Camera
          </Text>
        </Pressable>

        <Pressable
          style={[styles.thumbBtn, activeTab === 'album' && styles.thumbBtnActive]}
          onPress={() => onSelectTab('album')}
        >
          {latestDraftUri ? (
            <Image source={{ uri: latestDraftUri }} style={styles.thumbImg} />
          ) : (
            <View style={styles.thumbPlaceholder}>
              <Ionicons name="images-outline" size={16} color="rgba(255,255,255,0.75)" />
            </View>
          )}
          {draftCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{draftCount > 99 ? '99' : draftCount}</Text>
            </View>
          )}
        </Pressable>

        <Pressable
          style={[styles.tabBtn, activeTab === 'me' && styles.tabBtnActive]}
          onPress={() => onSelectTab('me')}
        >
          <Text style={[styles.tabText, activeTab === 'me' && styles.tabTextActive]}>
            Tôi
          </Text>
        </Pressable>
      </BlurView>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
    paddingBottom: 4,
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(18,18,24,0.68)',
  },
  tabBtn: {
    width: 90,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  tabText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 13.5,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  thumbBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    overflow: 'visible',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbBtnActive: {
    borderColor: '#F5C451',
    borderWidth: 2,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  thumbPlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3.5,
    borderWidth: 1.5,
    borderColor: '#09090B',
  },
  badgeText: {
    color: '#111114',
    fontSize: 9.5,
    fontWeight: '800',
  },
});
