import {sha256} from '@noble/hashes/sha256';
import {bytesToHex,utf8ToBytes} from '@noble/hashes/utils';
import {normalizeLoadout} from './physics.mjs';
import {createRace} from './race.mjs';
import hashes from './data/version.json' with {type:'json'};

const slots = ['left','right'];
export const digest = value => bytesToHex(sha256(utf8ToBytes(value)));

export async function createSession({trackId, seed=7, entries, createDriver, heatId, fixtureId, grid='main', rules}) {
  const metadata = entries.map(entry => {
    if (!entry) return null;
    const loadout=normalizeLoadout(entry.loadout);
    return {
      teamId:entry.team.teamId, displayName:entry.team.displayName, number:entry.team.number,
      controller:entry.human ? 'human' : 'bot', loadout,
      kartHash:digest(JSON.stringify(loadout)),driverHash:entry.human ? null : digest(entry.source),
    };
  });
  const race = await createRace({trackId,seed,grid,heatId,fixtureId,rules,stage:'development',hashes,
    slots:{left:metadata[0],right:metadata[1]}});
  const pilots = [null,null];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const pilot of pilots) pilot?.close();
    race.dispose();
  }
  const fault = (i,error) => race.fault(slots[i],error.message,error.fatal === true);
  try {
    for (const [i,entry] of entries.entries()) {
      if (!entry || entry.human) continue;
      pilots[i] = createDriver();
      try { await pilots[i].init(entry.source,race.info(slots[i])); }
      catch(error) {
        if (!error.fatal) throw error;
        pilots[i].close();
        pilots[i] = null;
        fault(i,error);
      }
    }
    return {
      race, dispose,
      async step(humanAction={steer:0,throttle:0,brake:0}) {
        if (disposed || race.done) return;
        if (race.tick % 3) {race.step(); return;}
        const observations = entries.map((entry,i)=>entry && race.observe(slots[i]));
        // Both decisions see the same pre-step state. Faults are applied in seat order.
        const outcomes = await Promise.allSettled(entries.map((entry,i) => {
          if (!entry || !['grid','racing'].includes(observations[i].self.phase)) return null;
          return entry.human ? humanAction : pilots[i]?.decide(observations[i]);
        }));
        if (disposed) return;
        const actions = outcomes.map((outcome,i) => {
          if (outcome.status === 'rejected') {
            if (outcome.reason.infrastructure) throw outcome.reason;
            fault(i,outcome.reason);
            return null;
          }
          return outcome.value;
        });
        if (!race.done) race.step(actions.map(action => action || {steer:0,throttle:0,brake:0}));
      }
    };
  } catch (error) {dispose();throw error;}
}
