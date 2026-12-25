import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CameraType, CameraView, FlashMode, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as Speech from 'expo-speech';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';

import { CompositionGrid } from './src/components/CompositionGrid';
import { HorizonLevel } from './src/components/HorizonLevel';
import { PoseOverlay } from './src/components/PoseOverlay';
import { AIConsentModal } from './src/components/AIConsentModal';
import { CoachSuggestionSheet } from './src/components/CoachSuggestionSheet';
import { PosePickerModal } from './src/components/PosePickerModal';
import { SettingsModal } from './src/components/SettingsModal';
import { PhotoReviewModal } from './src/components/PhotoReviewModal';
import { getPoseById } from './src/data/poseCatalog';
import { useCameraSensors } from './src/hooks/useCameraSensors';
import { analyzeCameraFrame } from './src/services/aiCoach';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './src/services/storage';
import {
  AICoachResult,
  AppSettings,
  CONTEXT_OPTIONS,
  ContextHint,
  GridMode,
  RecommendedLens,
} from './src/types';

const GRID_ORDER: GridMode[] = ['thirds', 'golden', 'diagonal', 'off'];
const GRID_LABELS: Record<GridMode, string> = {
  thirds: '1/3',
  golden: 'Vàng',
  diagonal: 'Chéo',
  off: 'Tắt',
};

const LENS_ZOOM: Record<RecommendedLens, number> = {
  '0.5x': 0,
  '1x': 0.04,
  '2x': 0.22,
};

