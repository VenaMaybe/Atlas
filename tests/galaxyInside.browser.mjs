// Real Chrome integration checks. Run: node tests/mapGalaxy.browser.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'starmap-workspace-'));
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
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore', windowsHide: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
    let port;
    for (let i = 0; i < 100; i++) {
        try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await wait(100); }
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
    let sequence = 0;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        if (pending.has(message.id)) { pending.get(message.id)(message.result); pending.delete(message.id); }
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => { if (pending.delete(id)) reject(Error('Timeout: ' + method)); }, 15000).unref();
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, replMode: true, userGesture: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    const check = async (expression, label) => {
        const passed = await evaluate(expression);
        if (!passed) {
            console.error('Failure details:', await evaluate(`({status:document.getElementById('workspace-status').textContent,layout:app.workspace.getLayout()})`), errors);
            const shot = await call('Page.captureScreenshot', { format: 'png' });
            await fs.writeFile(path.join(profile, 'failure.png'), Buffer.from(shot.data, 'base64')); console.error(path.join(profile, 'failure.png'));
        }
        assert.ok(passed, label); console.log('PASS ' + label);
    };
    const bounds = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const mouse = (type, p, extras = {}) => call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extras });
    async function drag(selector, dx, dy, button = 'left') {
        const rect = await bounds(selector), p = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        const buttons = button === 'right' ? 2 : button === 'middle' ? 4 : 1;
        await mouse('mouseMoved', p);
        await mouse('mousePressed', p, { button, buttons, clickCount: 1 });
        for (let i = 1; i <= 5; i++) { await mouse('mouseMoved', { x: p.x + dx * i / 5, y: p.y + dy * i / 5 }, { button, buttons }); await wait(20); }
        await mouse('mouseReleased', { x: p.x + dx, y: p.y + dy }, { button, buttons: 0, clickCount: 1 });
        await wait(120);
    }
    const key = (key, code, modifiers = 0) => call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers });
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.mapGpuCanvases=[];const originalGetContext=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){const result=originalGetContext.call(this,type,...args);if(result&&['webgl','webgl2','experimental-webgl'].includes(type)&&!mapGpuCanvases.includes(this))mapGpuCanvases.push(this);return result;};`});
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`document.querySelectorAll('.map-view canvas').length===4`)) break; await wait(100); }
    await wait(300);
    await evaluate(`window.app=await import('./scripts/map.js');true`);

    const until=async(expression,label)=>{for(let i=0;i<600;i++){if(errors.length)throw Error(JSON.stringify(errors));if(await evaluate(expression))return;await wait(100);}throw Error('Timed out '+label+' '+JSON.stringify(await evaluate('app.galaxyScene.stats()')));};


    await evaluate(`window.p=await import('./scripts/projectData.js');window.fixture=await import('./libraries/galaxy/fixtures.js');window.project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(1);project.celestialGroups[0].position={x:0,y:0,z:0};app.commands.openProject(project);window.layout=app.workspace.getLayout();Object.assign(layout.areas.find(a=>a.id==='map').states.map,{direction:'free',projection:'perspective',position:[12000,300,0],target:[0,300,0],zoom:1});app.workspace.load(layout);true`);
    const results=[];
    let configs=[{label:'default',pixelBudget:1200000,steps:64,errorPixels:1.5,maxLevel:12},{label:'moderate',pixelBudget:400000,steps:32,errorPixels:3,maxLevel:8},{label:'small',pixelBudget:160000,steps:32,errorPixels:4,maxLevel:6},{label:'tiny',pixelBudget:80000,steps:32,errorPixels:4,maxLevel:6},{label:'small queue 2',maxInFlight:2,pixelBudget:160000,steps:32,errorPixels:4,maxLevel:6},{label:'single-view 80k',single:true,pixelBudget:80000,steps:32,errorPixels:4,maxLevel:6},{label:'root-only diagnostic',pixelBudget:400000,steps:32,errorPixels:3,maxLevel:0}];
    if(process.argv.includes('--focused')||process.argv.includes('--debug'))configs=configs.filter(c=>c.maxInFlight===2);
    for(const config of configs){await evaluate(`app.workspace.load(layout);true`);const {label,single,...rest}=config;const settings={maxInFlight:1,...rest,...(process.argv.includes('--debug')?{debugMode:5}:{} )};if(single){await evaluate(`app.workspace.maximize('map');true`);await wait(300);}
        await evaluate(`app.galaxyScene.configure(${JSON.stringify(settings)});true`);await until(`app.galaxyScene.stats().prepared&&app.galaxyScene.stats().pigment.views.length>=1&&app.galaxyScene.stats().pigment.views.every(v=>v.ready)`,'initial shader and roots');await wait(2000);
        const rect=await bounds('[data-area="map"] canvas'),center={x:rect.x+rect.width*.55,y:rect.y+rect.height*.5};
        await mouse('mouseMoved',center);await mouse('mousePressed',center,{button:'left',buttons:1,clickCount:1});
        await evaluate(`window.frameTimes=[];window.measuring=true;window.rafMeasure=t=>{if(measuring){frameTimes.push(t);requestAnimationFrame(rafMeasure);}};requestAnimationFrame(rafMeasure);window.before=app.mapRendering.stats();window.beforeCache=app.galaxyScene.stats().cache;app.galaxyScene.startTrace();true`);
        const started=Date.now();let inputs=0;const sends=[];
        const pump=setInterval(()=>{const elapsed=(Date.now()-started)/1000;sends.push(mouse('mouseMoved',{x:center.x+120*Math.sin(elapsed*2),y:center.y+45*Math.sin(elapsed*1.3)},{button:'left',buttons:1}));inputs++;},1000/60);
        await wait(process.argv.includes('--focused')||process.argv.includes('--debug')?8000:3500);clearInterval(pump);await Promise.all(sends);
        await mouse('mouseReleased',center,{button:'left',buttons:0,clickCount:1});
        const row=await evaluate(`measuring=false;({before,after:app.mapRendering.stats(),beforeCache,afterCache:app.galaxyScene.stats().cache,trace:app.galaxyScene.stopTrace(),frameTimes,settings:app.galaxyScene.settings(),debugViews:app.galaxyScene.stats().pigment.views})`);
        assert.ok(row.trace.frames.length<2048,'trace must retain the complete movement sequence');row.label=label;row.inputs=inputs;row.wallMs=Date.now()-started;const frames=row.trace.frames.filter(f=>f.area==='map'),deltas=frames.slice(1).map((f,i)=>f.submittedAt-frames[i].submittedAt),raf=row.frameTimes.slice(1).map((t,i)=>t-row.frameTimes[i]);const stats=v=>{v=[...v].sort((a,b)=>a-b);return {n:v.length,median:v[Math.floor(v.length*.5)]??null,p95:v[Math.min(v.length-1,Math.floor(v.length*.95))]??null,worst:v.at(-1)??null};};row.summary={activePigmentFrames:frames.length,activePigmentUpdatesPerSecond:frames.length/(row.wallMs/1000),gpuMs:stats(frames.map(f=>f.gpuMs).filter(n=>n!==null)),activePigmentIntervalMs:stats(deltas),rafMs:stats(raf)};row.summary.completionMs=stats(frames.map(f=>f.completionMs).filter(n=>n!==null));row.summary.distinctCameras=new Set(frames.map(f=>f.cameraKey)).size;results.push(row);console.log(label,JSON.stringify(row.summary));if(single){await evaluate(`app.workspace.maximize('map');true`);await wait(300);}
    }
    const device=await evaluate(`(()=>{const gl=app.mapRendering.renderer.getContext(),d=gl.getExtension('WEBGL_debug_renderer_info');return {renderer:d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};})()`);
    const artifact=path.join(root,'test/galaxy-atlas/benchmarks/'+(process.argv.includes('--debug')?'inside-navigation-debug.json':process.argv.includes('--before')?'inside-navigation-before.json':process.argv.includes('--focused')?'inside-navigation-focused.json':'inside-navigation-after.json'));await fs.writeFile(artifact,JSON.stringify({device,results,notes:'Actual left-button orbit inside a default galaxy in the four-view application. CDP input requests issued independently at approximately 60 Hz; browser dispatch and completion can coalesce/delay events; counts are observed updates, not maximum throughput. GPU timer, update intervals and rAF are separate. Shaders/root data are awaited, then cache is warmed for 2 seconds but can still stream; cold work is intentionally included. No display scanout measurement.'},null,2)+'\n');console.log(artifact);assert.deepEqual(errors,[]);
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
