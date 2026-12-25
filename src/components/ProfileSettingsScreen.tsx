import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppSettings, GridMode } from '../types';

interface ProfileSettingsScreenProps {
  settings: AppSettings;
  draftCount: number;
  savedCount: number;
  onUpdateSettings: (next: AppSettings) => void;
  onClearSavedDrafts: () => void;
}

const GRID_OPTIONS: { id: GridMode; label: string }[] = [
  { id: 'thirds', label: '1/3' },
  { id: 'golden', label: 'Vàng' },
  { id: 'diagonal', label: 'Chéo' },
  { id: 'off', label: 'Tắt' },
];

export const ProfileSettingsScreen: React.FC<ProfileSettingsScreenProps> = ({
  settings,
  draftCount,
  savedCount,
  onUpdateSettings,
  onClearSavedDrafts,
}) => {
  const [proxyInput, setProxyInput] = useState(settings.proxyUrl);
  const [checking, setChecking] = useState(false);
  const [healthNote, setHealthNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setProxyInput(settings.proxyUrl);
  }, [settings.proxyUrl]);

  const handleSaveProxy = () => {
    const trimmed = proxyInput.trim().replace(/\/+$/, '');
    onUpdateSettings({ ...settings, proxyUrl: trimmed });
    Alert.alert('Đã lưu', trimmed ? 'Đã cập nhật URL máy chủ Cloud AI.' : 'Đã chuyển về chế độ thử nghiệm.');
  };

  const handleTestHealth = async () => {
    const base = proxyInput.trim().replace(/\/+$/, '');
    if (!base) {
      setHealthNote({ ok: false, text: 'Chưa nhập URL máy chủ proxy.' });
      return;
    }
    setChecking(true);
    setHealthNote(null);
    try {
      const res = await fetch(`${base}/health`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { ok?: boolean; model?: string; colo?: string };
      setHealthNote({
        ok: !!json.ok,
        text: `Kết nối tốt · ${json.model || 'Gemini'} · Trạm ${json.colo || '?'}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không kết nối được';
      setHealthNote({ ok: false, text: `Lỗi kết nối: ${msg}` });
    } finally {
      setChecking(false);
    }
  };

  const cycleGrid = () => {
    const idx = GRID_OPTIONS.findIndex((g) => g.id === settings.defaultGrid);
    const next = GRID_OPTIONS[(idx + 1) % GRID_OPTIONS.length].id;
    onUpdateSettings({ ...settings, defaultGrid: next });
  };

  const currentGridLabel =
    GRID_OPTIONS.find((g) => g.id === settings.defaultGrid)?.label ?? '1/3';

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.pageTitle}>Tôi</Text>

        {/* Overview Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroLeft}>
            <View style={styles.avatar}>
              <Ionicons name="aperture" size={24} color="#F5C451" />
            </View>
            <View>
              <Text style={styles.heroTitle}>ShotCoach AI</Text>
              <Text style={styles.heroSub}>
                {settings.proxyUrl.trim() ? 'Đã nối Cloud AI thật' : 'Chế độ thử nghiệm UX'}
              </Text>
            </View>
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{draftCount}</Text>
              <Text style={styles.statLbl}>Ảnh nháp</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{savedCount}</Text>
              <Text style={styles.statLbl}>Đã lưu</Text>
            </View>
          </View>
        </View>

        {/* Section: Chụp ảnh */}
        <Text style={styles.sectionLabel}>Chụp ảnh</Text>
        <View style={styles.groupCard}>
          <Pressable style={styles.row} onPress={cycleGrid}>
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Lưới bố cục mặc định</Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{currentGridLabel}</Text>
              <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
            </View>
          </Pressable>

          <View style={styles.sep} />

          <View style={styles.row}>
            <Text style={styles.rowTitle}>Thước cân bằng đường chân trời</Text>
            <Switch
              value={settings.showHorizon}
              onValueChange={(v) => onUpdateSettings({ ...settings, showHorizon: v })}
              trackColor={{ false: '#3A3A44', true: '#34D399' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.sep} />

          <View style={styles.row}>
            <Text style={styles.rowTitle}>Đọc nhắc dáng tiếng Việt</Text>
            <Switch
              value={settings.voiceEnabled}
              onValueChange={(v) => onUpdateSettings({ ...settings, voiceEnabled: v })}
              trackColor={{ false: '#3A3A44', true: '#34D399' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* Section: Cloud AI */}
        <Text style={styles.sectionLabel}>Cloud AI</Text>
        <View style={styles.groupCard}>
          <View style={styles.inputBlock}>
            <Text style={styles.inputLabel}>URL Máy chủ Proxy AI (HTTPS)</Text>
            <TextInput
              style={styles.input}
              value={proxyInput}
              onChangeText={setProxyInput}
              placeholder="https://shotcoach-ai-proxy.<ten>.workers.dev"
              placeholderTextColor="rgba(255,255,255,0.34)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <View style={styles.proxyBtnRow}>
              <Pressable style={styles.saveProxyBtn} onPress={handleSaveProxy}>
                <Text style={styles.saveProxyText}>Lưu URL</Text>
              </Pressable>
              <Pressable
                style={styles.testProxyBtn}
                onPress={handleTestHealth}
                disabled={checking}
              >
                {checking ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="pulse-outline" size={16} color="#5EEAD4" />
                )}
                <Text style={styles.testProxyText}>Kiểm tra</Text>
              </Pressable>
            </View>
            {healthNote && (
              <Text
                style={[
                  styles.healthNote,
                  { color: healthNote.ok ? '#34D399' : '#FB7185' },
                ]}
              >
                {healthNote.text}
              </Text>
            )}
          </View>

          <View style={styles.sep} />

          <Pressable
            style={styles.row}
            onPress={() => onUpdateSettings({ ...settings, aiConsentAccepted: null })}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Quyền riêng tư gửi ảnh AI</Text>
              <Text style={styles.rowSub}>
                {settings.aiConsentAccepted === true
                  ? 'Đã đồng ý khi bấm AI Compose / Chấm điểm'
                  : settings.aiConsentAccepted === false
                    ? 'Đang ở chế độ offline'
                    : 'Sẽ hỏi trước lần gửi đầu tiên'}
              </Text>
            </View>
            <Text style={styles.resetLink}>Đặt lại</Text>
          </Pressable>
        </View>

        {/* Section: Thư viện nháp */}
        <Text style={styles.sectionLabel}>Thư viện nháp</Text>
        <View style={styles.groupCard}>
          <Pressable
            style={[styles.row, savedCount === 0 && { opacity: 0.45 }]}
            disabled={savedCount === 0}
            onPress={() => {
              Alert.alert(
                'Dọn ảnh nháp đã lưu?',
                `Sẽ xóa ${savedCount} ảnh nháp đã lưu vào thư viện Ảnh iPhone để giải phóng bộ nhớ.`,
                [
                  { text: 'Hủy', style: 'cancel' },
                  { text: 'Dọn dẹp', style: 'destructive', onPress: onClearSavedDrafts },
                ],
              );
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: '#FB7185' }]}>
                Dọn ảnh nháp đã lưu vào máy ({savedCount})
              </Text>
              <Text style={styles.rowSub}>Chỉ xóa bản nháp trong app, ảnh gốc trong iPhone còn nguyên</Text>
            </View>
            <Ionicons name="trash-outline" size={18} color="#FB7185" />
          </Pressable>
        </View>

        {/* Section: Hướng dẫn nhanh */}
        <Text style={styles.sectionLabel}>Thông tin</Text>
        <View style={styles.groupCard}>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Phiên bản</Text>
            <Text style={styles.rowValue}>1.0.0 (Expo SDK 58)</Text>
          </View>
          <View style={styles.sep} />
          <View style={styles.guideBlock}>
            <Text style={styles.guideTitle}>Quy trình chụp nhanh</Text>
            <Text style={styles.guideLine}>1. Chạm chủ thể để lấy nét & kéo mặt trời chỉnh EV.</Text>
            <Text style={styles.guideLine}>2. Bấm AI Compose để quét góc → xoay dấu + vào vòng tròn.</Text>
            <Text style={styles.guideLine}>3. Bấm chụp liên tục — ảnh tự lưu vào Thư viện nháp.</Text>
            <Text style={styles.guideLine}>4. Mở tab ảnh nhỏ ở đáy để chấm điểm AI & lựa ảnh lưu máy.</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 110,
    gap: 10,
  },
  pageTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 4,
  },
  heroCard: {
    backgroundColor: '#16161C',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 14,
  },
  heroLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  heroSub: {
    color: '#34D399',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statNum: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  statLbl: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11.5,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  sectionLabel: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 8,
    marginLeft: 6,
  },
  groupCard: {
    backgroundColor: '#16161C',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 10,
  },
  rowLeft: {
    flex: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  rowSub: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 12,
    marginTop: 2,
  },
  rowValue: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 13.5,
    fontWeight: '600',
  },
  resetLink: {
    color: '#F5C451',
    fontSize: 13,
    fontWeight: '700',
  },
  sep: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginLeft: 15,
  },
  inputBlock: {
    padding: 15,
    gap: 9,
  },
  inputLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  proxyBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  saveProxyBtn: {
    flex: 1,
    backgroundColor: '#F5C451',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  saveProxyText: {
    color: '#111114',
    fontSize: 13.5,
    fontWeight: '700',
  },
  testProxyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: 'rgba(94,234,212,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.35)',
  },
  testProxyText: {
    color: '#5EEAD4',
    fontSize: 13,
    fontWeight: '700',
  },
  healthNote: {
    fontSize: 12,
    fontWeight: '600',
  },
  guideBlock: {
    padding: 15,
    gap: 5,
  },
  guideTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  guideLine: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12.5,
    lineHeight: 18,
  },
});
