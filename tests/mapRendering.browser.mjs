// Real Chrome integration checks. Run: node tests/mapRendering.browser.mjs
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

    await check(`mapGpuCanvases.length===1&&app.mapRendering.stats().surfaces===4&&document.querySelectorAll('canvas[data-map-surface="shared-webgl"]').length===4`,'four Map Views share exactly one actual WebGL context');
    await check(`!app.mapRendering.renderer.domElement.isConnected&&[...document.querySelectorAll('.map-view canvas')].every(c=>!!c.getContext('2d')&&c.getContext('webgl2')===null)&&app.mapRendering.renderer.capabilities.logarithmicDepthBuffer`,'display/input surfaces are independent while antialiasing and logarithmic depth stay on the GPU');
    await evaluate(`for(const [type,position] of [['star',{x:3,y:2,z:0}],['planet',{x:-3,y:1,z:1}],['celestialGroup',{x:-2,y:0,z:-4}],['label',{x:2,y:3,z:3}]]){app.commands.setPlacementType(type);app.commands.placeEntity(position);const id=app.selectionState.getIds()[0];app.worldStore.updateEntity(id,{name:'Parity '+type});}true`);
    await evaluate(`window.beforeWorld=JSON.stringify(app.worldStore.getSnapshot());window.beforeHistory=JSON.stringify(app.history.getState());window.originalRenderer=app.mapRendering.renderer;for(const id of ['top','front','right','map'])app.workspace.split(id,'x');true`);await wait(400);
    await check(`app.mapRendering.stats().surfaces===8&&mapGpuCanvases.length===1&&app.mapRendering.renderer===originalRenderer`,'splitting to eight Map Views does not allocate more GPU contexts');
    await evaluate(`for(let i=0;i<4;i++)app.workspace.undo();true`);await wait(200);
    await check(`app.mapRendering.stats().surfaces===4&&!originalRenderer.getContext().isContextLost()&&JSON.stringify(app.worldStore.getSnapshot())===beforeWorld&&JSON.stringify(app.history.getState())===beforeHistory`,'closing split views keeps the shared GPU and world/history intact');

    // Compare the actual displayed image with direct WebGL rendering of the same
    // prepared scene/camera, preserving AA, log depth, DPR, colors and label placement.
    for(const ratio of [1,2]){
        await call('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:ratio,mobile:false});await wait(300);
        await evaluate(`window.THREE=await import('three');window.parity=[];window.directReference=new THREE.WebGLRenderer({antialias:true,logarithmicDepthBuffer:true});window.normalRender=app.mapRendering.render;
            app.mapRendering.render=function(view,scene,animated){const rendered=normalRender(view,scene,animated),area=view.element.closest('[data-area]').dataset.area;if(rendered&&!parity.some(r=>r.area===area)){
                const canvas=view.canvas,dpr=originalRenderer.getPixelRatio();directReference.setPixelRatio(dpr);directReference.setSize(canvas.clientWidth,canvas.clientHeight,false);directReference.render(scene,view.camera);
                const gl=directReference.getContext(),pixels=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
                const shown=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let error=0,max=0;for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)for(let c=0;c<3;c++){const d=shown[(x+y*canvas.width)*4+c]-pixels[(x+(canvas.height-y-1)*canvas.width)*4+c];error+=d*d;max=Math.max(max,Math.abs(d));}
                parity.push({area,dpr,width:canvas.width,height:canvas.height,rms:Math.sqrt(error/(canvas.width*canvas.height*3)),max});if(parity.length===4){app.mapRendering.render=normalRender;directReference.dispose();directReference.forceContextLoss();}}
                return rendered;};app.mapRendering.invalidate();true`);
        for(let i=0;i<150;i++){if(await evaluate('parity.length===4'))break;await wait(100);}
        const comparisons=await evaluate('parity');console.log('Image parity DPR '+ratio,comparisons);assert.equal(comparisons.length,4);assert.ok(comparisons.every(r=>r.dpr===ratio&&r.rms<1),'copied output matches direct rendering at DPR '+ratio);
    }
    await check(`app.mapRendering.stats().surfaces===4&&app.mapRendering.stats().windows.every(w=>w.frames>0)`,'all cameras retain complete images after DPR changes');
    await evaluate(`app.commands.setPlacementType('star');app.commands.placeEntity({x:-10000,y:-30,z:-5000});window.farId=app.selectionState.getIds()[0];app.commands.focusEntity(farId);true`);await wait(500);
    await evaluate(`window.idleFrames=app.mapRendering.stats().frames;true`);await wait(300);
    await check(`app.mapRendering.stats().frames===idleFrames`,'stationary views stop GPU rendering and canvas copies when the animated origin is offscreen');
    const pointerRect=await bounds('[data-area="top"] canvas');
    await mouse('mouseMoved',{x:pointerRect.x+pointerRect.width*.6,y:pointerRect.y+pointerRect.height*.6});await wait(150);
    await check(`app.mapRendering.stats().windows.every(w=>w.frames>0)&&app.mapRendering.stats().frames>idleFrames`,'pointer movement redraws the shared cursor even when cameras and world are idle');
    await evaluate(`window.beforeChange=app.mapRendering.stats().frames;app.worldStore.updateEntity(farId,{name:'Changed while idle'});true`);await wait(350);
    await check(`app.mapRendering.stats().frames>beforeChange`,'world edits redraw an idle scene');
    await evaluate(`window.beforeLost=JSON.stringify(app.worldStore.getSnapshot());window.beforeRestore=app.mapRendering.stats().restorations;window.loss=originalRenderer.getContext().getExtension('WEBGL_lose_context');loss.loseContext();true`);await wait(200);
    await check(`app.mapRendering.stats().lost`,'shared GPU context loss is observed without disposing Map Views');
    await evaluate(`window.lostFrames=app.mapRendering.stats().frames;loss.restoreContext();true`);
    for(let i=0;i<150;i++){if(await evaluate(`!app.mapRendering.stats().lost&&app.mapRendering.stats().restorations>beforeRestore&&app.mapRendering.stats().frames>lostFrames`))break;await wait(100);}
    await check(`!app.mapRendering.stats().lost&&app.mapRendering.stats().restorations===beforeRestore+1&&app.mapRendering.stats().frames>lostFrames&&JSON.stringify(app.worldStore.getSnapshot())===beforeLost`,'restoration redraws all windows and preserves world data');
    const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'shared-map-renderer.png'),Buffer.from(shot.data,'base64'));console.log(path.join(profile,'shared-map-renderer.png'));
    await evaluate(`window.choose=(id,type)=>{const s=document.querySelector('[data-area="'+id+'"] [aria-label="Editor type"]');s.value=type;s.dispatchEvent(new Event('change'));};for(const id of ['top','front','right','map'])choose(id,'add');true`);await wait(150);
    await evaluate(`window.hiddenFrames=app.mapRendering.stats().frames;true`);await wait(150);
    await check(`document.querySelectorAll('.map-view:not([hidden])').length===0&&app.mapRendering.stats().frames===hiddenFrames&&!originalRenderer.getContext().isContextLost()`,'switching every Map View to Add retains camera surfaces without submitting hidden frames');
    await evaluate(`choose('top','map');true`);await wait(300);
    await check(`document.querySelectorAll('.map-view:not([hidden])').length===1&&app.mapRendering.stats().frames>hiddenFrames&&app.mapRendering.renderer===originalRenderer`,'returning to Map View reuses the same working GPU');
    await evaluate(`app.workspace.dispose();true`);
    await check(`app.mapRendering.stats().surfaces===0&&!originalRenderer.getContext().isContextLost()`,'disposing the workspace releases all retained surfaces without disposing the session GPU');
    await evaluate(`app.mapRendering.dispose();true`);
    await check(`app.mapRendering.stats().contexts===0&&originalRenderer.getContext().isContextLost()`,'disposing the rendering owner releases its GPU context');
    assert.deepEqual(errors,[],'no browser or WebGL errors');console.log('PASS shared Map View rendering');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
