// Main-map theme integration. Run: node tests/theme.browser.mjs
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
    const click = async selector => {
        const p=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
        await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',buttons:1,clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',buttons:0,clickCount:1});await wait(120);
    };
    const screenshot = async name => {
        const shot=await call('Page.captureScreenshot',{format:'png'});
        await fs.writeFile(path.join(profile,name),Buffer.from(shot.data,'base64'));console.log(path.join(profile,name));
    };
    const checkGizmoTheme = light => check(`(()=>{const gizmo=document.querySelector('[data-area="map"] .map-axis-gizmo'),background=getComputedStyle(gizmo.querySelector('.gizmo-background')),negative=gizmo.querySelector('[data-direction="right"][data-reverse="true"]');return background.fill==='${light ? 'rgb(226, 231, 226)' : 'rgb(32, 35, 40)'}'&&getComputedStyle(negative.querySelector('circle')).fill==='${light ? 'rgb(250, 249, 245)' : 'rgb(37, 40, 44)'}'&&getComputedStyle(negative.querySelector('text')).fill==='${light ? 'rgb(179, 71, 82)' : 'rgb(223, 114, 121)'}';})()`, `Navigation gizmo uses ${light ? 'light' : 'dark'} atlas colors with ${light ? 'dark' : 'light'} UI`);
    await call('Runtime.enable');await call('Page.enable');
    await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});await wait(650);
    await evaluate(`window.app=await import('./scripts/map.js');window.THREE=await import('three');
        window.chooseEditor=(id,type)=>{const select=document.querySelector('[data-area="'+id+'"] [aria-label="Editor type"]');select.value=type;select.dispatchEvent(new Event('change'));};
        window.originalBeforeRender=THREE.Scene.prototype.onBeforeRender;
        THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...args){if(renderer.domElement.dataset.mapArea==='map'||renderer.domElement.closest('[data-area="map"]')){window.renderScene=scene;window.mapRenderer=renderer;window.mapCamera=camera;}return originalBeforeRender.call(this,renderer,scene,camera,...args);};
        app.commands.setPlacementType('star');app.commands.placeEntity({x:0,y:2,z:0});window.starId=app.selectionState.getIds()[0];
        app.commands.setPlacementType('planet');app.commands.placeEntity({x:-3,y:.5,z:1});
        app.commands.setPlacementType('celestialGroup');app.commands.placeEntity({x:3,y:1,z:-3});
        app.commands.setPlacementType('label');app.commands.placeEntity({x:-1,y:0,z:-2});window.labelId=app.selectionState.getIds()[0];true`);
    await wait(200);
    await check(`!document.querySelector('.map-study-link')&&![...document.querySelectorAll('.area-header a')].some(a=>a.textContent.includes('Galaxy'))`, 'Map headers no longer link to Galaxy lab');
    await check(`[...document.querySelector('[aria-label="Editor type"]').options].some(option=>option.value==='theme'&&option.text.includes('Theme'))`, 'Theme is available in the window selector');
    await evaluate(`chooseEditor('top','theme');chooseEditor('right','theme');chooseEditor('front','yaml');
        window.projectBefore=JSON.stringify(app.worldStore.getSnapshot());window.historyBefore=JSON.stringify(app.history.getState());window.selectionBefore=JSON.stringify(app.selectionState.getIds());
        window.yamlText=ace.edit(document.querySelector('.yaml-workspace-editor [data-yaml-element="yaml-input"]')).getValue();true`);
    await wait(200);
    await check(`document.documentElement.dataset.mapTheme==='dark'&&document.documentElement.dataset.atlasTheme==='dark'&&document.querySelectorAll('.theme-editor input[role="switch"]').length===4&&![...document.querySelectorAll('.theme-editor input')].some(input=>input.checked)`, 'Each Theme window has independent UI and Atlas switches');
    await evaluate(`window.textures=[];window.objectColors=[];
        renderScene.traverse(node=>{if(node.material?.map&&!textures.some(entry=>entry.texture===node.material.map))textures.push({texture:node.material.map,version:node.material.map.version});if(node.userData.entityId)node.traverse(part=>{if(part.material?.color&&!part.isSprite)objectColors.push({material:part.material,color:part.material.color.getHexString()});});});
        window.cursorMaterial=(await import('./scripts/visualAssets.js')).createCursorMarker().material;true`);
    await click('[data-area="top"] [data-theme-scope="ui"]');
    await check(`document.documentElement.dataset.mapTheme==='light'&&document.documentElement.dataset.atlasTheme==='dark'&&[...document.querySelectorAll('[data-theme-scope="ui"]')].every(input=>input.checked)&&![...document.querySelectorAll('[data-theme-scope="atlas"]')].some(input=>input.checked)&&renderScene.background.getHexString()==='181a1b'&&textures.every(entry=>entry.texture.version===entry.version)`, 'UI theme synchronizes without changing atlas appearance or textures');
    await check(`getComputedStyle(document.querySelector('.yaml-workspace-editor .ace-tm')).backgroundColor==='rgb(250, 249, 245)'&&getComputedStyle(document.querySelector('.yaml-workspace-editor .ace-tm')).color==='rgb(52, 75, 78)'`, 'UI theme changes YAML, window controls and surrounding panels');
    await checkGizmoTheme(false);
    await evaluate(`chooseEditor('right','add')`);await wait(100);
    await check(`getComputedStyle(document.querySelector('.add-object')).backgroundColor==='rgb(238, 238, 231)'&&getComputedStyle(document.querySelector('.theme-editor')).backgroundColor==='rgb(250, 249, 245)'`, 'New windows inherit the selected UI theme');
    await screenshot('map-ui-light-atlas-dark.png');
    await click('[data-area="top"] [data-theme-scope="atlas"]');
    await check(`document.documentElement.dataset.mapTheme==='light'&&document.documentElement.dataset.atlasTheme==='light'&&JSON.stringify(JSON.parse(localStorage.getItem('starmap.themes.v2')))===JSON.stringify({ui:'light',atlas:'light'})`, 'Atlas theme is stored independently');
    await check(`renderScene.background.getHexString()==='faf9f5'&&(()=>{let grid;renderScene.traverse(node=>{if(node.material?.uniforms?.gridColor)grid=node;});return grid.material.uniforms.gridColor.value.getHexString()==='9caeaf';})()`, 'Atlas theme changes paper and grid colors');
    await check(`objectColors.length>0&&objectColors.every(entry=>entry.material.color.getHexString()===entry.color)&&cursorMaterial.color.getHexString()==='ffdd66'&&renderScene.children.find(node=>node.userData.entityId===starId).children[0].material.color.getHexString()==='ffe36d'`, 'Cursor, bodies, stems, footprints and selection colors stay identical across atlas themes');
    await check(`textures.length>0&&textures.every(entry=>entry.texture.version>entry.version)`, 'Existing text recolors for the atlas background');
    await check(`(()=>{const sprite=renderScene.children.find(node=>node.userData.entityId===labelId).children.find(node=>node.isSprite),texture=sprite.material.map;return !texture.generateMipmaps&&texture.minFilter===THREE.LinearFilter&&texture.image.height===24*mapRenderer.getPixelRatio();})()`, 'Scene labels use display-resolution textures without mipmap blur, like object names');
    await check(`(()=>{let grid;renderScene.traverse(node=>{if(node.material?.uniforms?.gridColor)grid=node;});const labels=grid.children.filter(node=>node.material?.map);return labels.length>0&&labels.every(node=>node.material.map.anisotropy===16&&node.material.map.image.height===44*mapRenderer.getPixelRatio());})()`, 'Flat grid labels use high-DPI textures and anisotropic filtering for angled views');
    await check(`await(async()=>{const {projectToView}=await import('./scripts/screenProjection.js');const sprite=renderScene.children.find(node=>node.userData.entityId===labelId).children.find(node=>node.isSprite);const p=projectToView(sprite.getWorldPosition(new THREE.Vector3()),{camera:mapCamera,renderer:mapRenderer,canvas:document.querySelector('[data-area="map"] canvas')}),ratio=mapRenderer.getPixelRatio(),width=sprite.material.map.image.width/ratio;return Math.abs((p.x-width/2)*ratio-Math.round((p.x-width/2)*ratio))<1e-6&&Math.abs((p.y-12)*ratio-Math.round((p.y-12)*ratio))<1e-6;})()`, 'Scene-label texture edges align with drawing-buffer pixels');
    await check(`JSON.stringify(app.worldStore.getSnapshot())===projectBefore&&JSON.stringify(app.history.getState())===historyBefore&&JSON.stringify(app.selectionState.getIds())===selectionBefore&&ace.edit(document.querySelector('.yaml-workspace-editor [data-yaml-element="yaml-input"]')).getValue()===yamlText`, 'Both theme controls preserve scene data, history, selection and YAML text');
    await click('[data-area="map"] .map-camera-header .workspace-dropdown-trigger');
    await check(`getComputedStyle(document.querySelector('.workspace-dropdown-menu')).backgroundColor==='rgb(255, 254, 250)'&&getComputedStyle(document.querySelector('.workspace-dropdown-menu')).color==='rgb(52, 75, 78)'`, 'Portalled menus follow the UI theme');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    await screenshot('map-light-theme.png');
    await evaluate(`for(const [label,value] of [['View direction','front'],['Projection','orthographic']]){const select=document.querySelector('[data-area="map"] [aria-label="'+label+'"]');select.value=value;select.dispatchEvent(new Event('change'));}true`);
    await wait(150);
    await check(`(()=>{let ruler;renderScene.traverse(node=>{if(node.userData.role==='ground-ruler')ruler=node;});mapRenderer.render(renderScene,mapCamera);const gl=mapRenderer.getContext(),pixel=new Uint8Array(4);gl.readPixels(5,mapRenderer.domElement.height-5,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);return ruler.material.color.getHexString()==='607e80'&&pixel[0]===250&&pixel[1]===249&&pixel[2]===245;})()`, 'Orthographic rulers and WebGL background pixels follow the atlas theme');
    await evaluate(`for(const [label,value] of [['Projection','perspective'],['View direction','free']]){const select=document.querySelector('[data-area="map"] [aria-label="'+label+'"]');select.value=value;select.dispatchEvent(new Event('change'));}app.commands.resetCameras();true`);
    await wait(100);
    await click('[data-area="top"] [data-theme-scope="ui"]');
    await check(`document.documentElement.dataset.mapTheme==='dark'&&document.documentElement.dataset.atlasTheme==='light'&&renderScene.background.getHexString()==='faf9f5'&&getComputedStyle(document.querySelector('.yaml-workspace-editor .ace-tm')).backgroundColor==='rgb(25, 29, 30)'`, 'Dark UI and Light atlas work together');
    await checkGizmoTheme(true);
    const gizmoPoint=await evaluate(`(()=>{const r=document.querySelector('[data-area="map"] .map-axis-gizmo').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...gizmoPoint});await wait(180);
    await check(`Number(getComputedStyle(document.querySelector('[data-area="map"] .gizmo-background')).opacity)>.8&&getComputedStyle(document.querySelector('[data-area="map"] .gizmo-background')).fill==='rgb(226, 231, 226)'`, 'Hovered navigation uses a light background on the light atlas');
    await screenshot('map-ui-dark-atlas-light.png');
    await click('[data-area="top"] [data-theme-scope="atlas"]');
    await check(`renderScene.background.getHexString()==='181a1b'&&objectColors.every(entry=>entry.material.color.getHexString()===entry.color)&&cursorMaterial.color.getHexString()==='ffdd66'`, 'Switching atlas back to Dark preserves object colors');
    await screenshot('map-dark-theme.png');
    await click('[data-area="top"] [data-theme-scope="ui"]');await wait(250);
    await call('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:2,mobile:false});
    await call('Page.reload');await wait(700);await evaluate(`window.app=await import('./scripts/map.js');window.THREE=await import('three');true`);
    await check(`document.documentElement.dataset.mapTheme==='light'&&document.documentElement.dataset.atlasTheme==='dark'&&document.querySelector('[data-area="top"] [data-theme-scope="ui"]').checked&&!document.querySelector('[data-area="top"] [data-theme-scope="atlas"]').checked`, 'Reload restores independent UI and atlas preferences');
    await check(`await(async()=>{const {createAtlasLabel,createGridRulerLabel}=await import('./scripts/visualAssets.js');const label=createAtlasLabel('Crisp label',devicePixelRatio),ruler=createGridRulerLabel('5 ly',devicePixelRatio);const ok=label.sprite.material.map.image.height===48&&ruler.mesh.material.map.image.height===88&&!label.sprite.material.map.generateMipmaps&&ruler.mesh.material.map.anisotropy===16;label.dispose();ruler.dispose();return ok;})()`, 'High-DPI label textures preserve their intended screen dimensions');
    // A resumed linked session intentionally restores its own theme. Test the old
    // global preference migration in a fresh session rather than that resume path.
    await evaluate(`localStorage.removeItem('starmap.themes.v2');localStorage.setItem('starmap.theme.v1','light');sessionStorage.removeItem('starmap.live-session');true`);
    await call('Page.reload');await wait(650);await evaluate(`window.app=await import('./scripts/map.js');true`);
    await check(`document.documentElement.dataset.mapTheme==='light'&&document.documentElement.dataset.atlasTheme==='light'`, 'The previous single theme preference migrates to both controls');
    assert.deepEqual(errors,[],'no browser or WebGL errors');console.log('PASS no browser or WebGL errors');
}finally{
    ws?.close();chrome.kill();server.closeAllConnections();server.close();
    await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),wait(2000)]);
    if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('starmap-workspace-'))throw Error('Unsafe profile cleanup path');
    await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
