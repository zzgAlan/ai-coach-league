import {strFromU8,unzlibSync} from 'fflate';
import data from './sparring-data.json' with {type:'json'};

const names = {weak:'弱', mid:'中', strong:'强'};
function unpack(encoded) {
  return strFromU8(unzlibSync(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))));
}
export function loadSparring(id, trackId) {
  if (!Object.hasOwn(names,id)) throw Error('陪练档位可选 weak、mid、strong，收到 '+id);
  if (!Object.hasOwn(data.tracks,trackId)) throw Error('陪练没有该赛道的线路 '+trackId);
  const record = data.tracks[trackId];
  const source = id === 'weak' ? unpack(data[record.weak]) :
    'const KART_RECIPE = '+unpack(record[id])+';\n'+unpack(data.pilot);
  const team = {...data.team, teamId:'sparring:'+id, displayName:'蓝隼 · '+names[id]+'档', driverName:'蓝隼'+names[id]+'档'};
  return {team, loadout:{...data.loadout, upgrades:[...data.loadout.upgrades]}, source};
}
