// Real Chrome placement-window integration. Run: node tests/placeWindow.browser.mjs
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
    const click=async selector=>{
        const r=await bounds(selector),p={x:r.x+r.width/2,y:r.y+r.height/2};
        await mouse('mouseMoved',p);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1});await wait(120);
    };
    const outline=`Locations:
  - name: Home system
    type: [Group, Star System]
    contains:
      - name: Sun
        type: [Star, Main]
      - name: Planet
        type: [Planet]
        contains:
          - name: Moon
            type: [Moon]
          - name: Capital
            type: [City]
  - name: Distant star
    type: [Star]
`;
    await evaluate(`app.workspace.openEditor({editor:'yaml',placement:'tab',targetAreaId:'front'});true`);
    await wait(150);
    await evaluate(`window.yaml=ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]'));yaml.setValue(${JSON.stringify(outline)},-1);true`);await wait(600);
    await evaluate(`window.beforeWrapText=yaml.getValue();window.beforeWrapWorld=JSON.stringify(app.worldStore.getSnapshot());true`);
    await click('[data-yaml-action="wrap"]');
    await check(`!yaml.session.getUseWrapMode()&&document.querySelector('[data-yaml-action="wrap"]').getAttribute('aria-pressed')==='false'&&yaml.getValue()===beforeWrapText&&JSON.stringify(app.worldStore.getSnapshot())===beforeWrapWorld`, 'The footer wrap icon disables wrapping without changing YAML or scene data');
    await click('[data-yaml-action="wrap"]');
    await check(`yaml.session.getUseWrapMode()&&document.querySelector('[data-yaml-action="wrap"]').getAttribute('aria-pressed')==='true'`, 'The same footer icon enables wrapping again');
    await check(`getComputedStyle(document.querySelector('.yaml-font-tools')).paddingRight==='0px'`, 'The wrap icon keeps the original footer spacing without extra right padding');
    await check(`document.querySelector('.yaml-unplaced-link').textContent==='There are unplaced items.'&&getComputedStyle(document.querySelector('.yaml-unplaced-link')).textDecorationLine.includes('underline')`, 'Unplaced YAML changes the editor status into an underlined Place link');
    await click('.yaml-unplaced-link');
    await check(`app.workspace.getLayout().floating.filter(area=>area.editor==='place').length===1&&document.querySelectorAll('.place-object').length===4`, 'The link opens a floating Place window with manual unplaced entries only');
    await check(`await(async()=>{await document.fonts.load('16px "Material Icons"');const c=document.createElement('canvas').getContext('2d');c.font='16px "Material Icons"';return Math.abs(c.measureText('move_to_inbox').width-16)<.1&&Math.abs(c.measureText('wrap_text').width-16)<.1&&getComputedStyle(document.querySelector('.area-floating [data-icon="move_to_inbox"]'),'::before').fontFamily.includes('Material Icons');})()`, 'Place uses the bundled move-to-inbox glyph and wrapping uses the bundled wrap glyph');
    await click('.yaml-unplaced-link');
    await check(`app.workspace.getLayout().floating.filter(area=>area.editor==='place').length===1`, 'Repeated link clicks reuse the floating Place window');
    await evaluate(`window.ids=Object.fromEntries(app.worldStore.getEntities().map(e=>[e.name,e.id]));window.tile=name=>'.place-object[data-place-id="'+ids[name]+'"]';true`);
    await check(`document.querySelector(tile('Planet')).disabled&&document.querySelector(tile('Moon')).disabled&&!document.querySelector(tile('Home system')).disabled&&document.querySelector(tile('Planet')).textContent.includes('Place Home system first')`, 'Nested items wait for their parent and explain which parent must be placed');
    const initialScreenshot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(profile,'place-window-initial.png'),Buffer.from(initialScreenshot.data,'base64'));console.log(path.join(profile,'place-window-initial.png'));
    await evaluate(`app.workspace.openEditor({editor:'place',placement:'tab',targetAreaId:'right'});true`);await wait(100);
    await check(`document.querySelectorAll('.place-editor').length===2`, 'Place is also available as an independent ordinary window type');
    const floatingTile=name=>evaluate(`'.area-floating '+tile(${JSON.stringify(name)})`);
    await click(await floatingTile('Home system'));
    await check(`app.commands.getPendingPlacementId()===ids['Home system']&&app.editingContext.focusGroupId===null`, 'Choosing a root item prepares the existing record in the root frame');
    await drag('[data-area="top"] canvas',-80,-80,'right');
    await check(`app.worldStore.getEntity(ids['Home system']).placed!==false&&app.worldStore.getEntities().length===6&&![...document.querySelectorAll('.place-object')].some(e=>e.dataset.placeId===ids['Home system'])&&[...document.querySelectorAll('.place-object')].filter(e=>e.dataset.placeId===ids.Planet).every(e=>!e.disabled)`, 'Placing the parent preserves its ID, removes its tile in both windows, and unlocks its child');
    await key('c','KeyC');await wait(80);
    await check(`app.editingContext.focusGroupId===ids['Home system']`, 'C enters a newly placed group immediately after right-click placement');
    await key('x','KeyX');await wait(80);
    await check(`app.editingContext.focusGroupId===null`, 'X leaves the newly placed group without manually refocusing the canvas');
    await evaluate(`window.THREE=await import('three');const {createCoordinateResolver}=await import('./scripts/celestialScene.js');
        const s=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map,r=document.querySelector('[data-area="top"] canvas').getBoundingClientRect(),h=s.viewHeight;
        const c=new THREE.OrthographicCamera(-h*r.width/r.height/2,h*r.width/r.height/2,h/2,-h/2,.001,1e9);c.position.fromArray(s.position);c.up.fromArray(s.up);c.zoom=s.zoom;c.lookAt(new THREE.Vector3(...s.target));c.updateProjectionMatrix();c.updateMatrixWorld();
        const p=createCoordinateResolver(app.worldStore.getSnapshot()).positionOf(ids.Sun),v=new THREE.Vector3(p.x,p.y,p.z).project(c);window.sunPoint={x:r.x+(v.x+1)*r.width/2,y:r.y+(1-v.y)*r.height/2};true`);
    await mouse('mouseMoved',await evaluate(`sunPoint`));await mouse('mousePressed',await evaluate(`sunPoint`),{button:'left',buttons:1,clickCount:1});await mouse('mouseReleased',await evaluate(`sunPoint`),{button:'left',buttons:0,clickCount:1});await wait(80);
    await check(`app.selectionState.getIds()[0]===ids['Home system']`, 'Clicking a distant expanded system selects the group through its Main star');
    await evaluate(`window.beforeGroupMove=structuredClone(app.worldStore.getEntity(ids['Home system']).position);window.beforeSunMove=JSON.stringify(app.worldStore.getEntity(ids.Sun).position);true`);
    await key('m','KeyM');
    const groupStart = await evaluate(`sunPoint`), groupEnd = {x:groupStart.x+35,y:groupStart.y+20};
    await mouse('mouseMoved',groupStart);await mouse('mousePressed',groupStart,{button:'left',buttons:1,clickCount:1});
    await mouse('mouseMoved',groupEnd,{button:'left',buttons:1});await mouse('mouseReleased',groupEnd,{button:'left',buttons:0,clickCount:1});await wait(100);
    await check(`app.selectionState.getIds()[0]===ids['Home system']&&JSON.stringify(app.worldStore.getEntity(ids['Home system']).position)!==JSON.stringify(beforeGroupMove)&&JSON.stringify(app.worldStore.getEntity(ids.Sun).position)===beforeSunMove`, 'Native dragging the distant Main footprint moves the group and preserves its star local coordinates');
    await evaluate(`app.commands.undo();true`);await key('v','KeyV');
    await key('c','KeyC');await wait(80);
    await check(`app.editingContext.focusGroupId===ids['Home system']`, 'C enters the containing system when its visible child is selected');
    await key('x','KeyX');await wait(80);
    await check(`app.editingContext.focusGroupId===null`, 'X leaves the containing system after entering through its child');
    await click('[data-area="top"] [aria-label="Enter group"]');
    await check(`app.editingContext.focusGroupId===ids['Home system']`, 'The Enter toolbar button also accepts the selected visible child');
    await click('[data-area="top"] [aria-label="Exit group"]');
    await check(`app.editingContext.focusGroupId===null`, 'The Exit toolbar button returns from the placed system');
    await click(await floatingTile('Planet'));
    await check(`app.commands.getPendingPlacementId()===ids.Planet&&app.editingContext.focusGroupId===ids['Home system']&&app.editingContext.unit==='au'&&(()=>{const p=app.worldStore.getEntity(ids['Home system']).position,o=app.editingContext.getOrigin();return Math.abs(p.x-o.x)<1e-10&&Math.abs(p.z-o.z)<1e-10;})()`, 'Choosing a nested item enters and focuses its placed parent at AU scale');
    await drag('[data-area="top"] canvas',-90,-70,'right');
    await click(await floatingTile('Moon'));
    await check(`app.editingContext.focusGroupId===ids.Planet&&app.editingContext.unit==='km'&&app.commands.getPendingPlacementId()===ids.Moon`, 'A moon enters its planet at kilometer scale');
    await evaluate(`document.querySelector('[data-area="top"] canvas').focus();true`);await key('Escape','Escape');await wait(80);
    await check(`app.commands.getPendingPlacementId()===null&&app.worldStore.getEntity(ids.Moon).placed===false`, 'Escape cancels preparation without placing or removing the record');
    await click(await floatingTile('Moon'));await drag('[data-area="top"] canvas',-70,-60,'right');
    await key('x','KeyX');await wait(80);
    await check(`app.editingContext.focusGroupId===ids['Home system']`, 'X leaves the planet container for its system');
    await evaluate(`app.selectionState.setIds([ids.Planet]);true`);
    await key('c','KeyC');await wait(80);
    await check(`app.editingContext.focusGroupId===ids.Planet&&app.editingContext.unit==='km'`, 'C enters a placed planet with moons instead of skipping it for the outer system');
    await key('x','KeyX');await key('x','KeyX');await wait(80);
    await check(`app.editingContext.focusGroupId===null`, 'Repeated X leaves the planetary hierarchy all the way to the root');
    await evaluate(`window.cameraBefore=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map;
        window.transfer=new DataTransfer();const tile=document.querySelector('.area-floating '+window.tile('Distant star'));
        tile.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));true`);
    await check(`(()=>{const s=app.workspace.getLayout().areas.find(a=>a.id==='top').states.map;return ['position','target','up'].every(key=>s[key].every((value,i)=>Math.abs(value-cameraBefore[key][i])<1e-12))&&s.zoom===cameraBefore.zoom&&s.viewHeight===cameraBefore.viewHeight;})()`, 'Dragging an existing tile preserves camera framing');
    await evaluate(`const canvas=document.querySelector('[data-area="top"] canvas'),r=canvas.getBoundingClientRect();canvas.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:r.x+150,clientY:r.y+150}));true`);await wait(200);
    await check(`app.worldStore.getEntity(ids['Distant star']).placed!==false&&app.worldStore.getEntities().length===6&&document.querySelectorAll('.place-object').length===0&&document.querySelector('[data-yaml-element="yaml-scene-status"]').textContent==='Scene is up to date.'`, 'Dropping places the existing item and restores the normal YAML status once everything is placed');
    await evaluate(`app.commands.undo();true`);await wait(100);
    await check(`document.querySelectorAll('.place-object').length===2&&!!document.querySelector('.yaml-unplaced-link')`, 'Undo restores the unplaced tile in both windows and the YAML link');
    await wait(300);await call('Page.reload');await wait(700);
    await evaluate(`window.app=await import('./scripts/map.js');window.yaml=ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]'));true`);
    await check(`app.workspace.getLayout().floating.some(area=>area.editor==='place')&&document.querySelectorAll('.place-object').length===2&&!!document.querySelector('.yaml-unplaced-link')`, 'Reload restores the floating Place window, shared list and YAML link');
    await evaluate(`yaml.setValue('Locations: [',-1);true`);await wait(500);
    await check(`document.querySelector('[data-yaml-element="yaml-scene-status"]').textContent.includes('Scene paused')&&!document.querySelector('.yaml-unplaced-link')`, 'YAML errors retain priority over the unplaced-items notice');
    await check(`!document.querySelector('.map-scene-paused')`, 'A paused scene does not show a map notice until interaction is attempted');
    await evaluate(`window.pausedProject=JSON.stringify(app.worldStore.getSnapshot());document.querySelector('[data-area="top"] canvas').focus();true`);
    await key('Delete','Delete');await wait(60);
    await check(`document.querySelector('[data-area="top"] .map-scene-paused').textContent==='Scene is Paused'&&getComputedStyle(document.querySelector('.map-scene-paused')).left==='12px'&&getComputedStyle(document.querySelector('.map-scene-paused')).bottom==='12px'&&JSON.stringify(app.worldStore.getSnapshot())===pausedProject`, 'Attempting Delete while paused shows a streaming-style notice at the map bottom left without changing the scene');
    await check(`(()=>{const notice=getComputedStyle(document.querySelector('.map-scene-paused')),axis=getComputedStyle(document.querySelector('[data-area="top"] .map-axis-gizmo [data-direction="right"] circle'));return notice.borderTopWidth==='1px'&&notice.borderTopColor===axis.stroke&&notice.color===axis.stroke;})()`, 'The paused notice uses the Right-axis red for its text and border');
    await evaluate(`window.streamingNotice=document.createElement('div');streamingNotice.className='map-galaxy-status';streamingNotice.textContent='Streaming galaxy density...';document.querySelector('[data-area="top"] .map-view').append(streamingNotice);document.querySelector('[data-area="top"] canvas').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:1}));true`);
    await check(`document.querySelectorAll('.map-scene-paused').length===1&&getComputedStyle(streamingNotice).visibility==='hidden'`, 'Repeated interactions reuse one notice and avoid overlapping the streaming notice');
    await wait(2100);
    await check(`!document.querySelector('.map-scene-paused')&&getComputedStyle(streamingNotice).visibility==='visible'`, 'The paused notice dismisses after two seconds of inactivity');
    await key('Delete','Delete');await wait(50);
    await check(`!!document.querySelector('.map-scene-paused')`, 'A later attempt shows the paused notice again');
    await evaluate(`app.yamlDocument.undo();true`);await wait(100);
    await check(`!document.querySelector('.map-scene-paused')&&!app.yamlDocument.hasDraft()`, 'Resuming valid YAML clears the map notice immediately');
    await evaluate(`streamingNotice.remove();true`);
    const screenshot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(profile,'place-window.png'),Buffer.from(screenshot.data,'base64'));console.log(path.join(profile,'place-window.png'));
    assert.deepEqual(errors,[],'no browser or WebGL errors');console.log('PASS no browser or WebGL errors');
} finally { ws?.close(); chrome.kill(); server.closeAllConnections(); server.close(); }
