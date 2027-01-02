import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import appConfig from '../../app.json';
import { IS_NATIVE_VISION_AVAILABLE } from '../../modules/shotcoach-vision/src';
import { OpacitySliderRow } from './OpacitySliderRow';
import {
  AESTHETIC_STYLES,
  APERTURE_OPTIONS,
  ASPECT_RATIO_OPTIONS,
  getApertureMeta,
} from '../data/photoSkills';
import { getTopTopics } from '../services/tasteProfile';
import {
  AppSettings,
  CONTEXT_OPTIONS,
  GridMode,
  TasteProfile,
} from '../types';

interface ProfileSettingsScreenProps {
  settings: AppSettings;
  tasteProfile: TasteProfile;
  draftCount: number;
  savedCount: number;
  customPoseCount?: number;
  skillsVersion: string;
  skillsSource: 'remote' | 'cache' | 'default';
  syncingSkills?: boolean;
  detectedCamerasSummary?: string;
  onSyncSkills: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onResetTaste: () => void;
  onClearSavedDrafts: () => void;
  onExportPosePack?: () => void;
  onImportPosePack?: (rawJson: string) => Promise<void>;
}

const GRID_OPTIONS: { id: GridMode; label: string }[] = [
  { id: 'thirds', label: '1/3' },
  { id: 'golden', label: 'Vàng' },
  { id: 'diagonal', label: 'Chéo' },
  { id: 'off', label: 'Tắt' },
];

