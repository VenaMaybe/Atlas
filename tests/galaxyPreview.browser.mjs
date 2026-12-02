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


    await evaluate(`window.make=await import('./construction.js');window.components=[make.makeComponent('curve','preview-curve')];components[0].curve.points=[[ -.7,0,-.3],[-.4,.04,.2],[-.1,0,-.1],[.2,.08,.4],[.5,0,.15]].map(p=>({...make.curvePoint(p),width:.09,thickness:.04}));app.study.installTemplate(components,true);app.study.style({backend:'auto',semantic:false,grain:0,interactive:true});app.viewports.construction.select('preview-curve',2);app.viewports.construction.mode='edit';window.normalDraft=app.viewports.performance.budget.draft;true`);await wait(400);await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(200);
    const reports=[];
    for(const low of [true,false]){
        await evaluate(`app.viewports.performance.budget.draft=${low?'(direct,performance)=>({...normalDraft(direct,performance),pixels:direct?6000:140000})':'normalDraft'};window.sequenceStart=performance.now();true`);
        const h=await bounds('[data-area="top"] circle[data-point="2"]'),start={x:h.x+h.width/2,y:h.y+h.height/2};
        await mouse('mousePressed',start,{button:'left',buttons:1,clickCount:1});
        for(let i=1;i<=15;i++){await mouse('mouseMoved',{x:start.x+i*2,y:start.y+Math.sin(i*.2)*15},{button:'left',buttons:1});await wait(20);}
        await screenshot(low?'editing-old-6k':'editing-higher-resolution');
        const preview=await evaluate(`(()=>{const host=document.querySelector('[data-area="top"]'),canvas=host.querySelector('canvas'),e=app.viewports.performance.snapshot().events.filter(e=>e.type==='submit'&&e.view==='top'&&e.backend==='direct'&&e.time>=sequenceStart).at(-1);return {...e,pixels:canvas.width*canvas.height*e.resolution**2};})()`);
        if(!low)assert.ok(preview.pixels>=Math.min(48000,await evaluate(`(()=>{const c=document.querySelector('[data-area="top"] canvas');return c.width*c.height*app.study.appearance.resolution**2})()`))-2,'actual editing target retains the new resolution floor');
        await mouse('mouseReleased',{x:start.x+30,y:start.y+Math.sin(3)*15},{button:'left',buttons:0,clickCount:1});await wait(1000);
        const trace=await evaluate(`app.viewports.performance.snapshot().events.filter(e=>e.type==='complete'&&e.view==='top'&&e.moving&&e.backend==='direct'&&e.time>=sequenceStart)`);
        reports.push({scenario:low?'previous 6000-pixel budget':'higher editing resolution',preview,frames:trace.map(e=>({gpuMs:e.gpuMs,cpuMs:e.cpuMs,intervalMs:e.intervalMs,completionObservedMs:e.completionObservedMs}))});
    }
    await evaluate(`app.viewports.construction.mode='add';window.paintStart=performance.now();window.paintCount=app.study.field.edits.length;true`);
    const r=await bounds('[data-area="top"] canvas'),p={x:r.x+r.width*.35,y:r.y+r.height*.7};
    await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});
    for(let i=1;i<=15;i++){await mouse('mouseMoved',{x:p.x+i*4,y:p.y},{button:'left',buttons:1});await wait(20);}
    await screenshot('painting-higher-resolution');
    const painted=await evaluate(`app.study.field.edits.length>paintCount`);assert.ok(painted,'real pointer painting still changes the field');
    await mouse('mouseReleased',{x:p.x+60,y:p.y},{button:'left',buttons:0,clickCount:1});await wait(1000);
    const paintFrames=await evaluate(`app.viewports.performance.snapshot().events.filter(e=>e.type==='complete'&&e.view==='top'&&e.moving&&e.backend==='direct'&&e.time>=paintStart)`);assert.ok(paintFrames.length,'painting produces current higher-resolution previews');
    const canvasArea=await evaluate(`(()=>{const c=document.querySelector('[data-area="top"] canvas');return c.width*c.height;})()`);assert.ok(paintFrames.every(e=>canvasArea*e.resolution**2>=Math.min(48000,canvasArea*.25)-2),'paint previews retain the higher target resolution');
    reports.push({scenario:'painting',frames:paintFrames.map(e=>({pixels:canvasArea*e.resolution**2,gpuMs:e.gpuMs,cpuMs:e.cpuMs,intervalMs:e.intervalMs,completionObservedMs:e.completionObservedMs}))});
    await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(250);
    await check(`app.viewports.volume.cache.front().revision===app.viewports.volume.cache.revision`,'editing and painting settle onto the latest density cache');
    await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/edit-preview.json'),JSON.stringify({version:1,notes:['Real Chrome pointer gestures; same curve in both resolution cases, with another short point drag.','Screenshots are captured while the pointer is held down.','GPU timings are optional; observed completion includes fence polling and does not measure presentation.'],scenarios:reports},null,2)+'\n');
    for(const report of reports){const values=report.frames.map(f=>f.gpuMs).filter(n=>n!==null).sort((a,b)=>a-b);console.log(report.scenario,{pixels:report.preview?.pixels,frames:values.length,gpuMedian:values[Math.floor(values.length/2)],gpuWorst:values.at(-1)});}
    assert.deepEqual(errors,[],'no browser or shader errors');console.log('PASS higher-resolution editing and painting');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
