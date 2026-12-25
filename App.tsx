import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  GestureResponderEvent,
  LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  CameraType,
  CameraView,
  FlashMode,
  FocusMode,
  LensInfo,
  useCameraPermissions,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as Speech from 'expo-speech';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';

import { CompositionGrid } from './src/components/CompositionGrid';
import { HorizonLevel } from './src/components/HorizonLevel';
import { PoseOverlay } from './src/components/PoseOverlay';
import { DotScanOverlay } from './src/components/DotScanOverlay';
import { ARComposeOverlay } from './src/components/ARComposeOverlay';
import { FocusReticle } from './src/components/FocusReticle';
import { ComposeBottomStrip } from './src/components/ComposeBottomStrip';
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
  AIComposePhase,
  AppSettings,
  CONTEXT_OPTIONS,
  ContextHint,
  GridMode,
  NormalizedPoint,
  RecommendedLens,
} from './src/types';

const GRID_ORDER: GridMode[] = ['thirds', 'golden', 'diagonal', 'off'];
const GRID_LABELS: Record<GridMode, string> = {
  thirds: '1/3',
  golden: 'Vàng',
  diagonal: 'Chéo',
  off: 'Tắt',
};

const LENS_FALLBACK_ZOOM: Record<RecommendedLens, number> = {
  '0.5x': 0,
  '1x': 0.02,
  '2x': 0.2,
};

function zoomMultiplierToValue(multiplier: number): number {
  // Smooth mapping: 1.0x -> 0, 2.0x -> 0.22, 2.6x -> 0.34
  const clamped = Math.max(1.0, Math.min(2.6, multiplier));
  return Number(((clamped - 1.0) * 0.21).toFixed(3));
}

