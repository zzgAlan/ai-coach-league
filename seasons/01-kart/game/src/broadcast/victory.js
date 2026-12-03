// All times below run on the presentation clock after the judge has settled the heat.
export const victoryDuration = 6;
export const confettiTimes = [0, 2.45];
export const finishBeat = 1;

// The finish-line portrait is reserved for a classified winner who crossed the line.
export function winningSlot(result) {
  if (!result?.left || !result.right) return null;
  const slot = result.winner;
  if (slot !== 'left' && slot !== 'right') return null;
  return result[slot].status === 'FINISHED' ? slot : null;
}

export function heatVerdict(result, names) {
  if (result.reason === 'solo') return '单车成绩';
  if (result.reason === 'double-forfeit') return '双方弃权';
  if (!['left','right'].includes(result.winner)) {
    if (result.left?.status === 'TIMEOUT' && result.right?.status === 'TIMEOUT') return '双方超时 · 本场平局';
    if (result.left?.status === 'FINISHED' && result.right?.status === 'FINISHED') return '同时冲线 · 本场平局';
    return '本场平局';
  }
  const i = result.winner === 'right' ? 1 : 0;
  const by = {progress:'按行驶距离', 'last-gate':'按最后过门时间'}[result.reason];
  if (by) return names[i] + ' ' + by + '胜出';
  const opponent = result[i ? 'left' : 'right'];
  return names[i] + ' 胜出' + (opponent?.status === 'FORFEIT' ? '（对手弃权）' : '');
}
