import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeWeightedScore,
  DEFAULT_SKILLS_BUNDLE,
  findProfileById,
  findProfileForContext,
  normalizeBlurPresetToWheel,
} from '../../data/photoSkills';
import { getScoreTier, PoseTemplate } from '../../types';
import {
  buildAiRequestHeaders,
  buildPoseCandidatesForAI,
  DEFAULT_SOFT_APP_KEY,
} from '../aiCoach';
import {
  mergeUniqueTags,
  normalizeTag,
  parsePosePackJson,
  serializePosePack,
} from '../customPoseStore';

describe('computeWeightedScore & PhotographerProfile weights', () => {
  it('computes exact 0..100 score with equal 25/25/25/25 weights', () => {
    const score = computeWeightedScore({
      composition: 20,
      background_clean: 18,
      lighting: 22,
      angle_pose: 15,
    });
    assert.equal(score, 75);
  });

  it('weights each axis according to the active PhotographerProfile rubricWeights', () => {
    assert.ok(DEFAULT_SKILLS_BUNDLE.profiles.length >= 4);

    // High angle_pose & lighting, low background_clean
    const rubric = {
      composition: 20,
      background_clean: 8,
      lighting: 24,
      angle_pose: 25,
    };

    const poseHeavyWeights = {
      composition: 20,
      background_clean: 10,
      lighting: 30,
      angle_pose: 40,
    };
    const bgHeavyWeights = {
      composition: 20,
      background_clean: 50,
      lighting: 15,
      angle_pose: 15,
    };

    const poseHeavyScore = computeWeightedScore(rubric, poseHeavyWeights);
    const bgHeavyScore = computeWeightedScore(rubric, bgHeavyWeights);

    assert.ok(
      poseHeavyScore > bgHeavyScore + 20,
      `Expected poseHeavyScore (${poseHeavyScore}) >> bgHeavyScore (${bgHeavyScore})`,
    );

    for (const profile of DEFAULT_SKILLS_BUNDLE.profiles) {
      const s = computeWeightedScore(rubric, profile.rubricWeights);
      assert.ok(s >= 0 && s <= 100, `Score out of range for profile ${profile.id}: ${s}`);
    }
  });

  it('clamps extreme rubric values safely into [0, 100]', () => {
    assert.equal(
      computeWeightedScore({
        composition: 30,
        background_clean: 30,
        lighting: 30,
        angle_pose: 30,
      }),
      100,
    );
    assert.equal(
      computeWeightedScore({
        composition: -5,
        background_clean: 0,
        lighting: 0,
        angle_pose: 0,
      }),
      0,
    );
  });

  it('resolves fallback general profile and context profiles cleanly', () => {
    const fallback = findProfileById(DEFAULT_SKILLS_BUNDLE, 'non_existent_id');
    assert.ok(fallback.isGeneral || fallback.id === DEFAULT_SKILLS_BUNDLE.profiles[0].id);

    const portrait = findProfileForContext(DEFAULT_SKILLS_BUNDLE, 'portrait');
    assert.equal(portrait.contextHint, 'portrait');
  });
});

