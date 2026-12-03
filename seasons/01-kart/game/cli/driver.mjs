import {Worker} from 'node:worker_threads';
import {connectDriver} from '../src/bot-client.js';

function spawn() {
  const worker = new Worker(new URL('./bot-worker.mjs',import.meta.url),{execArgv:[]});
  return connectDriver(worker,(message,error)=>{
    worker.on('message',message);
    worker.on('error',error);
    worker.on('exit',code=>{if(code)error(Error('Worker 异常退出 '+code));});
  });
}

// On a wall-clock timeout, reproduce the same inputs in a fresh process-isolated
// JS runtime. Only a repeat at the same decision is attributed to the entrant.
export function nodeDriver() {
  let client=spawn(), source, info;
  const history=[];
  function close(){client.close();}
  async function repeat(call) {
    try {return await call();}
    catch(error) {
      if(error.watchdog) throw Object.assign(Error('相同裁判输入复现车手无响应'),{fatal:true});
      throw error;
    }
  }
  async function init(code,raceInfo) {
    source=code; info=raceInfo;
    try {await client.init(source,info);}
    catch(error) {
      if(!error.watchdog) throw error;
      client=spawn();await repeat(()=>client.init(source,info));
    }
  }
  async function decide(obs) {
    let value;
    try {value=await client.decide(obs);}
    catch(error) {
      if(!error.watchdog) {
        history.push({obs,error:error.message});
        throw error;
      }
      client=spawn();
      await client.init(source,info);
      for(const previous of history) {
        let priorValue,priorError;
        try {priorValue=await client.decide(previous.obs);}
        catch(failure){priorError=failure.message;}
        if(previous.error!==priorError || JSON.stringify(priorValue)!==JSON.stringify(previous.value)) {
          throw Object.assign(Error('车手重跑的观察前缀不一致'),{infrastructure:true});
        }
      }
      value=await repeat(()=>client.decide(obs));
    }
    history.push({obs,value});
    return value;
  }
  return {init,decide,close};
}
