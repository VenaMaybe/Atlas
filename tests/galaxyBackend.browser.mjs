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
    await evaluate(`window.THREE=await import('three');window.p=await import('./scripts/projectData.js');window.project=p.emptyProject();window.fixture=await import('./libraries/galaxy/fixtures.js');project.celestialGroups=fixture.galaxyFixtures(1);project.celestialGroups[0].position={x:0,y:0,z:0};app.commands.openProject(project);app.selectionState.setIds([project.celestialGroups[0].id]);app.commands.frameSelected();true`);
    const ready=()=>until(`app.galaxyScene.stats().pigment?.views.length===[...document.querySelectorAll('.map-view')].filter(v=>v.clientWidth&&v.clientHeight).length&&app.galaxyScene.stats().pigment.views.every(v=>v.ready&&v.current)&&app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().atlas.queuedUploads===0`,'bounded refinement');
    await ready();await wait(500);
    await evaluate(`window.points=[{x:0,y:0,z:0},{x:15000,y:500,z:5000},{x:32000,y:0,z:-12000},{x:1e7,y:0,z:0}];window.actual=app.galaxyScene.probeDensity(points);window.reference=app.galaxyScene.referenceDensity(points);true`);
    await check(`Math.max(...actual.map((n,i)=>Math.abs(n-reference[i])))<.003`,'actual GPU indirection matches independent CPU brick reconstruction');
    const cases=[];
    for(const count of [1,8,128,1024]){
        await evaluate(`project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(${count},{prefix:'case-${count}'});app.commands.openProject(project);app.selectionState.setIds(project.celestialGroups.map(g=>g.id));app.commands.frameSelected();true`);
        await ready();await wait(300);await evaluate('app.galaxyScene.startTrace();true');
        await drag('[data-area="top"] canvas',30,10,'middle');await wait(200);
        const entry=await evaluate(`({count:${count},stats:app.galaxyScene.stats(),trace:app.galaxyScene.stopTrace()})`);cases.push(entry);console.log('CASE',count,JSON.stringify(entry.stats,(k,v)=>k==='instances'?undefined:v));
        assert.ok(entry.stats.cache.resident<=512);assert.ok(entry.stats.atlas.bytes<=50e6);assert.equal(entry.stats.galaxies,count);assert.equal(entry.stats.definitions,1);
    }
    // Thousands of unresolved contributions share the field channels; symbols are independent.
    await evaluate(`project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(1024,{fieldUnitLy:1000,prefix:'far'});app.commands.openProject(project);app.selectionState.setIds(project.celestialGroups.map(g=>g.id));app.commands.frameSelected();app.galaxyScene.configure({symbols:true});true`);
    await ready();await check(`app.galaxyScene.stats().pigment.views.some(v=>v.far>500)&&document.querySelectorAll('[data-galaxy-symbols] ellipse').length>1000`,'unresolved sources retain contributions and independent ellipse symbols');
    const farResources=await evaluate('app.galaxyScene.stats()');
    const farFull=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);
    await evaluate(`window.farOriginal=app.worldStore.getSnapshot();window.half=structuredClone(farOriginal);half.celestialGroups=half.celestialGroups.slice(0,512);app.worldStore.restoreSnapshot(half);true`);await ready();
    const farHalf=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);
    assert.ok(Math.abs(farFull.sum[0]/farHalf.sum[0]-2)<.02,'distant contributions add before material');
    await evaluate(`window.phase=app.worldStore.getSnapshot();phase.celestialGroups.forEach(g=>g.position.x+=100);app.worldStore.restoreSnapshot(phase);true`);await ready();
    const farShift=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);
    assert.ok(Math.abs(farShift.sum[0]/farHalf.sum[0]-1)<.02,'subpixel phase does not lose collective signal');
    console.log('PASS actual GPU far signal adds and survives subpixel translation');
    await evaluate(`window.emitting=app.worldStore.getSnapshot();emitting.celestialGroups.forEach(g=>{g.galaxy.version=2;g.galaxy.emissivity=1;});app.worldStore.restoreSnapshot(emitting);true`);await ready();
    const farEmission=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);
    await evaluate(`window.mixed=app.worldStore.getSnapshot();mixed.celestialGroups.push(...fixture.galaxyFixtures(8,{prefix:'near-mixed'}));app.worldStore.restoreSnapshot(mixed);true`);await ready();
    const mixedEmission=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);
    assert.ok(farEmission.sum[1]>0&&Math.abs(mixedEmission.sum[1]/farEmission.sum[1]-1)<.02,'crowded near fields retain distant emission');console.log('PASS mixed near/far fields retain unresolved emission');
    await evaluate(`project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(1024,{variants:1024,prefix:'distinct'});app.commands.openProject(project);app.selectionState.setIds(project.celestialGroups.map(g=>g.id));app.commands.frameSelected();app.galaxyScene.configure({symbols:false});true`);await ready();
    const distinct=await evaluate('app.galaxyScene.stats()');assert.equal(distinct.definitions,1024);assert.ok(distinct.cache.resident<=512);assert.ok(distinct.pigment.views.every(v=>v.current));console.log('PASS 1024 distinct recipes reach current bounded world caches');
    await evaluate(`window.worldPoints=project.celestialGroups.slice(0,32).map(g=>g.position);window.worldActual=app.galaxyScene.probeDensity(worldPoints);window.worldReference=app.galaxyScene.referenceDensity(worldPoints);true`);
    await check(`Math.max(...worldActual.map((n,i)=>Math.abs(n-worldReference[i])))<.003`,'actual GPU shared-world samples match independent reconstruction');
    // Temporary tools edit the same authoritative project and shared undo stack.
    await evaluate(`project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(1,{prefix:'tools'});project.celestialGroups[0].position={x:0,y:0,z:0};app.commands.openProject(project);app.selectionState.setIds([project.celestialGroups[0].id]);app.commands.frameSelected();const select=document.querySelector('[data-area="front"] [aria-label="Editor type"]');select.value='galaxyTools';select.dispatchEvent(new Event('change'));true`);await ready();
    await evaluate(`window.toolClick=text=>[...document.querySelectorAll('[data-area="front"] button')].find(b=>b.textContent===text).click();toolClick('Read selected recipe');window.recipe=JSON.parse(document.querySelector('[aria-label="Selected galaxy recipe JSON"]').value);recipe.version=2;const component=recipe.field.components[0];component.kind='curve';component.id='arm';component.groupId='arm-group';component.parameters=[0,0,0,0];component.curve={closed:false,points:[[-.5,0,0],[0,.05,.2],[.5,0,0]].map(position=>({position,width:.08,thickness:.04,strength:1}))};recipe.field.components=[component];recipe.groups=[{id:'arm-group',parentId:null,center:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}];recipe.operators=[{id:'void',owner:null,frame:'group',channel:'stellar',kind:'carve',position:[0,0,0],radius:.05,amount:.1,seed:42,frequency:8,octaves:6,roughness:.5,referenceLength:1}];recipe.emissivity=.01;document.querySelector('[aria-label="Selected galaxy recipe JSON"]').value=JSON.stringify(recipe);toolClick('Apply recipe JSON');app.commands.frameSelected();true`);await ready();
    await check(`app.worldStore.getEntity('tools-0').galaxy.field.components[0].groupId==='arm-group'&&app.worldStore.getEntity('tools-0').galaxy.operators[0].kind==='carve'`,'Galaxy Tools Test applies nested curve/operators through the real project');
    await evaluate(`window.beforeInvalid=JSON.stringify(app.worldStore.getSnapshot());recipe.operators[0].owner='missing';document.querySelector('[aria-label="Selected galaxy recipe JSON"]').value=JSON.stringify(recipe);toolClick('Apply recipe JSON');true`);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeInvalid`,'invalid tool JSON leaves the project unchanged');
    await evaluate(`toolClick('Undo');true`);await check(`app.worldStore.getEntity('tools-0').galaxy.version===1`,'tool edit undoes as one world operation');await evaluate(`toolClick('Redo');true`);await ready();
    await check(`p.parseProject(p.serializeProject(app.worldStore.getSnapshot())).celestialGroups[0].galaxy.operators.length===1`,'groups and operators survive ordinary project JSON');
    await evaluate(`const select=document.querySelector('[data-area="front"] [aria-label="Editor type"]');select.value='map';select.dispatchEvent(new Event('change'));window.inside=app.workspace.getLayout();const state=inside.areas.find(a=>a.id==='map').states.map;Object.assign(state,{direction:'free',projection:'perspective',position:[0,100,0],target:[1000,100,0],zoom:1});app.workspace.load(inside);true`);await ready();
    await check(`app.galaxyScene.fieldImageSummary('map').sum.every(Number.isFinite)&&app.galaxyScene.fieldImageSummary('map').sum[0]>0`,'inside-volume perspective rays produce finite field signal');
    await evaluate(`app.commands.editEntity('tools-0',{position:{x:0,y:5000000,z:0}});window.column=app.workspace.getLayout();Object.assign(column.areas.find(a=>a.id==='top').states.map,{direction:'top',projection:'orthographic',position:[0,1000,0],target:[0,0,0],viewHeight:150000,zoom:1});app.workspace.load(column);true`);await ready();
    await check(`app.galaxyScene.fieldImageSummary('top').sum[0]>0`,'orthographic field columns include support behind the camera');
    const device=await evaluate(`(()=>{const gl=app.mapRendering.renderer.getContext(),d=gl.getExtension('WEBGL_debug_renderer_info');return {renderer:d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),gpuTimers:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')};})()`);
    const report={device,cases,distinct,energy:{farFull,farHalf,farShift,farEmission,mixedEmission},far:farResources,finalResources:await evaluate('app.galaxyScene.stats()'),notes:'Real main-map windows; CPU submissions, GPU queries and fence observations are separate. Four cameras; bounded caches; identical recipes deliberately deduplicate. This is not a benchmark of 1024 distinct edited recipes. Timing traces follow a five-step real middle-button pan, then 200 ms wait. No display scanout claim.'};
    const artifact=path.join(root,'test/galaxy-atlas/benchmarks/sparse-backend.json');await fs.writeFile(artifact,JSON.stringify(report,(k,v)=>k==='instances'?undefined:v,2)+'\n');console.log(artifact);
    const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'sparse.png'),Buffer.from(shot.data,'base64'));console.log(path.join(profile,'sparse.png'));
    assert.deepEqual(errors,[],'no shader/worker errors');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
