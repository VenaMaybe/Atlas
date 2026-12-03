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
    const homeAll=async()=>{await evaluate(`app.commands.resetCameras();true`);await wait(150);};
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`document.querySelectorAll('.map-view canvas').length===4`)) break; await wait(100); }
    await wait(300);
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`document.querySelectorAll('.workspace-area').length===4&&app.workspace.getLayout().areas.every(a=>a.editor==='map')`, 'four windows use the same map editor type');
    await check(`!document.querySelector('.yaml-panel')&&!document.querySelector('.lab-toolbar')&&document.documentElement.scrollWidth<=innerWidth`, 'map fills the page without the demo or legacy panels');
    await check(`document.querySelectorAll('.area-header .map-camera-header').length===4&&document.querySelectorAll('.map-axis-gizmo').length===4&&[...document.querySelectorAll('.area-header')].every(e=>e.getBoundingClientRect().height===22)`, 'camera dropdowns fit in the existing header, with no extra toolbar row');
    await evaluate(`window.cameraState=id=>app.workspace.getLayout().areas.find(a=>a.id===id).states.map;window.beforeFront=cameraState('front');window.beforeTop=cameraState('top');window.beforeRight=cameraState('right')`);
    await drag('[data-map-view="front"] canvas', 35, 25);
    await check(`cameraState('front').target[0]!==beforeFront.target[0]&&cameraState('front').target[1]!==beforeFront.target[1]&&Math.abs(cameraState('front').target[2]-beforeFront.target[2])<1e-10`, 'front view pans in X/Y');
    await check(`(()=>{const s=cameraState('top');return ['position','target','up'].every(k=>s[k].every((v,i)=>Math.abs(v-beforeTop[k][i])<1e-10))&&s.zoom===beforeTop.zoom&&s.viewHeight===beforeTop.viewHeight;})()`, 'front pan does not move the top camera');
    await drag('[data-map-view="right"] canvas', 35, 25);
    await check(`cameraState('right').target[1]!==beforeRight.target[1]&&cameraState('right').target[2]!==beforeRight.target[2]&&Math.abs(cameraState('right').target[0]-beforeRight.target[0])<1e-10`, 'right view pans in Z/Y');
    await drag('[data-map-view="top"] canvas', 35, 25, 'middle');
    await check(`cameraState('top').target[0]!==beforeTop.target[0]&&cameraState('top').target[2]!==beforeTop.target[2]`, 'top view pans in X/Z');
    await evaluate(`window.before3d=cameraState('map')`);
    await drag('[data-map-view="free"] canvas', 50, 20);
    await check(`JSON.stringify(cameraState('map').position)!==JSON.stringify(before3d.position)`, 'free perspective map orbits');
    await drag('[data-map-view="top"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===1&&app.selectionState.getIds().length===1`, 'placing in a map updates the shared world and selection');
    await drag('[data-map-view="right"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===2`, 'right view placement works on its Z/Y plane');
    await evaluate(`window.sideEntityId=app.selectionState.getIds()[0];app.selectionState.clear()`);
    await drag('[data-map-view="right"] canvas', 0, 0);
    await check(`app.selectionState.getIds()[0]===sideEntityId`, 'side view selects the visible body while ground footprints are hidden edge-on');
    await key('z', 'KeyZ', 2); await wait(100);
    await check(`app.worldStore.getEntities().length===1&&app.workspace.getLayout().areas.length===4`, 'Ctrl-Z undoes world edits independently of the workspace layout');
    // Exercise the actual themed popup, then change direction through the gizmo.
    const click = async selector => {
        const r = await bounds(selector), p = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        await mouse('mouseMoved', p); await mouse('mousePressed', p, {button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased', p, {button:'left',buttons:0,clickCount:1}); await wait(90);
    };
    await evaluate(`window.originalCanvas=document.querySelector('[data-area="top"] canvas');window.originalSelection=JSON.stringify(app.selectionState.getIds())`);
    await click('[data-area="top"] .map-camera-header .workspace-dropdown-trigger');
    await check(`document.querySelectorAll('.workspace-dropdown-menu [role="option"]').length===4`, 'header direction dropdown opens a themed popup');
    await evaluate(`document.querySelector('.workspace-dropdown-menu [role="option"]').click()`);
    await click('[data-area="top"] .map-reverse-view');
    await check(`cameraState('top').reverse&&document.querySelector('[data-area="top"] [aria-label="View direction"] option:checked').text==='Bottom'`, 'reverse button updates both camera and direction label');
    await click('[data-area="top"] .map-axis-gizmo [aria-label="Front view"] circle');
    await check(`cameraState('top').direction==='front'&&!cameraState('top').reverse&&document.querySelector('[data-area="top"] canvas')===originalCanvas&&JSON.stringify(app.selectionState.getIds())===originalSelection`, 'gizmo changes direction without replacing the canvas or deselecting objects');
    await evaluate(`document.querySelector('[data-area="right"] .map-axis-gizmo [aria-label="Left view"]').focus()`);
    await key('Enter', 'Enter');
    await check(`cameraState('right').direction==='right'&&cameraState('right').reverse&&document.querySelector('[data-area="right"] [aria-label="View direction"] option:checked').text==='Left'`, 'negative gizmo axes support keyboard activation and update the header');
    await evaluate(`window.chooseProjection=(id,value)=>{const s=document.querySelector('[data-area="'+id+'"] [aria-label="Projection"]');s.value=value;s.dispatchEvent(new Event('change'));};chooseProjection('top','perspective')`);
    await check(`cameraState('top').projection==='perspective'&&document.querySelector('[data-area="top"] canvas')===originalCanvas`, 'projection switches on the same canvas');
    await evaluate(`window.alignedBefore=cameraState('top');`);
    await drag('[data-area="top"] canvas', 30, 20, 'middle');
    await check(`cameraState('top').direction==='front'&&JSON.stringify(cameraState('top').target)!==JSON.stringify(alignedBefore.target)`, 'middle drag pans an aligned perspective camera without changing its direction label');
    await evaluate(`window.alignedBefore=cameraState('top');`);
    await drag('[data-area="top"] canvas', 45, 20);
    await check(`cameraState('top').direction==='free'&&JSON.stringify(cameraState('top').position)!==JSON.stringify(alignedBefore.position)&&document.querySelector('[data-area="top"] [aria-label="View direction"]').value==='free'`, 'perspective left drag orbits immediately and updates the direction to Free orbit');
    await evaluate(`(()=>{const s=document.querySelector('[data-area="top"] [aria-label="View direction"]');s.value='top';s.dispatchEvent(new Event('change'));window.overheadBefore=cameraState('top');})()`);
    await check(`cameraState('top').direction==='top'&&cameraState('top').up.join(',')==='0,1,0'`, 'overhead perspective retains its named direction with a world-Y orbit basis');
    await drag('[data-area="top"] canvas', 45, 0);
    await check(`(()=>{const a=overheadBefore,b=cameraState('top'),radius=Math.hypot(...a.position.map((v,i)=>v-a.target[i]));return Math.abs((b.position[1]-b.target[1])-(a.position[1]-a.target[1]))/radius<1e-10})()`, 'horizontal perspective rotation preserves altitude above the ground after switching from Top');
    await drag('[data-area="top"] canvas', 20, -30);
    await check(`cameraState('top').direction==='free'&&cameraState('top').up.join(',')==='0,1,0'`, 'orbiting away from Top keeps world Y vertical');
    await evaluate(`chooseProjection('map','orthographic');window.orthoBefore=cameraState('map').position`);
    await drag('[data-area="map"] canvas', 30, 20);
    await check(`cameraState('map').projection==='orthographic'&&JSON.stringify(cameraState('map').position)!==JSON.stringify(orthoBefore)`, 'free orbit also works with an orthographic lens');
    await evaluate(`chooseProjection('map','perspective')`);
    await evaluate(`window.entitiesBefore=JSON.stringify(app.worldStore.getSnapshot());window.selectionBefore=JSON.stringify(app.selectionState.getIds());app.workspace.split('map','x')`);
    await wait(150);
    await check(`document.querySelectorAll('.map-view canvas').length===5&&document.querySelectorAll('.map-camera-header').length===5&&JSON.stringify(app.worldStore.getSnapshot())===entitiesBefore&&JSON.stringify(app.selectionState.getIds())===selectionBefore`, 'splitting duplicates camera settings and header controls without changing world state');
    await evaluate(`app.workspace.undo()`); await wait(150);
    await check(`document.querySelectorAll('.map-view canvas').length===4&&document.querySelectorAll('.map-camera-header').length===4&&JSON.stringify(app.worldStore.getSnapshot())===entitiesBefore`, 'workspace undo disposes extra controls and retains world data');
    await evaluate(`app.workspace.maximize('front')`); await wait(120);
    await check(`document.querySelector('[data-area="front"] canvas').clientWidth>innerWidth*0.9`, 'maximizing resizes the real map canvas');
    await evaluate(`app.workspace.maximize('front')`); await wait(120);
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'map-workspace.png'), Buffer.from(screenshot.data, 'base64'));
    console.log(path.join(profile, 'map-workspace.png'));
    await wait(250);
    const staleUp = await call('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{const key='starmap.map-workspace.v2',text=localStorage.getItem(key);if(text){const layout=JSON.parse(text);layout.areas.find(a=>a.id==='top').states.map.up=[0,0,-1];localStorage.setItem(key,JSON.stringify(layout));}})()` });
    await call('Page.reload'); await wait(600);
    await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: staleUp.identifier });
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`app.workspace.getLayout().areas.length===4&&app.workspace.getLayout().areas.find(a=>a.id==='top').states.map.direction==='free'&&app.workspace.getLayout().areas.find(a=>a.id==='top').states.map.projection==='perspective'`, 'reload restores each window direction, projection and camera preferences');
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='top').states.map.up.join(',')==='0,1,0'`, 'reload repairs the Z-up orbit basis from previously saved camera settings');
    // Space restores actual defaults, rather than whichever pan/orbit was loaded last.
    await evaluate(`window.cameraDefaults=await import('./scripts/mapCamera.js');window.THREE=await import('three');window.defaultCamerasMatch=()=>app.workspace.getLayout().areas.every(area=>{const s=area.states.map,target=app.editingContext.getOrigin(),expected=cameraDefaults.cameraForSettings(s,target,undefined,20/0.9*app.editingContext.gridScale),actual=new THREE.Vector3(...s.position);return (expected.isOrthographicCamera?actual.clone().sub(target).normalize().distanceTo(expected.position.clone().sub(target).normalize())<1e-5:actual.distanceTo(expected.position)/expected.position.distanceTo(target)<1e-5)&&new THREE.Vector3(...s.target).distanceTo(target)<1e-10&&s.zoom===1&&Math.abs(s.viewHeight/(20/0.9*app.editingContext.gridScale)-1)<1e-10});true`);
    await evaluate(`document.querySelector('[data-area="map"] canvas').focus()`);
    await homeAll();
    await check(`defaultCamerasMatch()`, 'Session reset restores default angle, target, zoom and lens framing after reload');
    const wheelCanvas = await bounds('[data-area="right"] canvas');
    await mouse('mouseMoved', {x:wheelCanvas.x+wheelCanvas.width*0.7,y:wheelCanvas.y+wheelCanvas.height*0.6});
    await mouse('mouseWheel', {x:wheelCanvas.x+wheelCanvas.width*0.7,y:wheelCanvas.y+wheelCanvas.height*0.6}, {deltaX:0,deltaY:-250});
    await drag('[data-area="map"] canvas', 45, 25);
    await check(`!defaultCamerasMatch()`, 'zooming and orbiting move away from the reset defaults');
    await homeAll();
    await check(`defaultCamerasMatch()&&app.workspace.getLayout().areas.find(a=>a.id==='right').states.map.reverse`, 'repeated session reset restores defaults while preserving each view mode and reverse direction');
    await evaluate(`window.pointFrameBefore=app.workspace.getLayout();window.pointFrameOrigin=app.editingContext.getOrigin().toArray();window.pointFrameGrid=app.editingContext.gridSpacing;app.commands.setPlacementType('star');app.commands.placeEntity({x:20000,y:50,z:-10000});window.framePointId=app.selectionState.getIds()[0];document.querySelector('[data-area="map"] canvas').focus();true`);
    await key('f','KeyF');await wait(150);
    await check(`app.workspace.getLayout().areas.every(a=>{const before=pointFrameBefore.areas.find(b=>b.id===a.id).states.map,s=a.states.map;return s.viewHeight===before.viewHeight&&s.zoom===before.zoom&&new THREE.Vector3(...s.target).distanceTo(new THREE.Vector3(20000,50,-10000))<1e-8;})&&app.editingContext.getOrigin().toArray().join()===pointFrameOrigin.join()&&app.editingContext.gridSpacing===pointFrameGrid`, 'framing one ordinary object preserves zoom, lens span and the Space reset baseline');
    await homeAll();
    await check(`defaultCamerasMatch()`, 'Session reset after single-object framing restores the original default cameras');
    await evaluate(`app.selectionState.setIds([framePointId]);app.commands.deleteSelected();true`);
    await evaluate(`app.commands.setPlacementType('star');app.commands.placeEntity({x:10000,y:50,z:-1000});window.resetA=app.selectionState.getIds()[0];app.commands.placeEntity({x:20000,y:500,z:1000});window.resetB=app.selectionState.getIds()[0];app.selectionState.setIds([resetA,resetB]);document.querySelector('[data-area="map"] canvas').focus();true`);
    await key('f','KeyF');await wait(150);
    await evaluate(`window.fitted=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map;window.unaffected=JSON.stringify(app.workspace.getLayout().areas.filter(a=>a.id!=='map').map(a=>a.states.map));window.unaffectedCamerasMatch=()=>{const current=app.workspace.getLayout().areas.filter(a=>a.id!=='map').map(a=>a.states.map);return JSON.parse(unaffected).every((before,i)=>Object.entries(before).every(([key,value])=>Array.isArray(value)?value.every((n,j)=>Math.abs(n-current[i][key][j])<1e-8):value===current[i][key]));};window.editingBeforeReset=JSON.stringify([app.editingContext.getOrigin().toArray(),app.editingContext.gridSpacing]);true`);
    await drag('[data-area="map"] canvas',35,15);
    await drag('[data-area="map"] canvas',20,10,'middle');
    const zoomRect=await bounds('[data-area="map"] canvas');
    await mouse('mouseWheel',{x:zoomRect.x+zoomRect.width/2,y:zoomRect.y+zoomRect.height/2},{deltaX:0,deltaY:-200});await wait(150);
    await evaluate(`window.resetTarget=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map.target;document.querySelector('[data-area="map"] canvas').focus();true`);
    await check(`new THREE.Vector3(...resetTarget).distanceTo(new THREE.Vector3(...fitted.target))>1`, 'panning actually moves away from the remembered frame center');
    await key(' ','Space');await wait(150);
    await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map,expected=cameraDefaults.cameraForSettings(s,new THREE.Vector3(...fitted.target),undefined,fitted.resetSpan);return new THREE.Vector3(...s.target).distanceTo(new THREE.Vector3(...fitted.target))<1e-8&&new THREE.Vector3(...s.position).distanceTo(expected.position)/fitted.resetSpan<1e-5&&s.zoom===1&&s.viewHeight===fitted.resetSpan;})()&&unaffectedCamerasMatch()`, 'Space recenters on the remembered framed position and restores its default angle and scale in only the invoked view');
    await drag('[data-area="map"] canvas',45,20);
    await evaluate(`window.homeDirection=(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map;return new THREE.Vector3(...s.position).sub(new THREE.Vector3(...s.target)).normalize().toArray();})();true`);
    await key(' ','Space',8);await wait(150);
    await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='map').states.map,target=app.editingContext.getOrigin(),offset=new THREE.Vector3(...s.position).sub(target),expected=cameraDefaults.cameraForSettings(s,target,undefined,20/.9*app.editingContext.gridScale);return new THREE.Vector3(...s.target).distanceTo(target)<1e-8&&offset.clone().normalize().distanceTo(new THREE.Vector3(...homeDirection))<1e-8&&Math.abs(offset.length()/expected.position.distanceTo(target)-1)<1e-8;})()&&unaffectedCamerasMatch()&&JSON.stringify([app.editingContext.getOrigin().toArray(),app.editingContext.gridSpacing])===editingBeforeReset`, 'Shift-Space returns the invoked view home at default scale while preserving rotation, the editing frame and other cameras');
    await evaluate(`app.selectionState.setIds([resetA,resetB]);app.commands.deleteSelected();true`);await homeAll();
    // Palette windows share the placement choice and use the existing world/history.
    await click('[data-area="front"] .area-tab[aria-selected="true"]');
    await check(`[...document.querySelectorAll('.workspace-dropdown-menu [role="option"]')].some(e=>e.textContent.includes('Add'))`, 'Add is available beside Map view in the editor menu');
    await evaluate(`[...document.querySelectorAll('.workspace-dropdown-menu [role="option"]')].find(e=>e.textContent.includes('Add')).click()`);
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='front').editor==='add'&&document.querySelectorAll('[data-area="front"] .add-object').length===9`, 'Add window offers all nine placement types');
    await evaluate(`window.chooseEditor=(id,value)=>{const s=document.querySelector('[data-area="'+id+'"] [aria-label="Editor type"]');s.value=value;s.dispatchEvent(new Event('change'));};chooseEditor('right','add');window.countBeforeStar=app.worldStore.getEntities().length`);
    await click('[data-area="front"] [data-placement-type="star"]');
    await check(`document.querySelectorAll('.add-object[aria-pressed="true"]').length===2&&app.worldStore.getEntities().length===countBeforeStar`, 'choosing Star synchronizes palettes without creating an object');
    await drag('[data-area="top"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===countBeforeStar+1&&app.worldStore.getEntity(app.selectionState.getIds()[0]).type==='star'`, 'palette choice creates a real star through right-click placement');
    await key('z', 'KeyZ', 2);
    await check(`app.worldStore.getEntities().length===countBeforeStar`, 'star placement is undoable');
    await key('Z', 'KeyZ', 10);
    await check(`app.worldStore.getEntities().length===countBeforeStar+1&&app.worldStore.getEntity(app.selectionState.getIds()[0]).type==='star'`, 'star placement is redoable');
    await evaluate(`window.dropPaletteItem=type=>{const tile=document.querySelector('[data-area="front"] [data-placement-type="'+type+'"]'),canvas=document.querySelector('[data-area="top"] canvas'),r=canvas.getBoundingClientRect(),transfer=new DataTransfer();tile.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));canvas.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:r.x+r.width*.7,clientY:r.y+r.height*.6}));canvas.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:r.x+r.width*.7,clientY:r.y+r.height*.6}));};dropPaletteItem('star')`);
    await check(`app.worldStore.getEntities().length===countBeforeStar+2&&app.worldStore.getEntity(app.selectionState.getIds()[0]).type==='star'&&!document.querySelector('.map-drop-target')`, 'dragging the Star tile onto a map places and selects a star');
    await key('z', 'KeyZ', 2);
    await check(`app.worldStore.getEntities().length===countBeforeStar+1`, 'palette drop uses the same undo history');
    await drag('[data-area="top"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===countBeforeStar+2`, 'placing a star keeps Star available for repeated placement');
    for (const type of ['celestialGroup', 'planet', 'moon', 'brownDwarf', 'smallBody', 'label', 'other']) {
        await click(`[data-area="front"] [data-placement-type="${type}"]`);
        await check(`document.querySelectorAll('.add-object[data-placement-type="${type}"][aria-pressed="true"]').length===2`, `${type} choice synchronizes across palettes`);
        await drag('[data-area="top"] canvas', 0, 0, 'right');
        const expected = type === 'celestialGroup' ? "entity.kind==='celestialGroup'&&entity.type==='stellarSystem'" : `entity.kind==='celestialObject'&&entity.type==='${type}'`;
        await check(`(()=>{const entity=app.worldStore.getEntity(app.selectionState.getIds()[0]);return ${expected};})()`, `${type} supports right-click placement`);
        await evaluate(`dropPaletteItem('${type}')`);
        await check(`(()=>{const entity=app.worldStore.getEntity(app.selectionState.getIds()[0]);return ${expected};})()`, `${type} supports palette drop`);
        await key('z', 'KeyZ', 2);
        await key('z', 'KeyZ', 2);
        await check(`app.worldStore.getEntities().length===countBeforeStar+2`, `${type} placements undo cleanly`);
    }
    await evaluate(`chooseEditor('right','map')`);
    await wait(250);
    const paletteScreenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'map-add-window.png'), Buffer.from(paletteScreenshot.data, 'base64'));
    console.log(path.join(profile, 'map-add-window.png'));
    await call('Page.reload'); await wait(600);
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='front').editor==='add'&&!!document.querySelector('[data-area="front"] .add-object')`, 'workspace reload remembers the Add window');
    await evaluate(`chooseEditor=(id,value)=>{const s=document.querySelector('[data-area="'+id+'"] [aria-label="Editor type"]');s.value=value;s.dispatchEvent(new Event('change'));};chooseEditor('front','map')`);
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='front').states.map.direction==='front'`, 'switching back from Add retains the map camera');
    // Reload now retains the linked project; start this independent YAML workflow explicitly.
    await evaluate(`app.commands.openProject((await import('./scripts/projectData.js')).emptyProject());app.commands.setPlacementType('celestialGroup');true`);
    await evaluate(`chooseEditor('front','yaml');window.yamlPanel=document.querySelector('[data-area="front"] .yaml-panel');window.yamlInput=yamlPanel.querySelector('[data-yaml-element="yaml-input"]');window.yamlAce=ace.edit(yamlInput);true`);
    await wait(150);
    await check(`!!yamlPanel&&yamlPanel.querySelector('.yaml-toolbar .yaml-actions').children.length===7&&yamlInput.clientHeight>100&&yamlPanel.querySelector('.yaml-status-bar').getBoundingClientRect().bottom<=yamlPanel.getBoundingClientRect().bottom+1`, 'YAML window mounts the existing editor, toolbar and footer within its area');
    const outline = 'Locations:\n    - name: Window Star\n      type: [Star, Main]\n    - name: Unplaced Moon\n      type: [Moon]\n';
    await evaluate(`yamlAce.setValue(${JSON.stringify(outline)},-1)`); await wait(500);
    await check(`app.worldStore.getEntities().length===2&&app.worldStore.getEntities().some(e=>e.name==='Window Star'&&e.type==='star')&&app.worldStore.getEntities().some(e=>e.name==='Unplaced Moon'&&!e.placed)`, 'typing in the YAML window updates the shared scene without inventing placement');
    await drag('[data-area="top"] canvas', 0, 0, 'right');
    await check(`app.worldStore.getEntities().length===3&&yamlAce.getValue().includes('Unnamed celestialGroup')`, 'map placement updates the same YAML document');
    await evaluate(`yamlAce.focus()`); await key('z','KeyZ',2); await wait(100);
    await check(`app.worldStore.getEntities().length===2&&!yamlAce.getValue().includes('Unnamed celestialGroup')`, 'YAML editor undo restores map and outline together');
    await evaluate(`app.workspace.split('front','x')`); await wait(150);
    await check(`document.querySelectorAll('.yaml-workspace-editor .yaml-panel').length===2&&new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size===document.querySelectorAll('[id]').length`, 'splitting YAML creates a second editor with unique element IDs');
    await evaluate(`(()=>{const column=yamlAce.session.getLine(1).indexOf('Window Star');yamlAce.session.replace({start:{row:1,column},end:{row:1,column:column+11}},'Shared Star');})()`); await wait(500);
    await check(`[...document.querySelectorAll('.yaml-workspace-editor [data-yaml-element="yaml-input"]')].every(e=>ace.edit(e).getValue().includes('Shared Star'))&&app.worldStore.getEntities().some(e=>e.name==='Shared Star')`, 'both YAML windows edit one shared document');
    await evaluate(`window.beforeInvalid=JSON.stringify(app.worldStore.getSnapshot());yamlAce.setValue('Locations: [',-1)`); await wait(500);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeInvalid&&[...document.querySelectorAll('.yaml-workspace-editor [data-yaml-element="yaml-scene-status"]')].every(e=>e.textContent.includes('Scene paused'))`, 'invalid YAML preserves the last valid scene in both windows');
    await check(`(()=>{try{app.commands.placeEntity({x:5,y:0,z:5});return false;}catch{return JSON.stringify(app.worldStore.getSnapshot())===beforeInvalid;}})()`, 'invalid YAML blocks map edits atomically');
    await evaluate(`yamlAce.focus()`); await key('z','KeyZ',2); await wait(100);
    await check(`yamlAce.getValue().includes('Shared Star')&&!app.yamlDocument.hasDraft()`, 'Ctrl-Z discards an invalid YAML draft');
    await evaluate(`app.workspace.undo()`); await wait(120);
    await check(`document.querySelectorAll('.yaml-workspace-editor .yaml-panel').length===1&&app.worldStore.getEntities().length===2`, 'closing a duplicate YAML window retains the shared document and scene');
    await evaluate(`window.yamlPanel=document.querySelector('[data-area="front"] .yaml-panel');window.yamlInput=yamlPanel.querySelector('[data-yaml-element="yaml-input"]');window.yamlAce=ace.edit(yamlInput);true`);
    await click('[data-area="front"] [data-yaml-action="validate"]');
    await check(`!yamlPanel.querySelector('[data-yaml-element="yaml-validation"]').hidden&&ace.edit(yamlPanel.querySelector('[data-yaml-element="yaml-output"]')).getValue()==='YAML is Valid'`, 'the existing YAML validation tool works in a workspace window');
    await click('[data-area="front"] [data-yaml-action="close-validation"]');
    await click('[data-area="front"] [data-yaml-action="fullscreen"]');
    await check(`app.workspace.getLayout().maximized==='front'&&yamlInput.clientWidth>innerWidth*.9`, 'YAML fullscreen uses workspace maximization');
    await click('[data-area="front"] [data-yaml-action="fullscreen"]');
    await check(`app.workspace.getLayout().maximized===null`, 'YAML fullscreen restores the workspace');
    const yamlScreenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'map-yaml-window.png'), Buffer.from(yamlScreenshot.data, 'base64'));
    console.log(path.join(profile, 'map-yaml-window.png'));
    await evaluate(`chooseEditor('front','map');window.retainedYAML=app.yamlDocument.getState().text;chooseEditor('front','yaml')`);
    await check(`ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]')).getValue()===retainedYAML`, 'switching window types retains the shared YAML document');
    await wait(250); await call('Page.reload'); await wait(600);
    await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`app.workspace.getLayout().areas.find(a=>a.id==='front').editor==='yaml'&&!!document.querySelector('[data-area="front"] .yaml-panel')`, 'reload restores the YAML editor window type');
    // Real Shift-click selection and group navigation share the same toolbar/keyboard commands.
    await evaluate(`window.THREE=await import('three');
        for(const [label,value] of [['Projection','orthographic'],['View direction','top']]){const s=document.querySelector('[data-area="top"] [aria-label="'+label+'"]');s.value=value;s.dispatchEvent(new Event('change'));}
        app.commands.home();app.commands.resetCameras();
        window.outer=app.worldStore.addCelestialGroup('Outer navigation group',{x:-6,y:0,z:-4},'galaxy',null,'association');
        window.peer=app.worldStore.addCelestialGroup('Peer navigation group',{x:6,y:0,z:-4},'galaxy',null,'association');
        window.topPoint=position=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map,r=document.querySelector('[data-area="top"] canvas').getBoundingClientRect(),h=s.viewHeight,camera=new THREE.OrthographicCamera(-h*r.width/r.height/2,h*r.width/r.height/2,h/2,-h/2,.001,1e9);camera.position.fromArray(s.position);camera.up.fromArray(s.up);camera.zoom=s.zoom;camera.lookAt(new THREE.Vector3(...s.target));camera.updateProjectionMatrix();camera.updateMatrixWorld();const p=new THREE.Vector3(position.x,position.y,position.z).project(camera);return{x:r.x+(p.x+1)*r.width/2,y:r.y+(1-p.y)*r.height/2};};true`);
    await wait(120);
    const clickEntity = async (name, shift = false) => {
        const p=await evaluate(`topPoint(${name}.position)`),modifiers=shift?8:0;
        await mouse('mouseMoved',p,{modifiers});
        await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1,modifiers});
        await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1,modifiers});await wait(90);
    };
    await clickEntity('outer');await clickEntity('peer',true);
    await check(`app.selectionState.getIds().length===2&&app.selectionState.getIds().includes(outer.id)&&app.selectionState.getIds().includes(peer.id)&&document.querySelector('[data-area="top"] [aria-label="Enter group"]').disabled&&document.querySelector('[data-area="top"] [aria-label="Exit group"]').disabled`, 'Shift-click builds a multi-selection and group controls disable for multiple selections/root');
    await clickEntity('peer',true);
    await check(`app.selectionState.getIds().length===1&&app.selectionState.getIds()[0]===outer.id&&!document.querySelector('[data-area="top"] [aria-label="Enter group"]').disabled`, 'Shift-click toggles an object off and enables Enter for one group');
    await evaluate(`window.inner=app.worldStore.addCelestialGroup('Inner navigation group',{x:-5,y:0,z:-4},'galaxy',outer.id,'association');document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('c','KeyC',2);await wait(80);
    await check(`app.editingContext.focusGroupId===null`, 'Ctrl-C does not enter a group');
    await key('c','KeyC');await wait(100);
    await check(`app.editingContext.focusGroupId===outer.id&&!document.querySelector('[data-area="top"] [aria-label="Exit group"]').disabled&&document.querySelector('[data-area="top"] [aria-label="Enter group"]').disabled`, 'C enters the selected group and updates toolbar availability');
    await evaluate(`ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]')).focus();true`);
    await key('x','KeyX');await wait(80);
    await check(`app.editingContext.focusGroupId===outer.id`, 'Typing X in YAML does not leave a group');
    await evaluate(`app.selectionState.setIds([inner.id]);document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('c','KeyC');await wait(100);
    await check(`app.editingContext.focusGroupId===inner.id`, 'C enters a nested group');
    await key('x','KeyX');await wait(100);
    await check(`app.editingContext.focusGroupId===outer.id`, 'X leaves for the containing group');
    await key('x','KeyX');await wait(100);
    await check(`app.editingContext.focusGroupId===null&&document.querySelector('[data-area="top"] [aria-label="Exit group"]').disabled`, 'X returns to the root and disables Exit');
    await evaluate(`app.selectionState.setIds([outer.id]);document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('m','KeyM');
    await click('[data-area="top"] [aria-label="Enter group"]');
    await check(`app.editingContext.focusGroupId===outer.id&&document.querySelector('[data-area="top"] [aria-label="Move"]').getAttribute('aria-pressed')==='true'&&document.activeElement===document.querySelector('[data-area="top"] canvas')`, 'Enter toolbar action navigates without changing the active tool and returns focus to the map');
    const groupScreenshot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(profile,'map-group-navigation.png'),Buffer.from(groupScreenshot.data,'base64'));console.log(path.join(profile,'map-group-navigation.png'));
    await click('[data-area="top"] [aria-label="Exit group"]');
    await check(`await(async()=>{const {createCoordinateResolver}=await import('./scripts/celestialScene.js'),resolver=createCoordinateResolver(app.worldStore.getSnapshot());return app.editingContext.focusGroupId===null&&resolver.positionOf(outer.id).x===-6&&resolver.positionOf(inner.id).x===-5;})()`, 'Exit toolbar action returns to the root without changing world positions');
    // Inspect the first rendered frames after a real ly/AU context jump, including label opacity.
    await evaluate(`window.gridSamples=[];window.beforeGridRender=THREE.Scene.prototype.onBeforeRender;
        THREE.Scene.prototype.onBeforeRender=function(renderer,...args){
            const area=renderer.domElement.dataset.mapArea||renderer.domElement.closest('[data-area]')?.dataset.area;
            this.traverse(node=>{if(area==='top'&&node.material?.uniforms?.scaleBlend)gridSamples.push({space:app.editingContext.spaceId,blend:node.material.uniforms.scaleBlend.value,unit:node.userData.rulerUnit,zeroLabels:node.children.filter(child=>child.visible&&child.material?.map&&child.material.opacity===0).length});});
            return beforeGridRender.call(this,renderer,...args);};
        window.localGroup=app.worldStore.addCelestialGroup('Local AU group',{x:0,y:0,z:0});app.selectionState.setIds([localGroup.id]);app.commands.enterSelectedGroup();true`);
    await wait(80);
    await check(`gridSamples.length>0&&gridSamples.every(sample=>sample.unit==='au'&&sample.blend===1&&sample.zeroLabels===0)`, 'Entering an AU group renders the new grid and numbers immediately without stale crossfades');
    await evaluate(`gridSamples.length=0;app.commands.leaveCelestialGroup();true`);
    for (let i=0;i<40;i++) { if (await evaluate(`gridSamples.length>0`)) break; await wait(25); }
    await check(`gridSamples.length>0&&gridSamples.every(sample=>sample.unit==='ly'&&sample.blend===1&&sample.zeroLabels===0)`, 'Exiting to light years renders a complete grid from the first frame');
    await evaluate(`THREE.Scene.prototype.onBeforeRender=beforeGridRender;true`);
    await check(`(()=>{const toolbar=document.querySelector('[data-area="top"] .map-tool-toolbar'),gap=toolbar.querySelector('.map-tool-gap'),r=gap.getBoundingClientRect(),groups=toolbar.querySelectorAll('.map-tool-group');return groups.length===2&&groups[0].children.length===3&&groups[1].children.length===2&&getComputedStyle(toolbar).backgroundColor==='rgba(0, 0, 0, 0)'&&r.height===8&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===document.querySelector('[data-area="top"] canvas');})()`, 'Two toolbar blocks have separate backgrounds with the map visible and clickable through their gap');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/legacy.html` });
    for (let i = 0; i < 100; i++) { if (await evaluate(`document.querySelectorAll('#placer-container canvas,#map-container canvas').length===2`)) break; await wait(100); }
    await check(`document.querySelectorAll('#placer-container canvas,#map-container canvas').length===2&&!!document.querySelector('.yaml-panel')`, 'previous interface remains available on the legacy page');
    await evaluate(`ace.edit(document.getElementById('yaml-input')).setValue(${JSON.stringify(outline)},-1)`); await wait(500);
    await check(`document.getElementById('yaml-scene-status').textContent==='Scene is up to date.'&&document.getElementById('unplaced-list').textContent.includes('Unplaced Moon')`, 'legacy YAML still synchronizes with the scene and unplaced list');
    assert.deepEqual(errors, [], 'no browser or WebGL errors');
    console.log('PASS no browser or WebGL errors');
} finally { ws?.close(); chrome.kill(); server.closeAllConnections(); server.close(); }
