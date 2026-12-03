import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nodeDriver} from '../cli/driver.mjs';
async function withDriver(code,check) {
  const bot=nodeDriver();
  try {await bot.init(code,{}); await check(bot);}
  finally {bot.close();}
}
test('同步车手保留局内状态、隔离外部时钟及随机输入',async()=>{
  const code=`let n=0; export function drive(){
    if (typeof Date!=='undefined' || typeof Math.random!=='undefined' || typeof process!=='undefined')throw Error('global');
    return {steer:0,throttle:++n/10,brake:0}
  }`;
  await withDriver(code,async bot=>{
    assert.equal((await bot.decide({tick:0})).throttle,.1);
    assert.equal((await bot.decide({tick:3})).throttle,.2);
  })
});
test('车手必须同步交回合法动作',async()=>{
  for(const expression of ['({steer:2,throttle:0,brake:0})','({steer:0,brake:0})','(async()=>({}))()']) {
    await withDriver('export function drive(){return '+expression+'}',async bot=>{await assert.rejects(bot.decide({}));});
  }
});
test('不结束的逻辑触发解释器预算',async()=>{
  await withDriver('export function drive(){while(true){}}',async bot=>{
    await assert.rejects(bot.decide({}),/interrupted/);
  });
});

test('可选漂移键由 QuickJS 复制为布尔值',async()=>{
  for(const [field,expected] of [['',false],[',drift:true',true]]){
    await withDriver('export function drive(){return {steer:0.4,throttle:1,brake:0'+field+'}}',async bot=>{
      assert.equal((await bot.decide({})).drift,expected);
    });
  }
  await withDriver('export function drive(){return {steer:0,throttle:1,brake:0,drift:2}}',async bot=>{
    await assert.rejects(bot.decide({}),/drift/);
  });
});

test('QuickJS and a human session can request recovery with the same optional reset button',async()=>{
  const {createSession}=await import('../src/session.js');
  const entry={team:{teamId:'manual',number:1,displayName:'Manual'},loadout:{schemaVersion:2,gear:'long',upgrades:[]}};
  const source='export function drive(){return {steer:0,throttle:0,brake:0,reset:true}}';
  const human={...entry,human:true,source:''},bot={...entry,source};
  const session=await createSession({entries:[human,bot],createDriver:nodeDriver});
  try {
    for(let i=0;i<60;i++) await session.step({steer:0,throttle:0,brake:0,reset:true});
    assert.deepEqual(session.race.events.filter(e=>e.type==='reset-request').map(e=>[e.tick,e.slot,e.payload.reason]),
      [[59,'left','manual'],[59,'right','manual']]);
  } finally {session.dispose();}
  await withDriver('export function drive(){return {steer:0,throttle:0,brake:0}}',async bot=>{
    assert.equal((await bot.decide({})).reset,false);
  });
  await withDriver('export function drive(){return {steer:0,throttle:0,brake:0,reset:1}}',async bot=>{
    await assert.rejects(bot.decide({}),/reset/);
  });
});

test('the session hashes the same normalized kart passed to the driver and saved in v6',async()=>{
  const {createSession,digest}=await import('../src/session.js');
  const entry={team:{teamId:'legacy',number:1,displayName:'Legacy'},source:'',human:true,
    loadout:{schemaVersion:1,gear:'short',upgrades:['stability','rack']}};
  const session=await createSession({entries:[entry,null]});
  try {
    assert.equal(session.race.track.id,'grand-circuit');
    const expected={schemaVersion:2,gear:'short',upgrades:['bumper','driftkit']};
    assert.deepEqual(session.race.info('left').self,expected);
    session.race.fault('left','fixture',true);await session.step();
    const slot=session.race.heat().slots.left;
    assert.deepEqual(slot.loadout,expected);
    assert.equal(slot.kartHash,digest(JSON.stringify(expected)));
    assert.deepEqual(entry.loadout.upgrades,['stability','rack']);
  } finally {session.dispose();}
});

test('pre-race boost settings are isolated from callers and retained in the replay',async t=>{
  const {createSession,digest}=await import('../src/session.js');
  const {createPlayback,verifyReplay}=await import('../src/replay.mjs');
  const loadout={schemaVersion:2,gear:'short',upgrades:['driftkit'],miniBoostDurations:[.601,1.2,2.1]};
  const expected={...loadout,miniBoostDurations:[.6,1.2,2.1]};
  const team={teamId:'tuned',number:1,displayName:'Tuned'};
  const setup=await createSession({entries:[{team,loadout,human:true},null]});
  const race=setup.race;
  t.after(()=>setup.dispose());
  loadout.miniBoostDurations[0]=.75;
  race.info('left').self.miniBoostDurations[1]=.9;
  race.slots.left.loadout.miniBoostDurations[2]=1.4;
  assert.deepEqual(race.info('left').self,expected);
  assert.deepEqual(race.info('left').rulesData.miniTiers.map(t=>t.boost),[36,72,126]);
  race.fault('left','test',true);
  await setup.step();
  const heat=race.heat();
  assert.deepEqual(heat.slots.left.loadout,expected);
  assert.equal(heat.slots.left.kartHash,digest(JSON.stringify(expected)));
  assert.deepEqual(await verifyReplay(heat),{ok:true,ticks:heat.ticks});
  const playback=await createPlayback(heat);
  t.after(()=>playback.dispose());
  await playback.seek(heat.ticks);
  assert.deepEqual(playback.race.info('left').self,expected);
  heat.slots.left.loadout.miniBoostDurations[0]=.75;
  await assert.rejects(verifyReplay(heat),/kartHash/);
});
