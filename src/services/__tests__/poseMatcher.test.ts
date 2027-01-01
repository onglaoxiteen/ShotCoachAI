import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  VisionPoseJoint,
  VisionTelemetryPayload,
} from '../../../modules/shotcoach-vision/src';
import { POSE_CATALOG } from '../../data/poseCatalog';
import { PhysicalOrientation } from '../../hooks/useCameraSensors';
import { PoseTemplate } from '../../types';
import { evaluateLivePoseMatch, HANDS_FREE_MATCH_THRESHOLD } from '../poseMatcher';

const STAGE_W = 390;
const STAGE_H = 520;

/**
 * Projects a pose template point (in 100x160 catalog SVG space) into [0..1000] camera telemetry
 * space using the exact geometry of PoseOverlay / poseMatcher so tests verify orientation & scale math.
 */
function projectCatalogPoint(
  sx: number,
  sy: number,
  options?: {
    poseScale?: number;
    orientation?: PhysicalOrientation;
    mirrored?: boolean;
  },
): { x: number; y: number } {
  const poseScale = Math.max(0.35, Math.min(2.2, options?.poseScale ?? 1.0));
  const orientation = options?.orientation ?? 'portrait';
  const mirrored = options?.mirrored ?? false;
  const isLandscape = orientation !== 'portrait';
  const availW = isLandscape ? STAGE_H : STAGE_W;
  const availH = isLandscape ? STAGE_W : STAGE_H;

  const boxW = Math.min(availW * 0.82, availH * 0.56) * poseScale;
  const boxH = boxW * 1.55;
  const centerX = STAGE_W * 0.5;
  const centerY = (STAGE_H - 28) * 0.5;

  let dx = (sx / 100 - 0.5) * boxW;
  const dy = (sy / 160 - 0.5) * boxH;
  if (mirrored) dx = -dx;

  let rotX = dx;
  let rotY = dy;
  if (orientation === 'landscapeLeft') {
    rotX = -dy;
    rotY = dx;
  } else if (orientation === 'landscapeRight') {
    rotX = dy;
    rotY = -dx;
  }

  return {
    x: ((centerX + rotX) / STAGE_W) * 1000,
    y: ((centerY + rotY) / STAGE_H) * 1000,
  };
}

function buildAlignedTelemetry(options?: {
  poseScale?: number;
  orientation?: PhysicalOrientation;
  eyesClosed?: boolean;
  faceEyesClosed?: boolean;
}): VisionTelemetryPayload {
  const mapPt = (sx: number, sy: number) =>
    projectCatalogPoint(sx, sy, {
      poseScale: options?.poseScale,
      orientation: options?.orientation,
    });

  // Matches POSE_CATALOG[0] ('portrait_3_4_angle'): head at (48,36), shoulders ~(25,74)-(68,68), arms & torso down to 128
  const head = mapPt(48, 36);
  const jointsRaw: Array<[string, number, number]> = [
    ['nose', 48, 36],
    ['neck', 43, 54],
    ['leftShoulder', 25, 74],
    ['rightShoulder', 68, 68],
    ['leftElbow', 20, 98],
    ['leftWrist', 22, 128],
    ['rightElbow', 74, 95],
    ['rightWrist', 70, 128],
    ['leftHip', 31, 126],
    ['rightHip', 61, 126],
  ];

  const joints: VisionPoseJoint[] = jointsRaw.map(([name, sx, sy]) => {
    const pt = mapPt(sx, sy);
    return { name, x: pt.x, y: pt.y, confidence: 0.92 };
  });

  return {
    faceCount: 1,
    personCount: 1,
    eyesClosed: options?.eyesClosed ?? false,
    faces: [
      {
        xmin: head.x - 55,
        ymin: head.y - 55,
        xmax: head.x + 55,
        ymax: head.y + 55,
        eyesClosed: options?.faceEyesClosed ?? false,
      },
    ],
    poseJoints: joints,
    poseSkeletons: [joints],
  };
}

