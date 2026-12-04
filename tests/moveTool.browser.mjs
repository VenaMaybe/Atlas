// Real pointer tests for the shared Move tool. Run: node tests/moveTool.browser.mjs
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
    await call('Page.navigate', {url:`http://127.0.0.1:${server.address().port}/`});
    await wait(700);
    await evaluate(`window.app=await import('./scripts/map.js');window.THREE=await import('three');window.mapCamera=await import('./scripts/mapCamera.js');
        window.pointInMap=(id,position)=>{const s=app.workspace.getLayout().areas.find(a=>a.id===id).states.map,canvas=document.querySelector('[data-area="'+id+'"] canvas'),r=canvas.getBoundingClientRect(),target=new THREE.Vector3(...s.target),camera=mapCamera.cameraForSettings(s,target);camera.position.fromArray(s.position);camera.zoom=s.zoom;camera.lookAt(target);if(camera.isPerspectiveCamera)camera.aspect=r.width/r.height;else{camera.top=s.viewHeight/2;camera.bottom=-s.viewHeight/2;camera.left=-s.viewHeight*r.width/r.height/2;camera.right=-camera.left;}camera.updateProjectionMatrix();camera.updateMatrixWorld();const p=new THREE.Vector3(position.x,position.y,position.z).project(camera);return{x:r.x+(p.x+1)*r.width/2,y:r.y+(1-p.y)*r.height/2};};
        app.commands.setPlacementType('star');app.commands.placeEntity({x:3,y:2,z:3});window.bodyId=app.selectionState.getIds()[0];window.initialProject=JSON.stringify(app.worldStore.getSnapshot());true`);
    const click = async selector => {
        if (selector.includes('.map-tool-button')) {
            await evaluate(`document.querySelector(${JSON.stringify(selector)}).closest('.workspace-area').querySelector('.area-header').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}))`);
        }
        const r=await bounds(selector),p={x:r.x+r.width/2,y:r.y+r.height/2};
        await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1});await wait(90);
    };
    const bodyPosition=()=>evaluate(`app.worldStore.getEntity(bodyId).position`);
    async function beginMove(id='top',dx=35,dy=20,modifiers=0) {
        const p=await evaluate(`pointInMap('${id}',app.worldStore.getEntity(bodyId).position)`);
        await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1,modifiers});
        const end={x:p.x+dx,y:p.y+dy};
        await mouse('mouseMoved',end,{button:'left',buttons:1,modifiers});await wait(90);return end;
    }
    const release=async p=>{await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1});await wait(100);};
    await click('[data-area="top"] .map-tool-button[aria-label="Move"]');
    await check(`document.querySelectorAll('.map-tool-button[aria-label="Move"][aria-pressed="true"]').length===4`, 'Move is active in every map toolbar');
    // Observe the real per-view render state without exposing production debug globals.
    await evaluate(`window.gridViews={};window.originalBeforeRender=THREE.Scene.prototype.onBeforeRender;
        THREE.Scene.prototype.onBeforeRender=function(renderer,...args){const id=renderer.domElement.dataset.mapArea||renderer.domElement.closest('[data-area]')?.dataset.area;
            this.traverse(node=>{if(id&&node.material?.uniforms?.gridColor)gridViews[id]={radius:node.getWorldScale(new THREE.Vector3()).x,center:node.getWorldPosition(new THREE.Vector3()).toArray()};});
            return originalBeforeRender.call(this,renderer,...args);};true`);
    await wait(80);
    await evaluate(`window.panProject=JSON.stringify(app.worldStore.getSnapshot());window.panSelection=JSON.stringify(app.selectionState.getIds());window.panHistory=JSON.stringify(app.history.getState());true`);
    for(const id of ['map','top','front','right']) {
        const before=await evaluate(`app.workspace.getLayout().areas.find(a=>a.id==='${id}').states.map`);
        const others=await evaluate(`JSON.stringify(app.workspace.getLayout().areas.filter(a=>a.id!=='${id}').map(a=>a.states.map))`);
        const gridBefore=await evaluate(`gridViews['${id}']`);
        await drag('[data-area="'+id+'"] canvas',35,20,'right');
        const after=await evaluate(`app.workspace.getLayout().areas.find(a=>a.id==='${id}').states.map`);
        const gridAfter=await evaluate(`gridViews['${id}']`);
        assert.ok(Math.abs(gridAfter.radius/gridBefore.radius-1)<1e-10,'right drag does not resize the grid fade radius');
        assert.deepEqual(gridAfter.center,gridBefore.center,'right drag leaves the grid center anchored');
        assert.ok(Math.abs(after.position[1]-before.position[1])<1e-10,'right drag preserves camera height');
        assert.ok(Math.abs(after.target[1]-before.target[1])<1e-10,'right drag preserves target height');
        assert.ok(Math.hypot(...after.position.map((v,i)=>v-before.position[i]))>.01,'right drag moves the camera');
        assert.ok(after.position.every((v,i)=>Math.abs((v-after.target[i])-(before.position[i]-before.target[i]))<1e-10),'right drag preserves viewing direction '+JSON.stringify({id,before,after}));
        const otherAfter=await evaluate(`app.workspace.getLayout().areas.filter(a=>a.id!=='${id}').map(a=>a.states.map)`);
        assert.ok(otherAfter.every((state,index)=>['position','target','up'].every(k=>state[k].every((v,i)=>Math.abs(v-JSON.parse(others)[index][k][i])<1e-10))),'right drag affects only its own camera');
        if(id==='map'||id==='top') {
            const anchor=await evaluate(`pointInMap('${id}',{x:${before.target[0]},y:0,z:${before.target[2]}})`);
            const rect=await bounds('[data-area="'+id+'"] canvas');
            assert.ok(Math.abs(anchor.x-rect.x-rect.width/2-35)<.2&&Math.abs(anchor.y-rect.y-rect.height/2-20)<.2,'the grabbed ground point follows the pointer');
        }
    }
    await check(`JSON.stringify(app.worldStore.getSnapshot())===panProject&&JSON.stringify(app.selectionState.getIds())===panSelection&&JSON.stringify(app.history.getState())===panHistory`, 'right drag pans all view types without placing objects or changing selection/history');
    await evaluate(`THREE.Scene.prototype.onBeforeRender=originalBeforeRender;true`);
    // Reset framing so the object-drag checks below use their original pixel scale.
    await evaluate(`app.commands.resetCameras();true`);
    const top=await bounds('[data-area="top"] canvas');
    let end=await beginMove();
    await check(`JSON.stringify(app.worldStore.getSnapshot())===initialProject`, 'dragging previews without writing to the project');
    await mouse('mouseWheel',end,{deltaX:0,deltaY:-40});
    await release(end);
    const moved=await bodyPosition(), span=20/.9, units=span/(await evaluate(`document.querySelector('[data-area="top"] canvas').clientHeight`));
    assert.ok(Math.abs(moved.x-(3+35*units))<1e-8);
    assert.ok(Math.abs(moved.z-(3+20*span/top.height))<1e-8);
    assert.ok(Math.abs(moved.y-(2+20*units))<1e-8);
    await check(`app.selectionState.getIds()[0]===bodyId&&app.history.getState().undo==='move celestial entities'`, 'real dragging and scrolling commit one selected-object move');
    await key('z','KeyZ',2);await wait(100);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===initialProject`, 'one Ctrl-Z restores the whole move and outline');
    await key('Z','KeyZ',10);await wait(100);
    await check(`app.worldStore.getEntity(bodyId).position.y>2`, 'redo restores the committed movement');
    await evaluate(`window.beforeCancel=JSON.stringify(app.worldStore.getSnapshot());true`);
    end=await beginMove();await key('Escape','Escape');await release(end);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeCancel&&app.selectionState.getIds()[0]===bodyId`, 'Escape cancels the drag and preserves selection');
    end=await beginMove();
    await mouse('mousePressed',end,{button:'right',buttons:3,clickCount:1});
    await mouse('mouseReleased',end,{button:'right',buttons:1,clickCount:1});await release(end);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeCancel`, 'right-click cancels without placing another object');
    for(const id of ['front','right','map']) {
        const before=await bodyPosition();
        const state=await evaluate(`app.workspace.getLayout().areas.find(a=>a.id==='${id}').states.map`);
        end=await beginMove(id,25,15);await release(end);
        const after=await bodyPosition();
        const fixed=id==='front'?['z']:id==='right'?['x']:['x','z'];
        for(const axis of fixed) assert.ok(Math.abs(after[axis]-before[axis])<1e-10, `${id} preserves ${axis}`);
        assert.ok(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)>.01);
        await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='${id}').states.map;return s.target.every((v,i)=>Math.abs(v-${JSON.stringify(state.target)}[i])<1e-10)&&s.position.every((v,i)=>Math.abs(v-${JSON.stringify(state.position)}[i])<1e-10);})()`, `${id} moves the body without moving its camera`);
    }
    const ctrlBefore=await bodyPosition(),ctrlCamera=await evaluate(`app.workspace.getLayout().areas.find(a=>a.id==='map').states.map`);
    end=await beginMove('map',25,-15,2);await mouse('mouseWheel',end,{deltaX:0,deltaY:-30,modifiers:2});await release(end);
    const ctrlProjected=await evaluate(`pointInMap('map',app.worldStore.getEntity(bodyId).position)`),ctrlAfter=await bodyPosition();
    assert.ok(Math.abs(ctrlProjected.x-end.x)<.2&&Math.abs(ctrlProjected.y-end.y)<.2,'Ctrl-dragged body follows the pointer');
    assert.ok(ctrlAfter.x!==ctrlBefore.x||ctrlAfter.z!==ctrlBefore.z,'Ctrl overrides height-only body movement');
    await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map;return JSON.stringify(s.position)===${JSON.stringify(JSON.stringify(ctrlCamera.position))}&&JSON.stringify(s.target)===${JSON.stringify(JSON.stringify(ctrlCamera.target))};})()`, 'Ctrl point drag and depth wheel use 3D movement without navigating the main map camera');
    await evaluate(`app.commands.undo();true`);assert.deepEqual(await bodyPosition(),ctrlBefore);
    await evaluate(`app.commands.placeEntity({x:-3,y:-1,z:2});window.secondId=app.selectionState.getIds()[0];app.selectionState.setIds([bodyId,secondId]);window.pairBefore=[app.worldStore.getEntity(bodyId).position,app.worldStore.getEntity(secondId).position];true`);
    end=await beginMove('top',35,20);await release(end);
    await check(`(()=>{const a=app.worldStore.getEntity(bodyId).position,b=app.worldStore.getEntity(secondId).position;return ['x','y','z'].every(k=>Math.abs((b[k]-a[k])-(pairBefore[1][k]-pairBefore[0][k]))<1e-10)&&app.selectionState.getIds().length===2;})()`, 'multi-selection moves as a rigid set');
    await evaluate(`window.beforeSwitch=JSON.stringify(app.worldStore.getSnapshot());true`);
    end=await beginMove();
    await evaluate(`document.querySelector('[data-area="top"] [aria-label="Select / place"]').click()`);
    await release(end);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeSwitch&&document.querySelectorAll('.map-tool-button[aria-label="Select / place"][aria-pressed="true"]').length===4`, 'switching tools cancels an unfinished move across all views');
    await click('[data-area="top"] .map-tool-button[aria-label="Move"]');
    await evaluate(`(()=>{const s=document.querySelector('[data-area="front"] [aria-label="Editor type"]');s.value='add';s.dispatchEvent(new Event('change'));})()`);
    await click('[data-area="front"] [data-placement-type="planet"]');
    await check(`app.commands.getPlacementType()==='planet'&&document.querySelectorAll('.map-tool-button[aria-label="Select / place"][aria-pressed="true"]').length===4`, 'choosing an Add item returns every map to Select/place');
    await click('[data-area="top"] .map-tool-button[aria-label="Move"]');
    await key('v','KeyV');
    await check(`[...document.querySelectorAll('.map-tool-button[aria-label="Select / place"]')].every(button=>button.getAttribute('aria-pressed')==='true')`, 'V switches every map to Select/place');
    await key('m','KeyM');
    await check(`[...document.querySelectorAll('.map-tool-button[aria-label="Move"]')].every(button=>button.getAttribute('aria-pressed')==='true')`, 'M switches every map to Move');
    await key('v','KeyV',2);
    await check(`document.querySelector('[data-area="top"] [aria-label="Move"]').getAttribute('aria-pressed')==='true'`, 'Ctrl-V does not change tools');
    await evaluate(`window.shortcutInput=document.createElement('textarea');document.body.append(shortcutInput);shortcutInput.focus()`);
    await key('v','KeyV');
    await check(`document.querySelector('[data-area="top"] [aria-label="Move"]').getAttribute('aria-pressed')==='true'`, 'typing V does not change tools');
    await evaluate(`shortcutInput.remove();document.querySelector('[data-area="top"] canvas').focus()`);
    const screenshot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(profile,'move-tool.png'),Buffer.from(screenshot.data,'base64'));console.log(path.join(profile,'move-tool.png'));
    assert.deepEqual(errors, [], 'no browser or WebGL errors');
    console.log('PASS no browser or WebGL errors');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
