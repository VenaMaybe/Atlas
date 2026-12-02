// Saved two-group camera regression. Run: node tests/markerVisibility.browser.mjs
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
    await call('Runtime.enable'); await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride',{width:1458,height:1017,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
    await wait(600);
    // Capture the restored scene/camera without adding production debugging globals.
    await evaluate(`window.app=await import('./scripts/map.js');window.THREE=await import('three');window.snapshot=await (await fetch('./tests/fixtures/group-marker-camera.json')).json();window.originalAdd=THREE.Object3D.prototype.add;THREE.Scene.prototype.add=function(...objects){if(objects.some(o=>o.userData.entityId))window.debugScene=this;return originalAdd.apply(this,objects);};window.originalProjection=THREE.PerspectiveCamera.prototype.updateProjectionMatrix;THREE.PerspectiveCamera.prototype.updateProjectionMatrix=function(){window.debugCamera=this;return originalProjection.call(this);};app.commands.openProject(snapshot.project);app.workspace.load(snapshot.layout);true`);
    await wait(400);
    await evaluate(`delete THREE.Scene.prototype.add;THREE.PerspectiveCamera.prototype.updateProjectionMatrix=originalProjection;true`);
    const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'repro.png'),Buffer.from(shot.data,'base64'));console.log(path.join(profile,'repro.png'));

    const counts=await evaluate(`await (async()=>{
        const {updateCameraClipping}=await import('./scripts/cameraClipping.js');
        const {projectToView}=await import('./scripts/screenProjection.js');
        const {worldUnitsPerPixel}=await import('./scripts/screenSize.js');
        const sourceCamera=debugCamera;const canvas=document.querySelector('[data-projection="perspective"] canvas');
        const renderer=new THREE.WebGLRenderer({antialias:true,logarithmicDepthBuffer:true});
        renderer.setSize(canvas.clientWidth,canvas.clientHeight);document.body.append(renderer.domElement);
        const view={camera:sourceCamera.clone(),renderer,controls:{target:new THREE.Vector3(...snapshot.layout.areas.find(a=>a.states.map?.projection==='perspective').states.map.target)}};
        const gl=renderer.getContext(),pixels=new Uint8Array(canvas.clientWidth*canvas.clientHeight*4);
        app.celestialScene.prepareForView(view);
        updateCameraClipping(debugScene,view.camera,view.controls.target);
        renderer.render(debugScene,view.camera);
        gl.readPixels(0,0,canvas.clientWidth,canvas.clientHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        // Check actual yellow marker / mint footprint pixels, not just mesh.visible flags.
        const results=[];
        for(const entity of snapshot.project.celestialGroups){
            for(const part of ['marker','footprint']){
                const p=new THREE.Vector3(entity.position.x,part==='marker'?entity.position.y:0,entity.position.z);
                if(part==='footprint')p.y=worldUnitsPerPixel(view.camera,renderer.domElement,p)*.5;
                const screen=projectToView(p,view);if(!screen)throw Error('Saved group is outside the test viewport');let count=0;
                for(let y=Math.floor(screen.y)-10;y<=Math.ceil(screen.y)+10;y++)for(let x=Math.floor(screen.x)-14;x<=Math.ceil(screen.x)+14;x++){
                    const i=((canvas.clientHeight-1-y)*canvas.clientWidth+x)*4;
                    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
                    if(part==='marker'?(r>170&&g>140&&b<150):(g>100&&b>90&&g>r*1.2&&b>r*1.15))count++;
                }
                results.push({id:entity.id,part,count});
            }
        }
        renderer.dispose();renderer.domElement.remove();return {near:view.camera.near,results};
    })()`);
    console.log('Saved-camera GPU pixel counts:', counts.results);
    assert.ok(counts.results.every(item=>item.count>5),'both group markers and footprints render at the saved camera');
    assert.deepEqual(errors, [], 'no browser or WebGL errors');
    console.log('PASS both group markers and footprints render at the saved camera');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
