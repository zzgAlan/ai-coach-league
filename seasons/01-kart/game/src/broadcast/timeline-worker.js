import {collectTimeline} from './timeline-data.js';
self.onmessage=async ({data})=>{
  try {
    const result=await collectTimeline(data.heat,{onProgress:progress=>self.postMessage({progress})});
    self.postMessage(result,result.tapes.flatMap(t=>Object.values(t.cols).map(c=>c.buffer)));
  } catch(err){ self.postMessage({error:err.message}); }
};
