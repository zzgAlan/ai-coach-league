import {sha256} from '@noble/hashes/sha256';
import {utf8ToBytes} from '@noble/hashes/utils';

export function raceConditions(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('seed 需要 uint32');
  if (seed === 0) return Object.freeze({gripScale:1, gridOffsetM:0});

  // Preserve the published road-trial mapping. The first two big-endian
  // words independently select grip and longitudinal grid offset.
  const hash = sha256(utf8ToBytes('kart-v6-road-diagnostic/' + seed));
  const words = new DataView(hash.buffer, hash.byteOffset, hash.byteLength);
  return Object.freeze({
    gripScale: 0.97 + 0.06 * words.getUint32(0) / 2**32,
    gridOffsetM: 2 * words.getUint32(4) / 2**32,
  });
}

export function checkConditions(recorded, expected) {
  if (recorded?.gripScale !== expected.gripScale || recorded?.gridOffsetM !== expected.gridOffsetM ||
      Object.keys(recorded).length !== 2) {
    throw new Error('路况与本场种子不符');
  }
}
