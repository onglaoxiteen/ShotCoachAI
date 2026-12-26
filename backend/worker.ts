/**
 * ShotCoach AI — Cloudflare Worker Proxy for Cloud Multimodal AI (Gemini API)
 *
 * v3-rubric-skills:
 * - Keeps single model chain (gemini-3.5-flash-lite + fallbacks) as requested
 * - Adds 4-axis Photography Rubric with hard deduction caps & server-side score summation
 * - Injects modular Photography Skill Playbooks + User Taste Profile + Aspect Ratio + Aperture advice
 * - Keeps GEMINI_API_KEY strictly on the server (never inside the iOS .ipa)
 */

export interface Env {
  GEMINI_API_KEY: string;
  /** Default: gemini-3.5-flash-lite (fast & cheap). Switch via env var anytime. */
  AI_MODEL?: string;
  ALLOWED_ORIGIN?: string;
}

interface IncomingPose {
  id: string;
  name: string;
  category: string;
  people: string;
}

interface TastePayload {
  preferred_style?: string;
  top_topics?: string[];
  auto_personalize?: boolean;
}

interface CoachRequestBody {
  image_base64: string;
  mime_type?: string;
  context_hint?: string;
  aspect_ratio?: string;
  desired_aperture?: string;
  taste_profile?: TastePayload | null;
  sensors?: {
    roll_deg?: number;
    pitch_deg?: number;
  };
  /** User-tapped focus/metering point in [0..1000] space */
  focus_point?: {
    x: number;
    y: number;
  } | null;
  active_pose_id?: string | null;
  available_poses?: IncomingPose[];
}

function buildCorsHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function jsonResponse(body: unknown, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(origin),
    },
  });
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function getGenreSkill(contextHint: string): string {
  switch (contextHint) {
    case 'portrait':
      return 'SKILL CHÂN DUNG: Mắt ở đường 1/3 trên, chừa khoảng thở đỉnh đầu, lens 2x gọn mặt, xóa phông f/1.4–f/2.8, tránh cột/vật mọc sau đầu.';
    case 'full_body':
      return 'SKILL TOÀN THÂN: Hạ máy ngang hông/ngực ngửa +8°..+14° để kéo chân, chân cách mép dưới 5–10%, không cắt cổ chân/đầu gối.';
    case 'group':
      return 'SKILL NHÓM/CẶP ĐÔI: Xếp tầng so le tam giác, đủ sáng đều trên mọi khuôn mặt, giữ nét sâu f/4.0–f/8.0 để người đứng sau không mờ.';
    case 'landscape':
      return 'SKILL PHONG CẢNH/DU LỊCH: Chân trời thẳng ở 1/3 trên hoặc 1/3 dưới, có tiền cảnh/đường dẫn tạo chiều sâu, giữ nét sâu f/8.0.';
    case 'object_food':
      return 'SKILL ĐỒ ĂN/ĐỒ VẬT: Hậu cảnh PHẢI sạch (trừ nặng nếu lộ quần áo rối, dây điện, rác), góc chếch 35–45° hoặc flat-lay 90°, xóa phông f/2.0–f/2.8 nếu đứng gần.';
    default:
      return 'SKILL TỔNG QUÁT: Xác định đúng thể loại cảnh (chân dung, toàn thân, nhóm, cảnh đẹp, đồ ăn/đồ vật), ưu tiên bố cục gọn sạch, loại rìa rối.';
  }
}

function getStyleSkill(style?: string): string {
  switch (style) {
    case 'minimal_korean':
      return 'GU THẨM MỸ USER: Tối giản Hàn Quốc — ưu tiên khoảng trống thoáng, màu dịu, TRỪ ĐIỂM MẠNH nếu nền thừa đồ/rối mắt.';
    case 'warm_film':
      return 'GU THẨM MỸ USER: Ấm áp Film — đánh giá cao khoảnh khắc tự nhiên, bóng mềm có chiều sâu, chấp nhận hạt nhẹ giàu cảm xúc.';
    case 'vivid_travel':
      return 'GU THẨM MỸ USER: Du lịch nổi bật — nhấn mạnh bối cảnh/địa điểm đặc trưng, khung rộng rõ cảnh, đường dẫn tốt.';
    default:
      return 'GU THẨM MỸ USER: Tự nhiên cân bằng — sáng trong, rõ chủ thể, hài hòa thực tế.';
  }
}

