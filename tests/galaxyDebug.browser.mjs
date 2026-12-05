// Real Chrome integration checks. Run: node tests/galaxyDebug.browser.mjs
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
        setTimeout(() => { if (pending.delete(id)) reject(Error('Timeout: ' + method)); }, 60000).unref();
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

    async function checkVisibility(){
    const visibility=await evaluate(`await (await import('./tests/galaxyRays.fixture.js')).checkVoxelVisibility(app.mapRendering.renderer)`);console.log('Voxel visibility output',JSON.stringify(visibility));
    assert.ok(visibility.full.covered>0&&visibility.first.covered>0&&visibility.first.center[0]>visibility.full.center[0]*1.1,'frozen first-hit voxel remains selected when viewed from behind');
    assert.ok(visibility.whole.covered>0&&visibility.wholeError<.00001,'angled inspection renders the entire selected cube identically to a standalone cube, without banding or holes');
    assert.ok(visibility.translucent.sum<visibility.first.sum*.8&&visibility.translucent.covered>0,'voxel opacity changes actual rendered output');
    assert.ok(visibility.single.covered>0&&visibility.captureSingle.covered>0&&Math.abs(visibility.single.center[0]-visibility.captureSingle.center[0])<.01,'single-sided filtering follows the captured camera rather than the observer');
    }
    if(process.argv.includes('--visibility')){await checkVisibility();assert.deepEqual(errors,[]);console.log('PASS frozen voxel visibility shader');}else{
    const until=async(expression,label)=>{for(let i=0;i<600;i++){if(errors.length)throw Error(JSON.stringify(errors));if(await evaluate(expression))return;await wait(100);}throw Error('Timed out '+label+' '+JSON.stringify(await evaluate('app.galaxyScene.stats()')));};

    await evaluate(`window.p=await import('./scripts/projectData.js');window.fixture=await import('./libraries/galaxy/fixtures.js');window.project=p.emptyProject();project.celestialGroups=fixture.galaxyFixtures(1);project.celestialGroups[0].position={x:0,y:0,z:0};app.galaxyScene.configure({pixelBudget:4096});app.commands.openProject(project);app.selectionState.setIds([project.celestialGroups[0].id]);app.commands.frameSelected();true`);
    const ready=()=>until(`app.galaxyScene.stats().pigment?.views.length===[...document.querySelectorAll('.map-view')].filter(v=>v.clientWidth&&v.clientHeight).length&&app.galaxyScene.stats().pigment.views.every(v=>v.ready&&v.current)&&app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().atlas.queuedUploads===0`,'debug refinement');
    await ready();
    if(process.argv.includes('--settings')){
        await evaluate(`window.settingsProject=JSON.stringify(app.worldStore.getSnapshot());const s=document.querySelector('[data-area="front"] [aria-label="Editor type"]');s.value='renderSettings';s.dispatchEvent(new Event('change'));true`);await ready();
        await check(`document.querySelector('[data-area="front"] .render-settings-editor')&&!document.querySelector('[data-area="front"] [data-render-advanced]').open&&!document.querySelector('[data-area="front"] details[data-render-statistics]').open&&document.querySelector('[data-render-statistics]').textContent.includes('Galaxy images')`,'Render Settings has presets, live statistics and collapsed Advanced controls');
        await evaluate(`const s=document.querySelector('[aria-label="Render quality preset"]');s.value='integrated';s.dispatchEvent(new Event('change'));true`);await ready();
        await check(`app.galaxyScene.settings().pixelBudget===120000&&app.galaxyScene.settings().maxLevel===null&&document.querySelector('[aria-label="Render quality preset"]').value==='integrated'&&app.galaxyScene.stats().pigment.pixels.every(p=>p<=40000)`,'integrated preset applies the shared 120k budget with unlimited depth');
        await evaluate(`const s=document.querySelector('[data-area="right"] [aria-label="Editor type"]');s.value='galaxyTools';s.dispatchEvent(new Event('change'));true`);await ready();
        await check(`document.querySelector('[aria-label="Show streaming galaxy density"]').checked&&!document.querySelector('[aria-label="Show FPS"]').checked&&document.querySelectorAll('[data-map-fps]').length===0`,'debug display defaults retain streaming notices and leave FPS off');
        await evaluate(`window.overlayBakes=app.galaxyScene.stats().cache.started;window.overlayQuality=JSON.stringify(app.galaxyScene.settings());const f=document.querySelector('[aria-label="Show FPS"]');f.checked=true;f.dispatchEvent(new Event('change'));const s=document.querySelector('[aria-label="Show streaming galaxy density"]');s.checked=false;s.dispatchEvent(new Event('change'));true`);await wait(1300);
        await check(`app.galaxyScene.debugDisplay().showFps&&!app.galaxyScene.debugDisplay().showStreaming&&document.querySelectorAll('[data-map-fps]').length===2&&[...document.querySelectorAll('[data-map-fps]')].every(e=>/^\\d+ FPS$/.test(e.textContent)&&getComputedStyle(e).right==='12px'&&getComputedStyle(e).bottom==='12px')&&JSON.stringify(app.galaxyScene.settings())===overlayQuality`,'FPS appears bottom-right in each map and display toggles preserve quality settings');
        await evaluate(`const f=document.querySelector('[aria-label="Show FPS"]');f.checked=false;f.dispatchEvent(new Event('change'));const s=document.querySelector('[aria-label="Show streaming galaxy density"]');s.checked=true;s.dispatchEvent(new Event('change'));true`);
        await check(`document.querySelectorAll('[data-map-fps]').length===0&&app.galaxyScene.debugDisplay().showStreaming`,'turning FPS off removes its badges and streaming notices can be re-enabled');
        await evaluate(`const i=document.querySelector('[data-area="right"] [aria-label="Ray samples"]');i.value='17';i.dispatchEvent(new Event('change'));true`);await ready();await wait(550);
        await check(`document.querySelector('[data-area="front"] [aria-label="Ray samples"]').value==='17'&&document.querySelector('[aria-label="Render quality preset"]').value==='custom'`,'Render Debug edits synchronize with Advanced controls and mark the preset Custom');
        await evaluate(`const i=document.querySelector('[data-area="front"] [aria-label="Maximum LOD subdivision depth"]');i.value='0';i.dispatchEvent(new Event('change'));const u=document.querySelector('[data-area="front"] [aria-label="Pixel budget units"]');u.value='percent';u.dispatchEvent(new Event('change'));const b=document.querySelector('[data-area="front"] [aria-label="Shared pixel budget"]');b.value='100';b.dispatchEvent(new Event('change'));true`);await ready();await wait(550);
        await check(`app.galaxyScene.stats().pigment.views.every(v=>{const c=document.querySelector('[data-area="'+v.area+'"] .map-view canvas');return v.width===c.width&&v.height===c.height;})&&document.querySelector('[data-render-statistics]').textContent.includes('depth-capped')`,'100 percent uses each camera native buffer and reports unmet capped LOD');
        await evaluate(`const b=document.querySelector('[data-area="front"] [aria-label="Shared pixel budget"]');b.value='25';b.dispatchEvent(new Event('change'));true`);await ready();
        await check(`app.galaxyScene.stats().pigment.views.every(v=>{const c=document.querySelector('[data-area="'+v.area+'"] .map-view canvas');return v.width===Math.floor(c.width/2)&&v.height===Math.floor(c.height/2);})`,'25 percent of pixel count produces half native width and height');
        await evaluate(`const b=document.querySelector('[data-area="front"] [aria-label="Shared pixel budget"]');b.value='0';b.dispatchEvent(new Event('change'));true`);
        await check(`app.galaxyScene.settings().pixelBudget===25&&document.querySelector('[data-area="front"] [aria-label="Shared pixel budget"]').value==='25'`,'invalid percentages restore the actual accepted value');
        await evaluate(`const i=document.querySelector('[data-area="front"] [aria-label="Maximum LOD subdivision depth"]');i.value='';i.dispatchEvent(new Event('change'));true`);await ready();await wait(550);
        await check(`app.galaxyScene.settings().maxLevel===null&&document.querySelector('[data-area="right"] [aria-label="Maximum LOD subdivision depth"]').value===''`,'blank depth restores Unlimited in both editors');
        await evaluate(`const i=document.querySelector('[data-area="front"] [aria-label="Maximum LOD subdivision depth"]');i.value='0';i.dispatchEvent(new Event('change'));const s=document.querySelector('[aria-label="Render quality preset"]');s.value='balanced';s.dispatchEvent(new Event('change'));true`);await ready();
        await check(`app.galaxyScene.settings().densityBlocks===1024&&app.galaxyScene.settings().pixelBudget===400000&&app.galaxyScene.settings().maxLevel===null`,'Balanced applies its complete estimated quality profile');
        await evaluate(`const s=document.querySelector('[aria-label="Render quality preset"]');s.value='native';s.dispatchEvent(new Event('change'));true`);await ready();await wait(550);
        await check(`app.galaxyScene.settings().pixelBudgetUnit==='percent'&&app.galaxyScene.settings().pixelBudget===100&&app.galaxyScene.settings().steps===112&&app.galaxyScene.settings().maxLevel===null&&app.galaxyScene.stats().timing.submissionMs>0&&document.querySelector('[data-render-statistics]').textContent.includes('MiB')`,'High uses native resolution and statistics contain completed draw costs and cache storage');
        const screenshot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'render-settings.png'),Buffer.from(screenshot.data,'base64'));
        await check(`JSON.stringify(app.worldStore.getSnapshot())===settingsProject`,'quality controls preserve authored project data');
        assert.deepEqual(errors,[]);console.log('PASS Render Settings',path.join(profile,'render-settings.png'));
    }else{
    await evaluate(`const select=document.querySelector('[data-area="front"] [aria-label="Editor type"]');select.value='galaxyTools';select.dispatchEvent(new Event('change'));window.original=JSON.stringify(app.worldStore.getSnapshot());window.produced=app.galaxyScene.stats().cache.started;true`);
    const selectMode=async mode=>{const mask=({0:0,1:1,2:2,5:4,6:8})[mode]??0;await evaluate(`for(const [bit,label] of [[1,'Sampled LOD colours'],[2,'Resident block boxes'],[4,'Occupied density voxels (Minecraft)'],[8,'Nearest voxels (true size, budgeted)'],[16,'Render rays']]){const input=document.querySelector('[aria-label="Debug: '+label+'"]');if(input.checked!==!!(${mask}&bit)){input.checked=!!(${mask}&bit);input.dispatchEvent(new Event('change'));}}true`);await until(`app.galaxyScene.stats().pigment.views.every(v=>v.current)`,'debug draw');await wait(300);};
    await selectMode(2);
    await check(`document.querySelectorAll('[data-galaxy-debug]').length===3&&document.querySelector('[data-area="top"] [data-galaxy-debug] path')!==null`,'resident blocks appear in every Map View');
    await check(`[...document.querySelectorAll('[data-galaxy-debug]')].every(svg=>svg.querySelectorAll('path').length<=192)&&[...document.querySelectorAll('[data-galaxy-debug] path')].every(p=>!p.getAttribute('d').match(/NaN|Infinity/))`,'projected block boxes are finite and bounded');
    await check(`document.querySelectorAll('fieldset input[type="checkbox"]').length===5&&!!document.querySelector('[aria-label="Maximum LOD subdivision depth"]')&&!document.querySelector('[aria-label="Density debugger"]')`,'debug layers are independent checkboxes with an optional depth cap');
    await selectMode(1);
    await check(`document.querySelectorAll('[data-galaxy-debug] path').length===0&&document.querySelector('[data-galaxy-debug-legend]').textContent.includes('strongest')`,'sampled-LOD mode uses the GPU field with an explicit interpretation');
    const field=await evaluate(`app.galaxyScene.fieldImageSummary('top')`);assert.ok(field.sum.every(Number.isFinite)&&field.sum.some(n=>n>0),'sampled LOD shader produces real colours');
    const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'galaxy-debug-lod.png'),Buffer.from(shot.data,'base64'));
    await selectMode(5);
    await check(`app.galaxyScene.stats().pigment.views.some(v=>v.voxelDebug?.drawn>0)&&app.galaxyScene.stats().pigment.views.every(v=>v.voxelDebug?.drawn===v.voxelDebug?.eligible&&!v.voxelDebug.coarsened&&!v.voxelDebug.limited)&&document.querySelector('[data-galaxy-debug-legend]').textContent.includes('4,096')`,'Minecraft mode draws filled density cubes');
    const cubes=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'galaxy-debug-cubes.png'),Buffer.from(cubes.data,'base64'));
    await check(`!document.querySelector('[aria-label="Voxel display limit"]')&&!!document.querySelector('[aria-label="Nearest voxel budget (1 to 250000)"]')`,'original Minecraft stays uncapped while the new nearest-first mode has its own budget');
    await evaluate(`window.fullCounts=app.galaxyScene.stats().pigment.views.map(v=>v.voxelDebug.eligible);const input=document.querySelector('[aria-label="Nearest voxel budget (1 to 250000)"]');input.value='100';input.dispatchEvent(new Event('change'));true`);
    await selectMode(6);
    await check(`app.galaxyScene.stats().pigment.views.every((v,i)=>v.voxelDebug.drawn===Math.min(100,fullCounts[i])&&v.voxelDebug.eligible===fullCounts[i]&&!v.voxelDebug.coarsened&&v.voxelDebug.nearestFirst&&v.voxelDebug.errorPixels===app.galaxyScene.settings().errorPixels)&&document.querySelector('[data-galaxy-debug-legend]').textContent.includes('farther cells omitted')`,'new nearest-first mode respects its cube budget without changing selected resolution');
    const nearestShot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'galaxy-debug-nearest.png'),Buffer.from(nearestShot.data,'base64'));
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();window.frozenNearest=JSON.stringify(app.galaxyScene.stats().lodCameras);true`);await ready();
    await drag('[data-area="map"] .map-view',60,25);await ready();
    await check(`JSON.stringify(app.galaxyScene.stats().lodCameras)===frozenNearest&&app.galaxyScene.stats().pigment.views.every(v=>v.voxelDebug.drawn<=100&&!v.voxelDebug.coarsened)`,'nearest mode supports observer movement with frozen LOD cameras');
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();true`);await selectMode(5);await ready();
    await check(`app.galaxyScene.stats().pigment.views.every(v=>v.voxelDebug.drawn===v.voxelDebug.eligible&&!v.voxelDebug.nearestFirst)`,'returning to original Minecraft restores its complete uncapped partition');
    await evaluate(`window.lowDensity=app.galaxyScene.stats().pigment.views.map(v=>v.voxelDebug.eligible);app.galaxyScene.configure({debugDensity:1});true`);await until(`app.galaxyScene.stats().pigment.views.every(v=>v.current)`,'density threshold');
    await check(`app.galaxyScene.stats().pigment.views.every((v,i)=>v.voxelDebug.eligible<lowDensity[i])`,'density threshold removes low-density cubes');
    await selectMode(0);
    await check(`document.querySelectorAll('[data-galaxy-debug],[data-galaxy-debug-legend]').length===0&&JSON.stringify(app.worldStore.getSnapshot())===original`,'turning off debug removes overlays and preserves project data');
    await ready();await wait(350);await evaluate(`window.stableProduced=app.galaxyScene.stats().cache.started;true`);await selectMode(2);await ready();await selectMode(0);await ready();
    await check(`app.galaxyScene.stats().cache.started===stableProduced`,'changing debug layers at a fixed settled camera does not bake extra density');
    await evaluate(`app.galaxyScene.configure({debugMode:5,debugDensity:.05});true`);await ready();
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();true`);await ready();
    await check(`app.galaxyScene.stats().lodFrozen&&app.galaxyScene.stats().lodCameras.length===3&&document.querySelector('button[title^="Hold LOD camera"]').textContent==='Unfreeze LOD cameras'`,'freeze captures separate cameras for every Map View');
    await evaluate(`window.frozenCameras=JSON.stringify(app.galaxyScene.stats().lodCameras);window.frozenGeometry=app.galaxyScene.stats().pigment.views.map(v=>v.voxelDebug?.builds);window.frozenProduction=app.galaxyScene.stats().cache.started;app.galaxyScene.startTrace();true`);
    await drag('[data-area="map"] .map-view',130,55);await ready();
    await evaluate(`window.freezeTrace=app.galaxyScene.stopTrace();true`);
    await check(`JSON.stringify(app.galaxyScene.stats().lodCameras)===frozenCameras&&JSON.stringify(app.galaxyScene.stats().pigment.views.map(v=>v.voxelDebug?.builds))===JSON.stringify(frozenGeometry)&&app.galaxyScene.stats().cache.started===frozenProduction`,'observer orbit preserves frozen LOD cameras, cube geometry and density requests');
    await check(`new Set(freezeTrace.frames.filter(f=>f.area==='map').map(f=>f.cameraKey)).size>1&&document.querySelector('[data-galaxy-debug-legend]').textContent.includes('FROZEN')`,'observer camera still moves and redraws while frozen status remains visible');
    const frozenShot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'galaxy-frozen-lod.png'),Buffer.from(frozenShot.data,'base64'));
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();app.galaxyScene.configure({debugMode:0});true`);await ready();
    await check(`!app.galaxyScene.stats().lodFrozen&&app.galaxyScene.stats().lodCameras.length===0&&JSON.stringify(app.worldStore.getSnapshot())===original`,'unfreeze restores live selection without changing project data');
    await evaluate(`window.actual=app.galaxyScene.probeDensity([{x:0,y:0,z:0}]);window.reference=app.galaxyScene.referenceDensity([{x:0,y:0,z:0}]);true`);
    await check(`Math.abs(actual[0]-reference[0])<.003`,'normal GPU density lookup remains unchanged');
    await evaluate(`app.galaxyScene.configure({debugMode:1,maxLevel:0,maxInFlight:2});true`);await until(`app.galaxyScene.stats().pigment.views.every(v=>v.current)`,'depth cap update');
    await check(`app.galaxyScene.stats().inFlightFrames<=2&&app.galaxyScene.settings().maxLevel===0&&app.galaxyScene.stats().pigment.views.some(v=>v.lod.capped>0)`,'root-only cap applies to displayed density even with finer cached pages');
    // Resize real GPU storage through the control, including shrink during queued work.
    await evaluate(`app.galaxyScene.configure({debugMode:0,pixelBudget:4096});true`);
    const setBudget=async budget=>{await evaluate(`const input=document.querySelector('[aria-label="Density block budget (1 to 2048)"]');input.value='${budget}';input.dispatchEvent(new Event('change'));true`);await ready();await wait(600);};
    await setBudget(1024);
    await check(`app.galaxyScene.stats().cache.slots===1024&&app.galaxyScene.stats().cache.resident<=1024&&app.galaxyScene.stats().atlas.bytes>80*1048576&&document.querySelector('[data-galaxy-cache-stats]').textContent.includes('1,024')`,'density budget grows actual atlas capacity and live statistics');
    await evaluate(`window.largeBytes=app.galaxyScene.stats().atlas.bytes;app.galaxyScene.configure({maxLevel:null});true`);
    await setBudget(64);
    await check(`app.galaxyScene.stats().cache.slots===64&&app.galaxyScene.stats().cache.resident<=64&&app.galaxyScene.stats().atlas.bytes<largeBytes&&app.galaxyScene.stats().cache.requestsPerView===16`,'shrinking cancels old production and bounds residency, storage and per-view requests');
    await evaluate(`window.budgetSettings=JSON.stringify(app.galaxyScene.settings());window.rejected=[0,2049,64.5].every(n=>{try{app.galaxyScene.configure({densityBlocks:n});return false;}catch{return true;}});true`);
    await check(`rejected&&JSON.stringify(app.galaxyScene.settings())===budgetSettings&&JSON.stringify(app.worldStore.getSnapshot())===original`,'invalid budgets preserve settings and cache resizing preserves the project');
    await setBudget(512);
    await check(`Math.abs(app.galaxyScene.probeDensity([{x:0,y:0,z:0}])[0]-app.galaxyScene.referenceDensity([{x:0,y:0,z:0}])[0])<.003`,'GPU density lookup remains correct after restoring the default budget');
    await setBudget(1);
    await check(`app.galaxyScene.stats().cache.slots===1&&app.galaxyScene.stats().cache.resident===1`,'one-block cache retains shared root fallback without subdivision');
    await evaluate(`const input=document.querySelector('[aria-label="Shared pixel budget"]');input.value='1';input.dispatchEvent(new Event('change'));true`);await ready();
    await check(`app.galaxyScene.settings().pixelBudget===1&&app.galaxyScene.stats().pigment.pixels.every(n=>n===1)`,'one-pixel budget is accepted and produces minimum one-by-one targets per view');
    await evaluate(`const input=document.querySelector('[aria-label="Shared pixel budget"]');input.value='0';input.dispatchEvent(new Event('change'));true`);
    await check(`document.querySelector('[aria-label="Shared pixel budget"]').value==='1'&&app.galaxyScene.settings().pixelBudget===1`,'rejected pixel input restores the value actually in use');
    await evaluate(`const input=document.querySelector('[aria-label="Density block budget (1 to 2048)"]');input.value='0';input.dispatchEvent(new Event('change'));true`);
    await check(`document.querySelector('[aria-label="Density block budget (1 to 2048)"]').value==='1'&&app.galaxyScene.settings().densityBlocks===1`,'rejected density input restores the value actually in use');
    await evaluate(`app.galaxyScene.configure({densityBlocks:512,pixelBudget:4096,steps:257,debugLayers:2|8|16,debugMode:0});true`);await ready();
    await check(`app.galaxyScene.stats().pigment.views.every(v=>v.nearestVoxels&&v.rays&&v.rays.steps===257&&v.overlay)&&document.querySelectorAll('[data-galaxy-debug] path').length>0`,'boxes, nearest voxels and actual ray overlays render together with 257 samples');
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();true`);await until(`app.galaxyScene.stats().frozenRenders.length===3&&app.galaxyScene.stats().frozenRenders.every(f=>f.draws>0&&f.current)`,'frozen camera renders');
    await evaluate(`window.savedFrozen=app.galaxyScene.stats().frozenRenders.map(({draws,current,...camera})=>camera);window.savedDraws=app.galaxyScene.stats().frozenRenders.map(f=>f.draws);true`);
    await drag('[data-area="map"] .map-view',90,20);await ready();
    await check(`JSON.stringify(app.galaxyScene.stats().frozenRenders.map(({draws,current,...camera})=>camera))===JSON.stringify(savedFrozen)&&document.querySelectorAll('[data-galaxy-frozen-preview]').length===3`,'frozen render cameras retain position, rotation, zoom, projection and captured dimensions while observers move');
    await evaluate(`app.galaxyScene.configure({exposure:2});true`);await until(`app.galaxyScene.stats().frozenRenders.every((f,i)=>f.current&&f.draws>savedDraws[i])`,'live frozen update');
    await check(`app.galaxyScene.stats().pigment.views.every(v=>v.rays)&&app.galaxyScene.stats().frozenRenders.every(f=>f.current)`,'captured cameras continue rendering changed parameters instead of keeping a screenshot');
    await evaluate(`app.galaxyScene.configure({debugCull:true,debugBackfaces:false,debugFirstHit:true,debugOpacity:.35});true`);await ready();
    await check(`app.galaxyScene.stats().pigment.views.every(v=>v.nearestVoxels.visibility.cull&&v.nearestVoxels.visibility.firstHit&&!v.nearestVoxels.visibility.backfaces&&v.nearestVoxels.visibility.opacity===.35&&v.nearestVoxels.visibilityBytes>0)`,'frozen voxel filters and opacity reach every view and create GPU visibility targets');
    await evaluate(`window.visibilityBuilds=app.galaxyScene.stats().pigment.views.map(v=>[v.nearestVoxels.builds,v.nearestVoxels.selectionBuilds]);true`);await drag('[data-area="map"] .map-view',45,10);await ready();
    await check(`app.galaxyScene.stats().pigment.views.every((v,i)=>v.nearestVoxels.builds===visibilityBuilds[i][0]&&v.nearestVoxels.selectionBuilds===visibilityBuilds[i][1])`,'observer motion preserves frozen-camera voxel selection and visibility');
    const raysShot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,'galaxy-debug-rays-frozen.png'),Buffer.from(raysShot.data,'base64'));
    await evaluate(`document.querySelector('button[title^="Hold LOD camera"]').click();app.galaxyScene.configure({debugLayers:0});true`);await ready();
    await check(`app.galaxyScene.stats().frozenRenders.length===0&&document.querySelectorAll('[data-galaxy-frozen-preview]').length===0&&app.galaxyScene.stats().pigment.views.every(v=>!v.overlay&&!v.rays&&!v.nearestVoxels)`,'unfreezing and disabling layers releases frozen images and overlays');
    await check(`app.galaxyScene.stats().settings.debugCull&&app.galaxyScene.stats().pigment.views.every(v=>!v.nearestVoxels)`,'visibility settings retain preferences after unfreeze without retaining voxel resources');
    await checkVisibility();
    const counts=await evaluate(`(await import('./tests/galaxyRays.fixture.js')).checkRayCounts(app.mapRendering.renderer)`);assert.ok(counts.every(c=>c.error<.0001),'shader integrates all requested samples, including arbitrary counts beyond the old 176 limit');console.log('PASS arbitrary shader ray counts',JSON.stringify(counts));
    assert.deepEqual(errors,[],'no shader or worker errors');console.log(path.join(profile,'galaxy-debug-lod.png'));
    }
    }
}finally{
    ws?.close();chrome.kill();server.closeAllConnections();server.close();
    await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),wait(2000)]);
    if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('starmap-workspace-'))throw Error('Unsafe debug profile cleanup');
    await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
