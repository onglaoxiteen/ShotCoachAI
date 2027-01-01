import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeWeightedScore,
  DEFAULT_SKILLS_BUNDLE,
  findProfileById,
  findProfileForContext,
  normalizeBlurPresetToWheel,
} from '../../data/photoSkills';
import { getScoreTier } from '../../types';
import { buildAiRequestHeaders, DEFAULT_SOFT_APP_KEY } from '../aiCoach';
import { mergeUniqueTags, normalizeTag } from '../customPoseStore';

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
});