describe('evaluateLivePoseMatch (Hands-free Pose Alignment)', () => {
  const portraitPose: PoseTemplate = POSE_CATALOG[0];

  it('locks when subject matches pose, is steady, and eyes are open', () => {
    const telemetry = buildAlignedTelemetry({ eyesClosed: false });
    const res = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });

    assert.ok(
      res.score >= HANDS_FREE_MATCH_THRESHOLD,
      `Expected score >= ${HANDS_FREE_MATCH_THRESHOLD}, got ${res.score}`,
    );
    assert.equal(res.eyesClosed, false);
    assert.equal(res.isSteady, true);
    assert.equal(res.isReadyToLock, true);
    assert.equal(res.tone, 'locked');
  });

  it('blocks isReadyToLock when pose matches (>=75) but eyesClosed is true', () => {
    const telemetryTopLevel = buildAlignedTelemetry({ eyesClosed: true });
    const res1 = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: telemetryTopLevel,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });

    assert.ok(res1.score >= HANDS_FREE_MATCH_THRESHOLD);
    assert.equal(res1.eyesClosed, true);
    assert.equal(res1.isReadyToLock, false);
    assert.equal(res1.tone, 'eyes_closed');

    const telemetryFaceLevel = buildAlignedTelemetry({ faceEyesClosed: true });
    const res2 = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: telemetryFaceLevel,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });
    assert.equal(res2.eyesClosed, true);
    assert.equal(res2.isReadyToLock, false);
    assert.equal(res2.tone, 'eyes_closed');
  });

  it('blocks isReadyToLock when subject is still moving rapidly (isSteady = false)', () => {
    const telemetry = buildAlignedTelemetry({ eyesClosed: false });
    const res = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
      prevAnchor: { x: 90, y: 90 }, // large jump > 36 normalized units
    });

    assert.ok(res.score >= HANDS_FREE_MATCH_THRESHOLD);
    assert.equal(res.isSteady, false);
    assert.equal(res.isReadyToLock, false);
  });

  it('supports physical landscapeLeft and landscapeRight ±90° orientation rotation', () => {
    for (const orientation of ['landscapeLeft', 'landscapeRight'] as const) {
      const alignedLandscape = buildAlignedTelemetry({ orientation });
      const resAligned = evaluateLivePoseMatch({
        pose: portraitPose,
        telemetry: alignedLandscape,
        stageWidth: STAGE_W,
        stageHeight: STAGE_H,
        deviceOrientation: orientation,
      });

      assert.ok(
        resAligned.score >= HANDS_FREE_MATCH_THRESHOLD,
        `Expected landscape (${orientation}) aligned score >= ${HANDS_FREE_MATCH_THRESHOLD}, got ${resAligned.score}`,
      );
      assert.equal(resAligned.isReadyToLock, true);
    }
  });

  it('respects pinch-to-resize poseScale (0.55x small vs 1.55x large)', () => {
    const smallTelemetry = buildAlignedTelemetry({ poseScale: 0.55 });
    const resSmallAligned = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: smallTelemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
      poseScale: 0.55,
    });
    assert.ok(
      resSmallAligned.score >= HANDS_FREE_MATCH_THRESHOLD,
      `Expected 0.55x scaled match >= ${HANDS_FREE_MATCH_THRESHOLD}, got ${resSmallAligned.score}`,
    );
    assert.equal(resSmallAligned.isReadyToLock, true);

    const largeTelemetry = buildAlignedTelemetry({ poseScale: 1.55 });
    const resLargeAligned = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: largeTelemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
      poseScale: 1.55,
    });
    assert.ok(
      resLargeAligned.score >= HANDS_FREE_MATCH_THRESHOLD,
      `Expected 1.55x scaled match >= ${HANDS_FREE_MATCH_THRESHOLD}, got ${resLargeAligned.score}`,
    );

    // Mismatched scale (0.55x subject against 1.65x giant overlay) should score noticeably lower
    const resMismatched = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: smallTelemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
      poseScale: 1.65,
    });
    assert.ok(
      resSmallAligned.score > resMismatched.score + 12,
      `Expected aligned scale (${resSmallAligned.score}) > mismatched scale (${resMismatched.score})`,
    );
  });

  it('requires enough people in frame for couple/group poses', () => {
    const couplePose = POSE_CATALOG.find((p) => p.peopleCount.includes('2'));
    assert.ok(couplePose, 'Expected at least one 2-person pose in POSE_CATALOG');

    const singlePersonTelemetry = buildAlignedTelemetry();
    const res = evaluateLivePoseMatch({
      pose: couplePose,
      telemetry: singlePersonTelemetry,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });

    assert.equal(res.isReadyToLock, false);
    assert.equal(res.headMatched, false);
    assert.equal(res.bodyMatched, false);
    assert.ok(res.score <= 48);
  });

  it('reports headMatched and bodyMatched independently for silent region feedback', () => {
    // 1. Fully aligned => both matched
    const aligned = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: buildAlignedTelemetry({ eyesClosed: false }),
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });
    assert.equal(aligned.headMatched, true);
    assert.equal(aligned.bodyMatched, true);

    // 2. Head aligned at (48,36), body pushed far off to the right => headMatched true, bodyMatched false
    const headOnly = buildAlignedTelemetry({ eyesClosed: false });
    const shiftedJoints = (headOnly.poseJoints ?? []).map((j) =>
      j.name === 'nose'
        ? j
        : { ...j, x: 960, y: 920 },
    );
    const partial = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: {
        ...headOnly,
        poseJoints: shiftedJoints,
        poseSkeletons: [shiftedJoints],
      },
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });
    assert.equal(partial.headMatched, true);
    assert.equal(partial.bodyMatched, false);
    assert.equal(partial.isReadyToLock, false);

    // 3. No telemetry => both false
    const empty = evaluateLivePoseMatch({
      pose: portraitPose,
      telemetry: null,
      stageWidth: STAGE_W,
      stageHeight: STAGE_H,
    });
    assert.equal(empty.headMatched, false);
    assert.equal(empty.bodyMatched, false);
  });
});