function CameraCoachApp() {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [gridMode, setGridMode] = useState<GridMode>('thirds');
  const [contextHint, setContextHint] = useState<ContextHint>('auto');
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [lens, setLens] = useState<RecommendedLens>('1x');
  const [availableLenses, setAvailableLenses] = useState<LensInfo[]>([]);
  const [cameraZoom, setCameraZoom] = useState<number>(LENS_FALLBACK_ZOOM['1x']);
  const [autofocusMode, setAutofocusMode] = useState<FocusMode>('off');
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Tap-to-focus & Exposure Metering state
  const [focusTap, setFocusTap] = useState<{ x: number; y: number } | null>(null);
  const [focusNormalized, setFocusNormalized] = useState<NormalizedPoint | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);
  const [focusLocked, setFocusLocked] = useState(false);
  const [evValue, setEvValue] = useState(0);
  const focusHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAdjustingEvRef = useRef(false);

  // Subtle dark shutter blink (zero harsh white strobe at night)
  const shutterBlink = useRef(new Animated.Value(0)).current;

  // 4-step Doka-style AI Compose state
  const [composePhase, setComposePhase] = useState<AIComposePhase>('idle');
  const [tipCycleIdx, setTipCycleIdx] = useState(0);
  const zoomAnimTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [activePoseId, setActivePoseId] = useState<string | null>(null);
  const [poseMirrored, setPoseMirrored] = useState(false);
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 });

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAnalyzingStatic, setIsAnalyzingStatic] = useState(false);
  const [aiResult, setAiResult] = useState<AICoachResult | null>(null);
  const [showCoachSheet, setShowCoachSheet] = useState(false);
  const [showPosePicker, setShowPosePicker] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [pendingAnalyzeUri, setPendingAnalyzeUri] = useState<string | null>(null);

  const [reviewUri, setReviewUri] = useState<string | null>(null);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [photoSaved, setPhotoSaved] = useState(false);

  const sensors = useCameraSensors(settings.showHorizon || composePhase !== 'idle');
  const activePose = getPoseById(activePoseId);
  const isAnalyzing = composePhase === 'scanning' || isAnalyzingStatic;
  const isComposeMode = composePhase !== 'idle';

  useEffect(() => {
    loadSettings().then((loaded) => {
      setSettings(loaded);
      setGridMode(loaded.defaultGrid);
    });
  }, []);

  // Rotate concise 1-line tip pill every 4s in ready state
  useEffect(() => {
    if (composePhase !== 'ready') return;
    const id = setInterval(() => {
      setTipCycleIdx((prev) => (prev + 1) % 2);
    }, 4000);
    return () => clearInterval(id);
  }, [composePhase]);

  useEffect(() => {
    return () => {
      if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
    };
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

  const handleCameraReady = useCallback(async () => {
    if (Platform.OS !== 'ios' || !cameraRef.current) return;
    try {
      const lenses = await cameraRef.current.getAvailableLensesAsync();
      if (Array.isArray(lenses)) {
        setAvailableLenses(lenses);
      }
    } catch {
      // Fallback silently to software zoom mapping
    }
  }, []);

  const getSelectedLensDeviceType = (): string | undefined => {
    if (Platform.OS !== 'ios' || facing !== 'back' || availableLenses.length === 0) {
      return undefined;
    }
    const targetType =
      lens === '0.5x'
        ? 'AVCaptureDeviceTypeBuiltInUltraWideCamera'
        : lens === '2x'
          ? 'AVCaptureDeviceTypeBuiltInTelephotoCamera'
          : 'AVCaptureDeviceTypeBuiltInWideAngleCamera';
    const match = availableLenses.find((l) => l.deviceType === targetType);
    return match?.deviceType;
  };

  const selectedLensDeviceType = getSelectedLensDeviceType();

  const applyLens = useCallback(
    (nextLens: RecommendedLens) => {
      setLens(nextLens);
      const hasHardware =
        Platform.OS === 'ios' &&
        facing === 'back' &&
        availableLenses.some((l) =>
          nextLens === '0.5x'
            ? l.deviceType === 'AVCaptureDeviceTypeBuiltInUltraWideCamera'
            : nextLens === '2x'
              ? l.deviceType === 'AVCaptureDeviceTypeBuiltInTelephotoCamera'
              : l.deviceType === 'AVCaptureDeviceTypeBuiltInWideAngleCamera',
        );
      setCameraZoom(hasHardware ? 0 : LENS_FALLBACK_ZOOM[nextLens]);
    },
    [availableLenses, facing],
  );

  const scheduleFocusHide = useCallback((locked: boolean) => {
    if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
    if (locked || isAdjustingEvRef.current) return;
    focusHideTimerRef.current = setTimeout(() => {
      setFocusVisible(false);
      // Clear pinned focus point when reticle auto-dismisses so hint never gets stuck
      setFocusNormalized(null);
      setEvValue(0);
    }, 3400);
  }, []);

  const handleStageTap = useCallback(
    (event: GestureResponderEvent) => {
      if (composePhase === 'scanning' || viewSize.width <= 0 || viewSize.height <= 0) return;
      const { locationX, locationY } = event.nativeEvent;
      // Ignore taps right at top bar edges
      if (locationY < 86 || locationY > viewSize.height - 20) return;

      setFocusTap({ x: locationX, y: locationY });
      setFocusNormalized({
        x: Math.round((locationX / viewSize.width) * 1000),
        y: Math.round((locationY / viewSize.height) * 1000),
      });
      setFocusVisible(true);
      setFocusLocked(false);
      setEvValue(0);
      Haptics.selectionAsync().catch(() => {});

      // Pulse iOS autofocus mode briefly to re-trigger focus sweep
      if (Platform.OS === 'ios') {
        setAutofocusMode('on');
        setTimeout(() => setAutofocusMode('off'), 260);
      }

      scheduleFocusHide(false);
    },
    [composePhase, scheduleFocusHide, viewSize.height, viewSize.width],
  );

  const handleExitCompose = useCallback(() => {
    if (zoomAnimTimerRef.current) {
      clearInterval(zoomAnimTimerRef.current);
      zoomAnimTimerRef.current = null;
    }
    setComposePhase('idle');
    setAiResult(null);
    setActivePoseId(null);
    setCameraZoom(LENS_FALLBACK_ZOOM[lens]);
    Speech.stop().catch(() => {});
    setIsSpeaking(false);
    Haptics.selectionAsync().catch(() => {});
  }, [lens]);

  const smoothZoomTo = useCallback(
    (targetZoom: number) => {
      if (zoomAnimTimerRef.current) clearInterval(zoomAnimTimerRef.current);
      const start = cameraZoom;
      const end = Math.max(0, Math.min(0.42, targetZoom));
      if (Math.abs(end - start) < 0.02) return;
      let step = 0;
      const totalSteps = 18;
      zoomAnimTimerRef.current = setInterval(() => {
        step += 1;
        const t = step / totalSteps;
        const eased = 1 - (1 - t) * (1 - t);
        setCameraZoom(start + (end - start) * eased);
        if (step >= totalSteps && zoomAnimTimerRef.current) {
          clearInterval(zoomAnimTimerRef.current);
          zoomAnimTimerRef.current = null;
        }
      }, 45);
    },
    [cameraZoom],
  );

  const handleAimLocked = useCallback(() => {
    setComposePhase('zoom_frame');
    if (aiResult) {
      setGridMode(aiResult.recommended_grid);
      const desiredZoomVal = zoomMultiplierToValue(aiResult.recommended_zoom);
      smoothZoomTo(desiredZoomVal);
    }
  }, [aiResult, smoothZoomTo]);

  const handleZoomFrameDone = useCallback(() => {
    setComposePhase('ready');
    setTipCycleIdx(0);
    if (aiResult && settings.voiceEnabled && aiResult.has_person && aiResult.subject_voice_prompt) {
      Speech.speak(aiResult.subject_voice_prompt, {
        language: 'vi-VN',
        rate: 0.96,
        onStart: () => setIsSpeaking(true),
        onDone: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  }, [aiResult, settings.voiceEnabled]);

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

  const speakVietnamese = useCallback(async (text: string) => {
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
  }, []);

  const runAIAnalysis = useCallback(
    async (explicitUri?: string) => {
      const isStaticPhoto = !!explicitUri;
      if (isStaticPhoto) {
        setIsAnalyzingStatic(true);
      } else {
        setComposePhase('scanning');
        setFocusVisible(false);
      }

      try {
        let targetUri = explicitUri;
        if (!targetUri) {
          if (!cameraRef.current) {
            setComposePhase('idle');
            Alert.alert('Chưa sẵn sàng', 'Hãy mở camera hoặc chọn ảnh từ thư viện để AI phân tích.');
            return;
          }
          const frame = await cameraRef.current.takePictureAsync({
            quality: 0.5,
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
          focusPoint: isStaticPhoto ? null : focusNormalized,
          activePoseId,
        });

        setAiResult(result);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

        if (isStaticPhoto) {
          setShowCoachSheet(true);
        } else {
          // Enter Doka-style visual AR coaching flow directly on live camera!
          setComposePhase('aim_ring');
        }
      } catch (err) {
        if (!isStaticPhoto) setComposePhase('idle');
        const message =
          err instanceof Error ? err.message : 'Không thể phân tích khung hình lúc này.';
        Alert.alert('Lỗi AI gợi ý', message);
      } finally {
        if (isStaticPhoto) setIsAnalyzingStatic(false);
      }
    },
    [
      activePoseId,
      contextHint,
      focusNormalized,
      sensors.pitchDeg,
      sensors.rollDeg,
      settings.proxyUrl,
    ],
  );

  const handleRequestAI = useCallback(
    (explicitUri?: string) => {
      if (!explicitUri && composePhase !== 'idle') {
        handleExitCompose();
        return;
      }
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
    [composePhase, handleExitCompose, runAIAnalysis, settings.aiConsentAccepted, settings.proxyUrl],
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
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      shutterBlink.setValue(0);
      Animated.sequence([
        Animated.timing(shutterBlink, { toValue: 0.42, duration: 55, useNativeDriver: true }),
        Animated.timing(shutterBlink, { toValue: 0, duration: 110, useNativeDriver: true }),
      ]).start();

      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.92,
      });
      if (photo?.uri) {
        setReviewUri(photo.uri);
        setPhotoSaved(false);
      }
    } catch {
      shutterBlink.setValue(0);
      Alert.alert('Không chụp được ảnh', 'Vui lòng thử lại.');
    }
  }, [shutterBlink]);

  const handleShutterPress = () => {
    if (countdown !== null || composePhase === 'scanning') return;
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
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) {
        Alert.alert('Cần quyền Thư viện Ảnh', 'Hãy cho phép ứng dụng lưu ảnh vào iPhone.');
        return;
      }
      await MediaLibrary.Asset.create(reviewUri);
      setPhotoSaved(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Lỗi không xác định.';
      Alert.alert('Lưu thất bại', `Không thể lưu ảnh vào thư viện: ${detail}`);
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleApplyLensAndGrid = (nextLens: RecommendedLens, nextGrid: GridMode) => {
    applyLens(nextLens);
    setGridMode(nextGrid);
    Haptics.selectionAsync().catch(() => {});
    setShowCoachSheet(false);
  };

  // Subtle brightness/darkness visual metering overlay while EV slider is adjusted
  const evOverlayOpacity = Math.abs(evValue) * 0.14;
  const evOverlayColor = evValue >= 0 ? 'rgba(255,255,245,1)' : 'rgba(0,0,0,1)';

  // Single concise top pill when ready (no walls of text!)
  const readyShortLine = aiResult
    ? tipCycleIdx === 0
      ? aiResult.one_line_reason
      : aiResult.lighting_note
    : '';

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
            Mở camera để sử dụng AI căn góc trực quan kiểu AR, chạm lấy nét/đo sáng, lưới bố cục và
            khung tạo dáng cho mọi bối cảnh.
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
          isAnalyzing={isAnalyzingStatic}
          onSave={handleSavePhoto}
          onAnalyzePhoto={() => reviewUri && handleRequestAI(reviewUri)}
          onRetake={() => setReviewUri(null)}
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
          zoom={cameraZoom}
          autofocus={autofocusMode}
          selectedLens={selectedLensDeviceType}
          animateShutter={false}
          onCameraReady={handleCameraReady}
        />

        {/* Subtle visual EV metering preview tint */}
        {focusVisible && Math.abs(evValue) > 0.05 && (
          <View
            pointerEvents="none"
            style={[
              styles.absFill,
              {
                backgroundColor: evOverlayColor,
                opacity: evOverlayOpacity,
              },
            ]}
          />
        )}

        {/* Transparent tap layer for tap-to-focus & subject selection */}
        <Pressable style={styles.absFill} onPress={handleStageTap} />

        <CompositionGrid mode={gridMode} width={viewSize.width} height={viewSize.height} />

        <PoseOverlay
          pose={activePose}
          opacity={settings.poseOpacity}
          width={viewSize.width}
          height={viewSize.height}
          mirrored={poseMirrored}
        />

        {/* Doka-style scanning dot matrix */}
        <DotScanOverlay
          visible={composePhase === 'scanning'}
          width={viewSize.width}
          height={viewSize.height}
        />

        {/* Doka-style AR Aim Ring, Expanding Crop Frame, Clutter Warning & Pitch Gauge */}
        <ARComposeOverlay
          phase={composePhase}
          result={aiResult}
          width={viewSize.width}
          height={viewSize.height}
          livePitchDeg={sensors.pitchDeg}
          onAimLocked={handleAimLocked}
          onZoomFrameDone={handleZoomFrameDone}
        />

        {/* Tap-to-Focus yellow square + EV Sun Slider */}
        {focusTap && (
          <FocusReticle
            x={focusTap.x}
            y={focusTap.y}
            visible={focusVisible}
            evValue={evValue}
            locked={focusLocked}
            stageWidth={viewSize.width}
            onChangeEV={(next) => {
              setEvValue(next);
              scheduleFocusHide(focusLocked);
            }}
            onToggleLock={() => {
              const nextLock = !focusLocked;
              setFocusLocked(nextLock);
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              scheduleFocusHide(nextLock);
            }}
            onInteractionStart={() => {
              isAdjustingEvRef.current = true;
              if (focusHideTimerRef.current) clearTimeout(focusHideTimerRef.current);
            }}
            onInteractionEnd={() => {
              isAdjustingEvRef.current = false;
              scheduleFocusHide(focusLocked);
            }}
          />
        )}

        {/* Soft dark shutter blink instead of blinding white strobe */}
        <Animated.View
          pointerEvents="none"
          style={[styles.shutterBlink, { opacity: shutterBlink }]}
        />

        {countdown !== null && (
          <View style={styles.countdownOverlay}>
            <Text style={styles.countdownText}>{countdown}</Text>
          </View>
        )}

        {/* Top HUD: Normal Camera vs Focused AI Compose Mode */}
        <SafeAreaView edges={['top']} style={styles.topSafe} pointerEvents="box-none">
          {!isComposeMode ? (
            <>
              <BlurView intensity={36} tint="dark" style={styles.topBar}>
                <Pressable style={styles.topChip} onPress={cycleFlash}>
                  <Ionicons
                    name={
                      flash === 'on' ? 'flash' : flash === 'auto' ? 'flash-outline' : 'flash-off'
                    }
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
                  onPress={() =>
                    persistSettings({ ...settings, showHorizon: !settings.showHorizon })
                  }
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

              <View style={styles.horizonWrap} pointerEvents="none">
                <HorizonLevel
                  rollDeg={sensors.rollDeg}
                  pitchDeg={sensors.pitchDeg}
                  isLevel={sensors.isLevel}
                  angleLabel={sensors.angleLabel}
                  visible={settings.showHorizon}
                />
              </View>
            </>
          ) : (
            <View style={styles.composeTopBar}>
              <View style={styles.composeBadgePill}>
                <Ionicons name="sparkles" size={13} color="#5EEAD4" />
                <Text style={styles.composeBadgeText} numberOfLines={1}>
                  {composePhase === 'scanning'
                    ? 'Đang phân tích...'
                    : aiResult?.scene_detected || 'AI Compose'}
                </Text>
              </View>

              <View style={styles.composeTopActions}>
                {composePhase !== 'scanning' && (
                  <Pressable
                    style={styles.composeMiniBtn}
                    onPress={() => runAIAnalysis()}
                  >
                    <Ionicons name="refresh" size={16} color="#FFFFFF" />
                  </Pressable>
                )}
                <Pressable style={styles.composeMiniBtn} onPress={handleExitCompose}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          )}

          {/* Concise 1-line rotating insight pill once locked in Ready phase */}
          {composePhase === 'ready' && aiResult && (
            <Pressable style={styles.readyPill} onPress={() => setShowCoachSheet(true)}>
              <View style={styles.readyScoreBadge}>
                <Text style={styles.readyScoreText}>{aiResult.composition_score}</Text>
              </View>
              <Text style={styles.readyPillText} numberOfLines={2}>
                {readyShortLine}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.7)" />
            </Pressable>
          )}
        </SafeAreaView>

        {/* Bottom Floating Zone inside Camera View */}
        <View style={styles.floatingInfo} pointerEvents="box-none">
          {activePose && (
            <View style={styles.poseControlPill}>
              <Text style={styles.poseControlName} numberOfLines={1}>
                {activePose.name}
              </Text>
              <Pressable style={styles.miniAction} onPress={() => setPoseMirrored((v) => !v)}>
                <Ionicons name="swap-horizontal" size={15} color="#FFFFFF" />
              </Pressable>
              <Pressable
                style={styles.miniAction}
                onPress={() => {
                  const next = settings.poseOpacity >= 0.85 ? 0.35 : settings.poseOpacity + 0.25;
                  persistSettings({
                    ...settings,
                    poseOpacity: Math.min(1, Number(next.toFixed(2))),
                  });
                }}
              >
                <Text style={styles.miniOpacityText}>
                  {Math.round(settings.poseOpacity * 100)}%
                </Text>
              </Pressable>
              <Pressable style={styles.miniAction} onPress={() => setActivePoseId(null)}>
                <Ionicons name="close" size={15} color="#FB7185" />
              </Pressable>
            </View>
          )}

          {composePhase === 'ready' && aiResult ? (
            <ComposeBottomStrip
              result={aiResult}
              activePoseId={activePoseId}
              isSpeaking={isSpeaking}
              onSelectPose={(id) => {
                setActivePoseId((prev) => (prev === id ? null : id));
                Haptics.selectionAsync().catch(() => {});
              }}
              onSpeakPrompt={() => speakVietnamese(aiResult.subject_voice_prompt)}
              onOpenDetails={() => setShowCoachSheet(true)}
            />
          ) : composePhase === 'idle' && (focusLocked || (focusVisible && focusNormalized)) ? (
            <View style={styles.tipPill} pointerEvents="none">
              <Ionicons
                name={focusLocked ? 'lock-closed' : 'locate-outline'}
                size={13}
                color="#F5C451"
              />
              <Text style={styles.tipPillText} numberOfLines={1}>
                {focusLocked
                  ? 'Đã khóa nét — bấm "AI Compose" để căn góc'
                  : 'Đã chọn chủ thể — kéo mặt trời chỉnh sáng'}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Bottom Camera Controls: Normal vs Focused AI Compose */}
      <SafeAreaView
        edges={['bottom']}
        style={[styles.bottomDeck, isComposeMode && styles.bottomDeckFocused]}
      >
        {!isComposeMode ? (
          <>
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
                        applyLens(item);
                        Haptics.selectionAsync().catch(() => {});
                      }}
                    >
                      <Text style={[styles.lensText, selected && styles.lensTextActive]}>
                        {item}
                      </Text>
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
          </>
        ) : (
          <View style={styles.composeLensBar}>
            <Text style={styles.composeZoomLabel}>
              {aiResult && composePhase === 'ready'
                ? `Khung đề xuất · ${aiResult.recommended_zoom.toFixed(1)}x`
                : 'Chế độ AI Compose'}
            </Text>
          </View>
        )}

        {/* Main Shutter Dock */}
        <View style={styles.shutterRow}>
          {isComposeMode ? (
            aiResult?.has_person ? (
              <Pressable style={styles.sideAction} onPress={() => setShowPosePicker(true)}>
                <View style={styles.sideIconCircle}>
                  <Ionicons name="body-outline" size={22} color="#FFFFFF" />
                </View>
                <Text style={styles.sideLabel}>Khung dáng</Text>
              </Pressable>
            ) : (
              <Pressable
                style={styles.sideAction}
                onPress={() => runAIAnalysis()}
                disabled={composePhase === 'scanning'}
              >
                <View style={styles.sideIconCircle}>
                  <Ionicons name="refresh" size={22} color="#5EEAD4" />
                </View>
                <Text style={styles.sideLabel}>Quét lại</Text>
              </Pressable>
            )
          ) : (
            <Pressable style={styles.sideAction} onPress={() => setShowPosePicker(true)}>
              <View style={styles.sideIconCircle}>
                <Ionicons name="body-outline" size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.sideLabel}>Khung dáng</Text>
            </Pressable>
          )}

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
            disabled={composePhase === 'scanning'}
          >
            <View
              style={[
                styles.sideIconCircle,
                !isComposeMode ? styles.aiIconCircle : styles.exitAiCircle,
              ]}
            >
              {composePhase === 'scanning' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons
                  name={!isComposeMode ? 'scan-outline' : 'close'}
                  size={23}
                  color={!isComposeMode ? '#111114' : '#FFFFFF'}
                />
              )}
            </View>
            <Text
              style={[
                styles.sideLabel,
                { color: !isComposeMode ? '#F5C451' : 'rgba(255,255,255,0.9)' },
              ]}
            >
              {!isComposeMode ? 'AI Compose' : 'Thoát AI'}
            </Text>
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
        isAnalyzing={isAnalyzingStatic}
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
  absFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cameraStage: {
    flex: 1,
    overflow: 'hidden',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    backgroundColor: '#000000',
  },
  shutterBlink: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
  },
  composeTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  composeBadgePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(10,12,16,0.82)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.38)',
  },
  composeBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  composeTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  composeMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(10,12,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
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
  readyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
    maxWidth: '94%',
    backgroundColor: 'rgba(10,12,16,0.78)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.35)',
  },
  readyScoreBadge: {
    backgroundColor: 'rgba(52,211,153,0.18)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#34D399',
  },
  readyScoreText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '800',
  },
  readyPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
    flexShrink: 1,
  },
  floatingInfo: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    alignItems: 'center',
    gap: 8,
  },
  poseControlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(14,14,18,0.82)',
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
    gap: 6,
    backgroundColor: 'rgba(12,12,16,0.72)',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    maxWidth: '94%',
  },
  tipPillText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  bottomDeck: {
    backgroundColor: '#09090B',
    paddingTop: 10,
    paddingBottom: 6,
    gap: 10,
  },
  bottomDeckFocused: {
    paddingTop: 8,
    gap: 6,
  },
  composeLensBar: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  composeZoomLabel: {
    color: 'rgba(94,234,212,0.92)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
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
    width: 82,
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
  exitAiCircle: {
    backgroundColor: 'rgba(251,113,133,0.28)',
    borderWidth: 1.5,
    borderColor: '#FB7185',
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
