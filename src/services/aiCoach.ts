import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { POSE_CATALOG } from '../data/poseCatalog';
import { AICoachResult, ContextHint, GridMode } from '../types';

export interface AnalyzeFrameInput {
  imageUri: string;
  contextHint: ContextHint;
  rollDeg: number;
  pitchDeg: number;
  proxyUrl: string;
  activePoseId?: string | null;
}

const ANGLE_LABELS: Record<AICoachResult['recommended_angle'], string> = {
  low_angle: 'Góc thấp (hạ máy ngang hông)',
  eye_level: 'Ngang tầm mắt',
  high_angle: 'Góc cao nhẹ (chếch 20–30°)',
  top_down: 'Từ trên xuống (90°)',
  over_shoulder: 'Qua vai / góc nghiêng',
};

/**
 * Resize and compress the camera frame locally before uploading to the Cloud AI proxy.
 * Targets ~45–80KB JPEG so uploads are snappy even on 4G while preserving composition cues.
 */
async function compressFrameForAI(uri: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: 768 });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.65,
    base64: true,
  });
  if (!saved.base64) {
    throw new Error('Không thể nén ảnh để gửi AI phân tích.');
  }
  return saved.base64;
}

function buildDemoCoaching(
  contextHint: ContextHint,
  rollDeg: number,
  pitchDeg: number,
): AICoachResult {
  const tiltNote =
    Math.abs(rollDeg) > 1.8
      ? `Máy đang nghiêng ${Math.abs(rollDeg).toFixed(1)}° — xoay lại cho đường chân trời thật thẳng.`
      : 'Độ cân bằng ngang đang tốt, giữ chắc tay khi bấm chụp.';

  const templates: Record<ContextHint, Omit<AICoachResult, 'source' | 'analyzed_at'>> = {
    auto: {
      scene_detected: 'Khung cảnh đời thường (bản thử nghiệm UX)',
      lighting_note: 'Ưu tiên quay chủ thể về phía ánh sáng mềm để da/vật thể nổi bật.',
      recommended_lens: '1x',
      recommended_angle: pitchDeg < -35 ? 'top_down' : 'eye_level',
      recommended_angle_label:
        pitchDeg < -35 ? ANGLE_LABELS.top_down : ANGLE_LABELS.eye_level,
      composition_score: Math.abs(rollDeg) <= 1.5 ? 78 : 64,
      angle_tip:
        pitchDeg < -35
          ? 'Giữ máy song song mặt phẳng bên dưới, lùi nhẹ để lấy đủ viền.'
          : `Hạ nhẹ máy ngang ngực để chủ thể cân đối hơn. ${tiltNote}`,
      composition_tip: 'Đặt điểm nhấn vào giao điểm lưới 1/3 và chừa khoảng thoáng phía trên.',
      pose_tip: 'Nếu có người: xoay vai 45°, một chân bước nhẹ lên trước để tự nhiên hơn.',
      subject_voice_prompt:
        'Xoay nhẹ vai qua một bên, thả lỏng tay và nhìn lệch khỏi ống kính một chút nhé.',
      avoid_warning: 'Tránh để cạnh bàn, cột điện hoặc rìa khung cắt ngang khớp cổ tay, đầu gối.',
      recommended_grid: 'thirds',
      suggested_poses: [
        {
          pose_id: 'portrait_3_4_angle',
          label: 'Nghiêng vai 45°',
          reason: 'An toàn, dễ đẹp với hầu hết ánh sáng và bối cảnh.',
        },
        {
          pose_id: 'full_leg_extension',
          label: 'Kéo chân góc thấp',
          reason: 'Tối ưu tỉ lệ cơ thể khi muốn lấy toàn thân.',
        },
        {
          pose_id: 'seated_table_prop',
          label: 'Ngồi bàn cầm đạo cụ',
          reason: 'Tạo chiều sâu khi có bàn, ly nước hoặc vật cầm tay.',
        },
      ],
    },
    portrait: {
      scene_detected: 'Chân dung / bán thân (bản thử nghiệm UX)',
      lighting_note: 'Chuyển sang 2x giúp mặt thon và nền phía sau gọn hơn.',
      recommended_lens: '2x',
      recommended_angle: 'eye_level',
      recommended_angle_label: ANGLE_LABELS.eye_level,
      composition_score: Math.abs(rollDeg) <= 1.5 ? 81 : 67,
      angle_tip: `Lùi lại 1 bước, dùng tiêu cự 2x và giữ máy ngang tầm mắt mẫu. ${tiltNote}`,
      composition_tip: 'Canh mắt ở đường ngang 1/3 phía trên, chừa khoảng trống 10% trên đỉnh đầu.',
      pose_tip: 'Hạ thấp cằm nhẹ, đưa 1 tay chạm hờ má hoặc tóc cho đỡ gượng.',
      subject_voice_prompt: 'Em xoay mặt nhẹ về phía sáng, đặt hờ một tay gần má rồi cười nhẹ nha.',
      avoid_warning: 'Tránh dí sát góc rộng 0.5x vào mặt và tránh ngược sáng mạnh sau lưng.',
      recommended_grid: 'golden',
      suggested_poses: [
        {
          pose_id: 'portrait_3_4_angle',
          label: 'Nghiêng vai 45°',
          reason: 'Tạo đường nét khuôn mặt rõ và tự nhiên.',
        },
        {
          pose_id: 'portrait_chin_rest',
          label: 'Chống cằm tự nhiên',
          reason: 'Che khuyết điểm khung bàn chật, ánh mắt thu hút.',
        },
        {
          pose_id: 'portrait_over_shoulder',
          label: 'Ngoái nhìn qua vai',
          reason: 'Có cảm giác chuyển động tự nhiên, không bị cứng.',
        },
      ],
    },
    full_body: {
      scene_detected: 'Toàn thân / kéo chân (bản thử nghiệm UX)',
      lighting_note: 'Chú ý đừng để bóng đổ cắt ngang khuôn mặt khi chụp ngoài trời.',
      recommended_lens: '1x',
      recommended_angle: 'low_angle',
      recommended_angle_label: ANGLE_LABELS.low_angle,
      composition_score: pitchDeg > 8 && Math.abs(rollDeg) <= 1.5 ? 85 : 69,
      angle_tip: 'Hạ máy xuống ngang hông hoặc thấp hơn, hơi ngửa ống kính nhẹ lên.',
      composition_tip: 'Đặt mũi chân sát mép dưới khung (5–10% lề), chừa nền rộng phía trên đầu.',
      pose_tip: 'Dồn trọng tâm chân sau, mũi chân trước hướng về phía máy để chân dài hơn.',
      subject_voice_prompt: 'Em bước nhẹ một chân về trước, thả lỏng vai và nghiêng người qua trái một chút.',
      avoid_warning: 'Không cắt ngang mắt cá chân hoặc đầu gối ở mép dưới khung.',
      recommended_grid: 'thirds',
      suggested_poses: [
        {
          pose_id: 'full_leg_extension',
          label: 'Kéo chân góc thấp',
          reason: 'Tối đa hóa tỉ lệ đôi chân tự nhiên.',
        },
        {
          pose_id: 'full_lean_wall',
          label: 'Tựa nhẹ tường / lan can',
          reason: 'Rất hợp khi có vách tường, cột hoặc lan can bên cạnh.',
        },
        {
          pose_id: 'dynamic_walk_candid',
          label: 'Bước đi tự nhiên',
          reason: 'Tránh cảm giác đứng tạo dáng cứng.',
        },
      ],
    },
    group: {
      scene_detected: 'Cặp đôi / nhóm người (bản thử nghiệm UX)',
      lighting_note: 'Đảm bảo ánh sáng phủ đều cả nhóm, không có người bị tối mặt.',
      recommended_lens: '0.5x',
      recommended_angle: 'eye_level',
      recommended_angle_label: ANGLE_LABELS.eye_level,
      composition_score: Math.abs(rollDeg) <= 1.5 ? 80 : 62,
      angle_tip: `Chuyển 0.5x hoặc lùi xa hơn 1 bước, giữ máy thật thẳng ngang ngực nhóm. ${tiltNote}`,
      composition_tip: 'Xếp đội hình tam giác hoặc cao thấp so le thay vì đứng một hàng ngang.',
      pose_tip: 'Cho mọi người khép sát vai về tâm, đếm 3-2-1 chụp 2–3 tấm liên tiếp.',
      subject_voice_prompt: 'Cả nhà nghiêng nhẹ về giữa, mở to mắt cười tươi nào: một, hai, ba!',
      avoid_warning: 'Không đứng sát rìa ngoài ống kính góc rộng (dễ bị méo mặt).',
      recommended_grid: 'thirds',
      suggested_poses: [
        {
          pose_id: 'couple_side_lean',
          label: 'Cặp đôi tựa vai',
          reason: 'Tạo sự kết nối tự nhiên cho 2 người.',
        },
        {
          pose_id: 'group_triangle_3',
          label: 'Nhóm 3 người tam giác',
          reason: 'Đội hình cân đối, ai cũng nổi bật.',
        },
        {
          pose_id: 'group_row_4',
          label: 'Gia đình 4 người so le',
          reason: 'Không ai bị che mặt trong khung hẹp.',
        },
      ],
    },
    landscape: {
      scene_detected: 'Phong cảnh / kiến trúc (bản thử nghiệm UX)',
      lighting_note: 'Ưu tiên giữ trời không cháy sáng — chạm giữ vào vùng sáng nếu cần.',
      recommended_lens: '0.5x',
      recommended_angle: 'eye_level',
      recommended_angle_label: ANGLE_LABELS.eye_level,
      composition_score: Math.abs(rollDeg) <= 1 ? 86 : 63,
      angle_tip: `Căn thật thẳng đường chân trời (hiện tại ${rollDeg.toFixed(1)}°).`,
      composition_tip: 'Áp dụng tỉ lệ 1/3: trời đẹp lấy 2/3 trên, tiền cảnh đẹp lấy 2/3 dưới.',
      pose_tip: 'Nếu muốn thêm người làm điểm nhấn, cho đứng nhỏ ở giao điểm 1/3 phía dưới.',
      subject_voice_prompt: 'Bạn đứng xoay lưng nhìn ra khung cảnh nhé, đứng yên 2 giây thôi.',
      avoid_warning: 'Tránh để đường chân trời cắt ngay giữa khung 50/50 thiếu điểm nhấn.',
      recommended_grid: 'diagonal',
      suggested_poses: [
        {
          pose_id: 'full_wide_scenery',
          label: 'Nhỏ giữa khung cảnh rộng',
          reason: 'Giữ trọn vẻ hùng vĩ của bối cảnh.',
        },
        {
          pose_id: 'dynamic_walk_candid',
          label: 'Bước đi tự nhiên',
          reason: 'Thêm sức sống cho ảnh du lịch / phố.',
        },
        {
          pose_id: 'full_lean_wall',
          label: 'Tựa nhẹ lan can',
          reason: 'Đẹp cho ảnh view ban công, cầu, bờ kè.',
        },
      ],
    },
    object_food: {
      scene_detected: 'Đồ ăn / đồ vật / góc bàn (bản thử nghiệm UX)',
      lighting_note: 'Ánh sáng xiên từ bên cạnh giúp món ăn/sản phẩm có khối rõ nét hơn.',
      recommended_lens: '2x',
      recommended_angle: 'high_angle',
      recommended_angle_label: ANGLE_LABELS.high_angle,
      composition_score: 79,
      angle_tip: 'Đồ phẳng (bánh, sổ, bàn nhiều món) chụp 90° từ trên; ly nước chụp chếch 45°.',
      composition_tip: 'Dùng tiêu cự 2x để tránh méo ly/đĩa, chừa khoảng trống thoáng 1 bên.',
      pose_tip: 'Thử đưa một bàn tay vào khung (cầm ly, kéo đĩa nhẹ) để ảnh có câu chuyện.',
      subject_voice_prompt: 'Cầm nhẹ tay vào quai ly rồi giữ yên một chút để lấy nét nhé.',
      avoid_warning: 'Tránh để bóng điện thoại đổ thẳng lên mặt bàn hoặc đĩa thức ăn.',
      recommended_grid: 'golden',
      suggested_poses: [
        {
          pose_id: 'seated_table_prop',
          label: 'Ngồi bàn cầm đạo cụ',
          reason: 'Kết hợp gọn giữa người và món/đồ trên bàn.',
        },
        {
          pose_id: 'portrait_chin_rest',
          label: 'Chống cằm tự nhiên',
          reason: 'Kéo nét người vào gần vật thể tạo cảm giác ấm áp.',
        },
        {
          pose_id: 'portrait_3_4_angle',
          label: 'Nghiêng vai 45°',
          reason: 'Đẹp nếu muốn chuyển sang chụp chân dung cùng bàn.',
        },
      ],
    },
  };

  return {
    source: 'demo_mode',
    analyzed_at: new Date().toISOString(),
    ...templates[contextHint],
  };
}

