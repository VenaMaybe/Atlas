// Linked main-map browser windows. Run: node tests/mapPopout.browser.mjs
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

    await call('Runtime.enable');await call('Page.enable');
    await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
    for(let i=0;i<100;i++){if(await evaluate(`document.querySelectorAll('.map-view canvas').length===4`))break;await wait(100);}
    await evaluate(`window.app=await import('./scripts/map.js');app.commands.placeEntity({x:1,y:0,z:0});true`);
    await wait(100);
    await evaluate(`window.mapTab=app.workspace.getLayout().areas.find(a=>a.id==='top').activeTab;app.workspace.addTab('top','yaml');app.workspace.activateTab('top',mapTab);true`);
    await evaluate(`document.querySelector('[data-area="top"] [aria-label="Area options"]').click();true`);
    await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Duplicate into new window').click();true`);
    let target;
    for(let i=0;i<100;i++){target=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page'&&t.url.includes('mapSession='));if(target)break;await wait(100);}
    assert.ok(target,'real area menu opens a popup');
    const child=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>child.addEventListener('open',r,{once:true}));
    let childSeq=0;const childPending=new Map();
    child.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);if(childPending.has(m.id)){childPending.get(m.id)(m.result);childPending.delete(m.id);}});
    const childCall=(method,params={})=>new Promise((resolve,reject)=>{const id=++childSeq;childPending.set(id,resolve);child.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(childPending.delete(id))reject(Error('child timeout '+method));},15000).unref();});
    const childEval=async expression=>{const r=await childCall('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,replMode:true,userGesture:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
    await childCall('Runtime.enable');
    for(let i=0;i<100;i++){if(await childEval(`!!document.querySelector('.map-view canvas')`))break;await wait(100);}
    await childEval(`window.app=await import('./scripts/map.js');true`);
    assert.equal(await childEval(`app.worldStore.getEntities().length`),1);console.log('PASS popup hydrates the live world');
    assert.equal(await childEval(`app.workspace.getLayout().areas[0].tabs.length`),2);console.log('PASS popup copies the complete tab group');
    await childEval(`app.commands.placeEntity({x:2,y:0,z:0});true`);await wait(150);
    await check(`app.worldStore.getEntities().length===2`,'popup edits reach original');
    assert.deepEqual(await evaluate(`app.selectionState.getIds()`),await childEval(`app.selectionState.getIds()`));console.log('PASS selection includes newly created shared objects');
    await evaluate(`app.commands.undo();true`);await wait(150);
    assert.equal(await childEval(`app.worldStore.getEntities().length`),1);console.log('PASS undo is shared');
    await childEval(`app.commands.redo();true`);await wait(150);
    await check(`app.worldStore.getEntities().length===2`,'redo is shared');
    await childCall('Input.dispatchMouseEvent',{type:'mousePressed',x:300,y:300,button:'middle',buttons:4,clickCount:1});
    await childCall('Input.dispatchMouseEvent',{type:'mouseMoved',x:360,y:340,button:'middle',buttons:4});
    await childCall('Input.dispatchMouseEvent',{type:'mouseReleased',x:360,y:340,button:'middle',buttons:0,clickCount:1});
    const camera=await childEval(`JSON.stringify(app.workspace.getLayout().areas[0].states.map,(_,v)=>typeof v==='number'?Math.round(v*1e8)/1e8:v)`);
    await evaluate(`app.commands.resetCameras();(()=>{const s=document.querySelector('[data-area="front"] select[aria-label="Editor type"]');s.value='yaml';s.dispatchEvent(new Event('change'));})();true`);await wait(100);
    assert.equal(await childEval(`JSON.stringify(app.workspace.getLayout().areas[0].states.map,(_,v)=>typeof v==='number'?Math.round(v*1e8)/1e8:v)`),camera);console.log('PASS camera and layout remain independent');
    await evaluate(`window.yamlAce=ace.edit(document.querySelector('[data-area="front"] [data-yaml-element="yaml-input"]'));(()=>{const text=yamlAce.getValue(),name='Unnamed celestialGroup',offset=text.indexOf(name),pos=yamlAce.session.doc.indexToPosition(offset,0);yamlAce.session.replace({start:pos,end:{row:pos.row,column:pos.column+name.length}},'Linked group');})();true`);
    await wait(500);
    assert.equal(await childEval(`app.worldStore.getEntities().some(e=>e.name==='Linked group')`),true);console.log('PASS real YAML editing reaches popup world');
    const invalid='Locations: [broken';
    await evaluate(`yamlAce.setValue(${JSON.stringify(invalid)},-1);true`);
    await wait(450);
    assert.equal(await childEval(`app.yamlDocument.getState().text`),invalid);
    assert.equal(await childEval(`(()=>{try{app.commands.placeEntity({x:3,y:0,z:0});return false;}catch{return true;}})()`),true);
    console.log('PASS invalid draft is shared and protects the world');
    await childEval(`app.yamlDocument.undo();true`);await wait(150);
    await check(`!app.yamlDocument.hasDraft()&&app.worldStore.getEntities().length===2`,'discarding invalid draft is shared');
    await childEval(`app.commands.setPlacementType('star');app.galaxyScene.configureDebugDisplay({showFps:true});true`);await wait(150);
    await check(`app.commands.getPlacementType()==='star'&&app.galaxyScene.debugDisplay().showFps`,'Add palette and render preferences are shared');
    await evaluate(`app.commands.editProject({title:'Linked project',description:''});true`);await wait(150);
    assert.equal(await childEval(`app.worldStore.getSnapshot().project.title`),'Linked project');
    await childCall('Page.reload');await wait(900);await childEval(`window.app=await import('./scripts/map.js');true`);
    assert.equal(await childEval(`app.worldStore.getEntities().length`),2);console.log('PASS popup reload restores live project');
    await childEval(`window.realOpen=window.open;window.open=()=>null;document.querySelector('[aria-label="Area options"]').click();[...document.querySelectorAll('button')].find(b=>b.textContent==='Duplicate into new window').click();window.open=realOpen;true`);
    assert.match(await childEval(`document.getElementById('workspace-status').textContent`),/blocked the popup/);console.log('PASS blocked popup reports failure without losing project');
    assert.equal(await childEval(`(()=>{const key='starmap.live/'+app.liveSession.id+'/document',wire=JSON.parse(localStorage.getItem(key));wire.id=crypto.randomUUID();localStorage.setItem(key,JSON.stringify(wire));try{app.commands.placeEntity({x:9,y:0,z:0});return false;}catch(e){return e.message.includes('retry');}})()`),true);
    await wait(150);assert.equal(await childEval(`app.worldStore.getEntities().length`),2);console.log('PASS a stale revision rejects an edit before changing the world');
    const parentId=targets.find(t=>t.type==='page').id;
    await childCall('Target.closeTarget',{targetId:parentId});await wait(150);
    await childEval(`app.commands.placeEntity({x:4,y:0,z:0});true`);
    assert.equal(await childEval(`app.worldStore.getEntities().length`),3);console.log('PASS popup keeps editing after original closes');
    const corner=await childEval(`(()=>{const r=document.querySelector('.area-corner.br').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await childCall('Input.dispatchMouseEvent',{type:'mousePressed',...corner,button:'left',buttons:1,modifiers:8,clickCount:1});
    await childCall('Input.dispatchMouseEvent',{type:'mouseMoved',x:corner.x-60,y:corner.y-60,button:'left',buttons:1,modifiers:8});
    await childCall('Input.dispatchMouseEvent',{type:'mouseReleased',x:corner.x-60,y:corner.y-60,button:'left',buttons:0,modifiers:8,clickCount:1});
    let descendants=[];for(let i=0;i<60;i++){descendants=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t=>t.type==='page'&&t.url.includes('mapSession='));if(descendants.length===2)break;await wait(100);}
    assert.equal(descendants.length,2);console.log('PASS Shift-corner duplication works from a surviving popup');
    assert.deepEqual(errors,[]);child.close();
} finally { ws?.close();chrome.kill();server.closeAllConnections();server.close();await new Promise(r=>chrome.once('exit',r));await fs.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}