function buildSystemPrompt(body: CoachRequestBody): string {
  const poseList = (body.available_poses ?? [])
    .slice(0, 30)
    .map((p) => `- ${p.id}: ${p.name} (${p.category}, ${p.people})`)
    .join('\n');

  const roll = body.sensors?.roll_deg ?? 0;
  const pitch = body.sensors?.pitch_deg ?? 0;
  const aspectRatio = body.aspect_ratio || '3:4';
  const desiredAperture = body.desired_aperture || 'off';
  const taste = body.taste_profile;
  const topTopicsNote =
    taste?.auto_personalize && Array.isArray(taste.top_topics) && taste.top_topics.length > 0
      ? `Chủ đề user hay chụp & lưu nhất: ${taste.top_topics.join(', ')}. Hãy cá nhân hóa topic_tip thật thực tế.`
      : 'Chưa có lịch sử gu rõ ràng — gợi ý mẹo dễ áp dụng ngay cho người mới.';

  const focusNote = body.focus_point
    ? `Người dùng VỪA CHẠM màn hình tại tọa độ (x=${Math.round(body.focus_point.x)}, y=${Math.round(body.focus_point.y)}) trên thang [0..1000]. HÃY coi đối tượng tại đó là CHỦ THỂ CHÍNH.`
    : 'Người dùng chưa chạm chọn chủ thể cụ thể — tự xác định chủ thể nổi bật nhất.';

  return `Bạn là đạo diễn bố cục & giám khảo nhiếp ảnh AI cho người dùng iPhone phổ thông tại Việt Nam.

Thông số chụp hiện tại:
- Khung hình user chọn: ${aspectRatio}
- Khẩu độ xóa phông mong muốn: ${desiredAperture} (lưu ý: điện thoại iPhone cần đứng gần hơn hoặc bật Portrait khi dùng f/1.4–f/2.8; chụp cảnh/nhóm nên chọn f/4.0–f/8.0)
- Roll (nghiêng ngang): ${roll.toFixed(1)}° (gần 0° là thẳng)
- Pitch (góc máy dọc): ${pitch}° (>14° thấp hướng lên, <-18° cao chúi xuống, <-55° flat-lay 90°)
- Gợi ý thể loại: ${body.context_hint ?? 'auto'}
- ${focusNote}

Hệ thống Skill hướng dẫn đánh giá:
1. ${getGenreSkill(body.context_hint ?? 'auto')}
2. ${getStyleSkill(taste?.auto_personalize === false ? 'natural' : taste?.preferred_style)}
3. ${topTopicsNote}

=== RUBRIC CHẤM ĐIỂM BẮT BUỘC (4 trục, mỗi trục 0–25 điểm) ===
TUYỆT ĐỐI KHÔNG cho điểm cảm tính quanh 75! Hãy phân hóa dứt khoát theo lỗi thực tế trong ảnh:
- composition (0–25): Chủ thể đúng vị trí nhấn (1/3 hoặc trung tâm cân đối), tỉ lệ lấp khung hợp lý, khoảng thở tốt, không cắt cụt.
  * Trừ nặng (<= 14) nếu chủ thể lệch vô lý, quá bé/thừa mép nhiều, hoặc cắt ngang đầu/chân/tay.
- background_clean (0–25): Hậu cảnh sạch, tách chủ thể rõ, không rác thị giác.
  * LUẬT CỨNG: Nếu nhìn thấy quần áo rối, dây điện, rác, đồ bừa bộn, người qua đường chen sát hoặc cột mọc sau đầu → background_clean TỐI ĐA 13/25! Nếu hậu cảnh rất sạch, gọn, có bokeh dịu → 20–25.
- lighting (0–25): Ánh sáng chiếu đều/xéo đẹp, chủ thể nổi khối, không cháy trắng/tối bết.
  * LUẬT CỨNG: Ngược sáng tối mặt/tối chủ thể hoặc chói gắt → lighting TỐI ĐA 15/25.
- angle_pose (0–25): Góc máy hợp chủ thể (nhấn chân/đẹp dáng/nổi bật món ăn) + tư thế/sắp xếp tự nhiên (hoặc độ vững/gọn với đồ vật).
  * Góc ngang phẳng nhàm chán hoặc bị nghiêng rõ → angle_pose khoảng 12–17; góc chuẩn tôn chủ thể → 19–25.
Thang tổng tham chiếu (server sẽ tự cộng 4 trục): 40–57 Cần chỉnh | 58–72 Khá ổn | 73–84 Khá đẹp | 85–96 Xuất sắc.

Danh sách khung dáng (chỉ được chọn pose_id trong danh sách này):
${poseList || '- portrait_3_4_angle: Nghiêng vai 45°\n- full_leg_extension: Kéo chân góc thấp\n- seated_table_prop: Ngồi bàn cầm đạo cụ'}

Quy tắc tọa độ [0..1000]:
1. subject_point: tâm chủ thể chính.
2. best_crop: khung cắt ĐẸP NHẤT (gần tỉ lệ ${aspectRatio}, nằm gọn trong [0..1000], rộng/cao >= 380). Nếu thừa nền/đồ rối thì thu gọn để cắt bỏ rìa rối.
3. recommended_zoom: mức zoom tương ứng best_crop (1.0 đến 2.4).
4. clutter_boxes: tối đa 2 vùng rối/thừa thực sự thấy trong ảnh (rỗng [] nếu nền sạch).
5. recommended_aperture: chọn 1 trong ['off','f1.4','f2.0','f2.8','f4.0','f8.0'] phù hợp nhất cho cảnh này.
6. target_pitch_deg: góc dọc mong muốn.
7. has_person: true nếu có người rõ trong khung, false nếu chỉ là đồ vật/cảnh/đồ ăn.
8. Câu chữ (one_line_reason, rubric_note, topic_tip, angle_tip, composition_tip, pose_tip, lighting_note, avoid_warning) PHẢI cực ngắn, tự nhiên tiếng Việt (tối đa 14–18 chữ).`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsOrigin = env.ALLOWED_ORIGIN || '*';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(corsOrigin) });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      const cf = (request as Request & { cf?: { colo?: string } }).cf;
      return jsonResponse(
        {
          ok: true,
          model: env.AI_MODEL || 'gemini-3.5-flash-lite',
          version: 'v3-rubric-skills',
          colo: cf?.colo || 'unknown',
        },
        200,
        corsOrigin,
      );
    }

    if (request.method !== 'POST' || url.pathname !== '/v1/coach') {
      return jsonResponse({ error: 'Not found' }, 404, corsOrigin);
    }

    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'Server missing GEMINI_API_KEY secret' }, 500, corsOrigin);
    }

    let body: CoachRequestBody;
    try {
      body = (await request.json()) as CoachRequestBody;
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, corsOrigin);
    }

    if (!body.image_base64 || typeof body.image_base64 !== 'string') {
      return jsonResponse({ error: 'image_base64 is required' }, 400, corsOrigin);
    }

    if (body.image_base64.length > 2_500_000) {
      return jsonResponse({ error: 'Image payload too large' }, 413, corsOrigin);
    }

    const boxSchema = {
      type: 'OBJECT',
      required: ['ymin', 'xmin', 'ymax', 'xmax'],
      properties: {
        ymin: { type: 'INTEGER', minimum: 0, maximum: 1000 },
        xmin: { type: 'INTEGER', minimum: 0, maximum: 1000 },
        ymax: { type: 'INTEGER', minimum: 0, maximum: 1000 },
        xmax: { type: 'INTEGER', minimum: 0, maximum: 1000 },
        label: { type: 'STRING' },
      },
    };

    const responseSchema = {
      type: 'OBJECT',
      required: [
        'scene_detected',
        'has_person',
        'lighting_note',
        'one_line_reason',
        'recommended_lens',
        'recommended_zoom',
        'recommended_angle',
        'recommended_angle_label',
        'recommended_aperture',
        'target_pitch_deg',
        'best_crop',
        'subject_point',
        'clutter_boxes',
        'rubric',
        'rubric_note',
        'topic_tip',
        'composition_score',
        'angle_tip',
        'composition_tip',
        'pose_tip',
        'subject_voice_prompt',
        'avoid_warning',
        'recommended_grid',
        'suggested_poses',
      ],
      properties: {
        scene_detected: { type: 'STRING' },
        has_person: { type: 'BOOLEAN' },
        lighting_note: { type: 'STRING' },
        one_line_reason: { type: 'STRING' },
        recommended_lens: { type: 'STRING', enum: ['0.5x', '1x', '2x'] },
        recommended_zoom: { type: 'NUMBER', minimum: 1, maximum: 2.6 },
        recommended_angle: {
          type: 'STRING',
          enum: ['low_angle', 'eye_level', 'high_angle', 'top_down', 'over_shoulder'],
        },
        recommended_angle_label: { type: 'STRING' },
        recommended_aperture: {
          type: 'STRING',
          enum: ['off', 'f1.4', 'f2.0', 'f2.8', 'f4.0', 'f8.0'],
        },
        target_pitch_deg: { type: 'INTEGER', minimum: -90, maximum: 45 },
        best_crop: boxSchema,
        subject_point: {
          type: 'OBJECT',
          required: ['x', 'y'],
          properties: {
            x: { type: 'INTEGER', minimum: 0, maximum: 1000 },
            y: { type: 'INTEGER', minimum: 0, maximum: 1000 },
          },
        },
        clutter_boxes: {
          type: 'ARRAY',
          maxItems: 2,
          items: boxSchema,
        },
        rubric: {
          type: 'OBJECT',
          required: ['composition', 'background_clean', 'lighting', 'angle_pose'],
          properties: {
            composition: { type: 'INTEGER', minimum: 0, maximum: 25 },
            background_clean: { type: 'INTEGER', minimum: 0, maximum: 25 },
            lighting: { type: 'INTEGER', minimum: 0, maximum: 25 },
            angle_pose: { type: 'INTEGER', minimum: 0, maximum: 25 },
          },
        },
        rubric_note: { type: 'STRING' },
        topic_tip: { type: 'STRING' },
        composition_score: { type: 'INTEGER', minimum: 0, maximum: 100 },
        angle_tip: { type: 'STRING' },
        composition_tip: { type: 'STRING' },
        pose_tip: { type: 'STRING' },
        subject_voice_prompt: { type: 'STRING' },
        avoid_warning: { type: 'STRING' },
        recommended_grid: { type: 'STRING', enum: ['thirds', 'golden', 'diagonal', 'off'] },
        suggested_poses: {
          type: 'ARRAY',
          minItems: 1,
          maxItems: 3,
          items: {
            type: 'OBJECT',
            required: ['pose_id', 'label', 'reason'],
            properties: {
              pose_id: { type: 'STRING' },
              label: { type: 'STRING' },
              reason: { type: 'STRING' },
            },
          },
        },
      },
    };

    const primaryModel = env.AI_MODEL || 'gemini-3.5-flash-lite';
    const candidateModels = Array.from(
      new Set([
        primaryModel,
        'gemini-3.1-flash-lite',
        'gemini-2.5-flash-lite',
        'gemini-3.6-flash',
      ]),
    );

    const requestBody = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: buildSystemPrompt(body) },
            {
              inlineData: {
                mimeType: body.mime_type || 'image/jpeg',
                data: body.image_base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    let lastStatus = 502;
    let lastDetail = '';
    let chosenModel = primaryModel;
    let payload: {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    } | null = null;

    for (const candidate of candidateModels) {
      const candidateUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        candidate,
      )}:generateContent`;

      const upstream = await fetch(candidateUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY.trim(),
        },
        body: requestBody,
      });

      if (upstream.ok) {
        chosenModel = candidate;
        payload = (await upstream.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        break;
      }

      lastStatus = upstream.status;
      lastDetail = (await upstream.text().catch(() => '')).slice(0, 300);

      if (upstream.status !== 503 && upstream.status !== 429 && upstream.status !== 404) {
        break;
      }
    }

    if (!payload) {
      return jsonResponse(
        { error: 'Upstream AI error', status: lastStatus, detail: lastDetail },
        502,
        corsOrigin,
      );
    }

    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts.find((p) => typeof p.text === 'string' && !p.thought)?.text;
    if (!rawText) {
      return jsonResponse({ error: 'Empty AI response' }, 502, corsOrigin);
    }

    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const rawRubric = (parsed.rubric ?? {}) as Record<string, unknown>;
      const rubric = {
        composition: clampInt(rawRubric.composition, 0, 25, 16),
        background_clean: clampInt(rawRubric.background_clean, 0, 25, 14),
        lighting: clampInt(rawRubric.lighting, 0, 25, 16),
        angle_pose: clampInt(rawRubric.angle_pose, 0, 25, 15),
      };
      // Server-side deterministic summation so score strictly matches the 4 rubric bars
      const computedScore =
        rubric.composition + rubric.background_clean + rubric.lighting + rubric.angle_pose;

      return jsonResponse(
        {
          ...parsed,
          rubric,
          composition_score: computedScore,
          model_used: chosenModel,
        },
        200,
        corsOrigin,
      );
    } catch {
      return jsonResponse(
        { error: 'AI returned non-JSON text', preview: rawText.slice(0, 200) },
        502,
        corsOrigin,
      );
    }
  },
};