function normalizeGrid(val: unknown): GridMode {
  if (val === 'thirds' || val === 'golden' || val === 'diagonal' || val === 'off') {
    return val;
  }
  return 'thirds';
}

function normalizeAngle(val: unknown): AICoachResult['recommended_angle'] {
  if (
    val === 'low_angle' ||
    val === 'eye_level' ||
    val === 'high_angle' ||
    val === 'top_down' ||
    val === 'over_shoulder'
  ) {
    return val;
  }
  return 'eye_level';
}

export async function analyzeCameraFrame(input: AnalyzeFrameInput): Promise<AICoachResult> {
  const trimmedUrl = input.proxyUrl.trim().replace(/\/+$/, '');

  // If no backend proxy is configured yet, return realistic demo guidance so UX can be tested immediately.
  if (!trimmedUrl) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return buildDemoCoaching(input.contextHint, input.rollDeg, input.pitchDeg);
  }

  const imageBase64 = await compressFrameForAI(input.imageUri);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    const response = await fetch(`${trimmedUrl}/v1/coach`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_base64: imageBase64,
        mime_type: 'image/jpeg',
        context_hint: input.contextHint,
        sensors: {
          roll_deg: input.rollDeg,
          pitch_deg: input.pitchDeg,
        },
        active_pose_id: input.activePoseId ?? null,
        available_poses: POSE_CATALOG.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          people: p.peopleCount,
        })),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Máy chủ AI trả lỗi (${response.status}): ${errorText || 'Vui lòng thử lại.'}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    const validPoseIds = new Set(POSE_CATALOG.map((p) => p.id));
    const rawPoses = Array.isArray(data.suggested_poses) ? data.suggested_poses : [];
    const suggestedPoses = rawPoses
      .filter(
        (item): item is { pose_id: string; label?: string; reason?: string } =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as { pose_id?: unknown }).pose_id === 'string' &&
          validPoseIds.has((item as { pose_id: string }).pose_id),
      )
      .slice(0, 3)
      .map((item) => {
        const match = POSE_CATALOG.find((p) => p.id === item.pose_id);
        return {
          pose_id: item.pose_id,
          label: item.label || match?.name || item.pose_id,
          reason: item.reason || match?.shortTip || '',
        };
      });

    const angle = normalizeAngle(data.recommended_angle);
    const lens =
      data.recommended_lens === '0.5x' ||
      data.recommended_lens === '1x' ||
      data.recommended_lens === '2x'
        ? data.recommended_lens
        : '1x';

    return {
      source: 'cloud_ai',
      scene_detected: String(data.scene_detected ?? 'Khung cảnh đã phân tích'),
      lighting_note: String(data.lighting_note ?? 'Chú ý hướng sáng chính chiếu vào chủ thể.'),
      recommended_lens: lens,
      recommended_angle: angle,
      recommended_angle_label:
        typeof data.recommended_angle_label === 'string'
          ? data.recommended_angle_label
          : ANGLE_LABELS[angle],
      composition_score:
        typeof data.composition_score === 'number'
          ? Math.max(0, Math.min(100, Math.round(data.composition_score)))
          : 75,
      angle_tip: String(data.angle_tip ?? 'Giữ máy ổn định và căn thẳng đường chân trời.'),
      composition_tip: String(data.composition_tip ?? 'Đặt điểm nhấn chính gần giao điểm 1/3.'),
      pose_tip: String(data.pose_tip ?? 'Xoay nhẹ góc nghiêng tự nhiên và thả lỏng vai.'),
      subject_voice_prompt: String(
        data.subject_voice_prompt ?? 'Thả lỏng vai và nhìn lệch nhẹ khỏi ống kính nhé.',
      ),
      avoid_warning: String(data.avoid_warning ?? 'Tránh cắt sát khớp hoặc ngược sáng mạnh.'),
      recommended_grid: normalizeGrid(data.recommended_grid),
      suggested_poses:
        suggestedPoses.length > 0
          ? suggestedPoses
          : buildDemoCoaching(input.contextHint, input.rollDeg, input.pitchDeg).suggested_poses,
      analyzed_at: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}