describe('Normalization & Header Helpers', () => {
  it('normalizes tags and deduplicates case-insensitively', () => {
    assert.equal(normalizeTag('  ##Áo   dài  '), 'Áo dài');
    const merged = mergeUniqueTags(['#Cafe', 'áo dài'], ['cafe', '  #Biển ']);
    assert.deepEqual(merged, ['Cafe', 'áo dài', 'Biển']);
  });

  it('maps score tiers and blur presets deterministically', () => {
    assert.equal(getScoreTier(88).tier, 'excellent');
    assert.equal(getScoreTier(75).tier, 'good');
    assert.equal(getScoreTier(60).tier, 'decent');
    assert.equal(getScoreTier(42).tier, 'needs_work');

    assert.equal(normalizeBlurPresetToWheel('f8.0'), 'f4.0');
    assert.equal(normalizeBlurPresetToWheel('f2.0'), 'f2.8');
    assert.equal(normalizeBlurPresetToWheel('f1.4'), 'f1.4');
  });

  it('includes soft x-app-key header by default and respects custom override', () => {
    const defaultHeaders = buildAiRequestHeaders();
    assert.equal(defaultHeaders['Content-Type'], 'application/json');
    assert.equal(defaultHeaders['x-app-key'], DEFAULT_SOFT_APP_KEY);

    const customHeaders = buildAiRequestHeaders('my-custom-key');
    assert.equal(customHeaders['x-app-key'], 'my-custom-key');
  });

  it('pre-filters & ranks customPoses + #tags ahead when matching On-Device person count', () => {
    const customCafePose: PoseTemplate = {
      id: 'pose_custom_aodai_cafe',
      name: 'Áo dài ngồi quán cafe',
      shortTip: 'Nghiêng vai cầm tách trà',
      category: 'cafe',
      peopleCount: '1 người',
      recommendedLens: '2x',
      recommendedAngle: 'eye_level',
      shapes: [],
      isCustom: true,
      personCount: 1,
      tags: ['áo dài', 'cafe', 'ngồi ghế'],
    };

    const customCouplePose: PoseTemplate = {
      id: 'pose_custom_couple_beach',
      name: 'Đôi nắm tay dạo biển',
      shortTip: 'Đi bộ song song nhìn nhau',
      category: 'couple',
      peopleCount: '2 người',
      recommendedLens: '1x',
      recommendedAngle: 'eye_level',
      shapes: [],
      isCustom: true,
      personCount: 2,
      tags: ['biển', 'nắm tay'],
    };

    // 1-person portrait scene -> 1-person custom pose should rank at top with its #tags
    const singleCandidates = buildPoseCandidatesForAI({
      customPoses: [customCafePose, customCouplePose],
      onDeviceVision: { face_count: 1 },
      maxCandidates: 15,
    });
    assert.equal(singleCandidates[0]?.id, 'pose_custom_aodai_cafe');
    assert.deepEqual(singleCandidates[0]?.tags, ['áo dài', 'cafe', 'ngồi ghế']);
    assert.equal(singleCandidates[0]?.is_custom, true);

    // 2-person scene -> couple custom pose should jump ahead of 1-person poses
    const coupleCandidates = buildPoseCandidatesForAI({
      customPoses: [customCafePose, customCouplePose],
      onDeviceVision: { face_count: 2 },
      maxCandidates: 15,
    });
    assert.equal(coupleCandidates[0]?.id, 'pose_custom_couple_beach');
    assert.equal(coupleCandidates[0]?.people, '2 người');

    // Soft Skills <-> Pose link (CP-1.4): Vy Cafe profile boosts #cafe / #cầm ly poses over non-cafe custom poses
    assert.equal(DEFAULT_SKILLS_BUNDLE.version, '2026.12.5');
    const vyCafe = findProfileById(DEFAULT_SKILLS_BUNDLE, 'vy_cafe');
    assert.ok(vyCafe.preferredPoseTags?.includes('cafe'));

    const customStreetPose: PoseTemplate = {
      id: 'pose_custom_street_walk',
      name: 'Dạo phố cuối tuần',
      shortTip: 'Bước nhẹ nhìn ngang',
      category: 'travel',
      peopleCount: '1 người',
      recommendedLens: '1x',
      recommendedAngle: 'eye_level',
      shapes: [],
      isCustom: true,
      personCount: 1,
      tags: ['dạo phố'],
    };

    const cafeProfileCandidates = buildPoseCandidatesForAI({
      customPoses: [customStreetPose, customCafePose],
      profile: vyCafe,
      onDeviceVision: { face_count: 1 },
      maxCandidates: 15,
    });
    assert.equal(cafeProfileCandidates[0]?.id, 'pose_custom_aodai_cafe');
  });

  it('round-trips Pose Pack JSON preserving steps[], tags[], and stripping local file:// URIs', () => {
    const samplePose: PoseTemplate = {
      id: 'pose_custom_pack_demo',
      name: 'Nghiêng vai cầm ly cafe',
      shortTip: 'Xoay vai nhẹ 30 độ về phía cửa sổ.',
      category: 'cafe',
      peopleCount: '1 người',
      personCount: 1,
      tags: ['cafe', 'cầm ly', 'ngồi ghế'],
      steps: [
        'Ngồi lệch 30 độ hướng ra ánh sáng cửa sổ.',
        'Một tay cầm ly ngang ngực, tay kia đặt nhẹ lên bàn.',
        'Nghiêng đầu nhẹ và nhìn chếch khỏi ống kính.',
      ],
      recommendedLens: '2x',
      recommendedAngle: 'eye_level',
      shapes: [{ type: 'circle', cx: 50, cy: 36, r: 10 }],
      isCustom: true,
      demoUri: 'file:///var/mobile/Containers/Data/demo.jpg',
      silhouetteUri: 'file:///var/mobile/Containers/Data/sil.png',
    };

    const json = serializePosePack([samplePose], 'Test Pack');
    assert.ok(!json.includes('file:///'), 'Expected local file:// URIs to be stripped from portable Pose Pack');

    const parsed = parsePosePackJson(json);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, 'pose_custom_pack_demo');
    assert.equal(parsed[0].name, 'Nghiêng vai cầm ly cafe');
    assert.deepEqual(parsed[0].tags, ['cafe', 'cầm ly', 'ngồi ghế']);
    assert.deepEqual(parsed[0].steps, samplePose.steps);
    assert.equal(parsed[0].shapes.length, 1);
    assert.equal(parsed[0].demoUri, undefined);

    assert.throws(() => parsePosePackJson('{bad json'));
    assert.throws(() => parsePosePackJson('{"poses": []}'));

    // Verify full-fidelity embedded base64 asset preservation
    const withAssetsJson = JSON.stringify({
      schemaVersion: 1,
      packName: 'Full Pack',
      exportedAt: new Date().toISOString(),
      poses: [
        {
          ...samplePose,
          defaultRenderMode: 'silhouette',
          assets: {
            demoBase64: 'ZGVtbw==',
            silhouetteBase64: 'c2ls',
            sketchBase64: 'c2tldGNo',
          },
        },
      ],
    });
    const parsedWithAssets = parsePosePackJson(withAssetsJson);
    assert.equal(parsedWithAssets[0].defaultRenderMode, 'silhouette');
    assert.equal(parsedWithAssets[0].assets?.demoBase64, 'ZGVtbw==');
    assert.equal(parsedWithAssets[0].assets?.silhouetteBase64, 'c2ls');
    assert.equal(parsedWithAssets[0].assets?.sketchBase64, 'c2tldGNo');
  });
});
