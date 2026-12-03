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
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'blender-workspace-tabs-'));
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
    `--user-data-dir=${profile}`, '--window-size=1200,1000', 'about:blank'], { stdio: 'ignore', windowsHide: true });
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
    async function undo() { await evaluate(`document.getElementById('undo').click()`); await wait(70); }
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/libraries/blender-workspace/?layout=tabs` });
    for (let i = 0; i < 100; i++) {
        if (await evaluate(`typeof workspaceLab!=='undefined' && document.querySelectorAll('.workspace-area').length===4`)) break;
        await wait(100);
    }
    await evaluate('document.fonts.ready'); await wait(250);
    await evaluate(`window.mainId=workspaceLab.getLayout().areas[0].id;window.otherId=workspaceLab.getLayout().areas[1].id;window.tabIds=workspaceLab.getLayout().areas[0].tabs.map(t=>t.id);window.mainSelector='[data-area="'+mainId+'"]';window.otherSelector='[data-area="'+otherId+'"]';`);
    await check(`workspaceLab.getLayout().areas[0].tabs.length===8 && document.querySelector(mainSelector+' .area-header').getBoundingClientRect().height<35`, 'demo opens eight tabs within one compact header');
    await check(`(()=>{const grip=document.querySelector(mainSelector+' .area-title-drag'),r=grip.getBoundingClientRect(),s=getComputedStyle(grip),icon=getComputedStyle(grip,'::before');const controls=document.querySelector(mainSelector+' .area-editor-controls:not([hidden])');return r.width>=24 && parseFloat(icon.width)+parseFloat(s.paddingLeft)+parseFloat(s.paddingRight)<=r.width && controls.getBoundingClientRect().right<=r.left;})()`, 'settings reserve enough horizontal space for the relocation icon and its padding');
    await check(`!document.querySelector('.area-tab-add') && [...document.querySelectorAll('.area-header-actions')].every(h=>h.lastElementChild.getAttribute('aria-label')==='Area options') && [...document.querySelectorAll('.area-editor-tab')].every(e=>e.hidden)`, 'headers have no add button or separate type selector and end with Area options');
    const optionsBox = await bounds(await evaluate(`mainSelector+' [aria-label="Area options"]'`));
    const optionsPoint = { x: optionsBox.x + optionsBox.width / 2, y: optionsBox.y + optionsBox.height / 2 };
    await mouse('mousePressed', optionsPoint, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', optionsPoint, { button: 'left', buttons: 0, clickCount: 1 });
    await check(`!!document.querySelector('.area-menu') && getComputedStyle(document.querySelector(mainSelector+' .area-header')).paddingRight==='0px'`, 'flush Area options button remains clickable beneath the corner split handle');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await call('Emulation.setDeviceMetricsOverride', { width: 2000, height: 1000, deviceScaleFactor: 1, mobile: false });
    await wait(180);
    await check(`document.querySelector(mainSelector+' .area-tab-overflow').hidden && [...document.querySelectorAll(mainSelector+' .area-tab')].every(tab=>!tab.hidden)`, 'a wide header uses its full available space and exposes every tab');
    await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1000, deviceScaleFactor: 1, mobile: false });
    await wait(180);
    await evaluate(`document.querySelector(mainSelector+' .area-tab[data-tab="'+tabIds[1]+'"]').click()`);
    await check(`workspaceLab.getLayout().areas[0].activeTab===tabIds[1] && !document.querySelector('.workspace-dropdown-menu')`, 'clicking an inactive tab switches editors without opening its type menu');
    await evaluate(`document.querySelector(mainSelector+' .area-tab[aria-selected="true"]').click()`);
    await check(`!!document.querySelector('.workspace-dropdown-menu')`, 'clicking the already-active tab opens its type menu');
    await evaluate(`document.querySelector(mainSelector+' .area-tab[data-tab="'+tabIds[0]+'"]').click()`);
    await check(`workspaceLab.getLayout().areas[0].activeTab===tabIds[0] && !document.querySelector('.workspace-dropdown-menu')`, 'switching away from an open type menu dismisses it without opening another');
    await evaluate(`document.querySelector(mainSelector+' .area-tab[aria-selected="true"]').click()`);
    await check(`!!document.querySelector('.workspace-dropdown-menu') && document.activeElement.classList.contains('area-tab')`, 'clicking a tab title opens its anchored editor-type menu');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await check(`!document.querySelector(mainSelector+' .area-tab-overflow').hidden && document.querySelectorAll(mainSelector+' .area-tab[hidden]').length>0`, 'excess tabs appear in double-chevron overflow');
    await check(`(()=>{const icons=document.querySelectorAll(mainSelector+' .area-overflow-icon [data-icon="expand_more"]');return icons.length===2 && getComputedStyle(icons[0],'::before').fontFamily.includes('Workspace Material Symbols') && getComputedStyle(icons[0],'::before').fontSize===getComputedStyle(document.querySelector(mainSelector+' [data-icon="more_horiz"]'),'::before').fontSize;})()`, 'overflow chevrons use the same icon font and size as the other header actions');
    const overflowButton = await bounds(await evaluate(`mainSelector+' .area-tab-overflow'`));
    const overflowPoint = { x: overflowButton.x + overflowButton.width / 2, y: overflowButton.y + overflowButton.height / 2 };
    await mouse('mousePressed', overflowPoint, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', overflowPoint, { button: 'left', buttons: 0, clickCount: 1 });
    await check(`document.querySelectorAll('.area-tab-menu-item').length===document.querySelectorAll(mainSelector+' .area-tab[hidden]').length && [...document.querySelectorAll('.area-tab-menu-item')].every(e=>e.draggable)`, 'overflow lists every hidden tab as a draggable item');
    await check(`!document.querySelector('.area-tab-menu-item .area-tab-arrow') && document.querySelector(mainSelector+' .area-tab-arrow').dataset.icon==='expand_more'`, 'overflow rows omit misleading carets and tab dropdowns use the icon pack');
    await evaluate(`document.querySelector('.area-tab-menu-item:last-child').click()`);
    await check(`workspaceLab.getLayout().areas[0].activeTab===tabIds[7] && !document.querySelector(mainSelector+' .area-tab[aria-selected="true"]').hidden && !document.querySelector('.workspace-dropdown-menu')`, 'selecting overflow pins the selected tab into the header without opening its type menu');
    await evaluate(`workspaceLab.activateTab(mainId,tabIds[0]);window.firstCanvas=document.querySelector(mainSelector+' .editor-host:not([hidden]) canvas');const direction=document.querySelector(mainSelector+' .area-editor-controls:not([hidden]) select');direction.value='top';direction.dispatchEvent(new Event('change'));workspaceLab.activateTab(mainId,tabIds[1]);`);
    await check(`document.querySelector(mainSelector+' .area-editor-controls:not([hidden]) select').value==='front'`, 'second viewport tab retains its own direction setting');
    await evaluate(`workspaceLab.activateTab(mainId,tabIds[0])`);
    await check(`document.querySelector(mainSelector+' .area-editor-controls:not([hidden]) select').value==='top' && document.querySelector(mainSelector+' .editor-host:not([hidden]) canvas')===firstCanvas`, 'switching back retains local settings and mounted viewport');
    await evaluate(`workspaceLab.activateTab(mainId,tabIds[1]);const selector=document.querySelector(mainSelector+' .editor-select');selector.value='timeline';selector.dispatchEvent(new Event('change'));`);
    await check(`workspaceLab.getLayout().areas[0].tabs[0].editor==='viewport' && workspaceLab.getLayout().areas[0].tabs[1].editor==='timeline'`, 'editor-type dropdown changes only the active tab');
    await evaluate(`const input=document.querySelector(mainSelector+' .editor-host:not([hidden]) .timeline-editor input')||document.querySelector(mainSelector+' .editor-host:not([hidden]) input');input.value='93';input.dispatchEvent(new Event('input',{bubbles:true}));`);
    await check(`document.querySelector(otherSelector+' .timeline-editor input').value==='93'`, 'shared timeline content synchronizes between tabbed areas');

    // Start a real HTML drag, intercept its native data, then deliver the browser drop.
    await call('Input.setInterceptDrags', { enabled: true });
    async function nativeDrag(selector, destination, inspect = async () => {}) {
        interceptedDrag = undefined;
        const rect = await bounds(selector), from = { x: rect.x + Math.min(rect.width / 2, 50), y: rect.y + rect.height / 2 };
        await mouse('mouseMoved', from);
        await mouse('mousePressed', from, { button: 'left', buttons: 1, clickCount: 1 });
        for (let i = 1; i <= 5 && !interceptedDrag; i++) {
            await mouse('mouseMoved', { x: from.x + i * 8, y: from.y + i * 3 }, { button: 'left', buttons: 1 }); await wait(30);
        }
        for (let i = 0; i < 30 && !interceptedDrag; i++) await wait(30);
        assert.ok(interceptedDrag, 'real draggable item supplies native browser drag data');
        for (const type of ['dragEnter', 'dragOver']) await call('Input.dispatchDragEvent', { type, x: destination.x, y: destination.y, data: interceptedDrag });
        await inspect();
        await call('Input.dispatchDragEvent', { type: 'drop', x: destination.x, y: destination.y, data: interceptedDrag });
        await mouse('mouseReleased', destination, { button: 'left', buttons: 0, clickCount: 1 });
        await wait(180);
    }
    await evaluate(`window.singleAreaId=workspaceLab.getLayout().areas[2].id;window.singleTab=workspaceLab.getLayout().areas[2].tabs[0];window.beforeSingleMove=workspaceLab.getLayout();`);
    const singleSelector = await evaluate(`'[data-area="'+singleAreaId+'"] .area-tab'`);
    const targetHeader = await bounds(await evaluate(`mainSelector+' .area-header'`));
    await nativeDrag(singleSelector, { x: targetHeader.x + targetHeader.width / 2, y: targetHeader.y + targetHeader.height / 2 });
    await check(`workspaceLab.getLayout().areas.length===3 && !workspaceLab.getLayout().areas.some(a=>a.id===singleAreaId) && workspaceLab.getLayout().areas.find(a=>a.id===mainId).tabs.some(t=>t.id===singleTab.id) && !document.querySelector('.workspace-dropdown-menu')`, 'dragging a sole tab groups it and closes the source area without opening a type menu');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeSingleMove)`, 'undo restores a sole-tab source area and all editor states');
    await evaluate(`workspaceLab.activateTab(mainId,tabIds[0]);document.querySelector(mainSelector+' .area-tab-overflow').click();window.hiddenMoveId=document.querySelector('.area-tab-menu-item').dataset.tab;window.beforeMove=workspaceLab.getLayout();`);
    const otherHeader = await bounds(await evaluate(`otherSelector+' .area-header'`));
    await nativeDrag('.area-tab-menu-item', { x: otherHeader.x + otherHeader.width / 2, y: otherHeader.y + otherHeader.height / 2 });
    await check(`!workspaceLab.getLayout().areas.find(a=>a.id===mainId).tabs.some(t=>t.id===hiddenMoveId) && workspaceLab.getLayout().areas.find(a=>a.id===otherId).tabs.some(t=>t.id===hiddenMoveId)`, 'dragging a hidden tab out of overflow moves it to another area');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeMove)`, 'undo restores the complete tab groups after overflow drag');
    await evaluate(`workspaceLab.activateTab(mainId,tabIds[0]);window.beforeDetach=workspaceLab.getLayout();`);
    const main = await bounds(await evaluate('mainSelector'));
    await nativeDrag(await evaluate(`mainSelector+' .area-tab[aria-selected="true"]'`), { x: main.x + main.width / 2, y: main.y + main.height - 45 }, async () => {
        await check(`document.getElementById('workspace').classList.contains('tab-drag-detached') && !document.querySelector('.operation-preview').hidden && getComputedStyle(document.querySelector('.tab-drag-origin .area-body'),'::after').content!=='none'`, 'leaving the header releases the tab, dims source contents and enables docking');
    });
    await check(`workspaceLab.getLayout().areas.length===5 && workspaceLab.getLayout().areas.filter(a=>a.tabs.some(t=>t.id===tabIds[0])).length===1`, 'dragging a tab to an edge creates a separate area with one instance');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeDetach)`, 'undo restores an edge-detached tab and its local view settings');
    await evaluate(`window.beforeClose=workspaceLab.getLayout();document.querySelector(mainSelector+' .area-tab[aria-selected="true"] .area-tab-close').click()`);
    await check(`workspaceLab.getLayout().areas[0].tabs.length===7`, 'close button removes only its editor tab');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeClose)`, 'undo restores a closed tab');
    await evaluate(`window.beforeReorder=workspaceLab.getLayout()`);
    const firstTab = await bounds(await evaluate(`mainSelector+' .area-tab[aria-selected="true"]'`));
    const secondTabSelector = await evaluate(`mainSelector+' .area-tab[data-tab="'+tabIds[1]+'"]'`);
    await nativeDrag(secondTabSelector, { x: firstTab.x + firstTab.width / 2, y: firstTab.y + firstTab.height / 2 }, async () => {
        await check(`document.getElementById('workspace').classList.contains('tab-drag-snapped') && document.querySelector('.operation-preview').hidden && Math.abs(document.querySelector('.tab-drag-ghost').getBoundingClientRect().top-document.querySelector(mainSelector+' .area-header').getBoundingClientRect().top)<1 && getComputedStyle(document.querySelector('.tab-drag-origin .area-body'),'::after').content==='none'`, 'reordering stays horizontal without graying the contents or showing a docking overlay');
    });
    await check(`workspaceLab.getLayout().areas[0].tabs[0].id===tabIds[1]`, 'dragging inline tabs reorders the group');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeReorder)`, 'reordering is undoable without losing tab state');
    const sourceHeader = await bounds(await evaluate(`mainSelector+' .area-header'`));
    await nativeDrag(secondTabSelector, { x: firstTab.x + firstTab.width / 2, y: sourceHeader.y + sourceHeader.height + 20 }, async () => {
        await check(`document.getElementById('workspace').classList.contains('tab-drag-snapped') && document.querySelector('.operation-preview').hidden`, 'small vertical movement remains snapped to the header');
    });
    await undo();
    await check(`!document.querySelector('.tab-drag-ghost') && !document.querySelector('.tab-drag-origin') && !document.getElementById('workspace').classList.contains('tab-drag-snapped')`, 'drop cleans up ghost, dimming and drag modes');
    await evaluate(`document.querySelector(mainSelector+' .area-tab[aria-selected="true"]').focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F2', code: 'F2' });
    await evaluate(`const input=document.querySelector('.area-tab-name');input.value='Main camera';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));`);
    await check(`workspaceLab.getLayout().areas[0].tabs[0].title==='Main camera'`, 'F2 renames an editor instance independently of its settings');
    await undo();
    await evaluate(`window.beforeAdd=workspaceLab.getLayout();document.querySelector(mainSelector+' [aria-label="Area options"]').click();[...document.querySelectorAll('.area-menu button')].find(b=>b.textContent==='New editor tab').click()`);
    await check(`workspaceLab.getLayout().areas[0].tabs.length===9`, 'area menu adds another instance of the active editor type');
    await undo();
    await check(`JSON.stringify(workspaceLab.getLayout())===JSON.stringify(beforeAdd)`, 'undo removes an added tab');
    await evaluate(`document.querySelector(mainSelector+' .area-tab-overflow').click()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await check(`!document.querySelector('.area-tab-menu') && document.activeElement.classList.contains('area-tab-overflow')`, 'Escape closes overflow and restores keyboard focus');
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(profile, 'tabs.png'), Buffer.from(screenshot.data, 'base64')); console.log(path.join(profile, 'tabs.png'));
    await wait(250); await call('Page.reload');
    for (let i = 0; i < 100; i++) { if (await evaluate(`typeof workspaceLab!=='undefined' && document.querySelectorAll('.workspace-area').length===4`)) break; await wait(100); }
    await check(`workspaceLab.getLayout().areas[0].tabs.length===8 && workspaceLab.getLayout().areas[0].tabs[0].states.viewport.direction==='top'`, 'reload preserves tab order, identities and local settings');
    await call('Emulation.setDeviceMetricsOverride', { width: 680, height: 850, deviceScaleFactor: 1, mobile: false });
    await wait(250);
    await check(`[...document.querySelectorAll('.area-header')].every(h=>h.scrollWidth<=h.clientWidth+1) && document.documentElement.scrollWidth<=innerWidth`, 'compact headers fit narrower areas and overflow hidden tabs');
    await check(`[...document.querySelectorAll('.area-header')].every(header=>{const h=header.getBoundingClientRect(),actions=header.querySelector('.area-header-actions').getBoundingClientRect(),menu=header.querySelector('[aria-label="Area options"]').getBoundingClientRect(),maximize=header.querySelector('[aria-label="Maximize area"]').getBoundingClientRect();return Math.abs(actions.right-h.right)<1 && h.right-menu.right<=2 && maximize.right<=menu.left;})`, 'narrow single and multi-tab headers keep their action group pinned to the right edge');
    await evaluate(`workspaceLab.setTheme('blender')`); await wait(150);
    await check(`!!document.querySelector('.area-tab[aria-selected="true"]:not([hidden])')`, 'tabs also work with the Blender theme');
    await check(`!document.querySelector('.workspace-area .area-editor-controls:not([hidden]) select').hidden`, 'viewport settings retain a usable native dropdown in the Blender theme');
    await evaluate(`document.querySelector('.area-tab[aria-selected="true"]').click()`);
    await check(`!!document.querySelector('.workspace-dropdown-menu') && getComputedStyle(document.querySelector('.workspace-dropdown-menu')).backgroundColor!=='rgba(0, 0, 0, 0)'`, 'tab-title type menu also opens with an opaque surface in the Blender theme');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    assert.deepEqual(errors, [], 'no runtime errors'); console.log('PASS no runtime errors');
} finally {
    ws?.close(); chrome.kill(); server.closeAllConnections(); server.close();
}
