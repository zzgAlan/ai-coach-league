import assert from 'node:assert/strict';
import test from 'node:test';
import roster from '../src/data/season-teams.json' with {type: 'json'};
import sounds from '../src/audio/audio-assets.json' with {type: 'json'};
import {crowdNameClips} from '../src/audio/crowd-names.js';

test('the crowd announces the team selected for each season kart', () => {
  const clips = new Map(sounds.assets.map(clip => [clip.id, clip]));
  for (const team of roster) {
    const clipId = crowdNameClips[team.displayName];
    assert.equal(clipId, 'chant-team-' + team.teamId);
    assert.equal(clips.get(clipId)?.text, team.displayName);
  }
});
