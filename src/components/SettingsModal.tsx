import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppSettings } from '../types';

interface SettingsModalProps {
  visible: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  visible,
  settings,
  onSave,
  onClose,
}) => {
  const [proxyUrl, setProxyUrl] = useState(settings.proxyUrl);
  const [voiceEnabled, setVoiceEnabled] = useState(settings.voiceEnabled);
  const [showHorizon, setShowHorizon] = useState(settings.showHorizon);

  useEffect(() => {
    if (visible) {
      setProxyUrl(settings.proxyUrl);
      setVoiceEnabled(settings.voiceEnabled);
      setShowHorizon(settings.showHorizon);
    }
  }, [visible, settings]);

  const handleSave = () => {
    onSave({
      ...settings,
      proxyUrl: proxyUrl.trim(),
      voiceEnabled,
      showHorizon,
    });
    onClose();
  };

  const handleResetConsent = () => {
    onSave({
      ...settings,
      aiConsentAccepted: null,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={styles.title}>Cài đặt & Kết nối Cloud AI</Text>

          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <View style={styles.block}>
              <Text style={styles.label}>URL Máy chủ Proxy AI (Cloudflare Worker / HTTPS)</Text>
              <TextInput
                style={styles.input}
                value={proxyUrl}
                onChangeText={setProxyUrl}
                placeholder="https://shotcoach-proxy.ten-cua-ban.workers.dev"
                placeholderTextColor="rgba(255,255,255,0.34)"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Text style={styles.helper}>
                Để trống nếu muốn chạy ở <Text style={{ color: '#F5C451' }}>Chế độ thử nghiệm</Text>.
                API key Gemini được giấu an toàn ở server proxy, không lưu trong app iPhone.
              </Text>
            </View>

            <View style={styles.rowBlock}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Đọc nhắc dáng tiếng Việt</Text>
                <Text style={styles.rowSub}>Đọc câu gợi ý cho mẫu ảnh qua loa/tai nghe</Text>
              </View>
              <Switch
                value={voiceEnabled}
                onValueChange={setVoiceEnabled}
                trackColor={{ false: '#3A3A44', true: '#F5C451' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.rowBlock}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Thước cân bằng đường chân trời</Text>
                <Text style={styles.rowSub}>Đọc cảm biến nghiêng và góc cao/thấp iPhone</Text>
              </View>
              <Switch
                value={showHorizon}
                onValueChange={setShowHorizon}
                trackColor={{ false: '#3A3A44', true: '#F5C451' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.privacyBox}>
              <View style={styles.privacyHeader}>
                <Ionicons name="lock-closed-outline" size={16} color="#34D399" />
                <Text style={styles.privacyTitle}>Quyền riêng tư AI</Text>
              </View>
              <Text style={styles.privacyText}>
                Trạng thái hiện tại:{' '}
                {settings.aiConsentAccepted === true
                  ? 'Đã đồng ý gửi ảnh khi bấm AI Gợi ý'
                  : settings.aiConsentAccepted === false
                    ? 'Chỉ dùng công cụ bố cục offline'
                    : 'Chưa hỏi ý kiến'}
              </Text>
              <Pressable style={styles.resetBtn} onPress={handleResetConsent}>
                <Text style={styles.resetBtnText}>Đặt lại lựa chọn quyền riêng tư</Text>
              </Pressable>
            </View>
          </ScrollView>

          <Pressable style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>Lưu cài đặt</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  dismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#14141A',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    maxHeight: '80%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 14,
  },
  content: {
    gap: 12,
    paddingBottom: 14,
  },
  block: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  label: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  helper: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
  },
  rowBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 12,
    marginTop: 2,
  },
  privacyBox: {
    backgroundColor: 'rgba(52,211,153,0.07)',
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.22)',
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  privacyTitle: {
    color: '#6EE7B7',
    fontSize: 13,
    fontWeight: '700',
  },
  privacyText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12.5,
    marginBottom: 10,
  },
  resetBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  resetBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
  },
  saveBtnText: {
    color: '#111114',
    fontSize: 15,
    fontWeight: '700',
  },
});
