// Optional real-browser smoke test. Set CHROME_BIN if Chrome is installed elsewhere.
// Uses only Node built-ins and an isolated temporary Chrome profile.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'blender-workspace-'));
const bin = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
await fs.access(bin);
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
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore', windowsHide: true });
let ws;
try {
    let port;
    for (let i = 0; i < 100; i++) {
        try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { /* Chrome is starting. */ }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
    let seq = 0;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        if (pending.has(message.id)) { pending.get(message.id)(message.result); pending.delete(message.id); }
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(Error('Timeout: ' + method)); } }, 12000).unref();
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, replMode: true, userGesture: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = async (expression, label) => {
        const passed = await evaluate(expression);
        if (!passed) {
            const screenshot = await call('Page.captureScreenshot', { format: 'png' });
            await fs.writeFile(path.join(profile, 'failure.png'), Buffer.from(screenshot.data, 'base64'));
            console.error('Failure details:', await evaluate(`({status:document.getElementById('status')?.textContent,layout:workspaceLab.getLayout(),events:window.gestureEvents})`));
            console.error(path.join(profile, 'failure.png'));
        }
        assert.ok(passed, label); console.log('PASS ' + label);
    };
    const bounds = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()`);
    const mouse = (type, point, extras = {}) => call('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, ...extras });
    async function drag(from, to, modifiers = 0, cancel = false, inspect = async () => {}, button = 'left') {
        const buttons = button === 'middle' ? 4 : 1;
        await mouse('mouseMoved', from);
        await mouse('mousePressed', from, { button, buttons, clickCount: 1, modifiers });
        // Pace synthetic moves like a real drag so capture and rendering can settle.
        await wait(20);
        for (let i = 1; i <= 6; i++) {
            await mouse('mouseMoved', { x: from.x + (to.x - from.x) * i / 6, y: from.y + (to.y - from.y) * i / 6 }, { button, buttons, modifiers });
            await wait(20);
        }
        await inspect();
        if (cancel) await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await mouse('mouseReleased', to, { button, buttons: 0, clickCount: 1, modifiers });
        await wait(80);
    }
    async function undo() { await evaluate(`document.getElementById('undo').click()`); await wait(70); }
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/libraries/blender-workspace/` });
    for (let i = 0; i < 100; i++) {
        if (await evaluate(`typeof workspaceLab!=='undefined' && document.querySelectorAll('.workspace-area').length===4`)) break;
        await wait(100);
    }
    await wait(300);
    await evaluate(`document.fonts.ready`);
    await evaluate(`window.gestureEvents=[];for(const type of ['blur','pointerdown','pointerup','pointercancel','gotpointercapture','lostpointercapture'])window.addEventListener(type,event=>{gestureEvents.push({type,target:event.target?.className,pointerId:event.pointerId,button:event.button,buttons:event.buttons,captured:event.pointerId&&document.getElementById('workspace').hasPointerCapture(event.pointerId)});if(gestureEvents.length>18)gestureEvents.shift();},true)`);
    await check(`workspaceLab.getLayout().areas.length===4 && !!document.querySelector('.viewport-editor canvas')`, 'default workspace and live 3D editor load');
    await evaluate(`window.originalCanvas=document.querySelector('.viewport-editor canvas');window.originalAreas=workspaceLab.getLayout().areas.map(({id,x,y,width,height})=>({id,x,y,width,height}));window.changeTheme=value=>{const select=document.getElementById('theme');select.value=value;select.dispatchEvent(new Event('change'));};changeTheme('blender');`);
    await check(`document.getElementById('workspace').dataset.workspaceTheme==='blender' && document.querySelector('.viewport-editor canvas')===originalCanvas`, 'theme switching retains the mounted 3D editor');
    await evaluate(`changeTheme('visual-studio')`);
    await check(`document.getElementById('workspace').dataset.workspaceTheme==='visual-studio' && JSON.stringify(workspaceLab.getLayout().areas.map(({id,x,y,width,height})=>({id,x,y,width,height})))===JSON.stringify(originalAreas)`, 'Visual Studio theme changes presentation without changing layout geometry');
    await evaluate(`workspaceLab.undo()`);
    await check(`document.getElementById('status').textContent==='Nothing to undo.'`, 'theme changes do not create layout undo entries');
    const click = async selector => {
        const box = await bounds(selector), point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await mouse('mouseMoved', point);
        await mouse('mousePressed', point, { button: 'left', buttons: 1, clickCount: 1 });
        await mouse('mouseReleased', point, { button: 'left', buttons: 0, clickCount: 1 });
    };
    await click('.area-tab[aria-selected="true"]');
    await check(`document.querySelectorAll('.workspace-dropdown-menu [role="option"]').length===6 && document.querySelector('.area-editor-tab select').hidden`, 'editor dropdown opens the themed list instead of a native popup');
    const dropdownShot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'dropdown.png'), Buffer.from(dropdownShot.data, 'base64'));
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' });
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await check(`!document.querySelector('.workspace-dropdown-menu') && document.querySelector('.area-editor-tab select').value==='viewport' && document.activeElement?.getAttribute('role')==='tab'`, 'Escape cancels dropdown navigation and returns focus without changing editor');
    await click('.area-tab[aria-selected="true"]');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 't', code: 'KeyT' });
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
    await check(`document.querySelector('.area-editor-tab select').value==='text' && !!document.querySelector('.text-editor textarea') && !document.querySelector('.workspace-dropdown-menu')`, 'typing and Enter select an editor through the existing change event');
    await click('.area-tab[aria-selected="true"]');
    await click('.workspace-dropdown-option[data-index="0"]');
    await check(`document.querySelector('.area-editor-tab select').value==='viewport' && document.querySelector('.viewport-editor canvas')===originalCanvas`, 'mouse selection switches back without recreating the cached editor');
    await click('.area-tab[aria-selected="true"]');
    await click('#save');
    await check(`!document.querySelector('.workspace-dropdown-menu')`, 'clicking outside dismisses a dropdown');
    await evaluate(`document.getElementById('theme').nextElementSibling.click()`);
    await click('.workspace-dropdown-option[data-index="1"]');
    await check(`document.getElementById('theme').value==='blender' && !document.getElementById('theme').hidden && !document.querySelector('.workspace-dropdown-menu')`, 'theme selection restores native controls cleanly in the Blender theme');
    await evaluate(`changeTheme('visual-studio')`);
    const canvas = await bounds('.viewport-editor canvas');
    const orbitStart = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
    await evaluate(`window.cameraBefore=workspaceLab.getLayout().areas[0].states.viewport`);
    await drag(orbitStart, { x: orbitStart.x + 60, y: orbitStart.y + 25 }, 0, false, async () => {}, 'middle');
    await check(`(()=>{const after=workspaceLab.getLayout().areas[0].states.viewport;return JSON.stringify(after.position)!==JSON.stringify(cameraBefore.position)&&JSON.stringify(after.target)===JSON.stringify(cameraBefore.target)})()`, 'middle drag orbits the 3D camera around its fixed target');
    await evaluate(`window.cameraBefore=workspaceLab.getLayout().areas[0].states.viewport`);
    await drag(orbitStart, { x: orbitStart.x + 50, y: orbitStart.y + 20 }, 8, false, async () => {}, 'middle');
    await check(`(()=>{const after=workspaceLab.getLayout().areas[0].states.viewport;return JSON.stringify(after.target)!==JSON.stringify(cameraBefore.target)&&after.position.every((value,i)=>Math.abs((value-after.target[i])-(cameraBefore.position[i]-cameraBefore.target[i]))<1e-8)})()`, 'Shift-middle drag pans camera and target together without orbiting');
    await evaluate(`window.mainId=workspaceLab.getLayout().areas[0].id;window.sideId=workspaceLab.getLayout().areas[1].id;window.selector=id=>'[data-area="'+id+'"]';window.choose=(id,type)=>{const e=document.querySelector(selector(id)+' select');e.value=type;e.dispatchEvent(new Event('change'));};choose(mainId,'text');`);
    await evaluate(`window.text=document.querySelector(selector(mainId)+' textarea');text.value=${JSON.stringify('Persistent editor text\nsecond line')};text.dispatchEvent(new Event('input',{bubbles:true}));`);
    await evaluate(`choose(mainId,'viewport');choose(mainId,'text')`);
    await check(`document.querySelector(selector(mainId)+' textarea').value.startsWith('Persistent editor text')`, 'switching editor types preserves text');

    let main = await bounds('[data-area="' + await evaluate('mainId') + '"]');
    await drag({ x: main.x + main.width - 8, y: main.y + main.height - 8 },
        { x: main.x + main.width * 0.57, y: main.y + main.height - 22 });
    await check(`workspaceLab.getLayout().areas.length===5`, 'real corner drag splits an area');
    await check(`[...document.querySelectorAll('.text-editor textarea')].filter(e=>e.value.startsWith('Persistent editor text')).length===2`, 'split duplicates editor contents without losing the original');
    await undo(); await check(`workspaceLab.getLayout().areas.length===4`, 'layout undo restores split');
    await evaluate(`document.getElementById('redo').click()`); await check(`workspaceLab.getLayout().areas.length===5`, 'layout redo restores split');
    await undo();

    let edge = await bounds('.area-edge.x');
    await mouse('mouseMoved', { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 });
    await wait(120);
    await check(`(()=>{const e=document.querySelector('.area-edge.x'),p=getComputedStyle(e,'::after'),c=p.backgroundColor.match(/[\\d.]+/g);return e.getBoundingClientRect().width===7&&p.width==='1px'&&p.opacity==='1'&&c[0]===c[1]&&c[1]===c[2]&&getComputedStyle(document.getElementById('workspace')).outlineStyle==='none'})()`, 'Visual Studio separator retains a 7px grab zone with a centered 1px visible line');
    const borderShot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'border-hover.png'), Buffer.from(borderShot.data, 'base64'));
    const beforeWidth = await evaluate(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).width`);
    await drag({ x: edge.x + 1, y: edge.y + edge.height / 2 }, { x: edge.x + 1, y: edge.y + edge.height / 2 });
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).width===${beforeWidth}`, 'grabbing off-center without moving does not jump the separator');
    await drag({ x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 }, { x: edge.x + 70, y: edge.y + edge.height / 2 }, 0, true);
    await check(`Math.abs(workspaceLab.getLayout().areas.find(a=>a.id===mainId).width-${beforeWidth})<1e-8`, 'Escape cancels an in-progress boundary resize exactly');
    edge = await bounds('.area-edge.x');
    await drag({ x: edge.x + 1, y: edge.y + edge.height / 2 }, { x: edge.x + 51, y: edge.y + edge.height / 2 }, 0, false,
        () => check(`document.querySelectorAll('.area-edge.resizing').length>0 && document.getElementById('workspace').classList.contains('resizing-x')`, 'resize highlight and cursor remain active during pointer capture'));
    await check(`Math.abs(workspaceLab.getLayout().areas.find(a=>a.id===mainId).width-${beforeWidth}-50/document.getElementById('workspace').clientWidth)<1e-8`, 'off-center drag moves the boundary by exactly the mouse displacement');
    await undo();

    edge = await bounds('.area-edge.x');
    const grab = { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 };
    await mouse('mousePressed', grab, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseMoved', { x: grab.x + 30, y: grab.y }, { buttons: 1 });
    await mouse('mousePressed', { x: grab.x + 30, y: grab.y }, { button: 'right', buttons: 3, clickCount: 1 });
    await mouse('mouseReleased', { x: grab.x + 30, y: grab.y }, { button: 'right', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', { x: grab.x + 30, y: grab.y }, { button: 'left', buttons: 0, clickCount: 1 });
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).width===${beforeWidth} && !document.querySelector('.area-menu')`, 'right click cancels a captured resize without confirming it or opening a menu');

    await evaluate(`document.querySelector('.area-edge.x').focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp' });
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).width===${beforeWidth}`, 'vertical separators ignore perpendicular arrow keys');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft' });
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).width<${beforeWidth} && document.activeElement?.getAttribute('role')==='separator'`, 'keyboard resize moves along the proper axis and retains separator focus');
    await undo();

    const mainId = await evaluate('mainId'), sideId = await evaluate('sideId');
    main = await bounds(`[data-area="${mainId}"]`);
    let side = await bounds(`[data-area="${sideId}"]`);
    await drag({ x: main.x + main.width - 8, y: main.y + 8 }, { x: side.x + 35, y: side.y + side.height / 2 });
    await check(`!workspaceLab.getLayout().areas.some(a=>a.id===sideId) && workspaceLab.getLayout().areas.find(a=>a.id===mainId).width===1 && workspaceLab.getLayout().areas.filter(a=>a.editor==='text').length===1`, 'corner join fills the source remainder without duplicating the editor');
    await undo();
    main = await bounds(`[data-area="${mainId}"]`);
    const propertiesId = await evaluate(`workspaceLab.getLayout().areas.find(a=>a.editor==='properties').id`);
    const properties = await bounds(`[data-area="${propertiesId}"]`);
    await evaluate(`window.beforeJoin=workspaceLab.getLayout()`);
    await drag({ x: main.x + main.width - 8, y: main.y + main.height - 8 },
        { x: properties.x + 20, y: main.y + main.height - 40 }, 0, false, async () => {
            await check(`document.querySelector('.operation-preview').dataset.kind==='join'`, 'unequal join previews a join instead of a split');
            await evaluate(`window.joinPreview=(()=>{const r=document.querySelector('.operation-preview').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
        });
    await check(`(()=>{const l=workspaceLab.getLayout(),s=l.areas.find(a=>a.id===sideId),m=l.areas.find(a=>a.id===mainId);return l.areas.length===4&&l.areas.filter(a=>a.editor==='text').length===1&&s.x===0&&s.width===1&&m.x===0&&m.width===1&&s.y+s.height===m.y})()`, 'screenshot join expands Outliner across the top and keeps one source editor');
    const joinedBounds = await bounds(`[data-area="${mainId}"]`);
    await check(`Object.entries(${JSON.stringify(joinedBounds)}).every(([k,v])=>Math.abs(v-joinPreview[k])<1)`, 'join preview matches the retained editor bounds');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeJoin)`, 'undo restores all original areas and editor state after remainder cleanup');
    main = await bounds(`[data-area="${mainId}"]`); side = await bounds(`[data-area="${sideId}"]`);
    await drag({ x: main.x + main.width - 8, y: main.y + 8 }, { x: side.x + side.width / 2, y: side.y + side.height / 2 }, 2);
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===mainId).editor==='outliner' && document.querySelector(selector(sideId)+' textarea').value.startsWith('Persistent editor text')`, 'Ctrl-corner drag swaps editor contents and state, matching Blender');
    await undo();

    const handle = await bounds(`[data-area="${sideId}"] .area-title-drag`); main = await bounds(`[data-area="${mainId}"]`);
    const relocationPoint = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await mouse('mouseMoved', relocationPoint);
    await mouse('mousePressed', relocationPoint, { button: 'left', buttons: 1, clickCount: 1 });
    await check(`document.querySelector(selector(sideId)).classList.contains('area-relocating') && getComputedStyle(document.querySelector(selector(sideId)+' .area-body'),'::after').content!=='none'`, 'relocation handle immediately dims its source area');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await mouse('mouseReleased', relocationPoint, { button: 'left', buttons: 0, clickCount: 1 });
    await check(`!document.querySelector('.area-relocating')`, 'canceling relocation removes source dimming');
    await evaluate(`window.beforeDock=workspaceLab.getLayout();`);
    await drag({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: main.x + main.width - 200, y: main.y + main.height / 2 }, 0, false, async () => {
        await check(`document.querySelector('.operation-preview').textContent==='Dock right'`, 'screenshot drag previews the right side of the original large viewport');
        await evaluate(`window.previewRect=(()=>{const r=document.querySelector('.operation-preview').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    });
    await check(`(()=>{const l=workspaceLab.getLayout(),m=l.areas.find(a=>a.id===mainId),s=l.areas.find(a=>a.id===sideId),p=l.areas.find(a=>a.editor==='properties'),old=beforeDock.areas.find(a=>a.id===mainId);return l.areas.length===4&&s.x===m.x+m.width&&Math.abs(s.x+s.width-old.x-old.width)<1e-8&&s.height===old.height&&p.y===0&&p.height===1})()`, 'screenshot regression: docking stays in the target, Properties fills the source, and no extra strip appears');
    const dockedBounds = await bounds(`[data-area="${sideId}"]`);
    await check(`!document.querySelector('.area-relocating')`, 'completing relocation removes source dimming');
    await check(`Object.entries(${JSON.stringify(dockedBounds)}).every(([k,v])=>Math.abs(v-previewRect[k])<1)`, 'docking preview agrees with the final area bounds');
    await check(`document.querySelector(selector(mainId)+' textarea').value.startsWith('Persistent editor text')`, 'docking retains the target editor contents');
    await undo();

    main = await bounds(`[data-area="${mainId}"]`);
    await drag({ x: main.x + main.width - 8, y: main.y + 8 }, { x: -20, y: main.y + 50 });
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeDock)`, 'dropping outside the workspace leaves the layout intact');

    main = await bounds(`[data-area="${mainId}"]`);
    await mouse('mouseMoved', { x: main.x + 50, y: main.y + 70 });
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', modifiers: 2 });
    await check(`workspaceLab.getLayout().maximized===mainId && [...document.querySelectorAll('.workspace-area')].filter(e=>!e.hidden).length===1`, 'Ctrl-Space maximizes the editor under the mouse');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', modifiers: 2 });
    await check(`workspaceLab.getLayout().maximized===null`, 'Ctrl-Space restores the full layout');

    await evaluate(`window.testCreateWorkspace=(await import('/libraries/blender-workspace/workspace.js')).createWorkspace;window.testSingleArea=(await import('/libraries/blender-workspace/layout.js')).singleArea;true`);
    await evaluate(`window.peerHost=document.createElement('div');peerHost.id='peer-workspace';peerHost.style.cssText='position:fixed;right:10px;top:80px;width:260px;height:160px;z-index:300';document.body.append(peerHost);window.peer=testCreateWorkspace(peerHost,{layout:testSingleArea('blank'),editors:{blank:{label:'Second workspace',icon:'',create:()=>({})}}});true`);
    await mouse('mouseMoved', { x: main.x + 50, y: main.y + 70 });
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', modifiers: 2 });
    await check(`workspaceLab.getLayout().maximized===mainId && peer.getLayout().maximized===null`, 'only the hovered workspace handles its shortcut');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', modifiers: 2 });
    const peerBounds = await bounds('#peer-workspace');
    await mouse('mouseMoved', { x: peerBounds.x + 60, y: peerBounds.y + 70 });
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', modifiers: 2 });
    await check(`peer.getLayout().maximized!==null && workspaceLab.getLayout().maximized===null`, 'a second workspace handles its own shortcut without altering the first');
    await evaluate(`peer.dispose();peerHost.remove()`);

    await evaluate(`document.querySelector(selector(mainId)+' [aria-label="Area options"]').click()`);
    await check(`!!document.querySelector('.area-menu')`, 'area context menu opens');
    await evaluate(`[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='Split vertically').click()`);
    await mouse('mouseMoved', { x: main.x + main.width / 2, y: main.y + 100 });
    await check(`!document.querySelector('.split-guide').hidden`, 'menu split shows a live preview');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await check(`document.querySelector('.split-guide').hidden && workspaceLab.getLayout().areas.length===4`, 'Escape cancels menu split');
    await evaluate(`choose(mainId,'viewport');window.beforeMenuSplit=workspaceLab.getLayout().areas.find(a=>a.id===mainId);document.querySelector(selector(mainId)+' [aria-label="Area options"]').click();[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='Split vertically').click()`);
    const splitPoint = { x: main.x + main.width / 2, y: main.y + main.height / 2 };
    await mouse('mouseMoved', splitPoint);
    await mouse('mousePressed', splitPoint, { button: 'middle', buttons: 4, clickCount: 1 });
    await mouse('mouseReleased', splitPoint, { button: 'middle', buttons: 0, clickCount: 1 });
    await check(`document.querySelector('.split-guide').classList.contains('y')`, 'middle click flips a menu split direction');
    await check(`workspaceLab.getLayout().areas.length===4 && !document.querySelector('.split-guide').hidden`, 'middle release leaves the split preview active without confirming it');
    await mouse('mousePressed', splitPoint, { button: 'middle', buttons: 4, clickCount: 1 });
    await mouse('mouseReleased', splitPoint, { button: 'middle', buttons: 0, clickCount: 1 });
    await check(`document.querySelector('.split-guide').classList.contains('x')`, 'a second middle click flips the split back to vertical');
    await mouse('mousePressed', splitPoint, { button: 'middle', buttons: 4, clickCount: 1 });
    await mouse('mouseReleased', splitPoint, { button: 'middle', buttons: 0, clickCount: 1 });
    await check(`(()=>{const after=workspaceLab.getLayout().areas.find(a=>a.id===mainId).states.viewport;return ['position','target'].every(key=>after[key].every((value,i)=>Math.abs(value-beforeMenuSplit.states.viewport[key][i])<1e-8))})()`, 'flipping a split inside a 3D editor does not move its camera');
    await mouse('mousePressed', splitPoint, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', splitPoint, { button: 'left', buttons: 0, clickCount: 1 });
    await check(`(()=>{const a=workspaceLab.getLayout().areas.find(a=>a.id===mainId);return workspaceLab.getLayout().areas.length===5&&a.width===beforeMenuSplit.width&&a.height<beforeMenuSplit.height})()`, 'left click confirms the flipped horizontal split');
    await undo();
    await evaluate(`document.querySelector(selector(sideId)+' [aria-label="Area options"]').click();[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='Close area').click()`);
    await check(`!workspaceLab.getLayout().areas.some(a=>a.id===sideId)`, 'close area fills its old space with neighboring editors');
    await undo();
    await check(`(()=>{const before=workspaceLab.getLayout().areas.length;try{workspaceLab.load({version:1,areas:[]})}catch{}return workspaceLab.getLayout().areas.length===before})()`, 'invalid imported layout leaves the working workspace intact');

    await evaluate(`choose(mainId,'viewport')`); await wait(250);
    let shot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'workspace.png'), Buffer.from(shot.data, 'base64'));
    console.log(path.join(profile, 'workspace.png'));
    await wait(220); await call('Page.reload');
    for (let i = 0; i < 70; i++) { if (await evaluate(`typeof workspaceLab!=='undefined' && !!document.querySelector('.workspace-area')`)) break; await wait(100); }
    await wait(200);
    await check(`workspaceLab.getLayout().areas.some(a=>a.states.text?.text?.startsWith('Persistent editor text'))`, 'browser reload restores layout and editor contents');
    const pageCount = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(target => target.type === 'page').length;
    const beforePopouts = await pageCount();
    const duplicateArea = await bounds('.workspace-area');
    await drag({ x: duplicateArea.x + duplicateArea.width - 8, y: duplicateArea.y + 8 },
        { x: duplicateArea.x + duplicateArea.width - 60, y: duplicateArea.y + 70 }, 8);
    for (let i = 0; i < 100 && await pageCount() < beforePopouts + 1; i++) await wait(50);
    assert.equal(await pageCount(), beforePopouts + 1);
    console.log('PASS Shift-corner drag duplicates an editor into a browser window, matching Blender');
    await evaluate(`document.querySelector('.workspace-area [aria-label="Area options"]').click();[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='Duplicate into new window').click()`);
    await wait(300);
    const popouts = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    assert.equal(popouts.filter(target => target.type === 'page' && target.url.includes('#area=')).length, 2, 'duplicate browser windows');
    console.log('PASS duplicate editor opens a separate browser window');
    // Opt-in content sharing across two local editors and actual browser popouts.
    await evaluate(`window.testIds=workspaceLab.getLayout().areas.map(a=>a.id);window.selectTest=(id,type)=>{const s=document.querySelector('[data-area="'+id+'"] select');s.value=type;s.dispatchEvent(new Event('change'));};selectTest(testIds[0],'timeline');selectTest(testIds[1],'timeline');window.scrub=value=>{const s=document.querySelector('.timeline-editor input');s.value=String(value);s.dispatchEvent(new Event('input',{bubbles:true}));};scrub(83)`);
    await check(`[...document.querySelectorAll('.timeline-editor input')].every(e=>e.value==='83')`, 'timeline content updates across local editor instances');
    const popup = popouts.find(target => target.type === 'page' && target.url.includes('#area='));
    const childSocket = new WebSocket(popup.webSocketDebuggerUrl);
    await new Promise(resolve => childSocket.addEventListener('open', resolve, {once:true}));
    let childSeq = 0;
    const childPending = new Map();
    childSocket.addEventListener('message', ({data}) => {
        const message = JSON.parse(data);
        if (childPending.has(message.id)) { childPending.get(message.id)(message.result); childPending.delete(message.id); }
    });
    const childEvaluate = async expression => {
        const id = ++childSeq;
        const response = new Promise(resolve => childPending.set(id, resolve));
        childSocket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
        const result = await response;
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    try {
        for (let i = 0; i < 100; i++) {
            if (await childEvaluate(`typeof workspaceLab!=='undefined' && !!document.querySelector('.editor-select')`)) break;
            await wait(100);
        }
        await childEvaluate(`window.setEditor=type=>{const s=document.querySelector('.editor-select');s.value=type;s.dispatchEvent(new Event('change'));};setEditor('timeline')`);
        await wait(150);
        assert.equal(await childEvaluate(`document.querySelector('.timeline-editor input').value`), '83', 'late mounted popup reads latest shared frame');
        await childEvaluate(`const input=document.querySelector('.timeline-editor input');input.value='127';input.dispatchEvent(new Event('input',{bubbles:true}));`);
        await wait(150);
        await check(`[...document.querySelectorAll('.timeline-editor input')].every(e=>e.value==='127')`, 'popup scrubbing synchronizes both parent timelines');
        await evaluate(`workspaceLab.undo();workspaceLab.redo();scrub(149)`);
        await wait(150);
        assert.equal(await childEvaluate(`document.querySelector('.timeline-editor input').value`), '149', 'sharing survives layout history and flows back to popup');
        await childEvaluate(`setEditor('properties')`);
        await evaluate(`selectTest(testIds[0],'properties');const input=document.querySelector('.properties-editor input');input.value='Shared cube';input.dispatchEvent(new Event('input',{bubbles:true}));`);
        await wait(150);
        assert.equal(await childEvaluate(`document.querySelector('.properties-editor input').value`), 'Shared cube', 'object properties synchronize across windows');
        await evaluate(`selectTest(testIds[0],'viewport');window.cameraBefore=JSON.stringify(workspaceLab.getLayout().areas[0].states.viewport)`);
        await childEvaluate(`setEditor('viewport');window.popCameraBefore=JSON.stringify(workspaceLab.getLayout().areas[0].states.viewport);const canvas=document.querySelector('.viewport-editor canvas');canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:400,bubbles:true,cancelable:true}));`);
        await wait(150);
        assert.equal(await childEvaluate(`JSON.stringify(workspaceLab.getLayout().areas[0].states.viewport)!==popCameraBefore`), true, 'popup camera actually moves');
        await check(`JSON.stringify(workspaceLab.getLayout().areas[0].states.viewport)===cameraBefore`, 'popup camera movement leaves parent viewport independent');
        await childEvaluate(`setEditor('timeline');location.reload()`);
        await wait(100);
        for (let i = 0; i < 100; i++) {
            if (await childEvaluate(`typeof workspaceLab!=='undefined' && typeof setEditor==='undefined' && !!document.querySelector('.editor-select')`)) break;
            await wait(100);
        }
        // Popout hashes restore the original editor type. Reopen Timeline to inspect its content.
        await childEvaluate(`const s=document.querySelector('.editor-select');s.value='timeline';s.dispatchEvent(new Event('change'));`);
        assert.equal(await childEvaluate(`document.querySelector('.timeline-editor input')?.value`), '149', 'popup reload restores shared content');
        console.log('PASS shared content across popup windows, reload, local cameras and layout history');
    } finally { childSocket.close(); }
    await check(`document.documentElement.scrollWidth<=innerWidth`, 'workspace fits the browser width');
    assert.deepEqual(errors, [], 'no runtime or renderer errors');
    console.log('PASS no runtime or renderer errors');
} finally {
    ws?.close(); chrome.kill(); server.closeAllConnections(); server.close();
}
