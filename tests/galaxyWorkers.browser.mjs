import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {launchFirefox} from '../test/atlas-baseline/firefox.mjs';

const firefox=process.argv.includes('--firefox');
const single=process.argv.includes('--single');
const failStartup=process.argv.includes('--fail-startup');
const noParallelCompile=process.argv.includes('--no-parallel-compile');
const browser=await (firefox?launchFirefox:launchChrome)(fileURLToPath(new URL('../',import.meta.url)),{timeoutMs:60000});
try{
    if(noParallelCompile){
        const source=`()=>{const original=WebGL2RenderingContext.prototype.getExtension;WebGL2RenderingContext.prototype.getExtension=function(name){return name==='KHR_parallel_shader_compile'?null:original.call(this,name);};}`;
        if(firefox)await browser.call('script.addPreloadScript',{functionDeclaration:source});
        else await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:`(${source})()`});
    }
    const url=(process.env.MAP_TEST_ORIGIN||browser.origin)+'/';
    if(firefox)await browser.call('browsingContext.navigate',{context:browser.context,url,wait:'complete'});
    else await browser.call('Page.navigate',{url});
    async function until(expression){for(let i=0;i<600;i++){if(await browser.evaluate(expression))return;await wait(100);}throw Error('Timeout: '+expression);}
    await until(`document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'`);
    await browser.evaluate(`import('/scripts/map.js').then(async app=>{
        window.workerTestApp=app;
        if(${failStartup}){
            let injected=false;
            window.Worker=new Proxy(Worker,{construct(target,args,newTarget){
                if(!injected&&String(args[0]).includes('producerWorker.js')){
                    injected=true;
                    const failure=URL.createObjectURL(new Blob(['throw new Error("Intentional worker startup failure")'],{type:'text/javascript'}));
                    return Reflect.construct(target,[failure,{type:'module'}],newTarget);
                }
                return Reflect.construct(target,args,newTarget);
            }});
        }
        if(${single}){const {singleArea}=await import('/libraries/blender-workspace/layout.js');app.workspace.load(singleArea('map'));}
        app.galaxyScene.configure({pixelBudget:120000,steps:32,errorPixels:3});
        app.worldStore.addCelestialGroup('Worker regression',{x:-416,y:0,z:-729},'galaxy',null,'galaxy');
        return true;
    })`);
    await until(`workerTestApp.galaxyScene.stats().atlas?.uploads>0`);
    await until(`workerTestApp.galaxyScene.stats().pigment.views.length===${single?1:4}&&workerTestApp.galaxyScene.stats().pigment.views.every(v=>v.ready)`);
    const result=await browser.evaluate(`({cache:workerTestApp.galaxyScene.stats().cache,images:workerTestApp.galaxyScene.stats().pigment.views.map(v=>({area:v.area,sum:workerTestApp.galaxyScene.fieldImageSummary(v.area).sum}))})`);
    assert.ok(result.cache.published>0);assert.equal(result.cache.error,'');
    assert.equal(result.cache.startupRestarts,failStartup?1:0);
    assert.ok(result.images.every(image=>image.sum[0]>0));
    if(failStartup){
        const trace=await browser.evaluate(`import('/scripts/workerStartupDiagnostics.js').then(m=>m.readWorkerStartupDiagnostics())`);
        assert.ok(trace.events.some(event=>event.type==='error'&&event.attempt===0));
        assert.ok(trace.events.some(event=>event.type==='first-response'&&event.attempt===1));
        console.log('PASS startup failure trace remains available after worker recovery');
    }
    assert.deepEqual(browser.errors.filter(error=>!failStartup||!JSON.stringify(error).includes('Intentional worker startup failure')),[]);
    console.log(firefox?'Firefox':'Chrome','native density workers publish data and maps draw a nonempty galaxy',JSON.stringify(result));
    await browser.evaluate(`(()=>{localStorage.setItem('starmap.map-workspace.v2',JSON.stringify(workerTestApp.workspace.getLayout()));workerTestApp.liveSession.flush();return true;})()`);
    if(firefox)await browser.call('browsingContext.reload',{context:browser.context,wait:'complete'});
    else await browser.call('Page.reload');
    await until(`location.href===${JSON.stringify(url)}&&document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'`);
    await until(`import('/scripts/map.js').then(app=>app.galaxyScene.stats().atlas?.uploads>0)`);
    assert.equal(await browser.evaluate(`import('/scripts/map.js').then(app=>app.galaxyScene.stats().galaxies)`),1);
    console.log('PASS saved galaxy resumes density generation after reload');
}finally{await browser.close();}
