// Real Chrome, including shader compilation, pigment pixels and pointer painting.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'galaxy-atlas-'));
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
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1600,1100', 'about:blank'], { stdio: 'ignore', windowsHide: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
    let port;
    for (let i = 0; i < 100; i++) {
        try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await wait(100); }
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
    let sequence = 0; const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        if (pending.has(message.id)) {
            const task = pending.get(message.id); pending.delete(message.id);
            if (message.error) task.reject(Error(message.error.message)); else task.resolve(message.result);
        }
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => { if (pending.delete(id)) reject(Error('Timeout: ' + method)); }, 20000).unref();
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true, replMode: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    async function screenshot(name) {
        const shot = await call('Page.captureScreenshot', { format: 'png' });
        const file = path.join(profile, name + '.png'); await fs.writeFile(file, Buffer.from(shot.data, 'base64')); console.log(file);
    }
    const check = async (expression, label) => {
        if (!await evaluate(expression)) { console.error(errors); await screenshot('failure'); assert.fail(label); }
        console.log('PASS ' + label);
    };
    const bounds = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const mouse = (type, p, extras = {}) => call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extras });
    async function drag(selector, dx, dy, button = 'left') {
        const r = await bounds(selector), p = { x: r.x + r.width * 0.6, y: r.y + r.height * 0.6 };
        const buttons = button === 'middle' ? 4 : 1;
        await mouse('mouseMoved', p); await mouse('mousePressed', p, { button, buttons, clickCount: 1 });
        for (let i = 1; i <= 4; i++) { await mouse('mouseMoved', { x: p.x + dx * i / 4, y: p.y + dy * i / 4 }, { button, buttons }); await wait(50); }
        await mouse('mouseReleased', { x: p.x + dx, y: p.y + dy }, { button, buttons: 0, clickCount: 1 }); await wait(200);
    }
    await call('Runtime.enable'); await call('Page.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/test/galaxy-atlas/` });
    for (let i = 0; i < 150; i++) { if (await evaluate(`document.querySelectorAll('[data-rendered="true"]').length===4`)) break; await wait(100); }
    await evaluate(`window.app=await import('./main.js');window.state=id=>app.workspace.getLayout().areas.find(a=>a.id===id).states.galaxy;`);

    const clickText=async text=>evaluate(`(()=>{const b=[...document.querySelectorAll('.study-panel button')].find(b=>b.textContent===${JSON.stringify(text)});if(!b)throw Error('Missing button '+${JSON.stringify(text)});b.click();return true;})()`);
    const select=async(label,value)=>evaluate(`(()=>{const s=document.querySelector('select[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');if(!s)throw Error('Missing select');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change'));return true;})()`);
    const key=async(code,key,modifiers=0)=>{await call('Input.dispatchKeyEvent',{type:'keyDown',code,key,modifiers});await call('Input.dispatchKeyEvent',{type:'keyUp',code,key,modifiers});};
    await evaluate(`app.study.style({backend:'auto',semantic:false,interactive:true});true`);await wait(300);
    await evaluate(`window.beforeInspector=app.study.snapshot();window.spiral=app.study.field.components.find(c=>c.kind==='spiral');app.viewports.construction.select(spiral.id);window.armsInput=document.querySelector('input[aria-label="Arms"]');armsInput.value='3';armsInput.dispatchEvent(new Event('change'));true`);
    await clickText('Convert spiral to curves');
    await check(`app.study.field.components.filter(c=>c.kind==='curve').length===3`,'spiral conversion uses the currently edited parameters');
    await evaluate(`app.study.load(beforeInspector);true`);
    await select('Construction template','empty');await clickText('Clear components');
    await check(`app.study.field.components.length===0`,'explicit Empty construction removes components');
    await clickText('Draw curve');await wait(100);
    const r=await bounds('[data-area="top"] canvas');
    for(const [x,y]of [[.25,.55],[.5,.35],[.75,.55]]){const p={x:r.x+r.width*x,y:r.y+r.height*y};await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});await mouse('mouseReleased',p,{button:'left',buttons:0,clickCount:1});await wait(40);}
    await key('Enter','Enter');await wait(200);
    await check(`app.study.field.components.length===1&&app.study.field.components[0].curve.points.length===3&&app.viewports.construction.mode==='edit'`,'real orthographic clicks create a persistent density curve');
    await evaluate(`window.renameInput=document.querySelector('input[aria-label="Component name"]');renameInput.value='Renamed curve';renameInput.dispatchEvent(new Event('change'));true`);await clickText('Undo');
    await check(`document.querySelector('input[aria-label="Component name"]').value===app.viewports.construction.component.name`,'component name inspector follows Undo');
    for(const label of ['Closed curve','Procedural modulation']){
        await evaluate(`[...document.querySelectorAll('.component-inspector label')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).querySelector('input').click();true`);await clickText('Undo');
        await check(`[...document.querySelectorAll('.component-inspector label')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).querySelector('input').checked===app.viewports.construction.component.${label==='Closed curve'?'curve.closed':'textured'}`,label+' inspector follows Undo');
    }
    await screenshot('drawn-curve');
    await evaluate(`window.curveId=app.study.field.components[0].id;window.original=structuredClone(app.study.field.components[0].curve.points[2]);true`);
    await drag('[data-area="top"] circle[data-point="2"]',-45,-20);
    await check(`app.study.field.components[0].curve.points[2].position[1]===original.position[1]&&JSON.stringify(app.study.field.components[0].curve.points[2])!==JSON.stringify(original)`,'Top point drag edits X/Z and preserves elevation');
    await evaluate(`window.afterTop=structuredClone(app.study.field.components[0].curve.points[2]);true`);
    await drag('[data-area="front"] circle[data-point="2"]',-15,-25);
    await check(`app.study.field.components[0].curve.points[2].position[1]!==afterTop.position[1]&&Math.abs(app.study.field.components[0].curve.points[2].position[2]-afterTop.position[2])<1e-8`,'Front point drag changes elevation and preserves depth');
    await clickText('Undo');await wait(100);
    await check(`JSON.stringify(app.study.field.components[0].curve.points[2])===JSON.stringify(afterTop)`,'one Undo reverses the complete front drag');
    await clickText('Redo');await wait(100);
    await check(`app.study.field.components[0].curve.points[2].position[1]!==afterTop.position[1]`,'Redo restores the curve operation');

    await evaluate(`window.beforeRight=structuredClone(app.study.field.components[0].curve.points[2]);true`);
    await drag('[data-area="right"] circle[data-point="2"]',12,-12);
    await check(`Math.abs(app.study.field.components[0].curve.points[2].position[0]-beforeRight.position[0])<1e-8&&JSON.stringify(app.study.field.components[0].curve.points[2])!==JSON.stringify(beforeRight)`,'Right point drag edits Z/Y and preserves X');
    await clickText('Undo');await wait(100);
    await evaluate(`window.cancelBefore=JSON.stringify(app.study.field);true`);
    const h=await bounds('[data-area="top"] circle[data-point="2"]'),p={x:h.x+h.width/2,y:h.y+h.height/2};
    await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});await mouse('mouseMoved',{x:p.x-30,y:p.y+15},{button:'left',buttons:1});await key('Escape','Escape');await mouse('mouseReleased',{x:p.x-30,y:p.y+15},{button:'left',buttons:0,clickCount:1});await wait(200);
    await check(`JSON.stringify(app.study.field)===cancelBefore`,'Escape cancels a point drag without a partial model change');

    await evaluate(`window.panBefore=state('top');window.panField=JSON.stringify(app.study.field);true`);
    await drag('[data-area="top"] circle[data-point="2"]',8,4,'middle');
    await check(`JSON.stringify(state('top').target)!==JSON.stringify(panBefore.target)&&JSON.stringify(app.study.field)===panField`,'middle drag over a curve handle navigates without editing density');

    await evaluate(`window.wholeBefore=structuredClone(app.study.field.components[0]);true`);
    const wh=await bounds('[data-area="top"] circle[data-point="2"]'),wp={x:wh.x+wh.width/2,y:wh.y+wh.height/2};
    await mouse('mousePressed',wp,{button:'left',buttons:1,clickCount:1,modifiers:8});await mouse('mouseMoved',{x:wp.x+18,y:wp.y-8},{button:'left',buttons:1,modifiers:8});await mouse('mouseReleased',{x:wp.x+18,y:wp.y-8},{button:'left',buttons:0,clickCount:1,modifiers:8});await wait(100);
    await check(`JSON.stringify(app.study.field.components[0].center)!==JSON.stringify(wholeBefore.center)&&JSON.stringify(app.study.field.components[0].curve.points)===JSON.stringify(wholeBefore.curve.points)`,'Shift-drag moves the component and retains local control points');
    await clickText('Undo');await wait(100);
    await evaluate(`window.oldPoint=structuredClone(app.study.field.components[0].curve.points[2]);app.viewports.construction.pointProperty({width:0.1,thickness:0.04,strength:0.6});true`);
    await clickText('Branch from point');await wait(100);
    await check(`app.study.field.components.length===2&&app.viewports.construction.component.curve.points.length===2`,'branch operation creates an independent editable density curve');
    await clickText('Duplicate');await wait(100);await check(`app.study.field.components.length===3`,'component duplication preserves curve data with a new identity');
    await clickText('Delete component');await wait(100);await check(`app.study.field.components.length===2`,'component deletion preserves other curves');
    await clickText('Draw curve');await key('Escape','Escape');await wait(100);await check(`app.study.field.components.length===2`,'unfinished drawing cancels as a single transaction');
    await evaluate(`window.THREE=await import('three');window.probes=await import('./densityProbe.js');window.curves=await import('./curve.js');window.fieldModule=await import('./field.js');app.study.component(curveId,{center:[0.1,0.03,-0.2],rotation:[0.2,0.5,0.1],scale:[1.2,0.8,1.1],textured:true});app.study.detail({strength:1,octaves:6});window.probePoints=app.study.field.components.flatMap(c=>curves.curveSegments(c.curve).flatMap(s=>[s.a,s.b,[s.a[0]+0.02,s.a[1]+0.01,s.a[2]-0.01]].map(p=>fieldModule.transformPoint(p,c))));window.values=probes.probeDensity(app.viewports.renderer,app.study.field,probePoints);window.error=Math.max(...values.map((n,i)=>Math.abs(n-app.study.sampleDensity(probePoints[i]))));true`);
    await check(`error<0.001&&Math.max(...values)>0.1`,'GPU curves match CPU at transformed centerlines, profiles, joints and off-axis samples');
    await evaluate(`app.study.beginStroke();app.study.paint({x:0,y:0,z:0,radius:0.1,amount:0.4});app.study.paint({x:0,y:0,z:0,radius:0.1,amount:-0.2});app.study.endStroke();await app.viewports.volume.cache.ready();true`);await wait(300);
    await evaluate(`window.entry=app.viewports.volume.cache.front();window.fp=Math.max(...entry.spec.size.map((n,a)=>(entry.spec.bounds.max[a]-entry.spec.bounds.min[a])/n));window.voxels=Array.from({length:256},(_,i)=>[i*37%128,i*17%48,i*53%128].map((n,a)=>entry.spec.bounds.min[a]+(n+.5)/entry.spec.size[a]*(entry.spec.bounds.max[a]-entry.spec.bounds.min[a])));window.cacheValues=probes.probeDensity(app.viewports.renderer,app.study.field,voxels,fp,{texture:entry.target.texture,bounds:entry.spec.bounds});window.cacheError=Math.max(...cacheValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(voxels[i],fp))));true`);
    await check(`cacheError<0.0021`,'GPU cache includes transformed curves and ordered brush edits');
    await evaluate(`window.saved=app.study.snapshot();app.study.installTemplate([],true);app.study.load(saved);true`);await wait(250);
    await check(`app.study.snapshot().version===3&&JSON.stringify(app.study.field)===JSON.stringify(saved.field)&&app.study.field.edits.length===2`,'version 3 roundtrip retains editable points, profiles, transforms and brushes');
    await evaluate(`app.viewports.construction.select(curveId,1);app.viewports.construction.mode='edit';true`);await wait(150);
    await screenshot('construction-curves');
    // A sustained real drag: GPU completion is observed separately from CPU submission.
    const b=await bounds('[data-area="top"] circle[data-point="1"]'),start={x:b.x+b.width/2,y:b.y+b.height/2};
    await evaluate(`window.dragStart=performance.now();true`);await mouse('mousePressed',start,{button:'left',buttons:1,clickCount:1});
    for(let i=1;i<=45;i++){await mouse('mouseMoved',{x:start.x+Math.sin(i*.13)*60,y:start.y+Math.cos(i*.13)*25},{button:'left',buttons:1});await wait(20);}
    await mouse('mouseReleased',{x:start.x+Math.sin(45*.13)*60,y:start.y+Math.cos(45*.13)*25},{button:'left',buttons:0,clickCount:1});await wait(800);
    const trace=await evaluate(`({...app.viewports.performance.snapshot(),dragStart,curveError:error,cacheError,resources:app.viewports.volume.resources.stats(),cache:app.viewports.volume.cache.stats()})`);
    await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3-construction.json'),JSON.stringify(trace,null,2)+'\n');
    await check(`app.viewports.volume.cache.front().revision===app.viewports.volume.cache.revision&&app.study.field.detail.octaves===6`,'latest dragged curve publishes and authored detail remains unchanged');

    const complexTraces=[];
    for(const points of [8,24]){
        await evaluate(`window.factory=await import('./construction.js');window.complex=Array.from({length:4},(_,i)=>{const c=factory.makeComponent('curve');c.name='Complex '+i;c.rotation=[i*.13,i*Math.PI/2,i*.06];c.textured=true;c.curve={closed:false,points:Array.from({length:${points}},(_,j)=>{const t=j/(${points}-1),r=.08+t*.65;return {position:[r*Math.cos(t*4.4),.08*Math.sin(t*8+i),r*Math.sin(t*4.4)],width:.025+.035*(.5+.5*Math.sin(t*6+i)),thickness:.012+.018*t,strength:.4+.6*(1-t)}})};return c;});app.study.installTemplate(complex,true);app.viewports.construction.select(complex[0].id,${Math.floor(points/2)});app.viewports.construction.mode='edit';true`);await wait(300);
        await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(250);
        const h=await bounds(`[data-area="top"] circle[data-point="${Math.floor(points/2)}"]`),p={x:h.x+h.width/2,y:h.y+h.height/2};
        await evaluate(`window.complexStart=performance.now();true`);await mouse('mousePressed',p,{button:'left',buttons:1,clickCount:1});
        for(let i=1;i<=40;i++){await mouse('mouseMoved',{x:p.x+Math.sin(i*.17)*35,y:p.y+Math.cos(i*.17)*18},{button:'left',buttons:1});await wait(20);}
        await mouse('mouseReleased',{x:p.x+Math.sin(40*.17)*35,y:p.y+Math.cos(40*.17)*18},{button:'left',buttons:0,clickCount:1});
        await evaluate(`await app.viewports.volume.cache.ready();true`);await wait(350);
        await evaluate(`window.complexPoints=Array.from({length:256},(_,i)=>[Math.sin(i*1.7)*.7,Math.cos(i*.3)*.1,Math.cos(i*2.3)*.7]);window.complexValues=probes.probeDensity(app.viewports.renderer,app.study.field,complexPoints);window.complexError=Math.max(...complexValues.map((n,i)=>Math.abs(n-app.study.sampleDensity(complexPoints[i]))));true`);
        await check(`complexError<0.001&&app.viewports.volume.cache.front().revision===app.viewports.volume.cache.revision`,`${4*points} variable-profile control points remain numerically correct after continuous dragging`);
        complexTraces.push(await evaluate(`({...app.viewports.performance.snapshot(),start:complexStart,curves:4,points:${points},densityError:complexError,resources:app.viewports.volume.resources.stats(),cache:app.viewports.volume.cache.stats()})`));
    }
    await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3-complex-editing.json'),JSON.stringify(complexTraces,null,2)+'\n');
    await evaluate(`app.viewports.construction.overlays=false;true`);await wait(100);
    await check(`document.querySelector('[data-area="top"] .curve-overlay').style.display==='none'`,'editing overlays hide for atlas inspection');
    assert.deepEqual(errors,[],'no browser or shader errors');console.log('PASS construction browser checks');
} finally {ws?.close();chrome.kill();server.closeAllConnections();server.close();}
