import React from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

interface PhotoReviewModalProps {
  visible: boolean;
  photoUri: string | null;
  isSaving: boolean;
  saved: boolean;
  isAnalyzing: boolean;
  onSave: () => void;
  onAnalyzePhoto: () => void;
  onRetake: () => void;
}

export const PhotoReviewModal: React.FC<PhotoReviewModalProps> = ({
  visible,
  photoUri,
  isSaving,
  saved,
  isAnalyzing,
  onSave,
  onAnalyzePhoto,
  onRetake,
}) => {
  if (!photoUri) return null;

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onRetake}>
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          <Pressable style={styles.iconBtn} onPress={onRetake}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.title}>Xem lại ảnh</Text>
          <View style={styles.iconBtn} />
        </View>

        <View style={styles.imageWrap}>
          <Image source={{ uri: photoUri }} style={styles.image} resizeMode="contain" />
        </View>

        <View style={styles.actions}>
          <Pressable style={styles.secondaryBtn} onPress={onAnalyzePhoto} disabled={isAnalyzing}>
            {isAnalyzing ? (
              <ActivityIndicator size="small" color="#F5C451" />
            ) : (
              <Ionicons name="sparkles" size={18} color="#F5C451" />
            )}
            <Text style={styles.secondaryText}>
              {isAnalyzing ? 'Đang chấm điểm...' : 'Chấm điểm & Gợi ý lại'}
            </Text>
          </Pressable>

          <View style={styles.bottomRow}>
            <Pressable style={styles.retakeBtn} onPress={onRetake}>
              <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
              <Text style={styles.retakeText}>Chụp lại</Text>
            </Pressable>

            <Pressable
              style={[styles.saveBtn, saved && styles.savedBtn]}
              onPress={onSave}
              disabled={isSaving || saved}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#111114" />
              ) : (
                <Ionicons
                  name={saved ? 'checkmark-circle' : 'download-outline'}
                  size={18}
                  color="#111114"
                />
              )}
              <Text style={styles.saveText}>
                {saved ? 'Đã lưu vào Ảnh' : 'Lưu vào máy'}
              </Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  imageWrap: {
    flex: 1,
    backgroundColor: '#000000',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  actions: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
    backgroundColor: '#09090B',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(245,196,81,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.35)',
  },
  secondaryText: {
    color: '#FDE68A',
    fontSize: 14,
    fontWeight: '700',
  },
  bottomRow: {
    flexDirection: 'row',
    gap: 10,
  },
  retakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  retakeText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: '#F5C451',
  },
  savedBtn: {
    backgroundColor: '#34D399',
  },
  saveText: {
    color: '#111114',
    fontSize: 14.5,
    fontWeight: '700',
  },
});
