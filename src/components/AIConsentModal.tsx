import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface AIConsentModalProps {
  visible: boolean;
  hasProxyConfigured: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

/**
 * Explicit disclosure & user consent before uploading a compressed frame
 * to a third-party Cloud AI provider (aligned with Apple App Store Guideline 5.1.2(i)).
 */
export const AIConsentModal: React.FC<AIConsentModalProps> = ({
  visible,
  hasProxyConfigured,
  onAccept,
  onDecline,
}) => {
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-checkmark" size={28} color="#F5C451" />
          </View>

          <Text style={styles.title}>Cho phép AI phân tích khung hình?</Text>
          <Text style={styles.desc}>
            {hasProxyConfigured
              ? 'Khi bạn nhấn "AI Gợi ý", ứng dụng sẽ nén 1 ảnh khung hình (768px) và gửi tạm tới dịch vụ AI bên thứ ba (Google Gemini qua máy chủ proxy của bạn) để gợi ý góc máy, bố cục và tạo dáng.'
              : 'Hiện chưa gắn máy chủ Cloud AI nên app sẽ chạy ở chế độ thử nghiệm (ảnh không rời khỏi máy). Khi bạn gắn máy chủ riêng sau này, ảnh nén 768px sẽ được gửi tạm tới Google Gemini để phân tích.'}
          </Text>

          <View style={styles.bullets}>
            <View style={styles.bulletRow}>
              <Ionicons name="checkmark-circle" size={16} color="#34D399" />
              <Text style={styles.bulletText}>Không tự động gửi video hay chụp lén nền.</Text>
            </View>
            <View style={styles.bulletRow}>
              <Ionicons name="checkmark-circle" size={16} color="#34D399" />
              <Text style={styles.bulletText}>Chỉ gửi khi bạn chủ động bấm nút "AI Gợi ý".</Text>
            </View>
            <View style={styles.bulletRow}>
              <Ionicons name="checkmark-circle" size={16} color="#34D399" />
              <Text style={styles.bulletText}>Có thể đổi lại lựa chọn bất kỳ lúc nào trong Cài đặt.</Text>
            </View>
          </View>

          <Pressable style={styles.primaryBtn} onPress={onAccept}>
            <Text style={styles.primaryBtnText}>Đồng ý & Tiếp tục</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={onDecline}>
            <Text style={styles.secondaryBtnText}>Chỉ dùng công cụ offline</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#16161C',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  desc: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 16,
  },
  bullets: {
    gap: 9,
    backgroundColor: 'rgba(255,255,255,0.04)',
    padding: 12,
    borderRadius: 14,
    marginBottom: 18,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bulletText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 13,
    flex: 1,
  },
  primaryBtn: {
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 10,
  },
  primaryBtnText: {
    color: '#111114',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 14,
    fontWeight: '500',
  },
});
