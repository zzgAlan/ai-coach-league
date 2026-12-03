// The only code that evaluates a driver lives in a QuickJS context inside a worker.
import {DefaultIntrinsics} from 'quickjs-emscripten-core';

export function makeDriver(engine, source, info) {
  if (new TextEncoder().encode(source).length > 256 * 1024) throw Error('driver.mjs 超过 256 KiB');
  const rt = engine.newRuntime();
  rt.setMemoryLimit(16 * 1024 * 1024);
  rt.setMaxStackSize(512 * 1024);
  let remaining = 1024;
  rt.setInterruptHandler(() => --remaining < 0);
  rt.setModuleLoader(name => {
    if (name !== 'driver.mjs') throw Error('禁止外部模块');
    return source;
  });
  const ctx = rt.newContext({intrinsics:{...DefaultIntrinsics, Date:false}});
  let drive;
  const evalValue = (code, name, type) => ctx.unwrapResult(ctx.evalCode(code, name, {type}));
  const call = (fn, input) => {
    const arg = ctx.newString(JSON.stringify(input));
    try { return ctx.unwrapResult(ctx.callFunction(fn, ctx.undefined, arg)); }
    finally { arg.dispose(); }
  };
  try {
    evalValue('delete Math.random; delete globalThis.Promise;', 'setup.js', 'global').dispose();
    // Capture the host-side protocol helpers before the submission initializes.
    const wrapper = evalValue(`const parse = JSON.parse, stringify = JSON.stringify, finite = Number.isFinite;
      (driver) => (input) => {
        const value = driver(parse(input));
        if (!value || typeof value.then === 'function') throw Error('需要同步动作');
        const {steer, throttle, brake, drift = false, reset = false} = value;
        if (typeof drift !== "boolean") throw Error("drift 必须为布尔值");
        if (typeof reset !== "boolean") throw Error("reset 必须为布尔值");
        if (!finite(steer) || !finite(throttle) || !finite(brake) || steer < -1 || steer > 1 ||
            throttle < 0 || throttle > 1 || brake < 0 || brake > 1) throw Error('动作字段无效');
        return stringify({steer, throttle, brake, drift, reset});
      }`, 'protocol.js', 'global');
    try {
      const ns = evalValue(source, 'driver.mjs', 'module');
      try {
        const init = ctx.getProp(ns, 'init');
        try {
          if (ctx.typeof(init) !== 'undefined') {
            const obj = evalValue('('+JSON.stringify(info)+')','info.js','global');
            try { ctx.unwrapResult(ctx.callFunction(init,ctx.undefined,obj)).dispose(); }
            finally { obj.dispose(); }
          }
        } finally { init.dispose(); }
        const fn = ctx.getProp(ns, 'drive');
        try {
          if(ctx.typeof(fn) !== 'function') throw Error('必须导出 drive(observation)');
          drive = ctx.unwrapResult(ctx.callFunction(wrapper,ctx.undefined,fn));
        } finally { fn.dispose(); }
      } finally { ns.dispose(); }
    } finally { wrapper.dispose(); }
    return {
      decide(obs) {
        remaining = 256;
        return call(drive, obs).consume(value => JSON.parse(ctx.getString(value)));
      },
      close() { drive.dispose(); ctx.dispose(); rt.dispose(); },
    };
  } catch (e) { drive?.dispose(); ctx.dispose(); rt.dispose(); throw e; }
}

export function workerEndpoint(enginePromise, listen, reply) {
  let driver;
  listen(async ({id, method, input}) => {
    try {
      if (method === 'init') {
        let engine;
        try {engine = await enginePromise;}
        catch (error) {reply({id,error:'QuickJS 无法启动：'+error.message,infrastructure:true});return;}
        driver = makeDriver(engine, input.source, input.info);
      }
      const value = method === 'drive' ? driver.decide(input) : null;
      reply({id,value});
    } catch (error) {
      const message = error?.message || String(error);
      reply({id,error:message,fatal:method==='init' || /out of memory/i.test(message)});
    }
  });
}
