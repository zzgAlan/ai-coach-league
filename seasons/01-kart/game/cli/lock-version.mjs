// Rebuild or audit the exact simulation release consumed by both hosts.
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function hashFile(file) {return sha(await readFile(path.join(root,file)));}
async function group(files) {
  const items=[];
  for(const name of files.sort()) items.push([name,await hashFile(name)]);
  return sha(JSON.stringify(items));
}
const rapier='node_modules/@dimforge/rapier2d-deterministic-compat/dist/rapier_wasm2d_bg.wasm';
const bot='node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm';
const vehicle='src/vehicle_math.wasm';
const rules=(await readdir(path.join(root,'src'))).filter(f=>/^(track|race|replay)([-.])/.test(f)).map(f=>'src/'+f);
const version={
  engineHash:await group([rapier,vehicle,'src/physics.mjs','src/boost-mechanics.mjs']),
  rulesHash:await group(rules),
  botHostHash:await group([bot,'src/bot-vm.js','src/bot-client.js','src/session.js','src/bot-worker.js','cli/bot-worker.mjs','cli/driver.mjs']),
  tracksHash:await hashFile('src/data/tracks.json'),
};
const lock=JSON.parse(await readFile(path.join(root,'package-lock.json')));
const details={
  schemaVersion:1, gameVersion:'V6.7', node:'22.23.2', physicsHz:60,decisionHz:20,
  integrator:{numSolverIterations:4,numInternalPgsIterations:4,maxCcdSubsteps:1,dt:'1/60'},
  bodyOrder:['track:wall0-3','left','right'],
  wasm:Object.fromEntries(await Promise.all([rapier,vehicle,bot].map(async file=>[path.basename(file),await hashFile(file)]))),
  rapierIntegrity:lock.packages['node_modules/@dimforge/rapier2d-deterministic-compat'].integrity,
  rulesFiles:rules.sort(),
};
for(const [name,data] of [['version',version],['release',details]]) {
  const file=path.join(root,'src/data',name+'.json'), formatted=JSON.stringify(data,null,2)+'\n';
  if (process.argv.includes('--check')) {
    if(await readFile(file,'utf8')!==formatted) throw Error(name+'.json 与当前源文件不一致，请重新锁定并验证回放');
  } else await writeFile(file,formatted);
}
console.log('版本摘要已'+(process.argv.includes('--check')?'校验':'生成'));
