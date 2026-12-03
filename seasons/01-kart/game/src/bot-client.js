export function connectDriver(worker, attach) {
  let serial = 0, pending, closed = false;
  function settle(data) {
    if (!pending || pending.id !== data.id) return;
    clearTimeout(pending.timer);
    const {resolve,reject} = pending;
    pending = null;
    if (data.error) reject(Object.assign(new Error(data.error),{fatal:!!data.fatal, infrastructure:!!data.infrastructure, watchdog:!!data.watchdog}));
    else resolve(data.value);
  }
  function close(reason = '车手进程已关闭', watchdog=false) {
    if (closed) return;
    closed = true;
    if (pending) settle({id:pending.id,error:reason,infrastructure:true,watchdog});
    worker.terminate();
  }
  attach(settle, error => close(error.message || String(error)));
  function request(method,input) {
    if (closed || pending) return Promise.reject(Error('车手进程不可用'));
    const id = ++serial;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => close('车手 Worker 响应超时',true),method === 'init' ? 10000 : 2000);
      pending = {id,resolve,reject,timer};
      worker.postMessage({id,method,input});
    });
  }
  return {init:(source,info)=>request('init',{source,info}), decide:obs=>request('drive',obs),close};
}
