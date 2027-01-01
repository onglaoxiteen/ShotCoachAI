/**
 * ShotCoach AI — Cloudflare Worker Proxy for Cloud Multimodal AI (Gemini API)
 *
 * v4-profiles-kv:
 * - Single source-of-truth Skills & AI Photographer Profiles (shared defaultSkills.json + Cloudflare KV)
 * - GET  /v1/skills                -> Public live SkillsBundle synced by mobile app
 * - GET  /admin                    -> Built-in Admin Web Dashboard
 * - GET  /v1/admin/skills          -> Active bundle + version history (Bearer ADMIN_TOKEN)
 * - PUT  /v1/admin/skills          -> Validate & publish new live SkillsBundle (KV + history snapshot)
 * - POST /v1/admin/skills/rollback -> Restore historical Skills version
 * - POST /v1/coach                 -> Unified AI guidance + weighted 4-axis Rubric scoring
 *
 * Keeps GEMINI_API_KEY and ADMIN_TOKEN strictly on the server.
 */

import defaultSkillsJson from '../src/data/defaultSkills.json';
import { renderAdminHtml } from './adminHtml';

interface KVNamespaceLike {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

export interface Env {
  GEMINI_API_KEY: string;
  /** Optional secret for /v1/admin/* endpoints and /admin Web Dashboard */
  ADMIN_TOKEN?: string;
  /** Optional soft client key checked via x-app-key header on AI routes when configured */
  APP_KEY?: string;
  /** Optional per-IP rate limit per minute for AI endpoints (default: 25) */
  AI_RATE_LIMIT_PER_MIN?: string;
  /** Optional Cloudflare KV namespace binding for live remote Skill editing & rollback */
  SKILLS_KV?: KVNamespaceLike;
  /** Default: gemini-3.5-flash-lite (fast & cheap) */
  AI_MODEL?: string;
  ALLOWED_ORIGIN?: string;
}

interface RubricWeights {
  composition: number;
  background_clean: number;
  lighting: number;
  angle_pose: number;
}

interface PhotographerProfile {
  id: string;
  name: string;
  role: string;
  isGeneral?: boolean;
  contextHint: string;
  sceneLabel: string;
  cameraLabel: string;
  styleLabel: string;
  badgeColor: string;
  iconName: string;
  recommendedRatio: string;
  recommendedAperture: string;
  recommendedLens: string;
  recommendedGrid: string;
  targetPitchDeg: number;
  shortTip: string;
  rules: string[];
  avoid: string;
  aiCriteria: string;
  hardPenalties: string;
  rubricWeights: RubricWeights;
  preferredPoseTags?: string[];
  preferredPoseIds?: string[];
}

interface StyleFilterParams {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  fade: number;
}

interface SkillStyle {
  id: string;
  label: string;
  shortDesc: string;
  /** Chỉ đạo chỉnh màu & hậu kì — chỉ dùng cho mục recommended_filter, không trộn vào tiêu chí chấm điểm */
  aiPrompt: string;
  editTips?: string;
  filterParams?: StyleFilterParams;
}

interface SkillsBundle {
  version: string;
  updatedAt: string;
  updatedBy: string;
  trendNote: string;
  globalRubricRules: string;
  profiles: PhotographerProfile[];
  styles: SkillStyle[];
}

interface IncomingPose {
  id: string;
  name: string;
  category: string;
  people: string;
  tags?: string[];
  lens?: string;
  angle?: string;
  is_custom?: boolean;
}

interface TastePayload {
  preferred_style?: string;
  top_topics?: string[];
  auto_personalize?: boolean;
}

interface OnDeviceVisionPayload {
  face_count?: number;
  faces?: Array<{
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
    eyes_closed?: boolean;
  }>;
  eye_line_y?: number;
  eyes_closed?: boolean;
  pose_joints?: Array<{ name: string; x: number; y: number }>;
  salient_box?: { xmin: number; ymin: number; xmax: number; ymax: number } | null;
  warnings?: string[];
  iso?: number;
  exposure_ms?: number;
  is_low_light?: boolean;
  active_physical_lens?: string;
  available_optical_zooms?: number[];
}

interface CoachRequestBody {
  image_base64: string;
  mime_type?: string;
  context_hint?: string;
  photographer_profile_id?: string | null;
  aspect_ratio?: string;
  desired_aperture?: string;
  taste_profile?: TastePayload | null;
  sensors?: {
    roll_deg?: number;
    pitch_deg?: number;
  };
  focus_point?: {
    x: number;
    y: number;
  } | null;
  focus_box?: {
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
  } | null;
  active_pose_id?: string | null;
  available_poses?: IncomingPose[];
  on_device_vision?: OnDeviceVisionPayload | null;
}

const KV_ACTIVE_KEY = 'skills:active';
const KV_HISTORY_KEY = 'skills:history';
const DEFAULT_BUNDLE = defaultSkillsJson as SkillsBundle;

// Isolate-level 60s cache so /v1/coach stays ultra-fast while picking up Admin updates within 1 min
let cachedBundle: { data: SkillsBundle; loadedAt: number } | null = null;

// Isolate-level sliding-window rate limiter per client IP (60s window)
const RATE_WINDOW_MS = 60_000;
const DEFAULT_AI_RATE_LIMIT_PER_MIN = 25;
const MAX_TRACKED_IPS = 2048;
const ipRequestTimestamps = new Map<string, number[]>();

function buildCorsHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-admin-token, x-app-key',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string,
  extraHeaders?: Record<string, string>,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(origin),
      ...(extraHeaders ?? {}),
    },
  });
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'anonymous';
}

/**
 * Protects paid Gemini endpoints against random bots & accidental burst loops:
 * 1. Optional soft APP_KEY check via `x-app-key` (skipped when `env.APP_KEY` is unset for backward compatibility).
 * 2. Sliding-window rate limit per IP (~25 AI requests / minute / IP by default).
 */
