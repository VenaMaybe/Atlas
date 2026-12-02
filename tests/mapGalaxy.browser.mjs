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

    const until=async(expression,label)=>{for(let i=0;i<600;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Timed out: '+label+' '+JSON.stringify(await evaluate('app.galaxyScene.stats()')));};
    const settled=async()=>{await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');await until(`app.galaxyScene.stats().pigment?.prepared&&[...document.querySelectorAll('.map-view:not([hidden])')].every(v=>v.dataset.galaxyState==='ready')`,'galaxy images');};
    const click=async selector=>{const r=await bounds(selector),p={x:r.x+r.width/2,y:r.y+r.height/2};await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1});await wait(80);};
    const shot=async name=>{const out=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(profile,name),Buffer.from(out.data,'base64'));console.log(path.join(profile,name));};
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:profile});
    await evaluate(`window.THREE=await import('three');window.projectModule=await import('./scripts/projectData.js');window.fieldModule=await import('./scripts/galaxyField.js');window.localField=await import('./libraries/galaxy/field.js');window.cameraModule=await import('./scripts/mapCamera.js');
        window.chooseEditor=(id,type)=>{const select=document.querySelector('[data-area="'+id+'"] [aria-label="Editor type"]');select.value=type;select.dispatchEvent(new Event('change'));};chooseEditor('front','add');true`);
    await click('[data-area="front"] [data-placement-type="galaxy"]');
    await check(`app.worldStore.getEntities().length===0&&document.querySelector('[data-placement-type="galaxy"]').getAttribute('aria-pressed')==='true'`,'Add chooses Galaxy without creating records');
    await drag('[data-area="top"] canvas',0,0,'right');
    await evaluate(`window.aId=app.selectionState.getIds()[0];window.beforeFrame=projectModule.serializeProject(app.worldStore.getSnapshot());window.frameOrigin=app.editingContext.getOrigin().toArray();window.frameSpacing=app.editingContext.gridSpacing;document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('f','KeyF');await wait(150);
    await check(`app.worldStore.getEntity(aId).type==='galaxy'&&app.worldStore.getEntity(aId).galaxy.field.components.length===3&&projectModule.serializeProject(app.worldStore.getSnapshot())===beforeFrame&&app.workspace.getLayout().areas.find(a=>a.id==='top').states.map.viewHeight>100000`,'right-click creates a template group atomically and F frames physical extents without changing data');
    await check(`app.editingContext.getOrigin().toArray().join()===frameOrigin.join()&&app.editingContext.gridSpacing===frameSpacing`, 'F preserves the editing origin and grid scale used by Space');
    await evaluate(`window.framedTop=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map;true`);
    await key(' ', 'Space', 2);await wait(150);
    await check(`app.workspace.getLayout().maximized==='top'&&app.workspace.getLayout().areas.find(a=>a.id==='top').states.map.viewHeight===framedTop.viewHeight`, 'Ctrl-Space maximizes the framed camera without invoking Space reset');
    await key(' ','Space');await wait(150);
    await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map;return s.viewHeight===framedTop.resetSpan&&new THREE.Vector3(...s.target).distanceTo(new THREE.Vector3(...framedTop.target))<1e-8;})()`, 'Space while maximized retains the galaxy framing scale and current target');
    await key(' ', 'Space',8);await wait(150);
    await evaluate(`window.resetCamera=(s)=>cameraModule.cameraForSettings(s,new THREE.Vector3(...frameOrigin),undefined,20/0.9*app.editingContext.gridScale);window.isDefaultCamera=s=>{const expected=resetCamera(s);return new THREE.Vector3(...s.target).distanceTo(new THREE.Vector3(...frameOrigin))<1e-9&&new THREE.Vector3(...s.position).distanceTo(expected.position)/expected.position.distanceTo(new THREE.Vector3(...frameOrigin))<1e-5&&s.zoom===1&&Math.abs(s.viewHeight/(20/0.9*app.editingContext.gridScale)-1)<1e-9;};true`);
    await check(`isDefaultCamera(app.workspace.getLayout().areas.find(a=>a.id==='top').states.map)&&app.editingContext.gridSpacing===frameSpacing`, 'Shift-Space while maximized returns to the original editing frame and scale after F');
    await key(' ', 'Space', 2);await wait(150);
    await check(`app.workspace.getLayout().maximized===null&&app.workspace.getLayout().areas.find(a=>a.id==='right').states.map.viewHeight>100000`, 'restoring the workspace retains hidden cameras instead of resetting them');
    for(const id of ['top','front','right','map']){await evaluate(`document.querySelector('[data-area="${id}"] canvas').focus()`);await key(' ','Space',8);}await wait(150);
    await check(`app.workspace.getLayout().areas.every(a=>isDefaultCamera(a.states.map))`, 'Shift-Space resets each invoked camera to its editing-frame baseline');
    await evaluate(`document.querySelector('[data-area="top"] canvas').focus();true`);await key('f','KeyF');await wait(150);
    await evaluate(`window.dropGalaxy=()=>{const tile=document.querySelector('[data-area="front"] [data-placement-type="galaxy"]'),canvas=document.querySelector('[data-area="top"] canvas'),r=canvas.getBoundingClientRect(),transfer=new DataTransfer();tile.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));canvas.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:r.x+r.width*.67,clientY:r.y+r.height*.57}));canvas.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:r.x+r.width*.67,clientY:r.y+r.height*.57}));};dropGalaxy();window.bId=app.selectionState.getIds()[0];chooseEditor('front','map');app.selectionState.setIds([aId,bId]);app.commands.frameSelected();true`);
    await settled();
    await check(`aId!==bId&&app.worldStore.getEntities().length===2&&app.galaxyScene.stats().galaxies===2&&app.galaxyScene.stats().definitions===1&&app.galaxyScene.stats().caches[0].published===1&&mapGpuCanvases.length===1`,'palette drop adds a second real galaxy; identical intrinsic density is baked once across all cameras');
    await check(`app.galaxyScene.stats().pigment.images===4&&app.galaxyScene.stats().pigment.pixels.every(n=>n>250000&&n<=300000)`,'all four cameras render a high-resolution cached-density image');
    const initialResources=await evaluate('app.galaxyScene.stats()');
    await shot('map-two-galaxies.png');
    // A CPU trilinear reference uses only eight canonical voxel samples per source.
    // It measures world composition independently of the shader, including R8 filtering.
    await evaluate(`window.cachedReference=(point,preview=null)=>{let total=0;for(const g of fieldModule.resolveGalaxies(app.worldStore.getSnapshot(),preview)){
        const p=fieldModule.worldToGalaxy(g,point),size=[128,48,128],extent=g.bounds.max.map((n,i)=>n-g.bounds.min[i]);
        if(p.some((n,i)=>n<g.bounds.min[i]||n>g.bounds.max[i]))continue;
        const t=p.map((n,i)=>(n-g.bounds.min[i])/extent[i]*size[i]-.5),base=t.map(Math.floor),f=t.map((n,i)=>n-base[i]),footprint=Math.max(...extent.map((n,i)=>n/size[i]));let value=0;
        for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){const corner=[x,y,z],q=base.map((n,i)=>g.bounds.min[i]+(Math.max(0,Math.min(size[i]-1,n+corner[i]))+.5)/size[i]*extent[i]);
            value+=Math.round(localField.sampleField(g.definition.field,q,footprint)*255)/255*corner.reduce((weight,n,i)=>weight*(n?f[i]:1-f[i]),1);}
        total+=value;}return Math.min(1,total);};
        window.probePoints=fieldModule.resolveGalaxies(app.worldStore.getSnapshot()).flatMap(g=>[[0,0,0],[.33,.025,.1],[.65,-.03,-.3],[.1,.2,.5],[1.2,0,0]].map(p=>fieldModule.galaxyToWorld(g,p)));
        window.probeError=Math.max(...app.galaxyScene.probeDensity(probePoints).map((n,i)=>Math.abs(n-cachedReference(probePoints[i]))));true`);
    await check(`probeError<.007`,'actual GPU world-density samples match CPU cache reconstruction across overlapping supports');
    await evaluate(`window.variant=structuredClone(app.worldStore.getEntity(bId).galaxy);variant.rotation=[.2,.4,-.3];variant.fieldUnitLy=32000;variant.field.seed=73;app.commands.editEntity(bId,{galaxy:variant});true`);await settled();
    await evaluate(`probePoints=fieldModule.resolveGalaxies(app.worldStore.getSnapshot()).flatMap(g=>[[0,0,0],[.33,.025,.1],[.65,-.03,-.3],[.1,.2,.5]].map(p=>fieldModule.galaxyToWorld(g,p)));window.transformedError=Math.max(...app.galaxyScene.probeDensity(probePoints).map((n,i)=>Math.abs(n-cachedReference(probePoints[i]))));true`);
    await check(`transformedError<.007&&app.galaxyScene.stats().definitions===2&&app.galaxyScene.stats().caches.every(c=>c.started===1)`,'distinct seeds, physical scales and rotations match the GPU world query while preserving the unchanged cache');
    await evaluate(`window.stateRenderer=app.mapRendering.renderer;window.stateTarget=new THREE.WebGLRenderTarget(20,20);stateRenderer.setRenderTarget(stateTarget);stateRenderer.setViewport(2,3,11,13);stateRenderer.setScissor(1,4,9,8);stateRenderer.setScissorTest(true);stateRenderer.setClearColor('#314159',.4);stateRenderer.autoClear=true;app.galaxyScene.probeDensity(probePoints);window.stateRestored=stateRenderer.getRenderTarget()===stateTarget&&stateRenderer.getViewport(new THREE.Vector4()).toArray().join()===[2,3,11,13].join()&&stateRenderer.getScissor(new THREE.Vector4()).toArray().join()===[1,4,9,8].join()&&stateRenderer.getScissorTest()&&stateRenderer.getClearColor(new THREE.Color()).getHexString()==='314159'&&stateRenderer.getClearAlpha()===.4&&stateRenderer.autoClear;stateRenderer.setRenderTarget(null);stateRenderer.setScissorTest(false);stateTarget.dispose();true`);
    await check(`stateRestored`,'world-density diagnostics restore the caller framebuffer, viewport, scissor, clear color and auto-clear');

    await evaluate(`window.bakeCount=app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0);app.commands.setPlacementType('star');app.commands.placeEntity({x:-20000,y:3000,z:0});window.starId=app.selectionState.getIds()[0];app.commands.editEntity(starId,{name:'Authored star'});true`);await wait(200);
    await check(`app.worldStore.getEntity(starId).type==='star'&&app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0)===bakeCount`,'authored stars share the scene without regenerating galaxy density');
    await evaluate(`window.pointInMap=(id,position)=>{const s=app.workspace.getLayout().areas.find(a=>a.id===id).states.map,canvas=document.querySelector('[data-area="'+id+'"] canvas'),r=canvas.getBoundingClientRect(),target=new THREE.Vector3(...s.target),camera=cameraModule.cameraForSettings(s,target);camera.position.fromArray(s.position);camera.zoom=s.zoom;camera.lookAt(target);if(camera.isPerspectiveCamera)camera.aspect=r.width/r.height;else{camera.top=s.viewHeight/2;camera.bottom=-s.viewHeight/2;camera.left=-s.viewHeight*r.width/r.height/2;camera.right=-camera.left;}camera.updateProjectionMatrix();camera.updateMatrixWorld();const p=new THREE.Vector3(position.x,position.y,position.z).project(camera);return{x:r.x+(p.x+1)*r.width/2,y:r.y+(1-p.y)*r.height/2};};
        app.selectionState.setIds([aId]);window.beforeMove=JSON.stringify(app.worldStore.getSnapshot());window.originA={...app.worldStore.getEntity(aId).position};app.galaxyScene.startTrace();document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('m','KeyM');
    const startPoint=await evaluate(`pointInMap('top',app.worldStore.getEntity(aId).position)`);
    await mouse('mouseMoved',startPoint);await mouse('mousePressed',startPoint,{button:'left',buttons:1,clickCount:1});
    for(let i=1;i<=24;i++){await mouse('mouseMoved',{x:startPoint.x+150*i/24,y:startPoint.y+30*i/24},{button:'left',buttons:1});await wait(20);}
    await wait(150);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeMove&&app.galaxyScene.stats().instances.find(g=>g.id===aId).position.x!==originA.x`,'real center dragging updates shared density transforms while keeping the project transaction uncommitted');
    await evaluate(`window.previewMap=new Map(app.galaxyScene.stats().instances.map(g=>[g.id,g.position]));window.previewPoints=[originA,previewMap.get(aId),{x:previewMap.get(aId).x+10000,y:0,z:previewMap.get(aId).z}];window.previewError=Math.max(...app.galaxyScene.probeDensity(previewPoints).map((n,i)=>Math.abs(n-cachedReference(previewPoints[i],previewMap))));true`);
    await check(`previewError<.007&&app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0)===bakeCount&&app.galaxyScene.stats().pigment.pixels.every(n=>n>250000)`,'current drag density leaves no old-position trails and retains the settled pixel budget without rebaking');
    await mouse('mouseReleased',{x:startPoint.x+150,y:startPoint.y+30},{button:'left',buttons:0,clickCount:1});await wait(200);
    const dragTrace=await evaluate(`app.galaxyScene.stopTrace()`);
    await check(`app.history.getState().undo==='move celestial entities'&&app.worldStore.getEntity(aId).position.x!==originA.x`,'release commits the whole galaxy move as one existing history operation');
    await key('z','KeyZ',2);await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeMove`,'one undo restores the center, recipe and YAML together');
    await key('Z','KeyZ',10);await wait(150);
    const cancelStart=await evaluate(`pointInMap('top',app.worldStore.getEntity(aId).position)`);
    await evaluate(`window.beforeCancel=JSON.stringify(app.worldStore.getSnapshot());true`);
    await mouse('mouseMoved',cancelStart);await mouse('mousePressed',cancelStart,{button:'left',buttons:1,clickCount:1});await mouse('mouseMoved',{x:cancelStart.x-30,y:cancelStart.y-10},{button:'left',buttons:1});await key('Escape','Escape');await mouse('mouseReleased',cancelStart,{button:'left',buttons:0,clickCount:1});await wait(200);
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeCancel&&JSON.stringify(app.galaxyScene.stats().instances.find(g=>g.id===aId).position)===JSON.stringify(app.worldStore.getEntity(aId).position)`,'Escape restores both the center and its density preview');
    // Overlap, ordering and distant supports all use the actual GPU lookup.
    await evaluate(`window.pa=app.worldStore.getEntity(aId).position;window.pb=app.worldStore.getEntity(bId).position;app.commands.moveEntities([bId],{x:pa.x-pb.x,y:pa.y-pb.y,z:pa.z-pb.z});true`);await wait(250);
    await check(`app.galaxyScene.probeDensity([pa])[0]>.99`,'coincident template cores clamp the combined density rather than stacking galaxy pictures');
    await evaluate(`window.orderBefore=app.galaxyScene.probeDensity(probePoints);window.reordered=app.worldStore.getSnapshot();reordered.celestialGroups.reverse();app.worldStore.restoreSnapshot(reordered);true`);await wait(150);
    await check(`JSON.stringify(app.galaxyScene.probeDensity(probePoints))===JSON.stringify(orderBefore)`,'group ordering does not change GPU density');
    await evaluate(`window.far={x:1e9,y:0,z:-1e9};window.bpos=app.worldStore.getEntity(bId).position;app.commands.moveEntities([bId],{x:far.x-bpos.x,y:far.y-bpos.y,z:far.z-bpos.z});true`);await wait(200);
    await check(`app.galaxyScene.probeDensity([far])[0]>.6&&app.galaxyScene.stats().densityBytes===1572864&&app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0)===bakeCount`,'distant galaxies retain bounded shared contribution caches and precision without a universe-sized texture');
    // Exercise actual project download and the main page's file picker, not a second save format.
    await evaluate(`document.querySelector('[data-area="top"] canvas').focus();true`);await key('s','KeyS',2);
    let savedPath;
    for(let i=0;i<100;i++){const files=await fs.readdir(profile);const name=files.find(n=>n.endsWith('.json')&&!n.includes('Preferences'));if(name){savedPath=path.join(profile,name);break;}await wait(100);}
    assert.ok(savedPath,'project file downloaded');const saved=JSON.parse(await fs.readFile(savedPath,'utf8'));assert.equal(saved.version,4);assert.equal(saved.celestialGroups.filter(g=>g.galaxy).length,2);
    await evaluate(`app.selectionState.setIds([aId]);app.commands.deleteSelected();true`);await wait(100);
    await check(`!app.worldStore.getEntity(aId)&&app.galaxyScene.stats().galaxies===1`,'deleting a galaxy removes its density with the center');
    await evaluate(`app.commands.undo();true`);await check(`app.worldStore.getEntity(aId).galaxy&&app.galaxyScene.stats().galaxies===2`,'undo restores the complete galaxy definition');
    await evaluate(`window.oldPickerClick=document.querySelector('#open-map-project').click;window.pickerOpened=false;document.querySelector('#open-map-project').click=()=>pickerOpened=true;document.querySelector('[data-area="top"] canvas').focus();true`);await key('o','KeyO',2);
    await check(`pickerOpened`,'Ctrl-O opens the project picker from Map View');
    await evaluate(`document.querySelector('#open-map-project').click=oldPickerClick;true`);
    const dom=await call('DOM.getDocument');const picker=await call('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#open-map-project'});await call('DOM.setFileInputFiles',{nodeId:picker.nodeId,files:[savedPath]});
    await until(`app.worldStore.getSnapshot().celestialGroups.length===2&&app.history.getState().undo===null`,'project file open');
    await check(`app.worldStore.getEntity(aId).galaxy.field.components.length===3&&app.worldStore.getEntity(bId).position.x===1e9`,'downloaded project reopens with both recipes, IDs and physical coordinates');
    await evaluate(`chooseEditor('front','yaml');window.yaml=ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]'));window.recipeBefore=JSON.stringify(app.worldStore.getEntity(aId).galaxy);const binding=app.worldStore.getSnapshot().sceneBindings.find(b=>b.id===aId),lines=yaml.getValue().split('\\n'),rows=lines.flatMap((line,row)=>/^\\s*- name:/.test(line)?[row]:[]),row=rows[binding.path[0]],column=lines[row].indexOf('Unnamed galaxy');yaml.selection.setRange({start:{row,column},end:{row,column:column+'Unnamed galaxy'.length}});yaml.insert('Renamed galaxy');true`);await until(`app.worldStore.getEntity(aId).name==='Renamed galaxy'`,'YAML rename publication');
    await check(`app.worldStore.getEntity(aId).name==='Renamed galaxy'&&JSON.stringify(app.worldStore.getEntity(aId).galaxy)===recipeBefore&&!yaml.getValue().includes('fieldUnitLy')`,'ordinary YAML renaming preserves the full structured recipe without polluting the outline');
    await evaluate(`chooseEditor('front','map');app.selectionState.setIds([aId]);app.commands.frameSelected();true`);await settled();
    await evaluate(`window.stableBakes=app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0);window.stablePigment=app.galaxyScene.stats().pigment.draws;true`);await wait(250);
    await check(`app.galaxyScene.stats().pigment.draws===stablePigment`,'animated ordinary scene overlays reuse per-camera pigment images');
    await drag('[data-area="top"] canvas',30,10,'middle');
    await check(`app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0)===stableBakes`,'camera navigation redraws pigment without baking density');
    await evaluate(`window.cameraSelect=(label,value)=>{const s=document.querySelector('[data-area="top"] [aria-label="'+label+'"]');s.value=value;s.dispatchEvent(new Event('change'));};cameraSelect('Projection','perspective');true`);await wait(150);
    await drag('[data-area="top"] canvas',20,10);await evaluate(`cameraSelect('Projection','orthographic');true`);await wait(150);
    await evaluate(`app.workspace.split('map','x');true`);await wait(200);
    await check(`mapGpuCanvases.length===1&&app.mapRendering.stats().surfaces===5&&app.galaxyScene.stats().definitions===2`,'split views retain a single GPU context and shared density resources');
    await evaluate(`app.workspace.undo();app.workspace.maximize('top');true`);await wait(200);
    await check(`app.galaxyScene.stats().pigment.images===1&&app.galaxyScene.stats().densityBytes===1572864`,'maximizing releases hidden pigment targets while retaining shared density');
    await evaluate(`app.workspace.maximize('top');true`);await settled();
    await evaluate(`window.beforeLoss=JSON.stringify(app.worldStore.getSnapshot());window.loss=app.mapRendering.renderer.getContext().getExtension('WEBGL_lose_context');loss.loseContext();true`);await wait(200);
    await check(`app.mapRendering.stats().lost&&app.galaxyScene.stats().caches.every(c=>c.slots[0].state==='failed')`,'context loss invalidates GPU-only density contents');
    await evaluate(`loss.restoreContext();true`);await settled();
    await check(`JSON.stringify(app.worldStore.getSnapshot())===beforeLoss&&app.galaxyScene.probeDensity([app.worldStore.getEntity(aId).position])[0]>.6`,'context restoration rebuilds real density contents and retains all project data');
    await evaluate(`window.themeBakes=app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0);chooseEditor('front','theme');true`);
    await click('[data-area="front"] [data-theme-scope="atlas"]');
    await evaluate(`chooseEditor('front','map');true`);await settled();
    await check(`document.documentElement.dataset.mapTheme==='dark'&&document.documentElement.dataset.atlasTheme==='light'&&app.galaxyScene.stats().caches.reduce((n,c)=>n+c.started,0)===themeBakes&&(()=>{const c=document.querySelector('[data-area="top"] canvas'),pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let light=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>230&&pixels[i+1]>230&&pixels[i+2]>230)light++;return light>pixels.length/8;})()`, 'real Atlas theme control changes the composed map paper without rebaking density');
    await shot('map-galaxy-light-atlas.png');
    const device=await evaluate(`(()=>{const gl=app.mapRendering.renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');return{renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),webgl:gl.getParameter(gl.VERSION),gpuTimers:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')};})()`);
    const report={device,initialResources,probeError:await evaluate('probeError'),transformedError:await evaluate('transformedError'),previewError:await evaluate('previewError'),drag:dragTrace,finalResources:await evaluate('app.galaxyScene.stats()'),notes:'GPU timers cover pigment integration only; submissions are CPU calls, not display latency. Inputs are real CDP pointer events paced at 20 ms. Probe readbacks occur outside drag timing. initialResources captures the first shared template bake before diagnostic probes; finalResources captures regenerated caches after context recovery. Bake wall latency includes scheduling and possible compilation, not just GPU arithmetic.'};
    const artifact=path.join(root,'test/galaxy-atlas/benchmarks/main-map-phase2.json');await fs.writeFile(artifact,JSON.stringify(report,null,2)+'\n');console.log(artifact);
    await evaluate(`app.selectionState.setIds([aId,bId]);app.commands.deleteSelected();true`);await wait(200);
    await check(`app.galaxyScene.stats().galaxies===0&&app.galaxyScene.stats().densityBytes===0`,'removing the final galaxies releases every density resource');
    assert.deepEqual(errors,[],'no browser or WebGL errors');console.log('PASS main-map galaxy integration');
}finally{ws?.close();chrome.kill();server.closeAllConnections();server.close();}
