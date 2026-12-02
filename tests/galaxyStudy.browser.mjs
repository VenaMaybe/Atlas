// Real Chrome, including shader compilation, pigment pixels and pointer painting.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'galaxy-atlas-'));
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        const file = path.resolve(root, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
        if (!file.startsWith(root)) throw Error('Outside test server.');
        res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream');
        res.end(await fs.readFile(file));
    } catch { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const bin = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1600,1100', 'about:blank'], { stdio: 'ignore', windowsHide: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
    let port;
    for (let i = 0; i < 100; i++) {
        try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await wait(100); }
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
    let sequence = 0; const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        if (pending.has(message.id)) {
            const task = pending.get(message.id); pending.delete(message.id);
            if (message.error) task.reject(Error(message.error.message)); else task.resolve(message.result);
        }
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => { if (pending.delete(id)) reject(Error('Timeout: ' + method)); }, 20000).unref();
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true, replMode: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    async function screenshot(name) {
        const shot = await call('Page.captureScreenshot', { format: 'png' });
        const file = path.join(profile, name + '.png'); await fs.writeFile(file, Buffer.from(shot.data, 'base64')); console.log(file);
    }
    const check = async (expression, label) => {
        if (!await evaluate(expression)) { console.error(errors); await screenshot('failure'); assert.fail(label); }
        console.log('PASS ' + label);
    };
    async function shadersReady(){
        // Full procedural diagnostics can compile slowly on a cold integrated-GPU driver.
        // Poll completion separately from the 20-second CDP command deadline.
        await evaluate(`window.shadersComplete=false;app.viewports.volume.readyShaders().then(()=>window.shadersComplete=true);true`);
        for(let i=0;i<600;i++){if(await evaluate('window.shadersComplete'))return;await wait(200);}
        throw Error('Diagnostic shader compilation did not finish within 120 seconds.');
    }
    async function rendered(){for(let i=0;i<300;i++){if(await evaluate(`[...document.querySelectorAll('.galaxy-view')].every(e=>e.dataset.rendered==='true')&&app.viewports.performance.inFlight===0`))return;await wait(50);}throw Error('Views did not finish rendering.');}
    const bounds = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const mouse = (type, p, extras = {}) => call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extras });
    async function drag(selector, dx, dy, button = 'left') {
        const r = await bounds(selector), p = { x: r.x + r.width * 0.6, y: r.y + r.height * 0.6 };
        const buttons = button === 'middle' ? 4 : 1;
        await mouse('mouseMoved', p); await mouse('mousePressed', p, { button, buttons, clickCount: 1 });
        for (let i = 1; i <= 4; i++) { await mouse('mouseMoved', { x: p.x + dx * i / 4, y: p.y + dy * i / 4 }, { button, buttons }); await wait(50); }
        await mouse('mouseReleased', { x: p.x + dx, y: p.y + dy }, { button, buttons: 0, clickCount: 1 }); await wait(200);
    }
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/test/galaxy-atlas/` });
    for (let i = 0; i < 150; i++) { if (await evaluate(`document.querySelectorAll('[data-rendered="true"]').length===4`)) break; await wait(100); }
    await evaluate(`window.app=await import('./main.js');window.state=id=>app.workspace.getLayout().areas.find(a=>a.id===id).states.galaxy;`);
    await check(`document.querySelectorAll('[data-rendered="true"]').length===4&&app.workspace.getLayout().areas.length===5`, 'four rendered cameras and a shared material panel');
    await check(`document.documentElement.scrollWidth===innerWidth`, 'workspace fits the page');
    // Read the actual composed image: blue pigment must occupy a substantial region.
    await evaluate(`window.inkPixels=()=>{const c=document.querySelector('[data-area="top"] canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+2]-d[i]>8)n++;return n};window.originalInk=inkPixels();`);
    await check(`originalInk>5000`, 'ray-marched volume produces pigment pixels');
    await screenshot('galaxy-study');
    await evaluate(`window.THREE=await import('three');window.probes=await import('./densityProbe.js');window.probeRenderer=new THREE.WebGLRenderer();window.points=Array.from({length:128},(_,i)=>[Math.sin(i*19)*0.85,Math.cos(i*7)*0.12,Math.cos(i*3)*0.85]);window.gpu=probes.probeDensity(probeRenderer,app.study.field,points);window.densityError=Math.max(...gpu.map((n,i)=>Math.abs(n-app.study.sampleDensity(points[i]))));`);
    await check(`densityError<0.001`, 'GPU density matches CPU within 0.001 absolute density');
    console.log('CPU/GPU maximum error:', await evaluate('densityError'));
    await evaluate(`window.probeOriginal=app.study.snapshot();app.study.component('Bulge',{center:[0.1,0.02,-0.05],rotation:[0.2,0.4,0.1],scale:[1.2,0.8,0.9]});app.study.beginStroke();app.study.paint({x:0.3,y:0,z:0.2,radius:0.12,amount:0.4});app.study.paint({x:0.3,y:0,z:0.2,radius:0.09,amount:-0.2});points.push([0.3,0,0.2]);gpu=probes.probeDensity(probeRenderer,app.study.field,points,0.004);window.transformedError=Math.max(...gpu.map((n,i)=>Math.abs(n-app.study.sampleDensity(points[i],0.004))));probeRenderer.dispose();app.study.load(probeOriginal);`);
    await check(`transformedError<0.001`, 'GPU transforms, filtered noise and indexed brush order match CPU');
    await evaluate(`app.study.style({backend:'sampled'});`);await wait(100);
    await evaluate(`await app.viewports.volume.cache.ready();true`); await wait(100);
    await check(`document.querySelectorAll('[data-backend="sampled"]').length===4&&app.viewports.volume.cache.stats().slots[0].bytes===786432&&app.viewports.volume.resources.stats().cacheBytes===0`, 'GPU builds a disposable 128×48×128 cache without a CPU bake');
    await evaluate(`window.cacheEntry=app.viewports.volume.cache.front();window.cachePoints=Array.from({length:512},(_,i)=>{const cell=[(i*37)%128,(i*17)%48,(i*53)%128];return cell.map((n,a)=>cacheEntry.spec.bounds.min[a]+(n+0.5)/cacheEntry.spec.size[a]*(cacheEntry.spec.bounds.max[a]-cacheEntry.spec.bounds.min[a]));});window.cacheFootprint=Math.max(...cacheEntry.spec.size.map((n,a)=>(cacheEntry.spec.bounds.max[a]-cacheEntry.spec.bounds.min[a])/n));window.cacheValues=probes.probeDensity(app.viewports.renderer,app.study.field,cachePoints,cacheFootprint,{texture:cacheEntry.target.texture,bounds:cacheEntry.spec.bounds});window.cacheError=Math.max(...cacheValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(cachePoints[i],cacheFootprint))));`);
    await check(`cacheError<0.0021&&Math.max(...cacheValues)>0.3`, 'R8 GPU cache voxel centers match filtered CPU density within quantization tolerance');
    const cacheQuantizationError=await evaluate('cacheError');console.log('GPU cache quantization error',cacheQuantizationError);
    await evaluate(`(()=>{const s=document.querySelector('[data-area="orbit"] [aria-label="Window density backend"]');s.value='procedural';s.dispatchEvent(new Event('change'));})()`); await wait(150);
    await check(`document.querySelector('[data-area="orbit"] .galaxy-view').dataset.backend==='procedural'&&document.querySelector('[data-area="top"] .galaxy-view').dataset.backend==='sampled'`, 'independent windows compare direct and sampled density side by side');
    await evaluate(`(()=>{const s=document.querySelector('[data-area="orbit"] [aria-label="Window density backend"]');s.value='study';s.dispatchEvent(new Event('change'));app.study.style({backend:'procedural'});})()`); await wait(200);await shadersReady();await wait(200);
    await evaluate(`window.deepStudy=app.study.snapshot();window.deepLayout=app.workspace.getLayout();app.study.detail({strength:1,octaves:6});app.study.style({semantic:false,interactive:false,resolution:1,grain:0,contours:0,tilt:0});window.deepCamera=app.workspace.getLayout();Object.assign(deepCamera.areas.find(a=>a.id==='top').states.galaxy,{direction:'top',projection:'orthographic',position:[30,270,-17.5],target:[30,0,-17.5],zoom:1,span:0.3});app.workspace.load(deepCamera);window.topPixels=()=>{const c=document.querySelector('[data-area="top"] canvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data;};`); await wait(250);
    await rendered();
    await evaluate(`window.volumeFine=topPixels();app.study.detail({octaves:1});`); await wait(250);
    await evaluate(`window.volumeRms=Math.sqrt(topPixels().reduce((s,n,i)=>s+(i%4<3?(n-volumeFine[i])**2:0),0)/(volumeFine.length/4*3));app.study.detail({octaves:6});app.study.style({sectionOnly:true});`); await wait(250);await shadersReady();await wait(200);
    await screenshot('deep-direct');
    await evaluate(`window.sectionFine=topPixels();app.study.detail({octaves:1});`); await wait(250);
    await evaluate(`window.sectionRms=Math.sqrt(topPixels().reduce((s,n,i)=>s+(i%4<3?(n-sectionFine[i])**2:0),0)/(sectionFine.length/4*3));app.study.detail({octaves:6});app.study.style({backend:'sampled'});`); await wait(250);
    await screenshot('deep-sampled');
    console.log('Fine-frequency image RMS:',await evaluate(`({volume:volumeRms,section:sectionRms})`));
    await check(`volumeRms>0.01&&sectionRms>0.1`, 'sub-voxel procedural frequencies affect both integrated pigment and section density');
    await evaluate(`app.study.load(deepStudy);app.workspace.load(deepLayout);`); await wait(250);
    await rendered();
    await evaluate(`window.before=state('orbit');window.fieldBefore=JSON.stringify(app.study.field);`);
    await drag('[data-area="orbit"] canvas', 60, 25);
    await check(`JSON.stringify(state('orbit').position)!==JSON.stringify(before.position)&&fieldBefore===JSON.stringify(app.study.field)`, 'orbit changes the view while density remains fixed');
    await evaluate(`app.study.style({pigment:0,contours:0});`); await wait(150);
    await check(`inkPixels()<originalInk*0.05`, 'pigment controls change actual rendering');
    await evaluate(`app.study.style({pigment:0.65,contours:0.28,cut:true,section:-2});`); await wait(150);
    await check(`inkPixels()<originalInk`, 'cutaway removes density along every camera ray');
    await evaluate(`app.study.style({cut:false,style:'contour'});`); await wait(150); await screenshot('contours');
    await evaluate(`app.study.style({style:'wash'});window.beforeTop=state('top');`);
    await drag('[data-area="top"] canvas', 30, 20, 'middle');
    await check(`JSON.stringify(state('top').target)!==JSON.stringify(beforeTop.target)`, 'orthographic middle drag pans');
    await evaluate(`(()=>{const s=document.querySelector('.study-panel [aria-label="Tool"]');s.value='add';s.dispatchEvent(new Event('change'));})()`);
    await drag('[data-area="top"] canvas', 60, 0);
    await check(`app.study.field.edits.length>1`, 'real pointer drag paints persistent density marks');
    await evaluate(`app.study.undoStroke();`);
    await check(`app.study.field.edits.length===0`, 'undo removes the complete brush stroke');
    await evaluate(`(()=>{const s=document.querySelector('.study-panel [aria-label="Tool"]');s.value='navigate';s.dispatchEvent(new Event('change'));})()`);
    await evaluate(`window.savedLayout=app.workspace.getLayout();document.querySelector('[data-area="top"] [aria-label="Focus Erevan"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));`); await wait(150);
    await check(`state('top').span===6&&document.querySelector('[data-area="top"] .galaxy-view').dataset.scale==='regional'`, 'named systems focus a regional map without changing other windows');
    await evaluate(`(()=>{const l=app.workspace.getLayout();l.areas.find(a=>a.id==='top').states.galaxy.zoom=1000;app.workspace.load(l);})()`); await wait(150);
    await rendered();
    await check(`document.querySelector('[data-area="top"] .galaxy-view').dataset.scale==='local'&&document.querySelector('[data-area="top"] .view-readout').textContent.includes('0% wash')`, 'semantic zoom fades population pigment at local scale');
    await evaluate(`(()=>{app.study.style({semantic:false});const l=app.workspace.getLayout();l.areas.find(a=>a.id==='orbit').states.galaxy={direction:'free',projection:'perspective',position:[0,0,0],target:[10,0,0],zoom:1,span:120};app.workspace.load(l);})()`); await wait(150);
    await rendered();
    await check(`(()=>{const c=document.querySelector('[data-area="orbit"] canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+2]-d[i]>8)n++;return n>1000;})()`, 'ray marcher renders pigment when the perspective camera is inside the galaxy');
    await screenshot('inside-volume');
    await evaluate(`app.workspace.load(savedLayout);app.study.style({semantic:true});`); await wait(150);
    await rendered();
    await evaluate(`app.study.style({tilt:28,style:'bands'});app.workspace.split('orbit','x')`); await wait(250);
    await check(`document.querySelectorAll('.galaxy-view').length===5&&document.querySelectorAll('[data-rendered="true"]').length===5`, 'splits render the shared volume with independent cameras');
    await evaluate(`app.workspace.undo();app.workspace.maximize('orbit');`); await wait(250);
    await screenshot('tilted-bands');
    await evaluate(`app.workspace.maximize('orbit');`); await wait(400);
    await call('Page.reload');
    for (let i = 0; i < 100; i++) {
        try { if (await evaluate(`document.querySelectorAll('[data-rendered="true"]').length===4`)) break; } catch { /* Reload replaces the execution context. */ }
        await wait(100);
    }
    await evaluate(`window.app=await import('./main.js');true`);
    await check(`app.study.appearance.tilt===28&&app.study.appearance.style==='bands'&&app.workspace.getLayout().areas.length===5`, 'study and workspace restore from isolated storage');
    // Exercise the automatic path in the real application, including scheduling and copies.
    await evaluate(`window.probes=await import('./densityProbe.js');window.cacheError=${cacheQuantizationError};window.phase2Saved=app.study.snapshot();window.phase2SavedLayout=app.workspace.getLayout();window.phase2Layout=structuredClone(phase2SavedLayout);for(const area of phase2Layout.areas){if(area.editor==='galaxy'){const s=area.states.galaxy;delete s.position;delete s.target;s.zoom=1;s.span=120;}}app.workspace.load(phase2Layout);app.study.style({backend:'auto',tilt:0,style:'wash',semantic:false,interactive:true,sectionOnly:false});`);
    await wait(250);await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(200);
    for(let i=0;i<200;i++){if(await evaluate(`[...document.querySelectorAll('.galaxy-view')].every(e=>e.dataset.actualBackend==='overview')`))break;await wait(50);}
    await check(`[...document.querySelectorAll('.galaxy-view')].every(e=>e.dataset.actualBackend==='overview')`, 'Auto settles all overview windows onto one shared GPU cache');
    await evaluate(`window.beforeMaterial=app.viewports.volume.cache.stats();app.study.style({pigment:0.6,contours:0.3,paper:'#faf9f5',tilt:8});`);await wait(200);
    await check(`app.viewports.volume.cache.stats().revision===beforeMaterial.revision&&app.viewports.volume.cache.stats().started===beforeMaterial.started`, 'material and galaxy display transforms do not invalidate density caches');
    await evaluate(`
        window.summarize=v=>{v.sort((a,b)=>a-b);return {median:v[Math.floor(v.length/2)],p95:v[Math.floor(v.length*0.95)],worst:v.at(-1)}};
        window.interactionReport={};window.stormDone=false;
        (async()=>{
            const gaps=[],inputs=[],previews=[],waiting=new Map(),start=performance.now();let previous=start,lastEdit=start;
            const monitor=setInterval(()=>{
                const now=performance.now();gaps.push(now-previous);previous=now;
                const r=Number(document.querySelector('[data-area="top"] .galaxy-view').dataset.densityRevision);
                if(waiting.has(r)){previews.push(now-waiting.get(r));waiting.delete(r);}
            },10);
            const initial=app.viewports.volume.cache.stats();
            for(let i=0;i<24;i++){
                const input=document.querySelector('[aria-label="Bulge density"]'),t=performance.now();lastEdit=t;
                input.value=String(0.6+Math.sin(i*0.6)*0.12);input.dispatchEvent(new Event('change'));
                inputs.push(performance.now()-t);waiting.set(app.viewports.volume.cache.revision,t);
                await new Promise(r=>setTimeout(r,20));
            }
            await app.viewports.volume.cache.ready();
            while([...document.querySelectorAll('.galaxy-view')].some(e=>e.dataset.actualBackend!=='overview'))await new Promise(r=>setTimeout(r,20));
            const completed=performance.now();await new Promise(r=>setTimeout(r,220));clearInterval(monitor);
            interactionReport.parameterStorm={inputs:24,previewSamples:previews.length,currentPreviewObservedMs:summarize(previews),inputHandlerMs:summarize(inputs),eventLoopGapMs:summarize(gaps),lastEditToPublishedAndDisplayedMs:completed-lastEdit,totalMs:completed-start,initial,final:app.viewports.volume.cache.stats(),copies:[...document.querySelectorAll('.galaxy-view')].map(e=>Number(e.dataset.copyMs))};
            stormDone=true;
        })().catch(e=>{window.stormError=String(e)});true`);
    for(let i=0;i<150;i++){if(await evaluate('stormDone||!!window.stormError'))break;await wait(100);}
    await check(`stormDone&&!window.stormError&&app.viewports.volume.cache.stats().slots[0].revision===app.viewports.volume.cache.stats().revision`, 'continuous real component input coalesces and publishes only the latest revision');
    await check(`interactionReport.parameterStorm.eventLoopGapMs.worst<1000&&app.viewports.volume.resources.stats().cacheBytes===0`, 'automatic editing avoids synchronous multi-second CPU cache stalls');
    await evaluate(`window.pendingBefore=app.viewports.volume.cache.stats();app.study.shape({width:0.11});true`);
    await drag('[data-area="orbit"] canvas',35,-15);
    await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(230);
    await check(`app.viewports.volume.cache.stats().slots[0].state==='ready'&&app.viewports.volume.cache.stats().slots[0].revision===app.viewports.volume.cache.stats().revision`, 'camera navigation during regeneration retains a complete latest cache');
    // Activate a regional camera: exactly one local slot refines it, all other views keep the overview.
    await evaluate(`window.localLayout=app.workspace.getLayout();Object.assign(localLayout.areas.find(a=>a.id==='top').states.galaxy,{position:[30,150,-17.5],target:[30,0,-17.5],zoom:1,span:6,direction:'top',projection:'orthographic'});app.workspace.load(localLayout);`);await wait(250);
    await rendered();
    await mouse('mousePressed',{x:(await bounds('[data-area="top"] canvas')).x+100,y:(await bounds('[data-area="top"] canvas')).y+100},{button:'left',buttons:1,clickCount:1});
    await mouse('mouseReleased',{x:(await bounds('[data-area="top"] canvas')).x+100,y:(await bounds('[data-area="top"] canvas')).y+100},{button:'left',buttons:0,clickCount:1});await wait(250);
    await evaluate(`await app.viewports.volume.cache.ready('local');true`);await wait(200);
    await check(`document.querySelector('[data-area="top"] .galaxy-view').dataset.actualBackend==='local + overview'&&app.viewports.volume.cache.stats().allocatedBytes===1671168`, 'one bounded local volume retains the overview outside its region');
    await screenshot('auto-local-and-overview');
    await evaluate(`window.localEntry=app.viewports.volume.cache.front('local');window.localCenters=Array.from({length:128},(_,i)=>[i*37%96,i*17%96,i*53%96].map((n,a)=>localEntry.spec.bounds.min[a]+(n+0.5)/96*(localEntry.spec.bounds.max[a]-localEntry.spec.bounds.min[a])));window.localFp=(localEntry.spec.bounds.max[0]-localEntry.spec.bounds.min[0])/96;window.localValues=probes.probeDensity(app.viewports.renderer,app.study.field,localCenters,localFp,{texture:localEntry.target.texture,bounds:localEntry.spec.bounds});window.localError=Math.max(...localValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(localCenters[i],localFp))));`);
    await check(`localError<0.0021`, 'localized GPU voxels use the same filtered density evaluator');
    await evaluate(`window.beforePanLocal=app.viewports.volume.cache.front('local').key`);await drag('[data-area="top"] canvas',5,0,'middle');
    await check(`app.viewports.volume.cache.front('local').key===beforePanLocal`, 'small regional pans retain the local cache neighborhood');
    await evaluate(`app.workspace.load(phase2Layout);app.study.style({tilt:0});app.viewports.tool.mode='add';window.paintCount=app.study.field.edits.length;`);await wait(200);
    await rendered();
    await drag('[data-area="top"] canvas',110,20);
    await check(`app.study.field.edits.length>paintCount+1`, 'Auto painting receives a continuous real pointer stroke');
    await evaluate(`app.study.undoStroke();await app.viewports.volume.cache.ready();true`);await wait(250);
    await check(`app.study.field.edits.length===paintCount&&app.viewports.volume.cache.front().revision===app.viewports.volume.cache.revision`, 'undo during regeneration publishes the correct density revision');
    await evaluate(`window.idleFrame=app.viewports.renderer.info.render.frame`);await wait(350);
    await check(`app.viewports.renderer.info.render.frame===idleFrame`, 'settled viewports and cache scheduler stop drawing while idle');
    await evaluate(`window.matrixSave=app.study.snapshot();app.study.component('Bulge',{center:[0.1,0.02,-0.05],rotation:[0.2,0.4,0.1],scale:[1.2,0.8,0.9]});app.study.beginStroke();app.study.paint({x:0.3,y:0,z:0.2,radius:0.12,amount:0.4});app.study.paint({x:0.3,y:0,z:0.2,radius:0.09,amount:-0.2});await app.viewports.volume.cache.ready();window.matrixEntry=app.viewports.volume.cache.front();window.matrixPoints=Array.from({length:256},(_,i)=>[i*37%128,i*17%48,i*53%128].map((n,a)=>matrixEntry.spec.bounds.min[a]+(n+0.5)/matrixEntry.spec.size[a]*(matrixEntry.spec.bounds.max[a]-matrixEntry.spec.bounds.min[a])));window.matrixFp=Math.max(...matrixEntry.spec.size.map((n,a)=>(matrixEntry.spec.bounds.max[a]-matrixEntry.spec.bounds.min[a])/n));window.matrixValues=probes.probeDensity(app.viewports.renderer,app.study.field,matrixPoints,matrixFp,{texture:matrixEntry.target.texture,bounds:matrixEntry.spec.bounds});window.matrixError=Math.max(...matrixValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(matrixPoints[i],matrixFp))));`);
    await check(`matrixError<0.0021`, 'GPU cache preserves component transforms, ordered clamping and brush lookup');
    await evaluate(`app.study.load(matrixSave);await app.viewports.volume.cache.ready();true`);
    if(await evaluate(`!!app.viewports.renderer.getContext().getExtension('WEBGL_lose_context')`)){
        await evaluate(`app.viewports.renderer.forceContextLoss();true`);await wait(150);
        await check(`app.viewports.volume.cache.front()===null&&app.viewports.volume.cache.stats().slots[0].state==='failed'`, 'real WebGL context loss invalidates GPU-only cache contents');
        await evaluate(`app.viewports.renderer.forceContextRestore();true`);await wait(500);
        await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(250);await rendered();
        await check(`app.viewports.volume.cache.stats().slots[0].state==='ready'&&document.querySelector('[data-area="top"] .galaxy-view').dataset.actualBackend==='overview'`, 'context restoration rebuilds a complete cache and resumes automatic rendering');
        await evaluate(`window.recovered=app.viewports.volume.cache.front();window.recoveredPoints=Array.from({length:128},(_,i)=>[i*37%128,i*17%48,i*53%128].map((n,a)=>recovered.spec.bounds.min[a]+(n+0.5)/recovered.spec.size[a]*(recovered.spec.bounds.max[a]-recovered.spec.bounds.min[a])));window.recoveredFp=Math.max(...recovered.spec.size.map((n,a)=>(recovered.spec.bounds.max[a]-recovered.spec.bounds.min[a])/n));window.recoveredValues=probes.probeDensity(app.viewports.renderer,app.study.field,recoveredPoints,recoveredFp,{texture:recovered.target.texture,bounds:recovered.spec.bounds});window.recoveredError=Math.max(...recoveredValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(recoveredPoints[i],recoveredFp))));`);
        await check(`recoveredError<0.0021&&Math.max(...recoveredValues)>0.3`, 'restored GPU cache contains correct density rather than merely ready metadata');
    }
    // A separate diagnostic renderer checks restoration of non-default caller state.
    await evaluate(`window.THREE=await import('three');window.cacheModule=await import('./gpuCache.js');window.stateRenderer=new THREE.WebGLRenderer();window.stateTarget=new THREE.WebGLRenderTarget(32,32);stateRenderer.setRenderTarget(stateTarget);stateRenderer.setViewport(2,3,11,13);stateRenderer.setScissor(1,4,9,8);stateRenderer.setScissorTest(true);stateRenderer.autoClear=true;window.stateCache=cacheModule.createGpuCache(app.study.field);stateCache.request(stateRenderer,'overview',{bounds:{min:[-1,-0.3,-1],max:[1,0.3,1]},size:[32,16,32]});await stateCache.ready();window.rendererStateRestored=stateRenderer.getRenderTarget()===stateTarget&&stateRenderer.getActiveCubeFace()===0&&stateRenderer.getActiveMipmapLevel()===0&&stateRenderer.getViewport(new THREE.Vector4()).toArray().join()===['2','3','11','13'].join()&&stateRenderer.getScissor(new THREE.Vector4()).toArray().join()===[1,4,9,8].join()&&stateRenderer.getScissorTest()&&stateRenderer.autoClear;stateCache.dispose();stateTarget.dispose();stateRenderer.dispose();`);
    await check(`rendererStateRestored`, 'GPU generation restores caller target, layer, mip, viewport, scissor and clear state');
    const interaction=await evaluate(`({...interactionReport,cacheQuantizationError:cacheError,localQuantizationError:localError,transformedCacheError:matrixError,recoveredCacheError:window.recoveredError,rendererStateRestored,finalCache:app.viewports.volume.cache.stats()})`);
    const interactionOutput=path.join(root,'test/galaxy-atlas/benchmarks/phase3-regression-interactions.json');await fs.writeFile(interactionOutput,JSON.stringify(interaction,null,2)+'\n');console.log(interactionOutput);
    await evaluate(`app.study.load(phase2Saved);app.workspace.load(phase2SavedLayout);`);await wait(200);
    await rendered();
    if(process.argv.includes('--benchmark')) {
        await evaluate(`window.benchmarkModule=await import('./benchmark.js');window.benchmarkProgress='starting';window.phase1Definition=(await (await fetch('./benchmarks/phase1.json')).json()).definition;(async()=>{const progress=text=>window.benchmarkProgress=text;const small=await benchmarkModule.benchmark(phase1Definition,progress);const large=await benchmarkModule.benchmark(phase1Definition,progress,{width:1200,height:800,cases:['face-on','oblique','section-detail','navigation','four-views']});const reference=await benchmarkModule.benchmark(phase1Definition,progress,{backends:['reference'],cases:['face-on','parameter-edit']});return {small,large,reference};})().then(result=>window.benchmarkResult=result,error=>window.benchmarkError=String(error));true`);
        let previous='';
        for(let i=0;i<1200;i++){
            const state=await evaluate(`({done:!!window.benchmarkResult,error:window.benchmarkError,progress:window.benchmarkProgress})`);
            if(state.error)throw Error(state.error);
            if(state.progress!==previous){console.log('BENCH '+state.progress);previous=state.progress;}
            if(state.done)break;await wait(500);
        }
        const result=await evaluate('window.benchmarkResult'); assert.ok(result,'benchmark finished');
        const output=path.join(root,'test/galaxy-atlas/benchmarks/phase3-compatibility-renderers.json');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(result,null,2)+'\n');console.log(output);
    }
    assert.deepEqual(errors, [], 'no browser or shader errors');
    console.log('PASS no browser or shader errors');
} finally { ws?.close(); chrome.kill(); server.closeAllConnections(); server.close(); }
