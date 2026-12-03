import {connectDriver} from './bot-client.js';
import {createSession} from './session.js';
import red from '../teams/example/team.json';
import blue from '../sparring/standard/team.json';
import blueLoadout from '../sparring/standard/kart.json';

export function browserDriver() {
  const worker = new Worker(new URL('./bot-worker.js',import.meta.url),{type:'module'});
  return connectDriver(worker,(message,error)=>{
    worker.onmessage = event => message(event.data);
    worker.onerror = error;
  });
}
export async function createLiveRace({trackId='grand-circuit',humanSlot=0,seed=7,swapSeats=false,sparringLevel,rules,humanLoadout=blueLoadout}={}) {
  let challenger = {team:red,loadout:humanLoadout,human:true};
  const {loadSparring} = await import('../cli/sparring.mjs');
  const standard = loadSparring(sparringLevel ?? 'weak',trackId);
  if (humanSlot<0) {
    const other=loadSparring(sparringLevel==='mid'?'strong':'mid',trackId);
    challenger={...other,team:{...other.team,number:red.number,primaryColor:red.primaryColor}};
  }
  if (!sparringLevel) standard.team = blue;
  const entries = (humanSlot===1 || humanSlot<0 && swapSeats) ? [standard,challenger] : [challenger,standard];
  return createSession({trackId,seed,entries,rules,createDriver:browserDriver,
    heatId:'demo-'+crypto.randomUUID(),fixtureId:'local-challenge'});
}
