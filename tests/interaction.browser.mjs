// Standalone controller gestures. Run: node tests/interaction.browser.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'starmap-interaction-'));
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
            console.error('Failure details:', await evaluate(`({status:document.getElementById('status')?.textContent})`), errors);
            const shot = await call('Page.captureScreenshot', { format: 'png' });
            await fs.writeFile(path.join(profile, 'failure.png'), Buffer.from(shot.data, 'base64')); console.error(path.join(profile, 'failure.png'));
        }
        assert.ok(passed, label); console.log('PASS ' + label);
    };

    const bounds=selector=>evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    const mouse=(type,p,extra={})=>call('Input.dispatchMouseEvent',{type,...p,...extra});
    async function startDrag(selector,dx,dy,modifiers=0){const p=await bounds(selector);await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1,modifiers});for(let i=1;i<=4;i++){await mouse('mouseMoved',{x:p.x+dx*i/4,y:p.y+dy*i/4},{button:'left',buttons:1,modifiers});await wait(15);}return {x:p.x+dx,y:p.y+dy,modifiers};}
    async function drag(selector,dx,dy,modifiers=0){const end=await startDrag(selector,dx,dy,modifiers);await mouse('mouseReleased',end,{button:'left',buttons:0,clickCount:1});await wait(30);}
    const handle=id=>`[data-handle="${id}"]:not([data-part="footprint"])`;
    const state=()=>evaluate('app.inspect()');
    const choose=async(id,value)=>{await evaluate(`(()=>{const s=document.getElementById(${JSON.stringify(id)});s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change'));})()`);await wait(40);};
    await call('Runtime.enable');await call('Page.enable');
    await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/libraries/interaction/demo/`});
    for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('[data-handle="curve:1"]')`))break;await wait(100);}
    await evaluate(`window.app=await import('./demo.js');true`);
    let before=await state();await drag(handle('curve:1'),40,20);let after=await state();
    assert.equal(after.undo,before.undo+1);assert.equal(after.model.curve[1].position[1],before.model.curve[1].position[1]);assert.notDeepEqual(after.model.curve[1].position,before.model.curve[1].position);console.log('PASS 3D point drag preserves the constrained coordinate and commits once');
    before=await state();const end=await startDrag(handle('curve:1'),-30,20);await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await mouse('mouseReleased',end,{button:'left',buttons:0,clickCount:1});after=await state();assert.deepEqual(after.model,before.model);assert.equal(after.undo,before.undo);console.log('PASS Escape restores the curve without adding history');
    before=await state();await drag(handle('density:1'),0,-12);after=await state();assert.ok(after.model.curve[1].channels.density>before.model.curve[1].channels.density);assert.deepEqual(after.model.curve[1].position,before.model.curve[1].position);console.log('PASS scalar handles change density without adding a spatial dimension');
    await evaluate(`document.getElementById('linked').checked=true`);before=await state();await drag(handle('gas:1'),0,8);after=await state();assert.ok(after.model.curve[1].channels.gas<before.model.curve[1].channels.gas);assert.ok(after.model.curve[1].channels.density<before.model.curve[1].channels.density);assert.equal(after.undo,before.undo+1);console.log('PASS coupled channels commit one composite edit');
    before=await state();await drag(handle('width:1'),-24,0);after=await state();assert.notEqual(after.model.curve[1].channels.width,before.model.curve[1].channels.width);assert.deepEqual(after.model.curve[1].position,before.model.curve[1].position);console.log('PASS cross-section handles edit width independently');
    await choose('view','front');before=await state();await drag(handle('thickness:1'),0,-20);after=await state();assert.ok(after.model.curve[1].channels.thickness>before.model.curve[1].channels.thickness);console.log('PASS side-view handle edits thickness');
    await choose('kind','ring');await choose('view','top');before=await state();await drag(handle('ring:radius'),30,0);after=await state();assert.ok(after.model.ring.radius>before.model.ring.radius);assert.deepEqual(after.model.ring.center,before.model.ring.center);console.log('PASS ring controller separates center and radius');
    const rimVector=ring=>{const [x,y,z,w]=ring.orientation,r=ring.radius;return [r*(1-2*(y*y+z*z)),2*r*(x*y+w*z),2*r*(x*z-w*y)];};
    await choose('view','front');before=await state();const rimStart=await bounds(handle('ring:radius'));await drag(handle('ring:radius'),0,-30);after=await state();
    const rimAfter=await bounds(handle('ring:radius')),normalRimDelta=rimVector(after.model.ring)[1]-rimVector(before.model.ring)[1];
    assert.ok(Math.abs(rimAfter.x-rimStart.x)<.1&&Math.abs(rimAfter.y-rimStart.y+30)<.1,'rim follows the pointer in 3D');
    assert.ok(normalRimDelta>0);assert.notDeepEqual(after.model.ring.orientation,before.model.ring.orientation);assert.equal(after.undo,before.undo+1);
    await evaluate(`document.getElementById('undo').click();true`);assert.deepEqual((await state()).model.ring,before.model.ring);
    await drag(handle('ring:radius'),0,-30,8);after=await state();assert.ok(Math.abs((rimVector(after.model.ring)[1]-rimVector(before.model.ring)[1])/normalRimDelta-.1)<1e-8);
    before=await state();const rimEnd=await startDrag(handle('ring:radius'),20,-20);await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await mouse('mouseReleased',rimEnd,{button:'left',buttons:0,clickCount:1});after=await state();assert.deepEqual(after.model.ring,before.model.ring);assert.equal(after.undo,before.undo);
    await choose('view','free');await evaluate(`document.getElementById('transform').checked=true;document.getElementById('transform').dispatchEvent(new Event('change'));true`);
    const perspectiveRimStart=await bounds(handle('ring:radius'));await drag(handle('ring:radius'),28,-18);const perspectiveRimEnd=await bounds(handle('ring:radius'));
    assert.ok(Math.abs(perspectiveRimEnd.x-perspectiveRimStart.x-28)<.1&&Math.abs(perspectiveRimEnd.y-perspectiveRimStart.y+18)<.1,'transformed perspective rim follows the pointer');
    await choose('view','top');
    console.log('PASS ring rim moves in 3D planes, including transformed perspective, with fine control, undo and cancellation');
    await choose('kind','point');await evaluate(`document.getElementById('transform').checked=true;document.getElementById('transform').dispatchEvent(new Event('change'));true`);before=await state();await drag(handle('point'),30,20);after=await state();assert.equal(after.model.point.position[1],before.model.point.position[1]);assert.notDeepEqual(after.model.point.position,before.model.point.position);console.log('PASS transformed components edit local coordinates');
    before=await state();await drag(handle('profile:2'),8,-20);after=await state();assert.ok(after.model.profile[2][1]>before.model.profile[2][1]);assert.deepEqual(after.model.curve,before.model.curve);assert.equal(after.undo,before.undo+1);console.log('PASS independent 2D graph controller edits the profile');
    await evaluate(`document.getElementById('undo').click();true`);after=await state();assert.deepEqual(after.model.profile,before.model.profile);await evaluate(`document.getElementById('redo').click();true`);after=await state();assert.notDeepEqual(after.model.profile,before.model.profile);console.log('PASS graph undo/redo retains its authored values');
    before=await state();const blurEnd=await startDrag(handle('point'),30,10);await evaluate(`window.dispatchEvent(new Event('blur'));true`);await mouse('mouseReleased',blurEnd,{button:'left',buttons:0,clickCount:1});after=await state();assert.deepEqual(after.model,before.model);console.log('PASS window blur cancels and restores the transaction');

    await evaluate(`document.getElementById('reset').click();document.getElementById('transform').checked=false;document.getElementById('transform').dispatchEvent(new Event('change'));true`);
    await choose('kind','curve');await choose('view','top');
    assert.equal(await evaluate(`document.querySelectorAll('#viewport .channel-range').length`),0,'channel ranges are hidden while idle');
    const gasPoint=await bounds(handle('gas:1'));await mouse('mouseMoved',gasPoint);await mouse('mousePressed',gasPoint,{button:'left',buttons:1,clickCount:1});
    assert.equal(await evaluate(`(()=>{const g=document.querySelector('[data-channel="gas:1"]'),color=getComputedStyle(g.querySelector('circle')).stroke;return ['.channel-range','.channel-range-fill'].every(s=>getComputedStyle(g.querySelector(s)).stroke===color)&&getComputedStyle(g.querySelector('.range-label')).fill===color;})()`),true,'gas range markers match the gas channel');
    await mouse('mouseReleased',gasPoint,{button:'left',buttons:0,clickCount:1});assert.equal(await evaluate(`document.querySelectorAll('#viewport .channel-range').length`),0,'channel range hides on release');
    const rangePoint=await bounds(handle('density:1'));await mouse('mousePressed',rangePoint,{button:'left',buttons:1,clickCount:1});
    assert.equal(await evaluate(`document.querySelectorAll('[data-range-indicator]').length`),1);console.log('PASS clicking a density handle shows its capped 0-1 range');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await mouse('mouseReleased',rangePoint,{button:'left',buttons:0,clickCount:1});
    assert.equal(await evaluate(`document.querySelectorAll('[data-range-indicator]').length`),0);
    before=await state();await drag(handle('density:1'),0,-6);after=await state();const normalDensity=after.model.curve[1].channels.density-before.model.curve[1].channels.density;
    await evaluate(`document.getElementById('undo').click();true`);before=await state();await drag(handle('density:1'),0,-6,8);after=await state();
    assert.ok(Math.abs((after.model.curve[1].channels.density-before.model.curve[1].channels.density)/normalDensity-.1)<1e-5);console.log('PASS Shift density editing is one-tenth speed');
    before=await state();await drag(handle('profile:2'),0,-16);after=await state();const normalProfile=after.model.profile[2][1]-before.model.profile[2][1];
    await evaluate(`document.getElementById('undo').click();true`);before=await state();await drag(handle('profile:2'),0,-16,8);after=await state();
    assert.ok(Math.abs((after.model.profile[2][1]-before.model.profile[2][1])/normalProfile-.1)<1e-5);console.log('PASS Shift graph editing is one-tenth speed');
    await choose('kind','ring');before=await state();await drag(handle('ring:radius'),20,0);after=await state();const normalRadius=after.model.ring.radius-before.model.ring.radius;
    await evaluate(`document.getElementById('undo').click();true`);before=await state();await drag(handle('ring:radius'),20,0,8);after=await state();
    assert.ok(Math.abs((after.model.ring.radius-before.model.ring.radius)/normalRadius-.1)<1e-5);console.log('PASS Shift ring editing is one-tenth speed');
    await choose('kind','point');await choose('view','free');before=await state();await drag(handle('point'),30,-24);after=await state();
    assert.equal(after.model.point.position[0],before.model.point.position[0]);assert.equal(after.model.point.position[2],before.model.point.position[2]);assert.ok(after.model.point.position[1]>before.model.point.position[1]);console.log('PASS perspective body drag changes height like map2');
    before=await state();const ctrlStart=await bounds(handle('point'));await drag(handle('point'),25,-18,2);after=await state();const ctrlEnd=await bounds(handle('point'));
    assert.ok(Math.abs(ctrlEnd.x-ctrlStart.x-25)<.1&&Math.abs(ctrlEnd.y-ctrlStart.y+18)<.1);
    assert.notEqual(after.model.point.position[0],before.model.point.position[0]);assert.notEqual(after.model.point.position[2],before.model.point.position[2]);
    assert.deepEqual(after.camera,before.camera);assert.equal(after.undo,before.undo+1);
    const ctrlDelta=after.model.point.position.map((v,i)=>v-before.model.point.position[i]);
    await evaluate(`document.getElementById('undo').click();true`);await drag(handle('point'),25,-18,10);after=await state();
    for(let i=0;i<3;i++)assert.ok(Math.abs(after.model.point.position[i]-before.model.point.position[i]-ctrlDelta[i]*.1)<1e-8);
    console.log('PASS Ctrl stem point dragging uses a 3D plane with Shift fine control and unchanged camera');
    before=await state();const depthEnd=await startDrag(handle('point'),12,-8,2),depthBefore=await state();
    const eye=depthBefore.camera.position,depthPosition=depthBefore.model.point.position,depthScreen=await bounds(handle('point'));
    const pageScaleBefore=await evaluate('devicePixelRatio');
    await evaluate(`window.lastControllerWheelPrevented=null;window.addEventListener('wheel',event=>{setTimeout(()=>window.lastControllerWheelPrevented=event.defaultPrevented,0);},{capture:true,once:true});true`);
    await mouse('mouseWheel',depthEnd,{deltaX:0,deltaY:-30,modifiers:2});await wait(30);const depthAfter=await state(),depthScreenAfter=await bounds(handle('point'));
    assert.equal(await evaluate('window.lastControllerWheelPrevented'),true,'Ctrl-wheel prevents browser zoom during the edit');
    assert.equal(await evaluate('devicePixelRatio'),pageScaleBefore);
    assert.ok(Math.hypot(...depthAfter.model.point.position.map((v,i)=>v-eye[i]))<Math.hypot(...depthPosition.map((v,i)=>v-eye[i])));
    assert.ok(Math.hypot(depthScreenAfter.x-depthScreen.x,depthScreenAfter.y-depthScreen.y)<.1);
    await mouse('mouseMoved',{x:depthEnd.x+15,y:depthEnd.y-10},{button:'left',buttons:1,modifiers:2});
    const depthMoved=await bounds(handle('point'));assert.ok(Math.hypot(depthMoved.x-depthScreen.x-15,depthMoved.y-depthScreen.y+10)<.1,'point follows the pointer after a depth wheel edit');
    await mouse('mouseReleased',{x:depthEnd.x+15,y:depthEnd.y-10},{button:'left',buttons:0,clickCount:1});after=await state();assert.equal(after.undo,before.undo+1);assert.deepEqual(after.camera,before.camera);
    console.log('PASS Ctrl wheel pulls along the viewing ray, stays under the pointer and shares the drag undo step');
    before=await state();await drag('[data-handle="point"][data-part="footprint"]',30,18);after=await state();
    assert.equal(after.model.point.position[1],before.model.point.position[1]);assert.notEqual(after.model.point.position[0],before.model.point.position[0]);console.log('PASS ground footer moves across X/Z and retains height');
    before=await state();const wheelEnd=await startDrag(handle('point'),0,-8);await mouse('mouseWheel',wheelEnd,{deltaX:0,deltaY:-20});await wait(30);const beforeRelease=await state();
    assert.ok(beforeRelease.active);assert.ok(beforeRelease.model.point.position[1]>before.model.point.position[1]);
    await mouse('mouseReleased',wheelEnd,{button:'left',buttons:0,clickCount:1});after=await state();assert.equal(after.undo,before.undo+1);console.log('PASS wheel height belongs to the same spatial drag transaction');

    before=await state();const viewportCenter=await evaluate(`(()=>{const r=document.getElementById('viewport').getBoundingClientRect();return {x:r.left+20,y:r.bottom-20};})()`);await mouse('mousePressed',viewportCenter,{button:'right',buttons:2,clickCount:1});await mouse('mouseMoved',{x:viewportCenter.x+30,y:viewportCenter.y+15},{button:'right',buttons:2});await mouse('mouseReleased',{x:viewportCenter.x+30,y:viewportCenter.y+15},{button:'right',buttons:0,clickCount:1});after=await state();
    assert.notDeepEqual(after.camera.target,before.camera.target);assert.equal(after.camera.position[1],before.camera.position[1]);assert.deepEqual(after.model,before.model);console.log('PASS right drag pans the camera across X/Z without editing points');

    await choose('view','top');const zoomPoint=await bounds('#viewport');before=await state();await mouse('mouseWheel',zoomPoint,{deltaX:0,deltaY:-40});await wait(60);after=await state();const normalZoom=Math.log(after.camera.zoom/before.camera.zoom);
    assert.ok(Math.abs(normalZoom-Math.log(.95)*2*-.4)<1e-8,'demo uses map2 zoom speed and wheel scaling');
    before=await state();await mouse('mouseWheel',zoomPoint,{deltaX:0,deltaY:-40,modifiers:8});await wait(60);after=await state();assert.ok(Math.abs(Math.log(after.camera.zoom/before.camera.zoom)/normalZoom-1)<1e-5);console.log('PASS camera zoom uses map2 settings and Shift does not change its speed');
    assert.equal(await evaluate(`document.querySelectorAll('.inventory tbody tr').length`),16);console.log('PASS demo lists implemented controller types');
    if(process.env.INTERACTION_SCREENSHOT){await choose('kind','curve');await choose('view','free');await evaluate(`document.getElementById('transform').checked=false;document.getElementById('transform').dispatchEvent(new Event('change'));true`);const range=await bounds(handle('density:1'));await mouse('mousePressed',range,{button:'left',buttons:1,clickCount:1});const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(process.env.INTERACTION_SCREENSHOT,Buffer.from(shot.data,'base64'));console.log(process.env.INTERACTION_SCREENSHOT);}
    assert.deepEqual(errors,[]);console.log('PASS no browser or renderer errors');
} finally {ws?.close();chrome.kill();server.closeAllConnections();server.close();await new Promise(r=>chrome.once('exit',r));await fs.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