function guardAiEndpoint(request: Request, env: Env, corsOrigin: string): Response | null {
  const expectedAppKey = env.APP_KEY?.trim();
  if (expectedAppKey) {
    const clientKey = request.headers.get('x-app-key')?.trim() ?? '';
    if (clientKey !== expectedAppKey) {
      return jsonResponse(
        {
          error:
            'Từ chối truy cập AI: thiếu hoặc không khớp khóa ứng dụng (x-app-key). Vui lòng cập nhật bản IPA mới nhất.',
        },
        401,
        corsOrigin,
      );
    }
  }

  const parsedLimit = env.AI_RATE_LIMIT_PER_MIN ? Number(env.AI_RATE_LIMIT_PER_MIN) : NaN;
  const limitPerMin = clampInt(parsedLimit, 5, 120, DEFAULT_AI_RATE_LIMIT_PER_MIN);
  const now = Date.now();
  const ip = getClientIp(request);

  if (ipRequestTimestamps.size > MAX_TRACKED_IPS && !ipRequestTimestamps.has(ip)) {
    for (const [trackedIp, stamps] of ipRequestTimestamps) {
      const latest = stamps[stamps.length - 1] ?? 0;
      if (now - latest >= RATE_WINDOW_MS) {
        ipRequestTimestamps.delete(trackedIp);
      }
      if (ipRequestTimestamps.size <= MAX_TRACKED_IPS / 2) break;
    }
  }

  const prev = ipRequestTimestamps.get(ip) ?? [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);

  if (recent.length >= limitPerMin) {
    ipRequestTimestamps.set(ip, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    return jsonResponse(
      {
        error: `Bạn đang gửi yêu cầu AI hơi nhanh (giới hạn ${limitPerMin} lần/phút). Vui lòng đợi khoảng ${retryAfterSec} giây rồi bấm lại nhé.`,
      },
      429,
      corsOrigin,
      { 'Retry-After': String(retryAfterSec) },
    );
  }

  recent.push(now);
  ipRequestTimestamps.set(ip, recent);
  return null;
}

async function callGeminiJson(params: {
  apiKey: string;
  requestBody: string;
  models: string[];
  timeoutMs?: number;
}): Promise<
  | { ok: true; modelUsed: string; rawText: string }
  | { ok: false; status: number; detail: string }
> {
  const { apiKey, requestBody, models, timeoutMs = 18000 } = params;
  let lastStatus = 502;
  let lastDetail = '';

  for (const candidate of models) {
    const candidateUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      candidate,
    )}:generateContent`;

    let upstream: Response;
    try {
      upstream = await fetch(candidateUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey.trim(),
        },
        body: requestBody,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        (err.name === 'TimeoutError' ||
          err.name === 'AbortError' ||
          /timeout|aborted/i.test(err.message));
      lastStatus = isTimeout ? 504 : 502;
      lastDetail = isTimeout
        ? `Model ${candidate} phản hồi quá thời gian (${Math.round(timeoutMs / 1000)}s).`
        : err instanceof Error
          ? err.message
          : 'Lỗi kết nối tới Gemini API.';
      continue;
    }

    if (upstream.ok) {
      const payload = (await upstream.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const parts = payload.candidates?.[0]?.content?.parts ?? [];
      const rawText = parts.find((p) => typeof p.text === 'string' && !p.thought)?.text;
      if (rawText) {
        return { ok: true, modelUsed: candidate, rawText };
      }
      lastStatus = 502;
      lastDetail = 'Empty AI response';
      continue;
    }

    lastStatus = upstream.status;
    lastDetail = (await upstream.text().catch(() => '')).slice(0, 300);
    if (upstream.status !== 503 && upstream.status !== 429 && upstream.status !== 404) {
      break;
    }
  }

  return { ok: false, status: lastStatus, detail: lastDetail };
}

function isValidSkillsBundle(raw: unknown): raw is SkillsBundle {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<SkillsBundle>;
  return (
    typeof b.version === 'string' &&
    b.version.trim().length > 0 &&
    Array.isArray(b.profiles) &&
    b.profiles.length > 0 &&
    Array.isArray(b.styles)
  );
}

async function getActiveSkills(env: Env, skipCache = false): Promise<SkillsBundle> {
  const now = Date.now();
  if (!skipCache && cachedBundle && now - cachedBundle.loadedAt < 60_000) {
    return cachedBundle.data;
  }
  if (env.SKILLS_KV) {
    try {
      const fromKv = await env.SKILLS_KV.get(KV_ACTIVE_KEY, 'json');
      if (isValidSkillsBundle(fromKv)) {
        cachedBundle = { data: fromKv, loadedAt: now };
        return fromKv;
      }
    } catch {
      // Fall back to default bundle seamlessly
    }
  }
  cachedBundle = { data: DEFAULT_BUNDLE, loadedAt: now };
  return DEFAULT_BUNDLE;
}

function verifyAdmin(request: Request, env: Env): string | null {
  if (!env.ADMIN_TOKEN) {
    return 'Server chưa cấu hình secret ADMIN_TOKEN (chạy: npx wrangler secret put ADMIN_TOKEN)';
  }
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const custom = (request.headers.get('x-admin-token') || '').trim();
  const provided = bearer || custom;
  if (!provided || provided !== env.ADMIN_TOKEN.trim()) {
    return 'Sai ADMIN_TOKEN.';
  }
  return null;
}

function selectProfile(
  bundle: SkillsBundle,
  profileId?: string | null,
  contextHint?: string,
  vision?: OnDeviceVisionPayload | null,
): PhotographerProfile {
  if (profileId && profileId !== 'general') {
    const byId = bundle.profiles.find((p) => p.id === profileId);
    if (byId) return byId;
  }
  if (contextHint && contextHint !== 'auto') {
    const byCtx = bundle.profiles.find((p) => p.contextHint === contextHint);
    if (byCtx) return byCtx;
  }
  // Hybrid On-Device Vision smart routing when user leaves profile on General / Auto:
  if (vision && typeof vision.face_count === 'number') {
    if (vision.face_count >= 2) {
      const groupProf = bundle.profiles.find((p) => p.contextHint === 'group');
      if (groupProf) return groupProf;
    } else if (vision.face_count === 1) {
      const hasAnkles = (vision.pose_joints ?? []).some(
        (j) => j.name === 'leftAnkle' || j.name === 'rightAnkle',
      );
      const targetCtx = hasAnkles ? 'full_body' : 'portrait';
      const personProf = bundle.profiles.find((p) => p.contextHint === targetCtx);
      if (personProf) return personProf;
    }
  }
  if (profileId) {
    const byId = bundle.profiles.find((p) => p.id === profileId);
    if (byId) return byId;
  }
  return bundle.profiles.find((p) => p.isGeneral) ?? bundle.profiles[0];
}

function computeWeightedScore(
  rubric: { composition: number; background_clean: number; lighting: number; angle_pose: number },
  weights?: RubricWeights,
): number {
  const w = weights ?? {
    composition: 25,
    background_clean: 25,
    lighting: 25,
    angle_pose: 25,
  };
  const sumW = w.composition + w.background_clean + w.lighting + w.angle_pose;
  if (sumW <= 0) {
    return Math.round(
      rubric.composition + rubric.background_clean + rubric.lighting + rubric.angle_pose,
    );
  }
  const weighted =
    (rubric.composition / 25) * w.composition +
    (rubric.background_clean / 25) * w.background_clean +
    (rubric.lighting / 25) * w.lighting +
    (rubric.angle_pose / 25) * w.angle_pose;
  return Math.max(0, Math.min(100, Math.round((weighted / sumW) * 100)));
}

function buildSystemPrompt(
  body: CoachRequestBody,
  bundle: SkillsBundle,
  profile: PhotographerProfile,
): string {
  const prefTags = (profile.preferredPoseTags ?? [])
    .map((t) => String(t).trim().replace(/^#+/, ''))
    .filter(Boolean);
  const prefTagLowerSet = new Set(prefTags.map((t) => t.toLowerCase()));
  const prefIdSet = new Set(
    (profile.preferredPoseIds ?? []).map((id) => String(id).trim()).filter(Boolean),
  );

  const poseList = (body.available_poses ?? [])
    .slice(0, 30)
    .map((p) => {
      const cleanTags = Array.isArray(p.tags)
        ? p.tags.map((t) => String(t).trim().replace(/^#+/, '')).filter(Boolean)
        : [];
      const tagsStr =
        cleanTags.length > 0 ? ` [${cleanTags.map((t) => `#${t}`).join(' ')}]` : '';
      const opticsStr = p.lens || p.angle ? ` · ${[p.lens, p.angle].filter(Boolean).join('/')}` : '';
      const matchesProfilePref =
        prefIdSet.has(p.id) || cleanTags.some((t) => prefTagLowerSet.has(t.toLowerCase()));
      const customBadge = p.is_custom ? ' ★Dáng user tự lưu' : '';
      const profBadge = matchesProfilePref ? ` ★Ưu tiên của ${profile.name}` : '';
      return `- ${p.id}: ${p.name} (${p.category}, ${p.people}${opticsStr})${tagsStr}${customBadge}${profBadge}`;
    })
    .join('\n');

  const profilePosePrefLine =
    prefTags.length > 0 || prefIdSet.size > 0
      ? `\n- Gu khung dáng ưu tiên của ${profile.name}: ${
          prefTags.length > 0 ? `tag [${prefTags.map((t) => `#${t}`).join(', ')}]` : ''
        }${prefTags.length > 0 && prefIdSet.size > 0 ? ' · ' : ''}${
          prefIdSet.size > 0 ? `ID (${Array.from(prefIdSet).join(', ')})` : ''
        } (hãy ưu tiên chọn các dáng có gắn ★Ưu tiên của ${profile.name} hoặc ★Dáng user tự lưu nếu khớp số người & bối cảnh thực tế).`
      : '';

  const roll = body.sensors?.roll_deg ?? 0;
  const pitch = body.sensors?.pitch_deg ?? 0;
  const aspectRatio = body.aspect_ratio || profile.recommendedRatio || '3:4';
  const desiredAperture = body.desired_aperture || profile.recommendedAperture || 'off';
  const taste = body.taste_profile;
  const chosenStyleId = taste?.auto_personalize === false ? 'natural' : taste?.preferred_style;
  const styleObj = bundle.styles.find((s) => s.id === chosenStyleId) ?? bundle.styles[0];

  const topTopicsNote =
    taste?.auto_personalize && Array.isArray(taste.top_topics) && taste.top_topics.length > 0
      ? `Chủ đề user hay chụp & lưu nhất: ${taste.top_topics.join(', ')}. Hãy cá nhân hóa topic_tip thật thực tế.`
      : 'Chưa có lịch sử gu rõ ràng — gợi ý mẹo dễ áp dụng ngay cho người mới.';

  const focusNote = body.focus_box
    ? `Người dùng VỪA DÙNG NGÓN TAY KHOANH KHUNG CHỦ THỂ CHÍNH tại tọa độ [xmin=${Math.round(body.focus_box.xmin)}, ymin=${Math.round(body.focus_box.ymin)}, xmax=${Math.round(body.focus_box.xmax)}, ymax=${Math.round(body.focus_box.ymax)}] trên thang [0..1000]. BẮT BUỘC coi đúng người/vật nằm trong khung này là CHỦ THỂ CHÍNH (không chọn nhầm người/vật khác bên cạnh). Khi đề xuất best_crop & recommended_zoom, PHẢI bao trọn khung chủ thể này, chừa khoảng thở hợp lý và cắt bỏ các vùng rối bên ngoài!`
    : body.focus_point
      ? `Người dùng VỪA CHẠM màn hình tại tọa độ (x=${Math.round(body.focus_point.x)}, y=${Math.round(body.focus_point.y)}) trên thang [0..1000]. HÃY coi đối tượng tại đó là CHỦ THỂ CHÍNH.`
      : 'Người dùng chưa chạm chọn chủ thể cụ thể — tự xác định chủ thể nổi bật nhất.';

  const v = body.on_device_vision;
  let onDeviceVisionBlock = '';
  if (v) {
    const faceDesc =
      typeof v.face_count === 'number' && v.face_count > 0
        ? `${v.face_count} khuôn mặt (${(v.faces ?? [])
            .slice(0, 3)
            .map((f) => `[${f.xmin},${f.ymin}..${f.xmax},${f.ymax}]`)
            .join(', ')})${v.eye_line_y !== undefined ? `, tầm mắt y≈${v.eye_line_y}` : ''}${v.eyes_closed ? ' — CẢNH BÁO: CÓ NGƯỜI ĐANG CHỚP/NHẮM MẮT!' : ''}`
        : '0 khuôn mặt trực diện';
    const jointsDesc =
      Array.isArray(v.pose_joints) && v.pose_joints.length > 0
        ? v.pose_joints.map((j) => `${j.name}(${j.x},${j.y})`).join(', ')
        : 'không có khớp người';
    const salientDesc = v.salient_box
      ? `vùng vật thể nổi bật [${v.salient_box.xmin},${v.salient_box.ymin}..${v.salient_box.xmax},${v.salient_box.ymax}]`
      : '';
    const lightDesc = `ISO ${v.iso ?? 'auto'}${v.exposure_ms ? ` · phơi sáng ${v.exposure_ms}ms` : ''} · ${
      v.is_low_light
        ? 'THIẾU SÁNG / INDOOR TỐI (TUYỆT ĐỐI KHÔNG ép dùng tele 2x/3x dễ nhiễu hạt, ưu tiên 1x + tiến gần 1.2–1.5m; nếu quán kín không cửa sổ, nhắc tránh đứng ngay dưới đèn trần rọi đỉnh đầu gây tối hốc mắt!)'
        : 'Đủ sáng (dùng tốt cả 1x và tele quang học)'
    }`;
    const lensDesc =
      Array.isArray(v.available_optical_zooms) && v.available_optical_zooms.length > 0
        ? `Tiêu cự quang học trên máy: ${v.available_optical_zooms.map((z) => `${z}x`).join(', ')} (đang dùng: ${v.active_physical_lens || '1x'})`
        : '';
    const warnDesc =
      Array.isArray(v.warnings) && v.warnings.length > 0
        ? `\n- Cảnh báo tức thời từ chip iPhone: ${v.warnings.join(' | ')}`
        : '';

    onDeviceVisionBlock = `\n=== DỮ LIỆU THẬT TỪ CHIP IPHONE NEURAL ENGINE (GROUND TRUTH [0..1000]) ===
- Nhận diện mặt: ${faceDesc}
- Khớp cơ thể (Apple Vision): ${jointsDesc}${salientDesc ? `\n- Saliency: ${salientDesc}` : ''}
- Cảm biến ánh sáng: ${lightDesc}${lensDesc ? `\n- ${lensDesc}` : ''}${warnDesc}
-> HÃY BÁM SÁT TỌA ĐỘ THẬT TRÊN khi tính subject_point & best_crop để KHÔNG BAO GIỜ cắt qua đầu, bàn tay hay cổ chân mẫu!\n`;
  }

  const rulesBlock = (profile.rules ?? []).map((r, i) => `  ${i + 1}. ${r}`).join('\n');

  return `Bạn đang đóng vai **${profile.name}** — ${profile.role} (Skill Pack v${bundle.version}).
Nhiệm vụ DUY NHẤT: Đảm bảo **lời khuyên chụp** và **điểm số Rubric** tuân theo CÙNG 1 QUY CHUẨN của hồ sơ photographer này!

=== THÔNG SỐ CHỤP HIỆN TẠI ===
- Hồ sơ đang bật: ${profile.name} (${profile.sceneLabel})
- Khung hình user chọn: ${aspectRatio} (khung chuẩn của ${profile.name}: ${profile.recommendedRatio})
- Khẩu độ xóa phông mong muốn: ${desiredAperture} (gợi ý chuẩn: ${profile.recommendedAperture})
- Roll (nghiêng ngang): ${roll.toFixed(1)}° | Pitch (góc dọc thực tế): ${pitch}° (tham chiếu mặc định của profile: ${profile.targetPitchDeg}°, NHƯNG nếu cảnh thực tế là thú cưng/đồ ăn/flat-lay chụp từ trên xuống thì PHẢI giữ góc âm -25°..-90°, KHÔNG ép dựng thẳng máy về 0°!)
- ${focusNote}${onDeviceVisionBlock}

=== QUY CHUẨN SKILL ĐỒNG NHẤT (${profile.name}) ===
- Xu hướng hiện tại: ${bundle.trendNote}
- 3 quy tắc vàng hướng dẫn user:
${rulesBlock}
- Điều cần tránh: ${profile.avoid}
- Tiêu chí chấm & dẫn đường chuyên biệt: ${profile.aiCriteria}
- LUẬT TRỪ ĐIỂM CỨNG (bắt buộc tuân thủ): ${profile.hardPenalties}
- ${topTopicsNote}${profilePosePrefLine}

=== RUBRIC CHẤM ĐIỂM 4 TRỤC (mỗi trục 0–25 điểm, server sẽ tự tính tổng theo trọng số của ${profile.name}) ===
${bundle.globalRubricRules}
- composition (0–25): bố cục, vị trí 1/3, tỉ lệ khung, không cắt cụt.
- background_clean (0–25): độ sạch hậu cảnh, không rối rắm / mọc cột sau đầu.
- lighting (0–25): ánh sáng đều/xéo nổi khối, không ngược sáng tối chủ thể / cháy trắng.
- angle_pose (0–25): góc máy chuẩn & tạo dáng/sắp xếp tự nhiên tôn chủ thể.

Danh sách khung dáng (chỉ chọn pose_id có trong danh sách; ưu tiên khớp đúng số người, trang phục/bối cảnh theo [#tag] và ★Dáng user tự lưu nếu hợp cảnh):
${poseList || '- portrait_3_4_angle: Nghiêng vai 45°\n- full_leg_extension: Kéo chân góc thấp\n- seated_table_prop: Ngồi bàn cầm đạo cụ'}

Quy tắc tọa độ [0..1000]:
1. subject_point: tâm chủ thể chính.
2. best_crop: Cân nhắc giữa **giữ không gian** và **cắt gọn loại bỏ rìa rối** theo đúng hồ sơ ${profile.name} và thực tế bức ảnh:
   - **Bao trọn chủ thể chính** (không cắt cụt quai cốc, chữ/logo, đầu, bàn chân...) và chừa khoảng thở hợp lý.
   - **TÔN TRỌNG BỐ CỤC 1/3**: Nếu người chụp đã đặt chủ thể gần đường 1/3 trái/phải có chủ đích (đặc biệt có hướng nhìn / khoảng trống thở tự nhiên), **PHẢI GIỮ chủ thể ở đường 1/3 đó** trong best_crop — KHÔNG ép căn giữa chủ thể! Chỉ căn giữa khi bối cảnh đối xứng rõ ràng.
   - **NÊN GIỮ TOÀN KHUNG** (ymin: 0, xmin: 0, ymax: 1000, xmax: 1000) khi không gian xung quanh thực sự kể câu chuyện/tôn chủ thể (phong cảnh, kiến trúc, du lịch, khoảng trống âm đẹp, nền vốn đã sạch gọn).
   - **NÊN CẮT GỌN / ZOOM SÁT TỐI ĐA (đến 3x/5x nếu máy có & đủ sáng)** khi rìa ảnh có bàn ghế trống, kệ hàng, rác, bảng hiệu hoặc vật thể thừa làm giảm điểm — cắt bỏ hết phần thừa để chủ thể nổi bật rõ ràng!
3. recommended_lens & recommended_zoom (0.5 đến 5.0): Tự quyết định **bất kỳ số thập phân chính xác nào** (vd: 0.5, 0.8, 1.0, 1.3, 1.7, 2.0, 2.5, 3.0, 5.0...) khớp đúng với best_crop: recommended_zoom ≈ 1000 / max(best_crop.xmax - best_crop.xmin, best_crop.ymax - best_crop.ymin).
   - Chỉ giữ 1.0 khi toàn khung thực sự tốt hơn việc zoom (không mặc định giữ 1.0 cho ảnh nền rối).
   - Chọn 0.5–0.9 (lens "0.5x") khi cần mở rộng không gian (phong cảnh, kiến trúc, phòng hẹp).
   - Chọn 1.2–1.79 → lens "1x"; 1.8–2.59 → lens "2x"; 2.6–3.99 → lens "3x"; >= 4.0 → lens "5x" (ưu tiên khớp các tiêu cự quang học thật của máy trong available_optical_zooms khi đủ sáng!).
4. clutter_boxes: tối đa 2 vùng rối thực sự nằm NGOÀI chủ thể chính (không khoanh trùm lên chủ thể; để rỗng [] nếu nền sạch).
5. recommended_aperture: ['off','f1.4','f2.0','f2.8','f4.0','f8.0'] (tương ứng mức xóa phông gợi ý: off=Tắt, f4.0/f8.0=Nhẹ, f2.0/f2.8=Vừa, f1.4=Mạnh).
6. target_pitch_deg: PHẢI khớp với recommended_angle thực tế (top_down: -75..-90; high_angle: -25..-50; eye_level: -8..+8; low_angle: +10..+20). Không bắt dựng thẳng 0° nếu user đang chụp thú cưng/món ăn từ trên xuống.
7. has_person: true nếu có người rõ trong khung, false nếu chỉ là đồ vật/cảnh/đồ ăn.
8. recommended_filter (CHỈ DÙNG CHO HẬU KÌ, KHÔNG ảnh hưởng điểm chấm): đề xuất 1 bộ thông số chỉnh màu hợp ánh sáng ảnh & style hậu kì (${styleObj?.label || 'Tự nhiên'}${styleObj?.aiPrompt ? ` — chỉ đạo hậu kì: ${styleObj.aiPrompt}` : ''}): name (tên filter ngắn 2–4 chữ), reason (lý do <= 12 chữ), brightness (-0.25..0.25), contrast (0.8..1.35), saturation (0.6..1.35), warmth (-0.2..0.2, dương là ấm), fade (0..0.18).
9. Câu chữ tiếng Việt cực ngắn (tối đa 14–18 chữ).
10. scoring_debug (bắt buộc trả đầy đủ để debug & tinh chỉnh skill):
   - composition_style: gọi đúng tên bố cục đang áp dụng/chấm (vd: "Quy tắc 1/3", "Điểm vàng", "Đường dẫn", "Trung tâm", "Đối xứng", "Khung trong khung", "Khoảng trống âm", "Cận cảnh lấp đầy").
   - composition_reason, background_reason, lighting_reason, angle_pose_reason: lý do cụ thể vì sao chấm đúng điểm đó cho từng trục (nêu rõ vật thể/lỗi thấy trong ảnh, KHÔNG viết chung chung kiểu "ổn/đẹp").
   - penalties_applied: ghi rõ lỗi cứng nào trong hardPenalties đã bị trừ (hoặc "Không có lỗi cứng").
   - zoom_crop_reason: giải thích vì sao chọn mức recommended_zoom & best_crop đó (hoặc vì sao giữ nguyên toàn khung).`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsOrigin = env.ALLOWED_ORIGIN || '*';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(corsOrigin) });
    }

    // Health check
    if (request.method === 'GET' && url.pathname === '/health') {
      const cf = (request as Request & { cf?: { colo?: string } }).cf;
      const active = await getActiveSkills(env);
      return jsonResponse(
        {
          ok: true,
          model: env.AI_MODEL || 'gemini-3.5-flash-lite',
          version: 'v4-profiles-kv',
          skills_version: active.version,
          profiles_count: active.profiles.length,
          kv_connected: !!env.SKILLS_KV,
          colo: cf?.colo || 'unknown',
        },
        200,
        corsOrigin,
      );
    }

    // Built-in Admin Web UI
    if (request.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin/')) {
      return new Response(renderAdminHtml(), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    // Public read-only live skills endpoint synced by mobile app
    if (request.method === 'GET' && url.pathname === '/v1/skills') {
      const active = await getActiveSkills(env);
      return jsonResponse(active, 200, corsOrigin, {
        'Cache-Control': 'public, max-age=60',
      });
    }

    // Admin: read active bundle + version history
    if (request.method === 'GET' && url.pathname === '/v1/admin/skills') {
      const err = verifyAdmin(request, env);
      if (err) return jsonResponse({ error: err }, 401, corsOrigin);
      const active = await getActiveSkills(env, true);
      let versions: Array<{ version: string; updatedAt: string; updatedBy: string }> = [];
      if (env.SKILLS_KV) {
        const hist = (await env.SKILLS_KV.get(KV_HISTORY_KEY, 'json')) as
          | SkillsBundle[]
          | null;
        if (Array.isArray(hist)) {
          versions = hist.map((h) => ({
            version: h.version,
            updatedAt: h.updatedAt,
            updatedBy: h.updatedBy,
          }));
        }
      }
      return jsonResponse(
        { active, versions, kvConnected: !!env.SKILLS_KV },
        200,
        corsOrigin,
      );
    }

    // Admin: publish new SkillsBundle live to Cloudflare KV
    if (request.method === 'PUT' && url.pathname === '/v1/admin/skills') {
      const err = verifyAdmin(request, env);
      if (err) return jsonResponse({ error: err }, 401, corsOrigin);
      if (!env.SKILLS_KV) {
        return jsonResponse(
          { error: 'Worker chưa gắn KV namespace SKILLS_KV. Xem backend/README.md để tạo & gắn KV.' },
          400,
          corsOrigin,
        );
      }
      let incoming: unknown;
      try {
        incoming = await request.json();
      } catch {
        return jsonResponse({ error: 'JSON không hợp lệ' }, 400, corsOrigin);
      }
      if (!isValidSkillsBundle(incoming)) {
        return jsonResponse(
          { error: 'Thiếu trường bắt buộc (version, profiles[], styles[])' },
          400,
          corsOrigin,
        );
      }

      const stamped: SkillsBundle = {
        ...incoming,
        version: incoming.version.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: (incoming.updatedBy || 'admin').trim(),
      };

      const existingHistory = ((await env.SKILLS_KV.get(KV_HISTORY_KEY, 'json')) as
        | SkillsBundle[]
        | null) ?? [];
      const nextHistory = [
        stamped,
        ...existingHistory.filter((item) => item.version !== stamped.version),
      ].slice(0, 20);

      await env.SKILLS_KV.put(KV_ACTIVE_KEY, JSON.stringify(stamped));
      await env.SKILLS_KV.put(KV_HISTORY_KEY, JSON.stringify(nextHistory));
      cachedBundle = { data: stamped, loadedAt: Date.now() };

      return jsonResponse({ ok: true, version: stamped.version }, 200, corsOrigin);
    }

    // Admin: rollback to historical version
    if (request.method === 'POST' && url.pathname === '/v1/admin/skills/rollback') {
      const err = verifyAdmin(request, env);
      if (err) return jsonResponse({ error: err }, 401, corsOrigin);
      if (!env.SKILLS_KV) {
        return jsonResponse({ error: 'Worker chưa gắn SKILLS_KV.' }, 400, corsOrigin);
      }
      const reqBody = (await request.json().catch(() => ({}))) as { version?: string };
      const hist = ((await env.SKILLS_KV.get(KV_HISTORY_KEY, 'json')) as
        | SkillsBundle[]
        | null) ?? [];
      const target = hist.find((h) => h.version === reqBody.version);
      if (!target) {
        return jsonResponse({ error: 'Không tìm thấy phiên bản này trong lịch sử.' }, 404, corsOrigin);
      }
      await env.SKILLS_KV.put(KV_ACTIVE_KEY, JSON.stringify(target));
      cachedBundle = { data: target, loadedAt: Date.now() };
      return jsonResponse({ ok: true, version: target.version }, 200, corsOrigin);
    }

    // AI Pose Guide authoring endpoint (uses standard Gemini Flash for nuanced 3-step Vietnamese wording)
    if (request.method === 'POST' && url.pathname === '/v1/pose-guide') {
      const guardResponse = guardAiEndpoint(request, env, corsOrigin);
      if (guardResponse) return guardResponse;

      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: 'Server missing GEMINI_API_KEY secret' }, 500, corsOrigin);
      }

      let guideBody: {
        image_base64?: string;
        mime_type?: string;
        person_count?: number;
        suggested_category?: string;
        existing_tags?: string[];
      };
      try {
        guideBody = (await request.json()) as typeof guideBody;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, corsOrigin);
      }

      if (!guideBody.image_base64 || typeof guideBody.image_base64 !== 'string') {
        return jsonResponse({ error: 'image_base64 is required' }, 400, corsOrigin);
      }
      if (guideBody.image_base64.length > 2_500_000) {
        return jsonResponse({ error: 'Image payload too large' }, 413, corsOrigin);
      }

      const personCount = clampInt(guideBody.person_count, 0, 12, 1);
      const existingTags = Array.isArray(guideBody.existing_tags)
        ? guideBody.existing_tags.slice(0, 20).map((t) => String(t).replace(/^#+/, '').trim()).filter(Boolean)
        : [];
      const catHint = typeof guideBody.suggested_category === 'string' ? guideBody.suggested_category : '';

      const prompt = `Bạn là đạo diễn tạo dáng (Pose Director) chuyên nghiệp cho ứng dụng chụp ảnh smartphone ShotCoach AI.
Nhiệm vụ: Quan sát ảnh mẫu này và biên soạn hướng dẫn tạo dáng tiếng Việt ngắn gọn, tự nhiên, dễ làm theo ngay ngoài quán cafe / đi chơi.

Thông tin On-Device Apple Vision (nếu có):
- Số người phát hiện: ${personCount} người
${catHint ? `- Gợi ý nhóm dáng từ ANE: ${catHint}` : ''}
${existingTags.length > 0 ? `- Thẻ tag sẵn có trong thư viện (ưu tiên tái sử dụng nếu khớp): ${existingTags.join(', ')}` : ''}

Quy tắc trả lời:
1. suggestedName: Tên dáng ngắn gọn, giàu hình ảnh (3–6 chữ).
2. category: Chọn đúng 1 trong 8 giá trị: portrait, full_body, seated, cafe, travel, couple, group, dynamic.
3. tags: 3 đến 5 thẻ tag tiếng Việt viết thường, không có dấu # (vd: ["áo dài", "cafe", "ngồi ghế", "cầm ly"]).
4. shortTip: 1 câu mẹo nhanh tối đa 16 chữ.
5. steps: ĐÚNG 3 bước ngắn gọn (mỗi bước tối đa 14–18 chữ, viết trực tiếp kiểu hướng dẫn mẫu dễ đọc thành tiếng):
   - Bước 1: Tư thế Thân / Chân / Góc xoay vai
   - Bước 2: Vị trí Tay / Đạo cụ
   - Bước 3: Góc Mặt / Ánh nhìn / Biểu cảm`;

      const guideSchema = {
        type: 'OBJECT',
        required: ['suggestedName', 'category', 'tags', 'shortTip', 'steps'],
        properties: {
          suggestedName: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['portrait', 'full_body', 'seated', 'cafe', 'travel', 'couple', 'group', 'dynamic'],
          },
          tags: {
            type: 'ARRAY',
            minItems: 2,
            maxItems: 6,
            items: { type: 'STRING' },
          },
          shortTip: { type: 'STRING' },
          steps: {
            type: 'ARRAY',
            minItems: 3,
            maxItems: 3,
            items: { type: 'STRING' },
          },
        },
      };

      const guideModels = Array.from(
        new Set([
          'gemini-3.6-flash',
          'gemini-2.5-flash',
          env.AI_MODEL || 'gemini-3.5-flash-lite',
          'gemini-3.1-flash-lite',
        ]),
      );

      const guideResult = await callGeminiJson({
        apiKey: env.GEMINI_API_KEY,
        models: guideModels,
        timeoutMs: 18000,
        requestBody: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: guideBody.mime_type || 'image/jpeg',
                    data: guideBody.image_base64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: guideSchema,
          },
        }),
      });

      if (!guideResult.ok) {
        return jsonResponse(
          { error: 'Upstream AI error', status: guideResult.status, detail: guideResult.detail },
          502,
          corsOrigin,
        );
      }

      try {
        const parsed = JSON.parse(guideResult.rawText) as Record<string, unknown>;
        return jsonResponse(
          {
            suggestedName: typeof parsed.suggestedName === 'string' ? parsed.suggestedName.trim() : '',
            category: typeof parsed.category === 'string' ? parsed.category : catHint || 'portrait',
            tags: Array.isArray(parsed.tags)
              ? parsed.tags
                  .map((t) => String(t).replace(/^#+/, '').trim())
                  .filter(Boolean)
                  .slice(0, 6)
              : [],
            shortTip: typeof parsed.shortTip === 'string' ? parsed.shortTip.trim() : '',
            steps: Array.isArray(parsed.steps)
              ? parsed.steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
              : [],
            model_used: guideResult.modelUsed,
          },
          200,
          corsOrigin,
        );
      } catch {
        return jsonResponse(
          { error: 'AI returned non-JSON text', preview: guideResult.rawText.slice(0, 200) },
          502,
          corsOrigin,
        );
      }
    }

    // Reference Match endpoint ("Chụp giống ảnh mẫu"): fast flash-lite recipe extraction
    if (request.method === 'POST' && url.pathname === '/v1/reference-recipe') {
      const guardResponse = guardAiEndpoint(request, env, corsOrigin);
      if (guardResponse) return guardResponse;

      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: 'Server missing GEMINI_API_KEY secret' }, 500, corsOrigin);
      }

      let refBody: {
        image_base64?: string;
        mime_type?: string;
      };
      try {
        refBody = (await request.json()) as typeof refBody;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, corsOrigin);
      }

      if (!refBody.image_base64 || typeof refBody.image_base64 !== 'string') {
        return jsonResponse({ error: 'image_base64 is required' }, 400, corsOrigin);
      }
      if (refBody.image_base64.length > 2_500_000) {
        return jsonResponse({ error: 'Image payload too large' }, 413, corsOrigin);
      }

      const refPrompt = `Bạn là chuyên gia phân tích ảnh mẫu (Reference Match) cho ứng dụng ShotCoach AI trên iPhone.
Nhiệm vụ: Từ 1 bức ảnh mẫu người dùng muốn chụp theo, trích xuất công thức thiết lập máy ảnh + bố cục + tông màu ngắn gọn bằng tiếng Việt.

Quy tắc:
1. sceneName: Tên bối cảnh/phong cách ngắn gọn (3–5 chữ, vd: "Chân dung cafe nắng xiên").
2. recommendedLens: "0.5x" | "1x" | "2x" | "3x" (ưu tiên "2x"/"3x" cho chân dung xoá phông, "1x" cho đời thường/toàn thân, "0.5x" cho góc rộng/kiến trúc).
3. recommendedAperture: "off" | "f1.4" | "f2.0" | "f2.8" | "f4.0" | "f8.0".
4. targetPitchDeg: Độ nghiêng máy ước lượng (-35 đến 35 độ; dương là ngước lên, âm là cúi xuống, 0 là ngang tầm).
5. recommendedGrid: "thirds" | "golden" | "diagonal" | "off".
6. subjectBox: Khung chủ thể chính theo hệ toạ độ 0..1000 { xmin, ymin, xmax, ymax }.
7. lightingTip: 1 câu ngắn hướng dẫn chọn ánh sáng giống ảnh mẫu (<= 16 chữ).
8. poseTip: 1 câu ngắn hướng dẫn tạo dáng giống ảnh mẫu (<= 16 chữ).
9. filterLabel: Tên tông màu tham chiếu (2–4 chữ, vd: "Ấm film nhẹ", "Hàn Quốc dịu").
10. filterParams: { warmth (-0.3..0.3), exposure (-0.25..0.25), contrast (0.85..1.25), saturation (0.75..1.25), fade (0..0.18), tint (-0.12..0.12) }.`;

      const refSchema = {
        type: 'OBJECT',
        required: [
          'sceneName',
          'recommendedLens',
          'recommendedAperture',
          'targetPitchDeg',
          'recommendedGrid',
          'subjectBox',
          'lightingTip',
          'poseTip',
          'filterLabel',
          'filterParams',
        ],
        properties: {
          sceneName: { type: 'STRING' },
          recommendedLens: { type: 'STRING', enum: ['0.5x', '1x', '2x', '3x'] },
          recommendedAperture: { type: 'STRING', enum: ['off', 'f1.4', 'f2.0', 'f2.8', 'f4.0', 'f8.0'] },
          targetPitchDeg: { type: 'NUMBER' },
          recommendedGrid: { type: 'STRING', enum: ['thirds', 'golden', 'diagonal', 'off'] },
          subjectBox: {
            type: 'OBJECT',
            required: ['xmin', 'ymin', 'xmax', 'ymax'],
            properties: {
              xmin: { type: 'NUMBER' },
              ymin: { type: 'NUMBER' },
              xmax: { type: 'NUMBER' },
              ymax: { type: 'NUMBER' },
            },
          },
          lightingTip: { type: 'STRING' },
          poseTip: { type: 'STRING' },
          filterLabel: { type: 'STRING' },
          filterParams: {
            type: 'OBJECT',
            required: ['warmth', 'exposure', 'contrast', 'saturation', 'fade', 'tint'],
            properties: {
              warmth: { type: 'NUMBER' },
              exposure: { type: 'NUMBER' },
              contrast: { type: 'NUMBER' },
              saturation: { type: 'NUMBER' },
              fade: { type: 'NUMBER' },
              tint: { type: 'NUMBER' },
            },
          },
        },
      };

      const refModels = Array.from(
        new Set([
          env.AI_MODEL || 'gemini-3.5-flash-lite',
          'gemini-3.1-flash-lite',
          'gemini-2.5-flash-lite',
        ]),
      );

      const refResult = await callGeminiJson({
        apiKey: env.GEMINI_API_KEY,
        models: refModels,
        timeoutMs: 18000,
        requestBody: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: refPrompt },
                {
                  inlineData: {
                    mimeType: refBody.mime_type || 'image/jpeg',
                    data: refBody.image_base64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: refSchema,
          },
        }),
      });

      if (!refResult.ok) {
        return jsonResponse(
          { error: 'Upstream AI error', status: refResult.status, detail: refResult.detail },
          502,
          corsOrigin,
        );
      }

      try {
        const parsed = JSON.parse(refResult.rawText) as Record<string, unknown>;
        const rawBox = (parsed.subjectBox ?? {}) as Record<string, unknown>;
        const rawFilter = (parsed.filterParams ?? {}) as Record<string, unknown>;
        const clampNum = (v: unknown, min: number, max: number, fb: number) =>
          typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

        return jsonResponse(
          {
            sceneName: typeof parsed.sceneName === 'string' ? parsed.sceneName.trim() : 'Theo ảnh mẫu',
            recommendedLens:
              parsed.recommendedLens === '0.5x' ||
              parsed.recommendedLens === '1x' ||
              parsed.recommendedLens === '2x' ||
              parsed.recommendedLens === '3x'
                ? parsed.recommendedLens
                : '1x',
            recommendedAperture:
              parsed.recommendedAperture === 'off' ||
              parsed.recommendedAperture === 'f1.4' ||
              parsed.recommendedAperture === 'f2.0' ||
              parsed.recommendedAperture === 'f2.8' ||
              parsed.recommendedAperture === 'f4.0' ||
              parsed.recommendedAperture === 'f8.0'
                ? parsed.recommendedAperture
                : 'f2.8',
            targetPitchDeg: Math.round(clampNum(parsed.targetPitchDeg, -35, 35, 0)),
            recommendedGrid:
              parsed.recommendedGrid === 'thirds' ||
              parsed.recommendedGrid === 'golden' ||
              parsed.recommendedGrid === 'diagonal' ||
              parsed.recommendedGrid === 'off'
                ? parsed.recommendedGrid
                : 'thirds',
            subjectBox: {
              xmin: Math.round(clampNum(rawBox.xmin, 0, 900, 220)),
              ymin: Math.round(clampNum(rawBox.ymin, 0, 900, 120)),
              xmax: Math.round(clampNum(rawBox.xmax, 100, 1000, 780)),
              ymax: Math.round(clampNum(rawBox.ymax, 100, 1000, 920)),
            },
            lightingTip: typeof parsed.lightingTip === 'string' ? parsed.lightingTip.trim() : '',
            poseTip: typeof parsed.poseTip === 'string' ? parsed.poseTip.trim() : '',
            filterLabel: typeof parsed.filterLabel === 'string' ? parsed.filterLabel.trim() : 'Tông ảnh mẫu',
            filterParams: {
              warmth: Number(clampNum(rawFilter.warmth, -0.3, 0.3, 0).toFixed(3)),
              exposure: Number(clampNum(rawFilter.exposure, -0.25, 0.25, 0).toFixed(3)),
              contrast: Number(clampNum(rawFilter.contrast, 0.85, 1.25, 1).toFixed(3)),
              saturation: Number(clampNum(rawFilter.saturation, 0.75, 1.25, 1).toFixed(3)),
              fade: Number(clampNum(rawFilter.fade, 0, 0.18, 0).toFixed(3)),
              tint: Number(clampNum(rawFilter.tint, -0.12, 0.12, 0).toFixed(3)),
            },
            model_used: refResult.modelUsed,
          },
          200,
          corsOrigin,
        );
      } catch {
        return jsonResponse(
          { error: 'AI returned non-JSON text', preview: refResult.rawText.slice(0, 200) },
          502,
          corsOrigin,
        );
      }
    }

    // Main AI Coach endpoint
    if (request.method !== 'POST' || url.pathname !== '/v1/coach') {
      return jsonResponse({ error: 'Not found' }, 404, corsOrigin);
    }

    const guardResponse = guardAiEndpoint(request, env, corsOrigin);
    if (guardResponse) {
      return guardResponse;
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

    const activeBundle = await getActiveSkills(env);
    const activeProfile = selectProfile(
      activeBundle,
      body.photographer_profile_id,
      body.context_hint,
      body.on_device_vision,
    );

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
        'scoring_debug',
        'topic_tip',
        'recommended_filter',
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
        recommended_lens: { type: 'STRING', enum: ['0.5x', '1x', '2x', '3x', '5x'] },
        recommended_zoom: { type: 'NUMBER', minimum: 0.5, maximum: 5.0 },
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
        scoring_debug: {
          type: 'OBJECT',
          required: [
            'composition_style',
            'composition_reason',
            'background_reason',
            'lighting_reason',
            'angle_pose_reason',
            'penalties_applied',
            'zoom_crop_reason',
          ],
          properties: {
            composition_style: { type: 'STRING' },
            composition_reason: { type: 'STRING' },
            background_reason: { type: 'STRING' },
            lighting_reason: { type: 'STRING' },
            angle_pose_reason: { type: 'STRING' },
            penalties_applied: { type: 'STRING' },
            zoom_crop_reason: { type: 'STRING' },
          },
        },
        topic_tip: { type: 'STRING' },
        recommended_filter: {
          type: 'OBJECT',
          required: ['name', 'reason', 'brightness', 'contrast', 'saturation', 'warmth', 'fade'],
          properties: {
            name: { type: 'STRING' },
            reason: { type: 'STRING' },
            brightness: { type: 'NUMBER', minimum: -0.25, maximum: 0.25 },
            contrast: { type: 'NUMBER', minimum: 0.8, maximum: 1.35 },
            saturation: { type: 'NUMBER', minimum: 0.6, maximum: 1.35 },
            warmth: { type: 'NUMBER', minimum: -0.2, maximum: 0.2 },
            fade: { type: 'NUMBER', minimum: 0, maximum: 0.18 },
          },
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
            { text: buildSystemPrompt(body, activeBundle, activeProfile) },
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

      let upstream: Response;
      try {
        upstream = await fetch(candidateUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY.trim(),
          },
          body: requestBody,
          signal: AbortSignal.timeout(18000),
        });
      } catch (err) {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'TimeoutError' ||
            err.name === 'AbortError' ||
            /timeout|aborted/i.test(err.message));
        lastStatus = isTimeout ? 504 : 502;
        lastDetail = isTimeout
          ? `Model ${candidate} phản hồi quá thời gian (18s).`
          : err instanceof Error
            ? err.message
            : 'Lỗi kết nối tới Gemini API.';
        // Always try next fallback model on timeout / transient fetch failure
        continue;
      }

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
      const weightedScore = computeWeightedScore(rubric, activeProfile.rubricWeights);

      return jsonResponse(
        {
          ...parsed,
          rubric,
          rubric_weights: activeProfile.rubricWeights,
          profile_id: activeProfile.id,
          profile_name: activeProfile.name,
          skills_version: activeBundle.version,
          composition_score: weightedScore,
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
