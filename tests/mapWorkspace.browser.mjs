// Real Chrome integration checks. Run: node tests/mapWorkspace.browser.mjs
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
        if (!passed) console.error('Failure details:', await evaluate(`({status:document.getElementById('workspace-status').textContent,layout:app.workspace.getLayout()})`), errors);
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
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`document.querySelectorAll('.map-view canvas').length===3`)) break; await wait(100); }
    await wait(300);
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`document.querySelectorAll('.workspace-area').length===3&&Object.values(app.workspace.getLayout().areas).every(a=>['top','side','perspective'].includes(a.editor))`, 'only three real map editors load');
    await check(`!document.querySelector('.yaml-panel')&&!document.querySelector('.lab-toolbar')&&document.documentElement.scrollWidth<=innerWidth`, 'map fills the page without the demo or legacy panels');
    await evaluate(`window.cameraState=id=>app.workspace.getLayout().areas.find(a=>a.id===id).states;window.beforeSide=cameraState('side').side;window.beforeTop=cameraState('top').top`);
    await drag('[data-map-view="side"] canvas', 35, 25);
    await check(`cameraState('side').side.target[0]!==beforeSide.target[0]&&cameraState('side').side.target[1]!==beforeSide.target[1]&&Math.abs(cameraState('side').side.target[2]-beforeSide.target[2])<1e-10`, 'side view pans in X/Y');
    await check(`JSON.stringify(cameraState('top').top)===JSON.stringify(beforeTop)`, 'side pan does not move the top camera');
    await drag('[data-map-view="top"] canvas', 35, 25, 'middle');
    await check(`cameraState('top').top.target[0]!==beforeTop.target[0]&&cameraState('top').top.target[2]!==beforeTop.target[2]`, 'top view pans in X/Z');
    await evaluate(`window.before3d=cameraState('map').perspective`);
    await drag('[data-map-view="perspective"] canvas', 50, 20);
    await check(`JSON.stringify(cameraState('map').perspective.position)!==JSON.stringify(before3d.position)`, '3D map orbits');
    await drag('[data-map-view="top"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===1&&app.selectionState.getIds().length===1`, 'placing in a map updates the shared world and selection');
    await drag('[data-map-view="side"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===2`, 'side view placement works on its X/Y plane');
    await key('z', 'KeyZ', 2); await wait(100);
    await check(`app.worldStore.getEntities().length===1&&app.workspace.getLayout().areas.length===3`, 'Ctrl-Z undoes world edits independently of the workspace layout');
    await evaluate(`window.entitiesBefore=JSON.stringify(app.worldStore.getSnapshot());window.selectionBefore=JSON.stringify(app.selectionState.getIds());app.workspace.split('map','x')`);
    await wait(150);
    await check(`document.querySelectorAll('[data-map-view="perspective"] canvas').length===2&&JSON.stringify(app.worldStore.getSnapshot())===entitiesBefore&&JSON.stringify(app.selectionState.getIds())===selectionBefore`, 'splitting creates another working map camera without changing the world or selection');
    await evaluate(`app.workspace.undo()`); await wait(150);
    await check(`document.querySelectorAll('.map-view canvas').length===3&&JSON.stringify(app.worldStore.getSnapshot())===entitiesBefore`, 'workspace undo disposes the extra view and retains world data');
    await evaluate(`window.select=document.querySelector('[data-area="side"] select');select.value='top';select.dispatchEvent(new Event('change'));`); await wait(150);
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='side').editor==='top'&&document.querySelector('[data-area="side"] [data-map-view="side"]').hidden&&document.querySelector('[data-area="side"] [data-map-view="top"]').clientWidth>0`, 'editor dropdown switches map type');
    await evaluate(`select.value='side';select.dispatchEvent(new Event('change'));`); await wait(150);
    await check(`cameraState('side').side.target[0]!==beforeSide.target[0]`, 'switching back retains the side camera');
    await evaluate(`app.workspace.maximize('side')`); await wait(120);
    await check(`document.querySelector('[data-area="side"] canvas').clientWidth>innerWidth*0.9`, 'maximizing resizes the real map canvas');
    await evaluate(`app.workspace.maximize('side')`); await wait(120);
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'map-workspace.png'), Buffer.from(screenshot.data, 'base64'));
    console.log(path.join(profile, 'map-workspace.png'));
    await wait(250);
    await call('Page.reload'); await wait(600);
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`app.workspace.getLayout().areas.length===3&&app.workspace.getLayout().areas.find(a=>a.id==='side').states.side.target[0]!==0`, 'reload restores workspace layout and camera preferences');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/legacy.html` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`document.querySelectorAll('#placer-container canvas,#map-container canvas').length===2`)) break; await wait(100); }
    await check(`document.querySelectorAll('#placer-container canvas,#map-container canvas').length===2&&!!document.querySelector('.yaml-panel')`, 'previous interface remains available on the legacy page');
    assert.deepEqual(errors, [], 'no browser or WebGL errors');
    console.log('PASS no browser or WebGL errors');
} finally { ws?.close(); chrome.kill(); server.closeAllConnections(); server.close(); }
