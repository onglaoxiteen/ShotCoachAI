import {
  VisionFaceBox,
  VisionPoseJoint,
  VisionTelemetryPayload,
} from '../../modules/shotcoach-vision/src';
import { PhysicalOrientation } from '../hooks/useCameraSensors';
import { PoseJointPath, PoseRenderMode, PoseTemplate } from '../types';
import { resolveEffectiveRenderMode } from './customPoseStore';

export const HANDS_FREE_MATCH_THRESHOLD = 75;
export const REGION_MATCH_THRESHOLD = 72;

export type PoseMatchTone = 'idle' | 'warm' | 'eyes_closed' | 'locked';

export interface PoseMatchEvaluation {
  score: number;
  headMatched: boolean;
  bodyMatched: boolean;
  eyesClosed: boolean;
  isSteady: boolean;
  isReadyToLock: boolean;
  tone: PoseMatchTone;
  hint: string;
  anchor: { x: number; y: number } | null;
}

interface Pt2D {
  x: number;
  y: number;
}

interface CircleTarget {
  x: number;
  y: number;
  r: number;
}

const LIVE_BONE_PAIRS: [string, string][] = [
  ['neck', 'leftShoulder'],
  ['neck', 'rightShoulder'],
  ['leftShoulder', 'rightShoulder'],
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftWrist'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightWrist'],
  ['leftShoulder', 'leftHip'],
  ['rightShoulder', 'rightHip'],
  ['leftHip', 'rightHip'],
  ['leftHip', 'leftKnee'],
  ['leftKnee', 'leftAnkle'],
  ['rightHip', 'rightKnee'],
  ['rightKnee', 'rightAnkle'],
];

function samplePathData(d: string): Pt2D[] {
  const tokens = d.match(/[MLQC]|-?\d+(?:\.\d+)?/gi);
  if (!tokens || tokens.length < 3) return [];

  const pts: Pt2D[] = [];
  let i = 0;
  let cmd = 'M';
  let curX = 0;
  let curY = 0;

  const readNum = (): number | null => {
    if (i >= tokens.length) return null;
    const v = Number(tokens[i]);
    if (Number.isNaN(v)) return null;
    i += 1;
    return v;
  };

  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[MLQC]$/i.test(tok)) {
      cmd = tok.toUpperCase();
      i += 1;
    }

    if (cmd === 'M') {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      curX = x;
      curY = y;
      pts.push({ x, y });
      cmd = 'L';
    } else if (cmd === 'L') {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      const steps = 5;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        pts.push({
          x: curX + (x - curX) * t,
          y: curY + (y - curY) * t,
        });
      }
      curX = x;
      curY = y;
    } else if (cmd === 'Q') {
      const cx = readNum();
      const cy = readNum();
      const x = readNum();
      const y = readNum();
      if (cx === null || cy === null || x === null || y === null) break;
      const steps = 7;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const mt = 1 - t;
        pts.push({
          x: mt * mt * curX + 2 * mt * t * cx + t * t * x,
          y: mt * mt * curY + 2 * mt * t * cy + t * t * y,
        });
      }
      curX = x;
      curY = y;
    } else if (cmd === 'C') {
      const c1x = readNum();
      const c1y = readNum();
      const c2x = readNum();
      const c2y = readNum();
      const x = readNum();
      const y = readNum();
      if (
        c1x === null ||
        c1y === null ||
        c2x === null ||
        c2y === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const steps = 8;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const mt = 1 - t;
        pts.push({
          x:
            mt * mt * mt * curX +
            3 * mt * mt * t * c1x +
            3 * mt * t * t * c2x +
            t * t * t * x,
          y:
            mt * mt * mt * curY +
            3 * mt * mt * t * c1y +
            3 * mt * t * t * c2y +
            t * t * t * y,
        });
      }
      curX = x;
      curY = y;
    } else {
      i += 1;
    }
  }

  return pts;
}

function extractExpectedPeople(pose: PoseTemplate, headCircleCount: number): number {
  if (pose.personCount && pose.personCount > 0) {
    return headCircleCount > 0 ? Math.min(pose.personCount, headCircleCount) : pose.personCount;
  }
  if (pose.peopleCount?.includes('3')) return Math.max(2, Math.min(3, headCircleCount || 3));
  if (pose.peopleCount?.includes('2')) return Math.min(2, headCircleCount || 2);
  return 1;
}

