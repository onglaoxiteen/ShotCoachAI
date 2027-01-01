import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnePoseSvgShapes } from './PoseOverlay';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  ExtractedPoseResult,
  extractPoseFromPhotoOnDeviceAsync,
  IS_NATIVE_VISION_AVAILABLE,
} from '../../modules/shotcoach-vision/src';
import { POSE_CATEGORIES } from '../data/poseCatalog';
import { generatePoseGuideWithAI } from '../services/aiCoach';
import {
  mergeUniqueTags,
  normalizeTag,
  POSE_RENDER_MODE_LABELS,
  saveCustomPose,
} from '../services/customPoseStore';
import { PoseCategory, PoseRenderMode, PoseTemplate } from '../types';

interface AddCustomPoseModalProps {
  visible: boolean;
  availableTags: string[];
  proxyUrl?: string;
  aiConsentAccepted?: boolean | null;
  onClose: () => void;
  onSaved: (pose: PoseTemplate) => void;
}

const SELECTABLE_CATEGORIES = POSE_CATEGORIES.filter(
  (c): c is { id: Exclude<PoseCategory, 'all'>; label: string } => c.id !== 'all',
);

const RENDER_MODE_ORDER: PoseRenderMode[] = ['silhouette', 'sketch', 'angles', 'formation'];

