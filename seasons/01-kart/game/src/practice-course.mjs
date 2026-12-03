import {sha256} from '@noble/hashes/sha256';
import {bytesToHex, utf8ToBytes} from '@noble/hashes/utils';
import {getTrack, tracks} from './track.mjs';
import patch from './data/practice-a-v1.json' with {type:'json'};
import release from './data/version.json' with {type:'json'};

export const practiceId=patch.id;
export const practiceHashes=Object.freeze({...release,tracksHash:patch.trackHash});
export const isChampionCourse=id=>id==='grand-circuit'||id===practiceId;

// Preserve the championship sampling stations and use the alternate A-exit walls.
// Register only in processes that explicitly use the practice course.
export function practiceCourse() {
  const registered=tracks.find(t=>t.id===practiceId);
  if(registered)return registered;
  const {length,...base}=getTrack('grand-circuit');
  const ribbon=base.ribbon.slice();
  patch.edges.forEach((edge,i)=>{
    const index=patch.firstRow+i;
    ribbon[index]=[...base.ribbon[index].slice(0,5),...edge];
  });
  const course={...base,id:practiceId,name:patch.name,width_knots_s_w_m:patch.widthKnots,ribbon,
    ribbon_anchors_s_m:base.ribbon_anchors_s_m??base.width_knots_s_w_m.map(([s])=>s)};
  if(bytesToHex(sha256(utf8ToBytes(JSON.stringify(course))))!==patch.trackHash)
    throw Error('A 出口试车赛道与定档几何不一致');
  const track={...course,length};
  tracks.push(track);
  return track;
}

export function exportLocalHeat(heat) {
  return heat.trackId===practiceId ? {...heat,hashes:{...heat.hashes,tracksHash:patch.trackHash}} : heat;
}

// The native verifier checks the base release and re-simulates the full race
// against the registered practice ID. First pin that ID to its actual geometry.
export function localPlaybackInput(heat) {
  if(heat?.trackId!==practiceId)return heat;
  if(heat.hashes?.tracksHash!==patch.trackHash)throw Error('回放的 A 出口试车赛道指纹不符');
  practiceCourse();
  return {...heat,hashes:{...heat.hashes,tracksHash:release.tracksHash}};
}
