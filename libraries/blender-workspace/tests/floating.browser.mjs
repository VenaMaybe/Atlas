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
    let interceptedDrag;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Input.dragIntercepted') interceptedDrag = message.params.data;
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

    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/window-lib-demo/?layout=floating` });
    for (let i=0;i<100;i++) {
        if(await evaluate(`typeof workspaceLab!=='undefined' && document.querySelectorAll('.area-floating').length===2`)) break;
        await wait(100);
    }
    await wait(300);
    const click = async selector => {
        const r=await bounds(selector), p={x:r.x+r.width/2,y:r.y+r.height/2};
        await mouse('mouseMoved',p); await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1}); await wait(60);
    };
    await evaluate(`window.sel=id=>'[data-area="'+id+'"]';window.initial=workspaceLab.getLayout();window.notes=initial.floating[0].id;window.pinned=initial.floating[1].id;window.tile=initial.areas[0].id;`);
    await check(`initial.areas.length===4 && initial.floating.length===2 && !!document.querySelector('.launcher-editor')`, 'floating demo includes two floats and an editor-driven launcher');
    await check(`Math.abs(document.querySelector(sel(notes)+' .area-tabs').getBoundingClientRect().width-105)<1`, 'single-tab titles use map2 compact width by default');
    await evaluate(`workspaceLab.addTab(notes,'timeline');window.emptyBefore=workspaceLab.getLayout().floating.find(a=>a.id===notes)`);
    let empty = await evaluate(`(()=>{const strip=document.querySelector(sel(notes)+' .area-tabs'), r=strip.getBoundingClientRect(), last=strip.lastElementChild.getBoundingClientRect();return {x:(last.right+r.right)/2,y:r.y+r.height/2,valid:r.right-last.right>15}})()`);
    assert.ok(empty.valid,'tab strip exposes blank space for the test');
    await drag(empty,{x:empty.x+20,y:empty.y+25});
    await check(`(()=>{const a=workspaceLab.getLayout().floating.find(a=>a.id===notes);return a.tabs.length===2 && a.x>emptyBefore.x && a.y>emptyBefore.y})()`, 'empty tab-strip header space moves the complete floating window');
    await evaluate(`workspaceLab.undo();workspaceLab.undo()`);
    await check(`(()=>{const f=document.querySelector(sel(notes));const r=f.getBoundingClientRect();return document.elementFromPoint(r.x+30,r.y+40).closest('[data-area]')===f})()`, 'floating windows render and receive input above tiled editors');
    await evaluate(`workspaceLab.focusWindow(notes)`);
    await check(`+document.querySelector(sel(pinned)).style.zIndex>+document.querySelector(sel(notes)).style.zIndex`, 'pinned windows stay above a newly focused unpinned window');
    await check(`getComputedStyle(document.querySelector(sel(pinned)+' .floating-pin')).backgroundColor!=='rgba(0, 0, 0, 0)'`, 'pinned state remains visibly highlighted in the compact theme');
    await click(await evaluate(`sel(notes)+' .floating-pin'`));
    await check(`workspaceLab.getLayout().floating.find(a=>a.id===notes).pinned && +document.querySelector(sel(notes)).style.zIndex>+document.querySelector(sel(pinned)).style.zIndex`, 'pin icon raises a window into the pinned stack');
    await click(await evaluate(`sel(notes)+' .floating-pin'`));
    await check(`!workspaceLab.getLayout().floating.find(a=>a.id===notes).pinned`, 'pin icon toggles back to normal floating order');
    await evaluate(`window.beforeMove=workspaceLab.getLayout().floating.find(a=>a.id===notes);window.canvas=document.querySelector('.viewport-editor canvas')`);
    let r=await bounds(await evaluate(`sel(notes)+' .area-title-drag'`));
    await drag({x:r.x+r.width/2,y:r.y+r.height/2},{x:r.x+r.width/2+35,y:r.y+r.height/2+30},0,false,async()=>{
        await check(`document.querySelector(sel(notes)).classList.contains('area-relocating')`, 'moving a floating header dims its source content');
    });
    await check(`(()=>{const a=workspaceLab.getLayout().floating.find(a=>a.id===notes);return a.x>beforeMove.x && a.y>beforeMove.y && document.querySelector('.viewport-editor canvas')===canvas})()`, 'dragging moves the float without remounting tiled editors');
    await evaluate(`window.beforeResize=workspaceLab.getLayout().floating.find(a=>a.id===notes)`);
    r=await bounds(await evaluate(`sel(notes)+' .floating-resize.se'`));
    await drag({x:r.x+r.width/2,y:r.y+r.height/2},{x:r.x+r.width/2+45,y:r.y+r.height/2+35});
    await check(`(()=>{const a=workspaceLab.getLayout().floating.find(a=>a.id===notes);return a.width>beforeResize.width && a.height>beforeResize.height})()`, 'floating corner resizes both dimensions');
    await evaluate(`window.beforeCancel=workspaceLab.getLayout()`);
    r=await bounds(await evaluate(`sel(notes)+' .area-title-drag'`));
    await drag({x:r.x+r.width/2,y:r.y+r.height/2},{x:r.x+r.width/2+30,y:r.y+r.height/2+20},0,true);
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeCancel)`, 'Escape cancels floating movement');
    await evaluate(`window.handle=workspaceLab.openEditor({editor:'text',placement:'floating',title:'API document',key:'document:a',content:{documentId:'a'},state:{text:'API content'},bounds:{x:70,y:60,width:360,height:220}})`);
    await check(`(()=>{const a=workspaceLab.getLayout().floating.find(a=>a.id===handle.areaId);return a.tabs[0].content.documentId==='a' && document.querySelector(sel(a.id)+' textarea').value==='API content' && Math.abs(document.querySelector(sel(a.id)).getBoundingClientRect().width-360)<2})()`, 'open API passes content and local state and accepts pixel bounds');
    await evaluate(`window.reused=workspaceLab.openEditor({editor:'text',placement:'tab',key:'document:a'})`);
    await check(`reused.areaId===handle.areaId && workspaceLab.getLayout().floating.length===3`, 'keyed reuse focuses the existing editor without duplicating it');
    await evaluate(`workspaceLab.dockWindow(handle.areaId,tile)`);
    await check(`workspaceLab.getLayout().areas.find(a=>a.id===tile).tabs.some(t=>t.id===handle.tabId) && workspaceLab.getLayout().floating.length===2`, 'API docks a floating editor as a tab');
    await evaluate(`workspaceLab.closeEditor(handle)`);
    await check(`!workspaceLab.getLayout().areas.some(a=>a.tabs.some(t=>t.id===handle.tabId))`, 'returned handles can close their editor after docking');
    // A whole floating header docks over a tiled header.
    r=await bounds(await evaluate(`sel(notes)+' .area-title-drag'`));
    let target=await bounds(await evaluate(`sel(tile)+' .area-header'`));
    await drag({x:r.x+r.width/2,y:r.y+r.height/2},{x:target.x+200,y:target.y+target.height/2},0,false,async()=>{
        await check(`!document.querySelector('.operation-preview').hidden`, 'floating docking shows a target preview');
    });
    await check(`!workspaceLab.getLayout().floating.some(a=>a.id===notes) && workspaceLab.getLayout().areas.find(a=>a.id===tile).tabs.length===2`, 'dropping a floating header attaches its tab group');
    await evaluate(`workspaceLab.undo()`);
    await check(`workspaceLab.getLayout().floating.some(a=>a.id===notes)`, 'undo restores a docked floating group');
    r=await bounds(await evaluate(`sel(notes)+' .area-title-drag'`));
    target=await bounds(await evaluate(`sel(tile)+' .area-header'`));
    const shiftFrom={x:r.x+r.width/2,y:r.y+r.height/2}, shiftTo={x:target.x+220,y:target.y+target.height/2};
    await mouse('mouseMoved',shiftFrom); await mouse('mousePressed',shiftFrom,{button:'left',buttons:1,clickCount:1});
    await mouse('mouseMoved',{x:shiftFrom.x+10,y:shiftFrom.y+10},{button:'left',buttons:1});
    await mouse('mouseMoved',shiftTo,{button:'left',buttons:1});
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Shift',code:'ShiftLeft',modifiers:8});
    await mouse('mouseReleased',shiftTo,{button:'left',buttons:0,clickCount:1,modifiers:8});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Shift',code:'ShiftLeft'});
    await check(`workspaceLab.getLayout().floating.some(a=>a.id===notes) && document.querySelector('.operation-preview').hidden`, 'Shift pressed after movement suppresses docking at release');
    await evaluate(`workspaceLab.undo()`);
    await evaluate(`window.positionHandle=workspaceLab.openEditor({editor:'properties',placement:'floating',position:{anchor:'bottom-right',offsetX:24,offsetY:30},size:{width:300,height:200}})`);
    await check(`(()=>{const root=document.getElementById('workspace').getBoundingClientRect(), r=document.querySelector(sel(positionHandle.areaId)).getBoundingClientRect();return Math.abs(root.right-r.right-24)<1 && Math.abs(root.bottom-r.bottom-30)<1 && Math.abs(r.width-300)<1 && Math.abs(r.height-200)<1})()`, 'opening API positions and sizes floats relative to a corner with pixel offsets');
    await evaluate(`workspaceLab.closeEditor(positionHandle)`);
    for (const sourceSelector of [' .area-title-drag',' .area-corner.br']) {
        const sourceRect=await bounds(await evaluate(`sel(tile)+${JSON.stringify(sourceSelector)}`));
        const from={x:sourceRect.x+sourceRect.width/2,y:sourceRect.y+sourceRect.height/2};
        const to={x:from.x-40,y:from.y+25};
        await mouse('mouseMoved',from); await mouse('mousePressed',from,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseMoved',{x:from.x-10,y:from.y+10},{button:'left',buttons:1});
        await mouse('mouseMoved',to,{button:'left',buttons:1});
        await mouse('mouseReleased',to,{button:'left',buttons:0,clickCount:1,modifiers:8});
        await check(`workspaceLab.getLayout().floating.some(a=>a.id===tile)`, 'Shift at release floats a tiled group from '+sourceSelector.trim());
        await evaluate(`workspaceLab.undo()`);
    }
    // An editor can invoke the scoped API itself.
    await click('.launcher-editor [data-open-placement="floating"]');
    await check(`workspaceLab.getLayout().floating.length===3`, 'an editor can open another editor as a floating window');
    await evaluate(`window.splitHandle=workspaceLab.openEditor({editor:'properties',placement:'split',targetAreaId:tile,side:'left',state:{selected:'Cube'}})`);
    await check(`workspaceLab.getLayout().areas.length===5 && workspaceLab.getLayout().areas.some(a=>a.id===splitHandle.areaId)`, 'API opens an editor in a requested split');
    await evaluate(`workspaceLab.closeEditor(splitHandle)`);
    await evaluate(`tile=workspaceLab.getLayout().areas.find(a=>a.editor==='viewport').id`);
    // Make floating is available without an icon in the area context menu.
    r=await bounds(await evaluate(`sel(tile)+' .area-header'`));
    await mouse('mousePressed',{x:r.x+250,y:r.y+10},{button:'right',buttons:2,clickCount:1});
    await mouse('mouseReleased',{x:r.x+250,y:r.y+10},{button:'right',buttons:0,clickCount:1});
    await check(`[...document.querySelectorAll('.area-menu button')].some(b=>b.textContent==='Make floating')`, 'right-click menu offers Make floating');
    await evaluate(`[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='Make floating').click()`);
    await check(`workspaceLab.getLayout().floating.some(a=>a.id===tile)`, 'context-menu action floats an existing tab group');
    await evaluate(`window.saved=workspaceLab.getLayout();workspaceLab.load(JSON.parse(JSON.stringify(saved)));`);
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(saved)`, 'floating bounds, groups, stack and pins round-trip through layout JSON');
    for (const theme of ['blender','visual-studio']) {
        await evaluate(`workspaceLab.setTheme('${theme}')`);
        await check(`document.querySelectorAll('.area-floating .floating-pin:not([hidden])').length===workspaceLab.getLayout().floating.length`, theme+' shows floating controls');
    }

    await evaluate(`window.tabSource=workspaceLab.openEditor({editor:'text',placement:'floating',bounds:{x:30,y:200,width:320,height:200}});window.tabTarget=workspaceLab.getLayout().areas.find(a=>a.editor==='launcher').id`);
    await call('Input.setInterceptDrags', { enabled: true });
    async function nativeDrag(selector, destination, inspect = async () => {}, modifiers = 0) {
        interceptedDrag = undefined;
        const rect = await bounds(selector), from = { x: rect.x + Math.min(rect.width / 2, 50), y: rect.y + rect.height / 2 };
        await mouse('mouseMoved', from);
        await mouse('mousePressed', from, { button: 'left', buttons: 1, clickCount: 1 });
        for (let i = 1; i <= 5 && !interceptedDrag; i++) {
            await mouse('mouseMoved', { x: from.x + i * 8, y: from.y + i * 3 }, { button: 'left', buttons: 1 }); await wait(30);
        }
        for (let i = 0; i < 30 && !interceptedDrag; i++) await wait(30);
        assert.ok(interceptedDrag, 'real draggable item supplies native browser drag data');
        for (const type of ['dragEnter', 'dragOver']) await call('Input.dispatchDragEvent', { type, x: destination.x, y: destination.y, data: interceptedDrag, modifiers });
        await inspect();
        await call('Input.dispatchDragEvent', { type: 'drop', x: destination.x, y: destination.y, data: interceptedDrag, modifiers });
        await mouse('mouseReleased', destination, { button: 'left', buttons: 0, clickCount: 1 });
        await wait(180);
    }

    target=await bounds(await evaluate(`sel(tabTarget)+' .area-header'`));
    await nativeDrag(await evaluate(`sel(tabSource.areaId)+' .area-tab'`),{x:target.x+80,y:target.y+target.height/2});
    await check(`!workspaceLab.getLayout().floating.some(a=>a.id===tabSource.areaId) && workspaceLab.getLayout().areas.find(a=>a.id===tabTarget).tabs.some(t=>t.id===tabSource.tabId)`, 'dragging the sole tab from a float attaches it and closes its empty floating window');
    await nativeDrag(await evaluate(`sel(tabTarget)+' .area-tab[aria-selected="true"]'`),{x:target.x+180,y:target.y+target.height/2},async()=>{},8);
    await check(`workspaceLab.getLayout().floating.some(a=>a.tabs.some(t=>t.id===tabSource.tabId))`, 'Shift at tab drop detaches the editor as floating instead of grouping or reordering');
    await evaluate(`workspaceLab.undo()`);
    await evaluate(`workspaceLab.undo();workspaceLab.focusWindow(tabSource.areaId)`);
    await click(await evaluate(`sel(tabSource.areaId)+' .floating-close'`));
    await check(`!workspaceLab.getLayout().floating.some(a=>a.id===tabSource.areaId)`, 'floating close control closes the complete group');
    await evaluate(`window.saved=workspaceLab.getLayout()`);
    await wait(250);
    await call('Page.reload');
    for(let i=0;i<100;i++){if(await evaluate(`typeof workspaceLab!=='undefined' && typeof saved==='undefined'`))break;await wait(50);}
    await check(`workspaceLab.getLayout().floating.length===4 && workspaceLab.getLayout().floating.some(a=>a.pinned)`, 'browser reload restores floating windows and pinned state');
    const screenshot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(profile,'floating.png'),Buffer.from(screenshot.data,'base64'));
    console.log('Screenshot: '+path.join(profile,'floating.png'));
    await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
    for(let i=0;i<100;i++){if(await evaluate(`document.querySelectorAll('.map-view canvas').length===4`))break;await wait(100);}
    await evaluate(`window.app=await import('./scripts/map.js');window.workspaceLab=app.workspace;window.beforeWorld=JSON.stringify(app.worldStore.getSnapshot());window.originalMap=app.workspace.getLayout().areas.find(a=>a.id==='front').states.map;app.workspace.floatWindow('front',{x:90,y:70,width:420,height:300});`);
    await check(`!!document.querySelector('[data-area="front"].area-floating .map-view canvas') && app.workspace.getLayout().floating[0].states.map.direction===originalMap.direction`, 'main map editor can float while retaining its camera');
    await evaluate(`app.workspace.pinWindow('front',true);window.mapHandle=app.workspace.openEditor({editor:'map',placement:'floating',state:originalMap,bounds:{x:100,y:400,width:360,height:220}})`);
    await check(`document.querySelectorAll('.area-floating .map-view canvas').length===2 && app.workspace.getLayout().floating.find(a=>a.id==='front').pinned`, 'main map supports new floating instances and pins');
    await evaluate(`app.workspace.dockWindow(mapHandle.areaId,'map');app.workspace.closeEditor(mapHandle);app.workspace.dockWindow('front','map','right');`);
    await check(`app.workspace.getLayout().floating.length===0 && document.querySelectorAll('.map-view canvas').length===4 && JSON.stringify(app.worldStore.getSnapshot())===beforeWorld`, 'main map floating, grouping and redocking preserve the shared world');
    assert.deepEqual(errors,[],'no runtime or renderer errors');
    console.log('PASS no runtime or renderer errors');
} finally {
    ws?.close(); chrome.kill(); server.closeAllConnections(); server.close();
}
