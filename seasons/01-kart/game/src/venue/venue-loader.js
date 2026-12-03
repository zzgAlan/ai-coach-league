import {practiceId,isChampionCourse} from '../practice-course.mjs';
import grand from '../data/venues/grand-circuit.venue.json' with {type:'json'};

export function loadVenue(track,{venue}={}) {
  const supplied=venue;
  if(supplied) return supplied.schema==='kart.s1.venue/1' && supplied.trackId===track.id ? supplied : null;
  if(!isChampionCourse(track.id))return null;
  // A replay supplies the course that produced its tape, including its original lap length.
  const candidate=Math.abs(grand.sectors.at(-1)[1]-track.length)<.001 ? grand : null;
  if(!candidate)return null;
  return track.id===practiceId ? {...candidate,trackId:practiceId,visualBaseTrackId:'grand-circuit'} : candidate;
}