function CameraCoachApp() {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [gridMode, setGridMode] = useState<GridMode>('thirds');
  const [contextHint, setContextHint] = useState<ContextHint>('auto');
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [lens, setLens] = useState<RecommendedLens>('1x');
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [shutterFlash, setShutterFlash] = useState(false);

  const [activePoseId, setActivePoseId] = useState<string | null>(null);
  const [poseMirrored, setPoseMirrored] = useState(false);
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 });

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [aiResult, setAiResult] = useState<AICoachResult | null>(null);
  const [showCoachSheet, setShowCoachSheet] = useState(false);
  const [showPosePicker, setShowPosePicker] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [pendingAnalyzeUri, setPendingAnalyzeUri] = useState<string | null>(null);

  const [reviewUri, setReviewUri] = useState<string | null>(null);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [photoSaved, setPhotoSaved] = useState(false);

  const sensors = useCameraSensors(settings.showHorizon);
  const activePose = getPoseById(activePoseId);

  useEffect(() => {
    loadSettings().then((loaded) => {
      setSettings(loaded);
      setGridMode(loaded.defaultGrid);
    });
  }, []);

  const persistSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    setGridMode(next.defaultGrid);
    saveSettings(next).catch(() => {});
  }, []);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setViewSize({ width, height });
  };

  const cycleGrid = () => {
    const nextIdx = (GRID_ORDER.indexOf(gridMode) + 1) % GRID_ORDER.length;
    const nextGrid = GRID_ORDER[nextIdx];
    setGridMode(nextGrid);
    persistSettings({ ...settings, defaultGrid: nextGrid });
    Haptics.selectionAsync().catch(() => {});
  };

  const cycleFlash = () => {
    const order: FlashMode[] = ['off', 'auto', 'on'];
    setFlash(order[(order.indexOf(flash) + 1) % order.length]);
    Haptics.selectionAsync().catch(() => {});
  };

  const cycleTimer = () => {
    const order: (0 | 3 | 5)[] = [0, 3, 5];
    setTimerSec(order[(order.indexOf(timerSec) + 1) % order.length]);
    Haptics.selectionAsync().catch(() => {});
  };

  const speakVietnamese = useCallback(
    async (text: string) => {
      try {
        const speaking = await Speech.isSpeakingAsync();
        if (speaking) {
          await Speech.stop();
          setIsSpeaking(false);
          return;
        }
        setIsSpeaking(true);
        Speech.speak(text, {
          language: 'vi-VN',
          rate: 0.96,
          onDone: () => setIsSpeaking(false),
          onStopped: () => setIsSpeaking(false),
          onError: () => setIsSpeaking(false),
        });
      } catch {
        setIsSpeaking(false);
      }
    },
    [],
  );

  const runAIAnalysis = useCallback(
    async (explicitUri?: string) => {
      setIsAnalyzing(true);
      try {
        let targetUri = explicitUri;
        if (!targetUri) {
          if (!cameraRef.current) {
            Alert.alert('Chưa sẵn sàng', 'Hãy mở camera hoặc chọn ảnh từ thư viện để AI phân tích.');
            return;
          }
          const frame = await cameraRef.current.takePictureAsync({
            quality: 0.55,
            skipProcessing: true,
          });
          if (!frame?.uri) {
            throw new Error('Không lấy được khung hình từ camera.');
          }
          targetUri = frame.uri;
        }

        const result = await analyzeCameraFrame({
          imageUri: targetUri,
          contextHint,
          rollDeg: sensors.rollDeg,
          pitchDeg: sensors.pitchDeg,
          proxyUrl: settings.proxyUrl,
          activePoseId,
        });

        setAiResult(result);
        setShowCoachSheet(true);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

        if (settings.voiceEnabled && result.subject_voice_prompt) {
          speakVietnamese(result.subject_voice_prompt);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Không thể phân tích khung hình lúc này.';
        Alert.alert('Lỗi AI gợi ý', message);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      activePoseId,
      contextHint,
      sensors.pitchDeg,
      sensors.rollDeg,
      settings.proxyUrl,
      settings.voiceEnabled,
      speakVietnamese,
    ],
  );

  const handleRequestAI = useCallback(
    (explicitUri?: string) => {
      if (settings.aiConsentAccepted === null) {
        setPendingAnalyzeUri(explicitUri ?? null);
        setShowConsentModal(true);
        return;
      }
      if (settings.aiConsentAccepted === false && settings.proxyUrl.trim()) {
        Alert.alert(
          'Đang ở chế độ offline',
          'Bạn đã chọn không gửi ảnh lên AI bên thứ ba. Mở Cài đặt nếu muốn bật lại.',
          [
            { text: 'Đóng', style: 'cancel' },
            { text: 'Mở Cài đặt', onPress: () => setShowSettings(true) },
          ],
        );
        return;
      }
      runAIAnalysis(explicitUri);
    },
    [runAIAnalysis, settings.aiConsentAccepted, settings.proxyUrl],
  );

  const handlePickLibraryPhoto = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (picked.canceled || !picked.assets[0]?.uri) return;
    setReviewUri(picked.assets[0].uri);
    setPhotoSaved(true);
  };

  const takePhotoNow = useCallback(async () => {
    if (!cameraRef.current) return;
    try {
      setShutterFlash(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.92,
      });
      setTimeout(() => setShutterFlash(false), 110);
      if (photo?.uri) {
        setReviewUri(photo.uri);
        setPhotoSaved(false);
      }
    } catch {
      setShutterFlash(false);
      Alert.alert('Không chụp được ảnh', 'Vui lòng thử lại.');
    }
  }, []);

  const handleShutterPress = () => {
    if (countdown !== null) return;
    if (timerSec === 0) {
      takePhotoNow();
      return;
    }
    let remaining = timerSec;
    setCountdown(remaining);
    Haptics.selectionAsync().catch(() => {});
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCountdown(null);
        takePhotoNow();
      } else {
        setCountdown(remaining);
        Haptics.selectionAsync().catch(() => {});
      }
    }, 1000);
  };

  const handleSavePhoto = async () => {
    if (!reviewUri) return;
    setIsSavingPhoto(true);
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Cần quyền Thư viện Ảnh', 'Hãy cho phép ứng dụng lưu ảnh vào iPhone.');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(reviewUri);
      setPhotoSaved(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      Alert.alert('Lưu thất bại', 'Không thể lưu ảnh vào thư viện.');
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleApplyLensAndGrid = (nextLens: RecommendedLens, nextGrid: GridMode) => {
    setLens(nextLens);
    setGridMode(nextGrid);
    Haptics.selectionAsync().catch(() => {});
    setShowCoachSheet(false);
  };

  // Determine single priority micro-tip to keep viewfinder uncluttered
  const liveMicroTip = (() => {
    if (isAnalyzing) return 'AI đang đọc bố cục, ánh sáng và góc máy...';
    if (aiResult && !showCoachSheet) return aiResult.angle_tip;
    if (settings.showHorizon && Math.abs(sensors.rollDeg) > 2.0) {
      return `Máy hơi nghiêng ${Math.abs(sensors.rollDeg).toFixed(1)}° — xoay lại cho thẳng`;
    }
    if (activePose) return activePose.shortTip;
    return 'Nhấn "AI Gợi ý" để xem mẹo góc máy, bố cục & dáng';
  })();

  if (!permission) {
    return (
      <View style={styles.permissionScreen}>
        <ActivityIndicator size="large" color="#F5C451" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permissionScreen}>
        <StatusBar barStyle="light-content" />
        <View style={styles.permissionCard}>
          <View style={styles.permIcon}>
            <Ionicons name="camera" size={34} color="#F5C451" />
          </View>
          <Text style={styles.permTitle}>ShotCoach AI cần quyền Camera</Text>
          <Text style={styles.permDesc}>
            Mở camera để sử dụng lưới bố cục, cân bằng đường chân trời, khung tạo dáng và AI gợi ý
            góc máy cho mọi bối cảnh.
          </Text>
          <Pressable style={styles.permPrimaryBtn} onPress={requestPermission}>
            <Text style={styles.permPrimaryText}>Cho phép dùng Camera</Text>
          </Pressable>
          <Pressable style={styles.permSecondaryBtn} onPress={handlePickLibraryPhoto}>
            <Ionicons name="images-outline" size={18} color="#FFFFFF" />
            <Text style={styles.permSecondaryText}>Hoặc chọn ảnh từ thư viện để thử AI</Text>
          </Pressable>
        </View>
        <PhotoReviewModal
          visible={!!reviewUri}
          photoUri={reviewUri}
          isSaving={isSavingPhoto}
          saved={photoSaved}
          isAnalyzing={isAnalyzing}
          onSave={handleSavePhoto}
          onAnalyzePhoto={() => reviewUri && handleRequestAI(reviewUri)}
          onRetake={() => setReviewUri(null)}
        />
        <AIConsentModal
          visible={showConsentModal}
          hasProxyConfigured={!!settings.proxyUrl.trim()}
          onAccept={() => {
            const next = { ...settings, aiConsentAccepted: true };
            persistSettings(next);
            setShowConsentModal(false);
            const uri = pendingAnalyzeUri;
            setPendingAnalyzeUri(null);
            runAIAnalysis(uri ?? undefined);
          }}
          onDecline={() => {
            persistSettings({ ...settings, aiConsentAccepted: false });
            setShowConsentModal(false);
            setPendingAnalyzeUri(null);
          }}
        />
        <CoachSuggestionSheet
          visible={showCoachSheet}
          result={aiResult}
          activePoseId={activePoseId}
          isSpeaking={isSpeaking}
          onClose={() => setShowCoachSheet(false)}
          onSelectPose={(id) => setActivePoseId(id)}
          onApplyLensAndGrid={handleApplyLensAndGrid}
          onSpeakPrompt={speakVietnamese}
        />
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />

      {/* Camera Viewfinder */}
      <View style={styles.cameraStage} onLayout={handleLayout}>
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flash}
          zoom={LENS_ZOOM[lens]}
        />

        <CompositionGrid mode={gridMode} width={viewSize.width} height={viewSize.height} />
        <PoseOverlay
          pose={activePose}
          opacity={settings.poseOpacity}
          width={viewSize.width}
          height={viewSize.height}
          mirrored={poseMirrored}
        />

        {shutterFlash && <View style={styles.shutterFlash} />}

        {countdown !== null && (
          <View style={styles.countdownOverlay}>
            <Text style={styles.countdownText}>{countdown}</Text>
          </View>
        )}

        {/* Top HUD */}
        <SafeAreaView edges={['top']} style={styles.topSafe}>
          <BlurView intensity={36} tint="dark" style={styles.topBar}>
            <Pressable style={styles.topChip} onPress={cycleFlash}>
              <Ionicons
                name={flash === 'on' ? 'flash' : flash === 'auto' ? 'flash-outline' : 'flash-off'}
                size={18}
                color={flash === 'off' ? 'rgba(255,255,255,0.75)' : '#F5C451'}
              />
            </Pressable>

            <Pressable style={styles.topChip} onPress={cycleGrid}>
              <Ionicons name="grid-outline" size={16} color="#FFFFFF" />
              <Text style={styles.topChipText}>{GRID_LABELS[gridMode]}</Text>
            </Pressable>

            <Pressable style={styles.topChip} onPress={cycleTimer}>
              <Ionicons
                name="timer-outline"
                size={16}
                color={timerSec > 0 ? '#F5C451' : '#FFFFFF'}
              />
              <Text style={[styles.topChipText, timerSec > 0 && { color: '#F5C451' }]}>
                {timerSec === 0 ? 'Tắt' : `${timerSec}s`}
              </Text>
            </Pressable>

            <Pressable
              style={styles.topChip}
              onPress={() => persistSettings({ ...settings, showHorizon: !settings.showHorizon })}
            >
              <Ionicons
                name="analytics-outline"
                size={16}
                color={settings.showHorizon ? '#34D399' : 'rgba(255,255,255,0.6)'}
              />
            </Pressable>

            <Pressable style={styles.topChip} onPress={() => setShowSettings(true)}>
              <Ionicons name="settings-outline" size={18} color="#FFFFFF" />
            </Pressable>
          </BlurView>

          <View style={styles.horizonWrap}>
            <HorizonLevel
              rollDeg={sensors.rollDeg}
              pitchDeg={sensors.pitchDeg}
              isLevel={sensors.isLevel}
              angleLabel={sensors.angleLabel}
              visible={settings.showHorizon}
            />
          </View>
        </SafeAreaView>

        {/* Floating Single Micro-Tip & Active Pose Toolbar */}
        <View style={styles.floatingInfo}>
          {activePose && (
            <View style={styles.poseControlPill}>
              <Text style={styles.poseControlName} numberOfLines={1}>
                {activePose.name}
              </Text>
              <Pressable
                style={styles.miniAction}
                onPress={() => setPoseMirrored((v) => !v)}
              >
                <Ionicons name="swap-horizontal" size={15} color="#FFFFFF" />
              </Pressable>
              <Pressable
                style={styles.miniAction}
                onPress={() => {
                  const next = settings.poseOpacity >= 0.85 ? 0.35 : settings.poseOpacity + 0.25;
                  persistSettings({ ...settings, poseOpacity: Math.min(1, Number(next.toFixed(2))) });
                }}
              >
                <Text style={styles.miniOpacityText}>{Math.round(settings.poseOpacity * 100)}%</Text>
              </Pressable>
              <Pressable style={styles.miniAction} onPress={() => setActivePoseId(null)}>
                <Ionicons name="close" size={15} color="#FB7185" />
              </Pressable>
            </View>
          )}

          <Pressable
            style={styles.tipPill}
            onPress={() => (aiResult ? setShowCoachSheet(true) : handleRequestAI())}
          >
            {isAnalyzing ? (
              <ActivityIndicator size="small" color="#F5C451" />
            ) : (
              <Ionicons
                name={
                  settings.showHorizon && Math.abs(sensors.rollDeg) > 2
                    ? 'compass-outline'
                    : 'sparkles'
                }
                size={14}
                color={
                  settings.showHorizon && Math.abs(sensors.rollDeg) > 2 ? '#F5C451' : '#34D399'
                }
              />
            )}
            <Text style={styles.tipPillText} numberOfLines={1}>
              {liveMicroTip}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Bottom Camera Controls */}
      <SafeAreaView edges={['bottom']} style={styles.bottomDeck}>
        {/* Optional Scene Hint Chips (defaults to Auto - open to all scenes) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.contextStrip}
        >
          {CONTEXT_OPTIONS.map((opt) => {
            const active = opt.id === contextHint;
            return (
              <Pressable
                key={opt.id}
                style={[styles.contextChip, active && styles.contextChipActive]}
                onPress={() => {
                  setContextHint(opt.id);
                  Haptics.selectionAsync().catch(() => {});
                }}
              >
                <Text style={[styles.contextText, active && styles.contextTextActive]}>
                  {opt.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Lens & Camera Utility Row */}
        <View style={styles.lensRow}>
          <Pressable style={styles.utilCircle} onPress={handlePickLibraryPhoto}>
            <Ionicons name="images-outline" size={18} color="#FFFFFF" />
          </Pressable>

          <View style={styles.lensCluster}>
            {(['0.5x', '1x', '2x'] as RecommendedLens[]).map((item) => {
              const selected = lens === item;
              return (
                <Pressable
                  key={item}
                  style={[styles.lensBtn, selected && styles.lensBtnActive]}
                  onPress={() => {
                    setLens(item);
                    Haptics.selectionAsync().catch(() => {});
                  }}
                >
                  <Text style={[styles.lensText, selected && styles.lensTextActive]}>{item}</Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={styles.utilCircle}
            onPress={() => {
              setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
              Haptics.selectionAsync().catch(() => {});
            }}
          >
            <Ionicons name="camera-reverse-outline" size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Main Shutter Dock */}
        <View style={styles.shutterRow}>
          <Pressable style={styles.sideAction} onPress={() => setShowPosePicker(true)}>
            <View style={styles.sideIconCircle}>
              <Ionicons name="body-outline" size={22} color="#FFFFFF" />
            </View>
            <Text style={styles.sideLabel}>Khung dáng</Text>
          </Pressable>

          <Pressable
            style={styles.shutterOuter}
            onPress={handleShutterPress}
            disabled={isAnalyzing}
          >
            <View style={styles.shutterInner} />
          </Pressable>

          <Pressable
            style={styles.sideAction}
            onPress={() => handleRequestAI()}
            disabled={isAnalyzing}
          >
            <View style={[styles.sideIconCircle, styles.aiIconCircle]}>
              {isAnalyzing ? (
                <ActivityIndicator size="small" color="#111114" />
              ) : (
                <Ionicons name="sparkles" size={22} color="#111114" />
              )}
            </View>
            <Text style={[styles.sideLabel, { color: '#F5C451' }]}>AI Gợi ý</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      {/* Modals */}
      <PosePickerModal
        visible={showPosePicker}
        activePoseId={activePoseId}
        opacity={settings.poseOpacity}
        onSelectPose={(id) => {
          setActivePoseId(id);
          Haptics.selectionAsync().catch(() => {});
        }}
        onChangeOpacity={(next) => persistSettings({ ...settings, poseOpacity: next })}
        onClose={() => setShowPosePicker(false)}
      />

      <CoachSuggestionSheet
        visible={showCoachSheet}
        result={aiResult}
        activePoseId={activePoseId}
        isSpeaking={isSpeaking}
        onClose={() => setShowCoachSheet(false)}
        onSelectPose={(id) => {
          setActivePoseId(id);
          Haptics.selectionAsync().catch(() => {});
          setShowCoachSheet(false);
        }}
        onApplyLensAndGrid={handleApplyLensAndGrid}
        onSpeakPrompt={speakVietnamese}
      />

      <AIConsentModal
        visible={showConsentModal}
        hasProxyConfigured={!!settings.proxyUrl.trim()}
        onAccept={() => {
          persistSettings({ ...settings, aiConsentAccepted: true });
          setShowConsentModal(false);
          const uri = pendingAnalyzeUri;
          setPendingAnalyzeUri(null);
          runAIAnalysis(uri ?? undefined);
        }}
        onDecline={() => {
          persistSettings({ ...settings, aiConsentAccepted: false });
          setShowConsentModal(false);
          setPendingAnalyzeUri(null);
        }}
      />

      <SettingsModal
        visible={showSettings}
        settings={settings}
        onSave={persistSettings}
        onClose={() => setShowSettings(false)}
      />

      <PhotoReviewModal
        visible={!!reviewUri}
        photoUri={reviewUri}
        isSaving={isSavingPhoto}
        saved={photoSaved}
        isAnalyzing={isAnalyzing}
        onSave={handleSavePhoto}
        onAnalyzePhoto={() => reviewUri && handleRequestAI(reviewUri)}
        onRetake={() => setReviewUri(null)}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <CameraCoachApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  cameraStage: {
    flex: 1,
    overflow: 'hidden',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    backgroundColor: '#000000',
  },
  shutterFlash: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  countdownText: {
    color: '#FFFFFF',
    fontSize: 96,
    fontWeight: '800',
  },
  topSafe: {
    paddingHorizontal: 14,
    paddingTop: 6,
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  topChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  topChipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  horizonWrap: {
    alignItems: 'center',
    marginTop: 2,
  },
  floatingInfo: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    alignItems: 'center',
    gap: 8,
  },
  poseControlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(14,14,18,0.78)',
    borderRadius: 999,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.35)',
  },
  poseControlName: {
    color: '#FDE68A',
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 150,
  },
  miniAction: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  miniOpacityText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  tipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(12,12,16,0.76)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    maxWidth: '96%',
  },
  tipPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  bottomDeck: {
    backgroundColor: '#09090B',
    paddingTop: 10,
    paddingBottom: 6,
    gap: 10,
  },
  contextStrip: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  contextChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  contextChipActive: {
    backgroundColor: 'rgba(245,196,81,0.2)',
    borderWidth: 1,
    borderColor: '#F5C451',
  },
  contextText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 12,
    fontWeight: '600',
  },
  contextTextActive: {
    color: '#F5C451',
  },
  lensRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
  },
  utilCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensCluster: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 999,
    padding: 3,
    gap: 4,
  },
  lensBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  lensBtnActive: {
    backgroundColor: '#1E1E24',
  },
  lensText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12,
    fontWeight: '700',
  },
  lensTextActive: {
    color: '#F5C451',
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
    paddingTop: 2,
    paddingBottom: 6,
  },
  sideAction: {
    alignItems: 'center',
    gap: 5,
    width: 78,
  },
  sideIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiIconCircle: {
    backgroundColor: '#F5C451',
  },
  sideLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FFFFFF',
  },
  permissionScreen: {
    flex: 1,
    backgroundColor: '#09090B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permissionCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#15151B',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  permIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  permDesc: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  permPrimaryBtn: {
    width: '100%',
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  permPrimaryText: {
    color: '#111114',
    fontSize: 15,
    fontWeight: '700',
  },
  permSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  permSecondaryText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13.5,
    fontWeight: '500',
  },
});
