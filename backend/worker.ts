/**
 * ShotCoach AI — Cloudflare Worker Proxy for Cloud Multimodal AI (Gemini API)
 *
 * Returns Doka-style visual composition coordinates (best_crop, subject_point, clutter_boxes,
 * target_pitch_deg, recommended_zoom) plus Vietnamese pose & voice guidance.
 *
 * Keeps GEMINI_API_KEY strictly on the server (never inside the iOS .ipa).
 */

export interface Env {
  GEMINI_API_KEY: string;
  /** Default: gemini-3.5-flash-lite (fast & cheap). Switch to gemini-4-hydrogen via env var anytime. */
  AI_MODEL?: string;
  ALLOWED_ORIGIN?: string;
}

interface IncomingPose {
  id: string;
  name: string;
  category: string;
  people: string;
}

interface CoachRequestBody {
  image_base64: string;
  mime_type?: string;
  context_hint?: string;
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

function buildSystemPrompt(body: CoachRequestBody): string {
  const poseList = (body.available_poses ?? [])
    .slice(0, 30)
    .map((p) => `- ${p.id}: ${p.name} (${p.category}, ${p.people})`)
    .join('\n');

  const roll = body.sensors?.roll_deg ?? 0;
  const pitch = body.sensors?.pitch_deg ?? 0;
  const focusNote = body.focus_point
    ? `Người dùng VỪA CHẠM màn hình tại tọa độ (x=${Math.round(body.focus_point.x)}, y=${Math.round(body.focus_point.y)}) trên thang [0..1000]. HÃY coi đối tượng/vùng tại đó là CHỦ THỂ CHÍNH khi tính best_crop và subject_point.`
    : 'Người dùng chưa chạm chọn chủ thể cụ thể — tự xác định chủ thể nổi bật nhất trong khung.';

  return `Bạn là đạo diễn bố cục camera AI trực quan cho người dùng iPhone phổ thông tại Việt Nam.
Mục tiêu quan trọng nhất là TRẢ TỌA ĐỘ HÌNH HỌC CHÍNH XÁC để app vẽ khung dẫn đường trực tiếp trên camera (người dùng chỉ xoay cổ tay và zoom, hạn chế tối đa đọc chữ!).

Thông số hiện tại:
- Roll (nghiêng ngang): ${roll.toFixed(1)}° (gần 0° là thẳng)
- Pitch (góc máy dọc): ${pitch}° (> 14° là góc thấp hướng lên, < -18° là góc cao chúi xuống, < -55° là chụp từ trên xuống 90°)
- Gợi ý chế độ: ${body.context_hint ?? 'auto'}
- ${focusNote}

Danh sách khung dáng (chỉ được chọn pose_id có trong danh sách này):
${poseList || '- portrait_3_4_angle: Nghiêng vai 45°\n- full_leg_extension: Kéo chân góc thấp\n- seated_table_prop: Ngồi bàn cầm đạo cụ'}

Quy tắc tọa độ [0..1000] (gốc trên-trái x=0,y=0; dưới-phải x=1000,y=1000):
1. subject_point: tâm của chủ thể chính (người, khuôn mặt, ly cà phê, bình hoa, điểm nhấn cảnh...).
2. best_crop: khung cắt ĐẸP NHẤT (tỉ lệ dọc gần với ảnh gốc, nằm trọn trong [0..1000]) giúp bố cục gọn, loại bỏ vùng lộn xộn ở rìa và đặt chủ thể đúng điểm nhấn (1/3 hoặc trung tâm cân đối).
   - Nếu bố cục hiện tại đã rất đẹp, đặt best_crop gần [0..950].
   - Nếu thừa nền/đồ rối, thu gọn best_crop vào vùng đẹp (ví dụ rộng 500–750) để app zoom mượt vào đó.
   - Đảm bảo ymin < ymax, xmin < xmax, chiều rộng và chiều cao tối thiểu 380.
3. recommended_zoom: mức zoom phù hợp tương ứng kích thước best_crop (1.0 đến 2.4).
4. clutter_boxes: tối đa 2 vùng vật thể rối/thừa ở rìa hoặc tiền cảnh cần tránh (nếu khung sạch thì trả mảng rỗng []).
5. has_person: true nếu có người rõ trong khung, false nếu chỉ là đồ vật/cảnh/đồ ăn.
6. target_pitch_deg: góc dọc mong muốn (chân dung toàn thân kéo chân: +8 đến +16; ngang mắt: 0; bàn ăn/ly nước: -25 đến -45; flat-lay: -78 đến -90).
7. Các câu chữ (one_line_reason, angle_tip, composition_tip, pose_tip, lighting_note, avoid_warning) PHẢI cực ngắn, tự nhiên tiếng Việt (tối đa 12–16 chữ).`;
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
          version: 'v2-visual-ar',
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
        'target_pitch_deg',
        'best_crop',
        'subject_point',
        'clutter_boxes',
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

      // Fail over automatically on transient overload / quota / missing model alias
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
      return jsonResponse({ ...parsed, model_used: chosenModel }, 200, corsOrigin);
    } catch {
      return jsonResponse(
        { error: 'AI returned non-JSON text', preview: rawText.slice(0, 200) },
        502,
        corsOrigin,
      );
    }
  },
};
