// @ts-check
export const workerStartupDiagnosticsKey='starmap.worker-startup-diagnostics.v1';

/** Preserve the first load failure after the pool recovers, independently of
 * project persistence. No startup requests are added before a failure occurs.
 * @param {()=>Record<string,unknown>} snapshot */
export function createWorkerStartupDiagnostics(snapshot){
    /** @type {(import('../libraries/galaxy/pageCache.js').WorkerStartupEvent & {context:Record<string,unknown>})[]} */const events=[];
    const capturedAt=new Date().toISOString(),controller=new AbortController();
    let failed=false,probed=false,disposed=false;
    function save(){if(!failed||disposed)return;try{localStorage.setItem(workerStartupDiagnosticsKey,JSON.stringify({version:1,capturedAt,events}));}catch{/* Diagnostics never block the renderer. */}}
    /** @param {import('../libraries/galaxy/pageCache.js').WorkerStartupEvent} event */
    function record(event){
        if(disposed)return;
        events.push({...event,context:snapshot()});if(events.length>24)events.shift();
        if(event.type==='error'){
            failed=true;
            if(!probed){
                probed=true;
                fetch(event.url,{cache:'no-store',signal:controller.signal}).then(async response=>{
                    const text=await response.text();
                    record({...event,type:'source-check',time:performance.now(),details:{status:response.status,url:response.url,characters:text.length,contentType:response.headers.get('content-type'),hasReadySignal:text.includes("type:'ready'")}});
                }).catch(error=>{if(!disposed)record({...event,type:'source-check',time:performance.now(),details:{error:String(error)}});});
            }
        }
        save();
    }
    return {record,dispose(){disposed=true;controller.abort();}};
}

/** A separate diagnostic page can read the trace without joining the project. */
export function readWorkerStartupDiagnostics(){try{return JSON.parse(localStorage.getItem(workerStartupDiagnosticsKey)??'null');}catch{return null;}}