export const AddCustomPoseModal: React.FC<AddCustomPoseModalProps> = ({
  visible,
  availableTags,
  proxyUrl = '',
  aiConsentAccepted = null,
  onClose,
  onSaved,
}) => {
  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedPoseResult | null>(null);
  const [previewMode, setPreviewMode] = useState<PoseRenderMode>('silhouette');
  const [name, setName] = useState('');
  const [shortTip, setShortTip] = useState('');
  const [steps, setSteps] = useState<[string, string, string]>(['', '', '']);
  const [generatingGuide, setGeneratingGuide] = useState(false);
  const [category, setCategory] = useState<Exclude<PoseCategory, 'all'>>('cafe');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 });

  const allTagOptions = useMemo(
    () => mergeUniqueTags(selectedTags, availableTags),
    [availableTags, selectedTags],
  );

  const toggleTag = (tag: string) => {
    const key = tag.toLowerCase();
    setSelectedTags((prev) =>
      prev.some((t) => t.toLowerCase() === key)
        ? prev.filter((t) => t.toLowerCase() !== key)
        : [...prev, tag],
    );
    Haptics.selectionAsync().catch(() => {});
  };

  const handleAddTagFromInput = () => {
    const cleaned = normalizeTag(tagInput);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    const existing = allTagOptions.find((t) => t.toLowerCase() === key);
    const finalTag = existing ?? cleaned;
    setSelectedTags((prev) =>
      prev.some((t) => t.toLowerCase() === key) ? prev : [...prev, finalTag],
    );
    setTagInput('');
    Haptics.selectionAsync().catch(() => {});
  };

  const availableModes = useMemo<PoseRenderMode[]>(() => {
    if (!extracted) return [];
    const list: PoseRenderMode[] = [];
    if (extracted.silhouetteUri) list.push('silhouette');
    if (extracted.sketchUri) list.push('sketch');
    if (extracted.anglesShapes.length > 0) list.push('angles');
    if (extracted.formationShapes.length > 0) list.push('formation');
    return list;
  }, [extracted]);

  const resetForm = () => {
    setSourceUri(null);
    setExtracted(null);
    setName('');
    setShortTip('');
    setSteps(['', '', '']);
    setGeneratingGuide(false);
    setCategory('cafe');
    setSelectedTags([]);
    setTagInput('');
    setPreviewMode('silhouette');
    setExtracting(false);
    setSaving(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleGeneratePoseGuide = async () => {
    if (!sourceUri) {
      Alert.alert('Chưa có ảnh mẫu', 'Hãy chọn 1 tấm ảnh mẫu trước nhé.');
      return;
    }
    if (aiConsentAccepted === false) {
      Alert.alert(
        'Đang ở chế độ offline',
        'Bạn đã tắt quyền gửi ảnh lên AI bên thứ ba. Mở tab "Tôi" để bật lại nếu muốn dùng tính năng tạo hướng dẫn tự động.',
      );
      return;
    }
    if (!proxyUrl.trim()) {
      Alert.alert('Chưa cấu hình AI Proxy', 'Hãy kiểm tra URL Cloudflare Worker trong tab "Tôi".');
      return;
    }
    setGeneratingGuide(true);
    try {
      const guide = await generatePoseGuideWithAI({
        imageUri: extracted?.demoUri ?? sourceUri,
        proxyUrl,
        personCount: extracted?.personCount ?? 1,
        suggestedCategory: extracted?.suggestedCategory ?? category,
        existingTags: availableTags,
      });
      if (guide.suggestedName) setName(guide.suggestedName);
      if (guide.category) setCategory(guide.category);
      if (guide.tags.length > 0) {
        setSelectedTags((prev) => mergeUniqueTags(guide.tags, prev));
      }
      if (guide.shortTip) setShortTip(guide.shortTip);
      if (guide.steps.length > 0) {
        setSteps([
          guide.steps[0] ?? '',
          guide.steps[1] ?? '',
          guide.steps[2] ?? '',
        ]);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Alert.alert(
        'Không tạo được hướng dẫn AI',
        err instanceof Error ? err.message : 'Vui lòng thử lại hoặc tự nhập tay.',
      );
    } finally {
      setGeneratingGuide(false);
    }
  };

  const pickPhotoAndExtract = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Cần quyền ảnh', 'Vui lòng cho phép chọn ảnh mẫu từ thư viện iPhone.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsEditing: false,
      });
      if (picked.canceled || !picked.assets[0]?.uri) return;

      const uri = picked.assets[0].uri;
      setSourceUri(uri);
      setExtracted(null);
      setExtracting(true);

      if (!IS_NATIVE_VISION_AVAILABLE) {
        setExtracting(false);
        return;
      }

      const res = await extractPoseFromPhotoOnDeviceAsync(uri);
      setExtracting(false);
      if (res) {
        setExtracted(res);
        setPreviewMode(res.recommendedMode);
        if (res.suggestedCategory) {
          setCategory(res.suggestedCategory);
        } else if (res.personCount >= 3) {
          setCategory('group');
        } else if (res.personCount === 2) {
          setCategory('couple');
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      setExtracting(false);
      Alert.alert(
        'Lỗi chọn ảnh',
        err instanceof Error ? err.message : 'Không thể đọc ảnh mẫu lúc này.',
      );
    }
  };

  const handleSave = async () => {
    if (!sourceUri) {
      Alert.alert('Chưa có ảnh mẫu', 'Hãy chọn 1 tấm ảnh mẫu trước khi lưu nhé.');
      return;
    }
    setSaving(true);
    try {
      const effectiveMode =
        availableModes.length > 0
          ? availableModes.includes(previewMode)
            ? previewMode
            : availableModes[0]
          : 'angles';

      const pendingTag = normalizeTag(tagInput);
      const finalTags = mergeUniqueTags(selectedTags, pendingTag ? [pendingTag] : []);
      const cleanSteps = steps.map((s) => s.trim()).filter((s) => s.length > 0);

      const saved = await saveCustomPose({
        name: name.trim() || 'Dáng tự thêm',
        shortTip: shortTip.trim() || 'Ướm người theo khung mẫu và thả lỏng tự nhiên.',
        category,
        personCount: extracted?.personCount ?? 1,
        imageAspect: extracted?.imageAspect,
        demoTempUri: extracted?.demoUri ?? sourceUri,
        cutoutTempUri: extracted?.cutoutUri,
        silhouetteTempUri: extracted?.silhouetteUri,
        sketchTempUri: extracted?.sketchUri,
        anglesShapes: extracted?.anglesShapes ?? [],
        formationShapes: extracted?.formationShapes ?? [],
        previewAnglesShapes: extracted?.previewAnglesShapes,
        previewFormationShapes: extracted?.previewFormationShapes,
        previewViewBoxW: extracted?.previewViewBoxW,
        previewViewBoxH: extracted?.previewViewBoxH,
        defaultRenderMode: effectiveMode,
        tags: finalTags,
        steps: cleanSteps.length > 0 ? cleanSteps : undefined,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      resetForm();
      onSaved(saved);
    } catch (err) {
      Alert.alert(
        'Lỗi lưu khung dáng',
        err instanceof Error ? err.message : 'Không lưu được khung dáng vào máy.',
      );
    } finally {
      setSaving(false);
    }
  };

  const overlayMaskUri =
    previewMode === 'silhouette'
      ? extracted?.silhouetteUri
      : previewMode === 'sketch'
        ? extracted?.sketchUri
        : undefined;

  const rawPreviewShapes =
    previewMode === 'formation'
      ? extracted?.previewFormationShapes
      : extracted?.previewAnglesShapes;
  const usingPreviewAligned = Boolean(rawPreviewShapes && rawPreviewShapes.length > 0);
  const overlayShapes = usingPreviewAligned
    ? rawPreviewShapes ?? []
    : previewMode === 'formation'
      ? extracted?.formationShapes ?? []
      : extracted?.anglesShapes ?? [];

  const svgViewBoxW = usingPreviewAligned ? extracted?.previewViewBoxW ?? 100 : 100;
  const svgViewBoxH = usingPreviewAligned ? extracted?.previewViewBoxH ?? 160 : 160;
  const imgAspect =
    extracted?.imageAspect && extracted.imageAspect > 0
      ? extracted.imageAspect
      : svgViewBoxW / Math.max(1, svgViewBoxH);

  let drawW = cardSize.width;
  let drawH = cardSize.height;
  if (cardSize.width > 0 && cardSize.height > 0 && usingPreviewAligned) {
    if (cardSize.width / cardSize.height > imgAspect) {
      drawH = cardSize.height;
      drawW = cardSize.height * imgAspect;
    } else {
      drawW = cardSize.width;
      drawH = cardSize.width / imgAspect;
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Thêm dáng từ ảnh mẫu</Text>
            <Pressable style={styles.closeBtn} onPress={handleClose}>
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {/* Image Picker & Live Multi-Style ANE Preview */}
            <Pressable
              style={styles.previewCard}
              onPress={pickPhotoAndExtract}
              onLayout={(e) => {
                const { width, height } = e.nativeEvent.layout;
                if (width !== cardSize.width || height !== cardSize.height) {
                  setCardSize({ width, height });
                }
              }}
            >
              {sourceUri ? (
                <>
                  <Image
                    source={{ uri: extracted?.demoUri ?? sourceUri }}
                    resizeMode="contain"
                    style={styles.previewBaseImg}
                  />
                  {extracting ? (
                    <View style={styles.extractOverlay}>
                      <ActivityIndicator size="large" color="#F5C451" />
                      <Text style={styles.extractText}>
                        Chip iPhone đang tách viền dáng & khớp xương...
                      </Text>
                    </View>
                  ) : overlayMaskUri ? (
                    <Image
                      source={{ uri: overlayMaskUri }}
                      resizeMode="contain"
                      style={styles.previewOverlayImg}
                    />
                  ) : overlayShapes.length > 0 ? (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.previewSvgWrap,
                        usingPreviewAligned && drawW > 0 && drawH > 0
                          ? { width: drawW, height: drawH }
                          : styles.previewSvgFallbackWrap,
                      ]}
                    >
                      <AnePoseSvgShapes
                        shapes={overlayShapes}
                        renderWidth={
                          usingPreviewAligned && drawW > 0
                            ? drawW
                            : Math.max(180, cardSize.width - 76)
                        }
                        renderHeight={
                          usingPreviewAligned && drawH > 0
                            ? drawH
                            : Math.max(220, cardSize.height - 24)
                        }
                        viewBoxW={svgViewBoxW}
                        viewBoxH={svgViewBoxH}
                        pixelStrokeWidth={1.9}
                        showJointDots={previewMode !== 'formation'}
                      />
                    </View>
                  ) : null}

                  <View style={styles.repickBadge}>
                    <Ionicons name="images-outline" size={12} color="#FFFFFF" />
                    <Text style={styles.repickText}>Đổi ảnh</Text>
                  </View>

                  {extracted && (
                    <View style={styles.aneInfoBadge}>
                      <View style={styles.aneDot} />
                      <Text style={styles.aneInfoText}>
                        ANE · {extracted.personCount > 0 ? `${extracted.personCount} người` : 'Chủ thể'}
                        {extracted.cutoutUri ? ' · Sticker' : ''}
                      </Text>
                    </View>
                  )}
                </>
              ) : (
                <View style={styles.emptyPicker}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="sparkles-outline" size={26} color="#F5C451" />
                  </View>
                  <Text style={styles.emptyTitle}>Chọn 1 ảnh mẫu từ iPhone</Text>
                  <Text style={styles.emptySub}>
                    Chip Neural Engine sẽ tự tách cả Viền dáng, Sketch nét trong, Đường góc & Đội hình (0 MB thêm)
                  </Text>
                </View>
              )}
            </Pressable>

            {!IS_NATIVE_VISION_AVAILABLE && sourceUri && (
              <View style={styles.noticeBox}>
                <Ionicons name="information-circle-outline" size={16} color="#F5C451" />
                <Text style={styles.noticeText}>
                  Đang chạy Expo Go: bạn vẫn lưu được ảnh demo làm mẫu đối chiếu; cần bản .ipa Native để chip iPhone tự bóc tách viền dáng & khung xương.
                </Text>
              </View>
            )}

            {/* Multi-style mode switcher pills */}
            {availableModes.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.label}>Kiểu hiển thị mặc định</Text>
                <View style={styles.modeRow}>
                  {RENDER_MODE_ORDER.filter((m) => availableModes.includes(m)).map((mode) => {
                    const active = mode === previewMode;
                    return (
                      <Pressable
                        key={mode}
                        style={[styles.modePill, active && styles.modePillActive]}
                        onPress={() => {
                          setPreviewMode(mode);
                          Haptics.selectionAsync().catch(() => {});
                        }}
                      >
                        <Text style={[styles.modeText, active && styles.modeTextActive]}>
                          {POSE_RENDER_MODE_LABELS[mode]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* AI Authoring Button (Gemini Flash standard) */}
            {sourceUri && (
              <Pressable
                style={[styles.aiGuideBtn, (generatingGuide || extracting) && { opacity: 0.65 }]}
                disabled={generatingGuide || extracting}
                onPress={handleGeneratePoseGuide}
              >
                {generatingGuide ? (
                  <>
                    <ActivityIndicator size="small" color="#F5C451" />
                    <Text style={styles.aiGuideBtnText}>Đang tạo hướng dẫn 3 bước...</Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="sparkles" size={16} color="#F5C451" />
                    <Text style={styles.aiGuideBtnText}>✨ AI Tạo hướng dẫn & Tag</Text>
                  </>
                )}
              </Pressable>
            )}

            {/* Name */}
            <View style={styles.section}>
              <Text style={styles.label}>Tên khung dáng</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Vd: Nghiêng vai quán cafe, Đứng chéo chân..."
                placeholderTextColor="rgba(255,255,255,0.35)"
                style={styles.input}
                maxLength={40}
              />
            </View>

            {/* Topic category */}
            <View style={styles.section}>
              <Text style={styles.label}>Chủ đề</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.catRow}
              >
                {SELECTABLE_CATEGORIES.map((cat) => {
                  const active = cat.id === category;
                  return (
                    <Pressable
                      key={cat.id}
                      style={[styles.catChip, active && styles.catChipActive]}
                      onPress={() => {
                        setCategory(cat.id);
                        Haptics.selectionAsync().catch(() => {});
                      }}
                    >
                      <Text style={[styles.catText, active && styles.catTextActive]}>
                        {cat.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Tags (tap existing to attach, type new to auto-create) */}
            <View style={styles.section}>
              <Text style={styles.label}>
                Thẻ tag ({selectedTags.length > 0 ? `${selectedTags.length} đã chọn` : 'bấm để gắn hoặc nhập mới'})
              </Text>
              <View style={styles.tagInputRow}>
                <TextInput
                  value={tagInput}
                  onChangeText={setTagInput}
                  placeholder="Nhập tag mới (vd: áo dài trắng, cầu thang)..."
                  placeholderTextColor="rgba(255,255,255,0.35)"
                  style={[styles.input, { flex: 1 }]}
                  maxLength={28}
                  returnKeyType="done"
                  onSubmitEditing={handleAddTagFromInput}
                />
                <Pressable
                  style={[styles.tagAddBtn, !tagInput.trim() && { opacity: 0.45 }]}
                  disabled={!tagInput.trim()}
                  onPress={handleAddTagFromInput}
                >
                  <Ionicons name="add" size={18} color="#111114" />
                </Pressable>
              </View>
              <View style={styles.tagWrap}>
                {allTagOptions.map((tag) => {
                  const selected = selectedTags.some(
                    (t) => t.toLowerCase() === tag.toLowerCase(),
                  );
                  return (
                    <Pressable
                      key={tag}
                      style={[styles.tagChip, selected && styles.tagChipActive]}
                      onPress={() => toggleTag(tag)}
                    >
                      <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>
                        #{tag}
                      </Text>
                      {selected && <Ionicons name="close" size={11} color="#111114" />}
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* 3-step Pose Guide (editable) */}
            <View style={styles.section}>
              <Text style={styles.label}>Hướng dẫn 3 bước tạo dáng (tuỳ chọn)</Text>
              {[
                { idx: 0, placeholder: '1. Thân / Chân (vd: Xoay vai 45°, dồn trọng tâm chân sau)' },
                { idx: 1, placeholder: '2. Tay / Đạo cụ (vd: Một tay chạm nhẹ tóc hoặc cầm ly)' },
                { idx: 2, placeholder: '3. Mặt / Ánh nhìn (vd: Nghiêng mặt đón sáng, cười nhẹ)' },
              ].map(({ idx, placeholder }) => (
                <TextInput
                  key={idx}
                  value={steps[idx]}
                  onChangeText={(txt) => {
                    setSteps((prev) => {
                      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
                      next[idx] = txt;
                      return next;
                    });
                  }}
                  placeholder={placeholder}
                  placeholderTextColor="rgba(255,255,255,0.32)"
                  style={[styles.input, { marginBottom: idx < 2 ? 6 : 0 }]}
                  maxLength={100}
                />
              ))}
            </View>

            {/* Optional tip */}
            <View style={styles.section}>
              <Text style={styles.label}>Mẹo ngắn (tuỳ chọn)</Text>
              <TextInput
                value={shortTip}
                onChangeText={setShortTip}
                placeholder="Vd: Cằm hơi ngẩng, tay phải chạm nhẹ tóc..."
                placeholderTextColor="rgba(255,255,255,0.35)"
                style={styles.input}
                maxLength={80}
              />
            </View>

            <Pressable
              style={[styles.saveBtn, (!sourceUri || saving || extracting) && styles.saveBtnDisabled]}
              disabled={!sourceUri || saving || extracting}
              onPress={handleSave}
            >
              {saving ? (
                <ActivityIndicator color="#111114" />
              ) : (
                <>
                  <Ionicons name="bookmark" size={16} color="#111114" />
                  <Text style={styles.saveText}>Lưu vào thư viện dáng</Text>
                </>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    height: '88%',
    backgroundColor: '#121217',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17.5,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    paddingBottom: 32,
    gap: 14,
  },
  previewCard: {
    height: 290,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBaseImg: {
    width: '100%',
    height: '100%',
  },
  previewOverlayImg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  previewSvgWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewSvgFallbackWrap: {
    top: 12,
    bottom: 12,
    left: 0,
    right: 0,
    paddingHorizontal: 38,
  },
  extractOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(9,9,11,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 24,
  },
  extractText: {
    color: '#FEF3C7',
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  repickBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.76)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  repickText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  aneInfoBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.45)',
  },
  aneDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  aneInfoText: {
    color: '#D1FAE5',
    fontSize: 11,
    fontWeight: '600',
  },
  emptyPicker: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 8,
  },
  emptyIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(245,196,81,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(245,196,81,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.32)',
  },
  noticeText: {
    flex: 1,
    color: '#FEF3C7',
    fontSize: 11.5,
    lineHeight: 16,
  },
  section: {
    gap: 7,
  },
  label: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '600',
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modePill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modePillActive: {
    backgroundColor: '#F5C451',
    borderColor: '#FDE68A',
  },
  modeText: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
    fontWeight: '600',
  },
  modeTextActive: {
    color: '#111114',
    fontWeight: '700',
  },
  input: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: '#FFFFFF',
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  catRow: {
    gap: 7,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  catChipActive: {
    backgroundColor: '#F5C451',
  },
  catText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '600',
  },
  catTextActive: {
    color: '#111114',
    fontWeight: '700',
  },
  saveBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#F5C451',
    borderRadius: 14,
    paddingVertical: 14,
  },
  saveBtnDisabled: {
    opacity: 0.45,
  },
  saveText: {
    color: '#111114',
    fontSize: 14.5,
    fontWeight: '800',
  },
  tagInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tagAddBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 2,
  },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  tagChipActive: {
    backgroundColor: '#F5C451',
    borderColor: '#FDE68A',
  },
  tagChipText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  tagChipTextActive: {
    color: '#111114',
    fontWeight: '700',
  },
  aiGuideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 13,
    backgroundColor: 'rgba(245,196,81,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.48)',
  },
  aiGuideBtnText: {
    color: '#FDE68A',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