export const ProfileSettingsScreen: React.FC<ProfileSettingsScreenProps> = ({
  settings,
  tasteProfile,
  draftCount,
  savedCount,
  customPoseCount = 0,
  skillsVersion,
  skillsSource,
  syncingSkills,
  detectedCamerasSummary,
  onSyncSkills,
  onUpdateSettings,
  onResetTaste,
  onClearSavedDrafts,
  onExportPosePack,
  onImportPosePack,
}) => {
  const [proxyInput, setProxyInput] = useState(settings.proxyUrl);
  const [checking, setChecking] = useState(false);
  const [healthNote, setHealthNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importingPack, setImportingPack] = useState(false);

  useEffect(() => {
    setProxyInput(settings.proxyUrl);
  }, [settings.proxyUrl]);

  const topTopics = useMemo(() => getTopTopics(tasteProfile, 3), [tasteProfile]);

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
      const json = (await res.json()) as {
        ok?: boolean;
        model?: string;
        version?: string;
        colo?: string;
      };
      setHealthNote({
        ok: !!json.ok,
        text: `Kết nối tốt · ${json.model || 'Gemini'} · ${json.version || ''} · ${json.colo || '?'}`,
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

  const cycleRatio = () => {
    const idx = ASPECT_RATIO_OPTIONS.findIndex((r) => r.id === settings.defaultAspectRatio);
    const next = ASPECT_RATIO_OPTIONS[(idx + 1) % ASPECT_RATIO_OPTIONS.length].id;
    onUpdateSettings({ ...settings, defaultAspectRatio: next });
  };

  const cycleAperture = () => {
    const idx = APERTURE_OPTIONS.findIndex((a) => a.id === settings.defaultAperture);
    const next = APERTURE_OPTIONS[(idx + 1) % APERTURE_OPTIONS.length].id;
    onUpdateSettings({ ...settings, defaultAperture: next });
  };

  const currentGridLabel =
    GRID_OPTIONS.find((g) => g.id === settings.defaultGrid)?.label ?? '1/3';
  const currentApertureLabel = getApertureMeta(settings.defaultAperture).label;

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
              <Text style={styles.statLbl}>Trong Thư viện</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{savedCount}</Text>
              <Text style={styles.statLbl}>Đã lưu máy</Text>
            </View>
          </View>
        </View>

        {/* Section: Gu thẩm mỹ & Cá nhân hóa */}
        <Text style={styles.sectionLabel}>Gu thẩm mỹ & Cá nhân hóa</Text>
        <View style={styles.groupCard}>
          <View style={styles.inputBlock}>
            <Text style={styles.inputLabel}>Phong cách AI ưu tiên</Text>
            <View style={styles.chipWrap}>
              {AESTHETIC_STYLES.map((styleOpt) => {
                const active = settings.preferredStyle === styleOpt.id;
                return (
                  <Pressable
                    key={styleOpt.id}
                    style={[styles.styleChip, active && styles.styleChipActive]}
                    onPress={() => onUpdateSettings({ ...settings, preferredStyle: styleOpt.id })}
                  >
                    <Text style={[styles.styleChipText, active && styles.styleChipTextActive]}>
                      {styleOpt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.rowSub}>
              {AESTHETIC_STYLES.find((s) => s.id === settings.preferredStyle)?.shortDesc}
            </Text>
          </View>

          <View style={styles.sep} />

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Cá nhân hóa theo thói quen chụp</Text>
              <Text style={styles.rowSub}>
                Gửi tóm tắt chủ đề bạn hay chụp/lưu để AI tinh chỉnh mẹo
              </Text>
            </View>
            <Switch
              value={settings.autoPersonalize}
              onValueChange={(v) => onUpdateSettings({ ...settings, autoPersonalize: v })}
              trackColor={{ false: '#3A3A44', true: '#34D399' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.sep} />

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Chủ đề bạn hay chụp</Text>
              <Text style={styles.rowSub}>
                {topTopics.length > 0
                  ? topTopics
                      .map((t) => {
                        const label =
                          CONTEXT_OPTIONS.find((c) => c.id === t.topic)?.shortLabel ?? t.topic;
                        return `${label} (${t.shots} chụp · ${t.saved} lưu)`;
                      })
                      .join(' · ')
                  : 'Chụp & lưu vài tấm để app tự học gu của bạn'}
              </Text>
            </View>
            {topTopics.length > 0 && (
              <Pressable
                onPress={() => {
                  Alert.alert('Đặt lại thống kê gu?', 'Xóa lịch sử chủ đề hay chụp đã lưu trên máy.', [
                    { text: 'Hủy', style: 'cancel' },
                    { text: 'Đặt lại', style: 'destructive', onPress: onResetTaste },
                  ]);
                }}
              >
                <Text style={styles.resetLink}>Xóa</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Section: Chụp ảnh */}
        <Text style={styles.sectionLabel}>Chụp ảnh</Text>
        <View style={styles.groupCard}>
          <Pressable style={styles.row} onPress={cycleRatio}>
            <Text style={styles.rowTitle}>Khung hình mặc định</Text>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{settings.defaultAspectRatio}</Text>
              <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
            </View>
          </Pressable>

          <View style={styles.sep} />

          <Pressable style={styles.row} onPress={cycleAperture}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Khẩu độ xóa phông gợi ý</Text>
              <Text style={styles.rowSub}>
                Expo Go dùng gợi ý AI; xóa phông quang học thật cần build .ipa native
              </Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{currentApertureLabel}</Text>
              <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
            </View>
          </Pressable>

          <View style={styles.sep} />

          <Pressable style={styles.row} onPress={cycleGrid}>
            <Text style={styles.rowTitle}>Lưới bố cục mặc định</Text>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{currentGridLabel}</Text>
              <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
            </View>
          </Pressable>

          <View style={styles.sep} />

          <View style={styles.row}>
            <Text style={styles.rowTitle}>Hiện mẹo nhanh theo chủ đề</Text>
            <Switch
              value={settings.showTopicTips}
              onValueChange={(v) => onUpdateSettings({ ...settings, showTopicTips: v })}
              trackColor={{ false: '#3A3A44', true: '#34D399' }}
              thumbColor="#FFFFFF"
            />
          </View>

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

          <View style={styles.sep} />

          <OpacitySliderRow
            title="Độ đậm khung xương (ANE)"
            subtitle="Kéo về 0% để ẩn khung xương trên camera (giữ lại pill ANE)"
            value={settings.skeletonOpacity ?? 0.75}
            onChange={(next) => onUpdateSettings({ ...settings, skeletonOpacity: next })}
          />

          <View style={styles.sep} />

          <OpacitySliderRow
            title="Độ mờ viền khung dáng (Pose)"
            subtitle="Áp dụng cho cả Viền dáng, Sketch, Đường góc & Đội hình"
            value={settings.poseOpacity ?? 0.65}
            onChange={(next) => onUpdateSettings({ ...settings, poseOpacity: next })}
          />

          <View style={styles.sep} />

          <OpacitySliderRow
            title="Độ dày viền khung dáng"
            subtitle="Mảnh (1.0) đến đậm rõ (4.5) khi chụp ngoài trời nắng"
            value={settings.poseStrokeWidth ?? 2.0}
            min={1.0}
            max={4.5}
            step={0.5}
            formatValue={(v) => `${v.toFixed(1)}px`}
            onChange={(next) => onUpdateSettings({ ...settings, poseStrokeWidth: next })}
          />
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

          <View style={styles.sep} />

          <Pressable style={styles.row} onPress={onSyncSkills} disabled={syncingSkills}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Skill Pack: v{skillsVersion}</Text>
              <Text style={styles.rowSub}>
                {skillsSource === 'remote'
                  ? 'Đang dùng bản trực tuyến mới nhất (Cloudflare KV)'
                  : skillsSource === 'cache'
                    ? 'Đang dùng bản lưu đệm trên máy'
                    : 'Đang dùng bản mặc định tích hợp sẵn'}
                {settings.proxyUrl.trim() ? '\nTrang quản trị: <URL proxy>/admin' : ''}
              </Text>
            </View>
            {syncingSkills ? (
              <ActivityIndicator size="small" color="#5EEAD4" />
            ) : (
              <Text style={[styles.resetLink, { color: '#5EEAD4' }]}>Đồng bộ</Text>
            )}
          </Pressable>
        </View>

        {/* Section: Thư viện */}
        <Text style={styles.sectionLabel}>Thư viện</Text>
        <View style={styles.groupCard}>
          <Pressable
            style={[styles.row, savedCount === 0 && { opacity: 0.45 }]}
            disabled={savedCount === 0}
            onPress={() => {
              Alert.alert(
                'Dọn ảnh đã lưu?',
                `Sẽ xóa ${savedCount} ảnh đã lưu vào Ảnh iPhone khỏi Thư viện app để giải phóng bộ nhớ.`,
                [
                  { text: 'Hủy', style: 'cancel' },
                  { text: 'Dọn dẹp', style: 'destructive', onPress: onClearSavedDrafts },
                ],
              );
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: '#FB7185' }]}>
                Dọn ảnh đã lưu vào máy ({savedCount})
              </Text>
              <Text style={styles.rowSub}>Chỉ xóa bản trong Thư viện app, ảnh gốc trong iPhone còn nguyên</Text>
            </View>
            <Ionicons name="trash-outline" size={18} color="#FB7185" />
          </Pressable>
        </View>

        {(onExportPosePack || onImportPosePack) && (
          <>
            <Text style={styles.sectionLabel}>Gói khung dáng (Pose Pack .json)</Text>
            <View style={styles.groupCard}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Dáng tự lưu trên máy</Text>
                  <Text style={styles.rowSub}>
                    {customPoseCount} dáng · Xuất/nhập kèm vector ANE, #tag & 3 bước hướng dẫn
                  </Text>
                </View>
              </View>
              <View style={styles.sep} />
              <View style={[styles.row, { gap: 10 }]}>
                {onExportPosePack && (
                  <Pressable
                    style={[styles.packBtn, customPoseCount === 0 && { opacity: 0.45 }]}
                    disabled={customPoseCount === 0}
                    onPress={onExportPosePack}
                  >
                    <Ionicons name="share-outline" size={15} color="#111114" />
                    <Text style={styles.packBtnText}>Xuất JSON</Text>
                  </Pressable>
                )}
                {onImportPosePack && (
                  <Pressable
                    style={[styles.packBtn, styles.packBtnSecondary]}
                    onPress={() => {
                      setImportJsonText('');
                      setShowImportModal(true);
                    }}
                  >
                    <Ionicons name="download-outline" size={15} color="#5EEAD4" />
                    <Text style={[styles.packBtnText, { color: '#5EEAD4' }]}>Nhập JSON</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </>
        )}

        <Modal
          visible={showImportModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowImportModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Nhập Pose Pack (.json)</Text>
                <Pressable onPress={() => setShowImportModal(false)}>
                  <Ionicons name="close" size={20} color="rgba(255,255,255,0.65)" />
                </Pressable>
              </View>
              <Text style={styles.rowSub}>
                Dán nội dung file Pose Pack JSON (gồm vector, #tag và steps[]) để thêm vào thư viện dáng.
              </Text>
              <TextInput
                value={importJsonText}
                onChangeText={setImportJsonText}
                placeholder='{"schemaVersion": 1, "poses": [...]}'
                placeholderTextColor="rgba(255,255,255,0.32)"
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.jsonInput}
              />
              <View style={styles.modalActions}>
                <Pressable
                  style={[styles.packBtn, styles.packBtnSecondary, { flex: 1 }]}
                  onPress={() => setShowImportModal(false)}
                >
                  <Text style={[styles.packBtnText, { color: '#E4E4E7' }]}>Huỷ</Text>
                </Pressable>
                <Pressable
                  style={[styles.packBtn, { flex: 1 }, importingPack && { opacity: 0.6 }]}
                  disabled={importingPack}
                  onPress={async () => {
                    if (!onImportPosePack) return;
                    setImportingPack(true);
                    try {
                      await onImportPosePack(importJsonText);
                      setShowImportModal(false);
                      setImportJsonText('');
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : 'Không nhập được Pose Pack.';
                      Alert.alert('Lỗi nhập Pose Pack', msg);
                    } finally {
                      setImportingPack(false);
                    }
                  }}
                >
                  {importingPack ? (
                    <ActivityIndicator size="small" color="#111114" />
                  ) : (
                    <Text style={styles.packBtnText}>Nhập gói dáng</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Section: Thông tin */}
        <Text style={styles.sectionLabel}>Thông tin</Text>
        <View style={styles.groupCard}>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Phiên bản</Text>
            <Text style={styles.rowValue}>
              {IS_NATIVE_VISION_AVAILABLE
                ? `v${appConfig.expo.version} (b${appConfig.expo.ios.buildNumber} · Hybrid ANE)`
                : `v${appConfig.expo.version} (Expo Go · SDK 58)`}
            </Text>
          </View>
          {detectedCamerasSummary ? (
            <>
              <View style={styles.sep} />
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Cụm ống kính đã nhận diện</Text>
                  <Text style={styles.rowSub}>{detectedCamerasSummary}</Text>
                </View>
                <Ionicons name="camera-outline" size={18} color="#5EEAD4" />
              </View>
            </>
          ) : null}
          <View style={styles.sep} />
          <View style={styles.guideBlock}>
            <Text style={styles.guideTitle}>Quy trình chụp nhanh</Text>
            <Text style={styles.guideLine}>1. Chọn chủ đề & chạm dải mẹo vàng để xem 3 quy tắc vàng.</Text>
            <Text style={styles.guideLine}>2. Đổi khung hình (3:4, 1:1, 9:16) & khẩu độ f/ ở thanh trên.</Text>
            <Text style={styles.guideLine}>3. Bấm AI Compose để căn góc → chụp liên tục lưu vào Thư viện.</Text>
            <Text style={styles.guideLine}>4. Chấm điểm Rubric 4 trục trong Thư viện & chọn ảnh đẹp lưu máy.</Text>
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
    lineHeight: 16.5,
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
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  styleChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  styleChipActive: {
    backgroundColor: 'rgba(245,196,81,0.18)',
    borderColor: '#F5C451',
  },
  styleChipText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  styleChipTextActive: {
    color: '#F5C451',
    fontWeight: '700',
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
  packBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#F5C451',
  },
  packBtnSecondary: {
    backgroundColor: 'rgba(94,234,212,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.42)',
  },
  packBtnText: {
    color: '#111114',
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: '#16161B',
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  jsonInput: {
    minHeight: 150,
    maxHeight: 240,
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0D0D11',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    color: '#F4F4F5',
    fontSize: 12,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
});
