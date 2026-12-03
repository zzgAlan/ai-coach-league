import {HEAT_VERSION} from './race-state.mjs';
import {createPlayback} from './replay.mjs';
import {localPlaybackInput} from './practice-course.mjs';

export async function playLocalReplay(heat) {
  if (heat?.schemaVersion !== HEAT_VERSION) {
    throw new Error('请使用与 V6.7 试玩版匹配的回放文件。');
  }
  return createPlayback(localPlaybackInput(heat));
}
