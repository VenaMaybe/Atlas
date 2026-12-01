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
    await check(`document.querySelectorAll('[data-rendered="true"]').length===4&&app.workspace.getLayout().areas.length===5`, 'four rendered cameras and a shared material panel');
    await check(`document.documentElement.scrollWidth===innerWidth`, 'workspace fits the page');
    // Read the actual composed image: blue pigment must occupy a substantial region.
    await evaluate(`window.inkPixels=()=>{const c=document.querySelector('[data-area="top"] canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+2]-d[i]>8)n++;return n};window.originalInk=inkPixels();`);
    await check(`originalInk>5000`, 'ray-marched volume produces pigment pixels');
    await screenshot('galaxy-study');
    await evaluate(`window.before=state('orbit');window.fieldBefore=app.study.volume.texture.image.data.slice();`);
    await drag('[data-area="orbit"] canvas', 60, 25);
    await check(`JSON.stringify(state('orbit').position)!==JSON.stringify(before.position)&&fieldBefore.every((v,i)=>v===app.study.volume.texture.image.data[i])`, 'orbit changes the view while density remains fixed');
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
    await check(`app.study.snapshot().brushes.length>1`, 'real pointer drag paints persistent density marks');
    await evaluate(`app.study.undoStroke();`);
    await check(`app.study.snapshot().brushes.length===0`, 'undo removes the complete brush stroke');
    await evaluate(`(()=>{const s=document.querySelector('.study-panel [aria-label="Tool"]');s.value='navigate';s.dispatchEvent(new Event('change'));})()`);
    await evaluate(`window.savedLayout=app.workspace.getLayout();document.querySelector('[data-area="top"] [aria-label="Focus Erevan"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));`); await wait(150);
    await check(`state('top').span===6&&document.querySelector('[data-area="top"] .galaxy-view').dataset.scale==='regional'`, 'named systems focus a regional map without changing other windows');
    await evaluate(`(()=>{const l=app.workspace.getLayout();l.areas.find(a=>a.id==='top').states.galaxy.zoom=1000;app.workspace.load(l);})()`); await wait(150);
    await check(`document.querySelector('[data-area="top"] .galaxy-view').dataset.scale==='local'&&document.querySelector('[data-area="top"] .view-readout').textContent.includes('0% wash')`, 'semantic zoom fades population pigment at local scale');
    await evaluate(`(()=>{app.study.style({semantic:false});const l=app.workspace.getLayout();l.areas.find(a=>a.id==='orbit').states.galaxy={direction:'free',projection:'perspective',position:[0,0,0],target:[10,0,0],zoom:1,span:120};app.workspace.load(l);})()`); await wait(150);
    await check(`(()=>{const c=document.querySelector('[data-area="orbit"] canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+2]-d[i]>8)n++;return n>1000;})()`, 'ray marcher renders pigment when the perspective camera is inside the galaxy');
    await screenshot('inside-volume');
    await evaluate(`app.workspace.load(savedLayout);app.study.style({semantic:true});`); await wait(150);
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
    assert.deepEqual(errors, [], 'no browser or shader errors');
    console.log('PASS no browser or shader errors');
} finally { ws?.close(); chrome.kill(); server.closeAllConnections(); server.close(); }
