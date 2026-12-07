import {readWorkerStartupDiagnostics} from '../../scripts/workerStartupDiagnostics.js';
const output=document.querySelector('#results'),runButton=document.querySelector('#run');
const producerURL=new URL('../../libraries/galaxy/producerWorker.js',import.meta.url).href;
const echoURL=new URL('./echo.js',import.meta.url).href;
let rows=[];
function record(value){rows.push(value);output.textContent=JSON.stringify(rows,null,2);}
async function download(url,cache){
    try{const response=await fetch(url,{cache}),text=await response.text();record({test:'Download',url,cache,status:response.status,bytes:text.length,type:response.headers.get('content-type')});}
    catch(error){record({test:'Download',url,cache,error:String(error)});}
}
async function workerTest(name,url,type,job,retained=null,ready=()=>{}){
    return new Promise(resolve=>{
        let worker,timer;
        const finish=result=>{clearTimeout(timer);if(retained&&worker)retained.push(worker);else worker?.terminate();record({test:name,url,type,...result});resolve();};
        try{
            worker=new Worker(url,{type});
            worker.onerror=event=>finish({passed:false,event:event.type,message:event.message||'(browser supplied no message)',filename:event.filename||'',line:event.lineno||0});
            worker.onmessageerror=()=>finish({passed:false,error:'Worker message could not be decoded'});
            worker.onmessage=event=>{if(event.data.type==='ready'){ready();return;}finish({passed:!!(event.data.echo||event.data.result?.data?.length),error:event.data.error||'',samples:event.data.result?.data?.length??0,milliseconds:event.data.milliseconds??0});};
            timer=setTimeout(()=>finish({passed:false,error:'No worker response within 10 seconds'}),10000);
            worker.postMessage(job);
        }catch(error){finish({passed:false,error:String(error)});}
    });
}
export async function run(){
    runButton.disabled=true;rows=[];
    record({test:'Browser',url:location.href,userAgent:navigator.userAgent,workerConstructor:Function.prototype.toString.call(Worker)});
    record({test:'Main app startup trace',trace:readWorkerStartupDiagnostics()});
    try{
        await download(producerURL,'default');await download(producerURL,'no-store');
        await workerTest('Classic echo',echoURL,'classic',{id:1});
        await workerTest('Module echo',echoURL,'module',{id:1});
        const {templateGalaxy}=await import('../../libraries/galaxy/definition.js');
        const job={id:1,key:1,recipe:templateGalaxy(),bounds:{min:[-1,-1,-1],max:[1,1,1]}};
        // The app starts two workers together; sequential probes alone do not
        // exercise a concurrent module load or shared browser-cache race.
        await Promise.all([workerTest('Concurrent galaxy density 1',producerURL,'module',job),workerTest('Concurrent galaxy density 2',producerURL,'module',job)]);
        // Keep both workers alive, starting the second only after the first's
        // import-ready handshake. This matches the repaired app startup order.
        const retained=[];
        try{
            let ready;
            const booted=new Promise(resolve=>{ready=resolve;});
            const first=workerTest('Staggered galaxy density 1',producerURL,'module',job,retained,ready);
            await Promise.race([booted,first]);
            await Promise.all([first,workerTest('Staggered galaxy density 2',producerURL,'module',job,retained)]);
        }finally{for(const worker of retained)worker.terminate();}
        await workerTest('Galaxy density',producerURL,'module',job);
        const fresh=new URL(producerURL);fresh.searchParams.set('workerDiagnostic',Date.now().toString());
        await workerTest('Galaxy density, fresh URL',fresh.href,'module',job);
    }catch(error){record({test:'Setup',error:String(error)});}
    finally{runButton.disabled=false;record({test:'Complete'});}
}
runButton.addEventListener('click',run);
document.querySelector('#copy').addEventListener('click',()=>navigator.clipboard.writeText(output.textContent));
await run();