function normalizeShapeCloud(pts: Pt2D[]): Pt2D[] {
  if (pts.length < 2) return pts;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const span = Math.max(40, Math.hypot(maxX - minX, maxY - minY));
  return pts.map((p) => ({
    x: (p.x - cx) / span,
    y: (p.y - cy) / span,
  }));
}

function nearestDist(pt: Pt2D, cloud: Pt2D[]): number {
  let best = Infinity;
  for (const q of cloud) {
    const d = Math.hypot(pt.x - q.x, pt.y - q.y);
    if (d < best) best = d;
  }
  return best;
}

function scoreDistance(dist: number, fullCredit: number, zeroCredit: number): number {
  if (dist <= fullCredit) return 100;
  if (dist >= zeroCredit) return 0;
  return ((zeroCredit - dist) / (zeroCredit - fullCredit)) * 100;
}

/**
 * Evaluates real-time alignment between live Apple Vision telemetry (15-joint skeletons + face boxes)
 * and the active PoseOverlay template on screen, including mirror, landscape ±90° rotation,
 * motion stillness, and open-eyes (!eyesClosed) verification.
 */
export function evaluateLivePoseMatch(params: {
  pose: PoseTemplate | undefined;
  telemetry: VisionTelemetryPayload | null;
  stageWidth: number;
  stageHeight: number;
  poseScale?: number;
  mirrored?: boolean;
  renderModeOverride?: PoseRenderMode | null;
  deviceOrientation?: PhysicalOrientation;
  prevAnchor?: { x: number; y: number } | null;
}): PoseMatchEvaluation {
  const {
    pose,
    telemetry,
    stageWidth,
    stageHeight,
    poseScale = 1.0,
    mirrored = false,
    renderModeOverride = null,
    deviceOrientation = 'portrait',
    prevAnchor = null,
  } = params;

  if (!pose || !telemetry || stageWidth <= 0 || stageHeight <= 0) {
    return {
      score: 0,
      headMatched: false,
      bodyMatched: false,
      eyesClosed: false,
      isSteady: true,
      isReadyToLock: false,
      tone: 'idle',
      hint: 'Bước vào khung dáng',
      anchor: null,
    };
  }

  const faces: VisionFaceBox[] = telemetry.faces ?? [];
  const eyesClosed = Boolean(telemetry.eyesClosed) || faces.some((f) => f.eyesClosed);
  const skeletons: VisionPoseJoint[][] =
    telemetry.poseSkeletons && telemetry.poseSkeletons.length > 0
      ? telemetry.poseSkeletons
      : telemetry.poseJoints && telemetry.poseJoints.length > 0
        ? [telemetry.poseJoints]
        : [];

  // Extract live heads from detected face boxes + back-turned skeleton noses/necks
  const liveHeads: CircleTarget[] = faces.map((f) => ({
    x: (f.xmin + f.xmax) * 0.5,
    y: (f.ymin + f.ymax) * 0.5,
    r: Math.max(22, Math.max(f.xmax - f.xmin, f.ymax - f.ymin) * 0.5),
  }));

  for (const skel of skeletons) {
    const nose = skel.find((j) => j.name === 'nose' && j.confidence >= 0.25);
    const neck = skel.find((j) => j.name === 'neck' && j.confidence >= 0.25);
    const ls = skel.find((j) => j.name === 'leftShoulder' && j.confidence >= 0.25);
    const rs = skel.find((j) => j.name === 'rightShoulder' && j.confidence >= 0.25);
    const headCandidate: Pt2D | null = nose
      ? { x: nose.x, y: nose.y }
      : neck
        ? { x: neck.x, y: Math.max(20, neck.y - 52) }
        : null;

    if (headCandidate) {
      const alreadyCovered = liveHeads.some(
        (h) => Math.hypot(h.x - headCandidate.x, h.y - headCandidate.y) <= Math.max(75, h.r * 1.7),
      );
      if (!alreadyCovered) {
        const shoulderSpan =
          ls && rs ? Math.hypot(rs.x - ls.x, rs.y - ls.y) : 140;
        liveHeads.push({
          x: headCandidate.x,
          y: headCandidate.y,
          r: Math.max(28, Math.min(95, shoulderSpan * 0.3)),
        });
      }
    }
  }

  // Sample live skeleton joints + bone midpoints/quarter-points
  const liveBodyPoints: Pt2D[] = [];
  for (const skel of skeletons) {
    const map = new Map<string, VisionPoseJoint>();
    for (const j of skel) {
      if (j.confidence >= 0.25) {
        map.set(j.name, j);
        liveBodyPoints.push({ x: j.x, y: j.y });
      }
    }
    for (const [aName, bName] of LIVE_BONE_PAIRS) {
      const a = map.get(aName);
      const b = map.get(bName);
      if (!a || !b) continue;
      for (const t of [0.25, 0.5, 0.75]) {
        liveBodyPoints.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        });
      }
    }
  }

  const detectedPeople = Math.max(
    telemetry.personCount ?? 0,
    liveHeads.length,
    skeletons.length,
  );

  if (detectedPeople === 0 || (liveHeads.length === 0 && liveBodyPoints.length < 3)) {
    return {
      score: 0,
      headMatched: false,
      bodyMatched: false,
      eyesClosed,
      isSteady: true,
      isReadyToLock: false,
      tone: 'idle',
      hint: 'Bước vào khung dáng',
      anchor: null,
    };
  }

  // Compute primary live anchor for stillness verification
  const primaryAnchor: Pt2D =
    liveHeads[0] ??
    liveBodyPoints[0] ?? {
      x: 500,
      y: 500,
    };
  const motionDelta = prevAnchor
    ? Math.hypot(primaryAnchor.x - prevAnchor.x, primaryAnchor.y - prevAnchor.y)
    : 0;
  const isSteady = motionDelta <= 36;

  // Determine active target shapes & exact screen-space mapper matching PoseOverlay.tsx
  const effectiveMode = pose.isCustom
    ? resolveEffectiveRenderMode(pose, renderModeOverride)
    : 'angles';

  const customPreviewShapes =
    effectiveMode === 'formation' || (pose.personCount ?? 1) >= 3
      ? pose.previewFormationShapes && pose.previewFormationShapes.length > 0
        ? pose.previewFormationShapes
        : pose.previewAnglesShapes
      : pose.previewAnglesShapes && pose.previewAnglesShapes.length > 0
        ? pose.previewAnglesShapes
        : pose.previewFormationShapes;

  const hasPreviewAligned = Boolean(
    pose.isCustom && customPreviewShapes && customPreviewShapes.length > 0,
  );

  const rawShapes: PoseJointPath[] = hasPreviewAligned
    ? customPreviewShapes!
    : pose.isCustom
      ? effectiveMode === 'formation' &&
        pose.formationShapes &&
        pose.formationShapes.length > 0
        ? pose.formationShapes
        : pose.anglesShapes && pose.anglesShapes.length > 0
          ? pose.anglesShapes
          : pose.shapes
      : pose.shapes;

  // Fallback for demo-only poses saved without vector shapes (e.g. from Expo Go)
  if (!rawShapes || rawShapes.length === 0) {
    const centeredScore = scoreDistance(
      Math.hypot(primaryAnchor.x - 500, primaryAnchor.y - 440),
      150,
      430,
    );
    const score = Math.round(centeredScore);
    const isReadyToLock = score >= HANDS_FREE_MATCH_THRESHOLD && !eyesClosed && isSteady;
    const tone: PoseMatchTone =
      score >= HANDS_FREE_MATCH_THRESHOLD
        ? eyesClosed
          ? 'eyes_closed'
          : 'locked'
        : score >= 52
          ? 'warm'
          : 'idle';
    const hint = eyesClosed
      ? 'Mở mắt tự nhiên để tự chụp'
      : !isSteady && score >= HANDS_FREE_MATCH_THRESHOLD
        ? 'Giữ yên dáng...'
        : isReadyToLock
          ? 'Đúng dáng! Giữ yên...'
          : 'Căn chủ thể vào giữa khung';
    return {
      score,
      headMatched: score >= REGION_MATCH_THRESHOLD,
      bodyMatched: score >= REGION_MATCH_THRESHOLD,
      eyesClosed,
      isSteady,
      isReadyToLock,
      tone,
      hint,
      anchor: primaryAnchor,
    };
  }

  const isLandscape = deviceOrientation !== 'portrait';
  const availW = isLandscape ? stageHeight : stageWidth;
  const availH = isLandscape ? stageWidth : stageHeight;
  const imgAspect = pose.imageAspect && pose.imageAspect > 0.2 ? pose.imageAspect : 3 / 4;
  const clampedScale = Math.max(0.35, Math.min(2.2, poseScale));

  const maskBoxW = Math.min(availW * 0.94, availH * 0.94 * imgAspect) * clampedScale;
  const maskBoxH = maskBoxW / imgAspect;
  const defaultOverlayW = Math.min(availW * 0.82, availH * 0.56) * clampedScale;
  const defaultOverlayH = defaultOverlayW * 1.55;

  let boxW = defaultOverlayW;
  let boxH = defaultOverlayH;
  let vbW = 100;
  let vbH = 160;

  if (hasPreviewAligned) {
    boxW = maskBoxW;
    boxH = maskBoxH;
    vbW = pose.previewViewBoxW ?? Math.round(100 * imgAspect * 10) / 10;
    vbH = pose.previewViewBoxH ?? 100;
  } else if (pose.isCustom) {
    const fitScale = Math.min(maskBoxW / 100, (maskBoxH * 0.88) / 160);
    boxW = 100 * fitScale;
    boxH = 160 * fitScale;
  }

  const centerX = stageWidth * 0.5;
  const centerY = Math.max(0, stageHeight - 28) * 0.5;

  const mapSvgPointToNorm = (sx: number, sy: number): Pt2D => {
    let dx = (sx / Math.max(1, vbW) - 0.5) * boxW;
    const dy = (sy / Math.max(1, vbH) - 0.5) * boxH;
    if (mirrored) dx = -dx;

    let rotX = dx;
    let rotY = dy;
    if (deviceOrientation === 'landscapeLeft') {
      rotX = -dy;
      rotY = dx;
    } else if (deviceOrientation === 'landscapeRight') {
      rotX = dy;
      rotY = -dx;
    }

    return {
      x: ((centerX + rotX) / stageWidth) * 1000,
      y: ((centerY + rotY) / stageHeight) * 1000,
    };
  };

  const targetHeads: CircleTarget[] = [];
  const targetCurves: Pt2D[] = [];

  for (const s of rawShapes) {
    if (
      s.type === 'circle' &&
      s.cx !== undefined &&
      s.cy !== undefined &&
      s.r !== undefined
    ) {
      const c = mapSvgPointToNorm(s.cx, s.cy);
      const edge = mapSvgPointToNorm(s.cx + s.r, s.cy);
      const normR = Math.max(24, Math.hypot(edge.x - c.x, edge.y - c.y));
      targetHeads.push({ x: c.x, y: c.y, r: normR });
      for (let deg = 0; deg < 360; deg += 45) {
        const rad = (deg * Math.PI) / 180;
        targetCurves.push(
          mapSvgPointToNorm(s.cx + Math.cos(rad) * s.r, s.cy + Math.sin(rad) * s.r),
        );
      }
    } else if (
      s.type === 'line' &&
      s.x1 !== undefined &&
      s.y1 !== undefined &&
      s.x2 !== undefined &&
      s.y2 !== undefined
    ) {
      const steps = 5;
      for (let k = 0; k <= steps; k += 1) {
        const t = k / steps;
        targetCurves.push(
          mapSvgPointToNorm(s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t),
        );
      }
    } else if (s.type === 'path' && s.d) {
      const sampled = samplePathData(s.d);
      for (const pt of sampled) {
        targetCurves.push(mapSvgPointToNorm(pt.x, pt.y));
      }
    }
  }

  const expectedPeople = extractExpectedPeople(pose, targetHeads.length);
  if (expectedPeople >= 2 && detectedPeople < Math.min(expectedPeople, 2)) {
    return {
      score: Math.min(48, detectedPeople * 24),
      headMatched: false,
      bodyMatched: false,
      eyesClosed,
      isSteady,
      isReadyToLock: false,
      tone: 'idle',
      hint: `Cần đủ ${expectedPeople} người trong khung`,
      anchor: primaryAnchor,
    };
  }

  // 1. Head alignment score
  let headScore = 82;
  let scaleHint: string | null = null;
  let headOffsetDist = 0;

  if (targetHeads.length > 0 && liveHeads.length > 0) {
    const checkCount = Math.min(targetHeads.length, Math.max(1, expectedPeople));
    let sum = 0;
    for (let idx = 0; idx < checkCount; idx += 1) {
      const th = targetHeads[idx];
      let bestDist = Infinity;
      let bestLive: CircleTarget = liveHeads[0];
      for (const lh of liveHeads) {
        const d = Math.hypot(lh.x - th.x, lh.y - th.y);
        if (d < bestDist) {
          bestDist = d;
          bestLive = lh;
        }
      }
      if (idx === 0) {
        headOffsetDist = bestDist;
        if (bestLive.r > th.r * 1.85) {
          scaleHint = 'Lùi xa máy một chút';
        } else if (bestLive.r < th.r * 0.48) {
          scaleHint = 'Bước lại gần máy hơn';
        }
      }
      const tol = Math.max(92, th.r * 2.15);
      sum += scoreDistance(bestDist, tol * 0.42, tol * 2.35);
    }
    headScore = sum / checkCount;
  } else if (targetHeads.length > 0 && liveBodyPoints.length > 0) {
    // Person turned away & nose/neck occluded: compare highest body point to target head
    const topLive = liveBodyPoints.reduce((best, p) => (p.y < best.y ? p : best), liveBodyPoints[0]);
    headOffsetDist = Math.hypot(topLive.x - targetHeads[0].x, topLive.y - targetHeads[0].y);
    headScore = scoreDistance(headOffsetDist, 75, 260);
  }

  // 2. Limb & torso curve alignment score (screen-space + scale-invariant posture shape)
  let bodyScore = headScore;
  if (liveBodyPoints.length >= 3 && targetCurves.length >= 3) {
    // Live -> Target screen proximity
    const liveDists = liveBodyPoints.map((p) => nearestDist(p, targetCurves)).sort((a, b) => a - b);
    // Use 80% best points so an occluded ankle or wrist doesn't tank a great pose
    const keepLive = Math.max(2, Math.ceil(liveDists.length * 0.8));
    const meanLiveDist =
      liveDists.slice(0, keepLive).reduce((acc, d) => acc + d, 0) / keepLive;
    const liveToTargetScore = scoreDistance(meanLiveDist, 48, 195);

    // Target -> Live coverage (take best 72% of target points to forgive hidden lower legs under cafe table / dress)
    const targetDists = targetCurves
      .map((tp) => nearestDist(tp, liveBodyPoints))
      .sort((a, b) => a - b);
    const keepTarget = Math.max(2, Math.ceil(targetDists.length * 0.72));
    const meanTargetDist =
      targetDists.slice(0, keepTarget).reduce((acc, d) => acc + d, 0) / keepTarget;
    const targetToLiveScore = scoreDistance(meanTargetDist, 54, 210);

    const screenBodyScore = liveToTargetScore * 0.58 + targetToLiveScore * 0.42;

    // Scale- & translation-normalized posture shape similarity
    const normLive = normalizeShapeCloud([
      ...liveHeads.map((h) => ({ x: h.x, y: h.y })),
      ...liveBodyPoints,
    ]);
    const normTarget = normalizeShapeCloud(targetCurves);
    const shapeDists = normLive.map((p) => nearestDist(p, normTarget)).sort((a, b) => a - b);
    const keepShape = Math.max(2, Math.ceil(shapeDists.length * 0.82));
    const meanShapeDist =
      shapeDists.slice(0, keepShape).reduce((acc, d) => acc + d, 0) / keepShape;
    const shapeScore = scoreDistance(meanShapeDist, 0.085, 0.32);

    bodyScore = screenBodyScore * 0.65 + shapeScore * 0.35;
  }

  const rawCombined =
    liveBodyPoints.length >= 3
      ? headScore * 0.42 + bodyScore * 0.58
      : headScore * 0.92;
  const score = Math.max(0, Math.min(100, Math.round(rawCombined)));
  const headMatched = headScore >= REGION_MATCH_THRESHOLD;
  const bodyMatched = bodyScore >= REGION_MATCH_THRESHOLD;
  const isReadyToLock = score >= HANDS_FREE_MATCH_THRESHOLD && !eyesClosed && isSteady;

  let tone: PoseMatchTone = 'idle';
  if (score >= HANDS_FREE_MATCH_THRESHOLD) {
    tone = eyesClosed ? 'eyes_closed' : 'locked';
  } else if (score >= 65 && eyesClosed) {
    tone = 'eyes_closed';
  } else if (score >= 52) {
    tone = 'warm';
  }

  let hint = 'Ướm người khớp khung dáng';
  if (score >= 65 && eyesClosed) {
    hint = 'Mở mắt tự nhiên để tự chụp';
  } else if (score >= HANDS_FREE_MATCH_THRESHOLD && !isSteady) {
    hint = 'Giữ yên dáng...';
  } else if (isReadyToLock) {
    hint = 'Đúng dáng! Giữ yên...';
  } else if (scaleHint && !headMatched) {
    hint = scaleHint;
  } else if (headOffsetDist > 95) {
    hint = 'Căn đầu khớp vòng khung';
  } else if (!bodyMatched) {
    hint = 'Chỉnh vai & tay khớp nét khung';
  }

  return {
    score,
    headMatched,
    bodyMatched,
    eyesClosed,
    isSteady,
    isReadyToLock,
    tone,
    hint,
    anchor: primaryAnchor,
  };
}
