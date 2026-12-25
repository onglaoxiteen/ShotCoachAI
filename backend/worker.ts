/**
 * ShotCoach AI — Cloudflare Worker Proxy for Cloud Multimodal AI (Gemini API)
 *
 * Keeps GEMINI_API_KEY strictly on the server (never inside the iOS .ipa).
 * Deploy free on Cloudflare Workers (100,000 req/day free tier).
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

  return `Bạn là chuyên gia hướng dẫn chụp ảnh bằng iPhone thân thiện, nói tiếng Việt tự nhiên cho người dùng phổ thông.
Hãy quan sát khung hình hiện tại (bất kỳ bối cảnh nào: người, nhóm bạn, đồ ăn, vật thể, kiến trúc, phong cảnh, đường phố, quán nước, trong nhà...) và đưa ra lời khuyên ngắn gọn, thực tế ngay lúc bấm máy.

Thông số cảm biến iPhone hiện tại:
- Độ nghiêng ngang (roll): ${roll.toFixed(1)}° (gần 0° là thẳng)
- Góc máy dọc (pitch): ${pitch}° (> 14° là góc thấp hướng lên, < -18° là góc cao chúi xuống, < -55° là chụp từ trên xuống 90°)
- Gợi ý chế độ người dùng chọn: ${body.context_hint ?? 'auto'}

Danh sách khung dáng có sẵn trong app (chỉ được chọn pose_id nằm trong danh sách này):
${poseList || '- portrait_3_4_angle: Nghiêng vai 45°\n- full_leg_extension: Kéo chân góc thấp\n- seated_table_prop: Ngồi bàn cầm đạo cụ'}

Quy tắc bắt buộc:
1. Trả về DUY NHẤT JSON hợp lệ khớp schema, KHÔNG bọc markdown.
2. Mỗi lời khuyên ngắn gọn, súc tích (tối đa 16–20 chữ), dễ đọc lướt ngoài trời nắng.
3. Dùng ngôn ngữ đời thường ("xóa phông nhẹ", "hạ máy ngang hông", "quay về phía cửa sổ"), tránh thuật ngữ hàn lâm.
4. Nếu trong ảnh không có người, pose_tip vẫn đưa gợi ý tương tác (ví dụ thêm bàn tay cầm đồ vật, hướng chụp) và chọn pose_id dự phòng gần nhất.
5. subject_voice_prompt là 1 câu ngắn dễ thương để đọc trực tiếp cho người được chụp.

Schema JSON bắt buộc:
{
  "scene_detected": "Tên bối cảnh ngắn gọn bằng tiếng Việt",
  "lighting_note": "Nhận xét nhanh về ánh sáng và cách xử lý",
  "recommended_lens": "0.5x" | "1x" | "2x",
  "recommended_angle": "low_angle" | "eye_level" | "high_angle" | "top_down" | "over_shoulder",
  "recommended_angle_label": "Mô tả góc máy ngắn",
  "composition_score": 0-100,
  "angle_tip": "Chỉ dẫn cụ thể cho người cầm máy",
  "composition_tip": "Chỉ dẫn sắp xếp bố cục cụ thể",
  "pose_tip": "Chỉ dẫn tạo dáng hoặc đặt chủ thể cụ thể",
  "subject_voice_prompt": "Câu ngắn đọc cho mẫu ảnh",
  "avoid_warning": "1 lỗi cụ thể cần tránh trong khung hình này",
  "recommended_grid": "thirds" | "golden" | "diagonal" | "off",
  "suggested_poses": [
    { "pose_id": "<id hợp lệ>", "label": "Tên ngắn", "reason": "Vì sao hợp cảnh này" }
  ]
}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsOrigin = env.ALLOWED_ORIGIN || '*';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(corsOrigin) });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse(
        { ok: true, model: env.AI_MODEL || 'gemini-3.5-flash-lite' },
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

    // Rough guard (~2MB base64 limit)
    if (body.image_base64.length > 2_500_000) {
      return jsonResponse({ error: 'Image payload too large' }, 413, corsOrigin);
    }

    const model = env.AI_MODEL || 'gemini-3.5-flash-lite';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent`;

    const responseSchema = {
      type: 'OBJECT',
      required: [
        'scene_detected',
        'lighting_note',
        'recommended_lens',
        'recommended_angle',
        'recommended_angle_label',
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
        lighting_note: { type: 'STRING' },
        recommended_lens: { type: 'STRING', enum: ['0.5x', '1x', '2x'] },
        recommended_angle: {
          type: 'STRING',
          enum: ['low_angle', 'eye_level', 'high_angle', 'top_down', 'over_shoulder'],
        },
        recommended_angle_label: { type: 'STRING' },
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

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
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
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return jsonResponse(
        { error: 'Upstream AI error', status: upstream.status, detail: errText.slice(0, 300) },
        502,
        corsOrigin,
      );
    }

    const payload = (await upstream.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };

    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts.find((p) => typeof p.text === 'string' && !p.thought)?.text;
    if (!rawText) {
      return jsonResponse({ error: 'Empty AI response' }, 502, corsOrigin);
    }

    try {
      const parsed = JSON.parse(rawText);
      return jsonResponse(parsed, 200, corsOrigin);
    } catch {
      return jsonResponse(
        { error: 'AI returned non-JSON text', preview: rawText.slice(0, 200) },
        502,
        corsOrigin,
      );
    }
  },
};
