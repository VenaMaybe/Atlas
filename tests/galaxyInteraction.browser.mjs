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

    await evaluate(`app.study.style({backend:'auto',semantic:false,interactive:true,resolution:1});await app.viewports.volume.cache.ready();true`);await wait(400);
    await evaluate(`window.testStart=performance.now();true`);
    const r=await bounds('[data-area="top"] canvas'),p={x:r.x+r.width/2,y:r.y+r.height/2};
    for(let i=0;i<65;i++){await mouse('mouseWheel',p,{deltaX:0,deltaY:-45});await wait(25);}
    await wait(1200);
    await evaluate(`app.workspace.maximize('top');app.study.detail({strength:1,octaves:6});true`);await wait(600);
    const big=await bounds('[data-area="top"] canvas'),q={x:big.x+big.width/2,y:big.y+big.height/2};
    for(let i=0;i<45;i++){await mouse('mouseWheel',q,{deltaX:0,deltaY:i<24?35:-35});await wait(25);}
    await wait(1200);
    const trace=await evaluate(`({...app.viewports.performance.snapshot(),start:testStart,cache:app.viewports.volume.cache.stats()})`);
    const output=path.join(root,'test/galaxy-atlas/benchmarks/'+(process.argv.includes('--baseline')?'phase3-before':'phase3-after')+'.json');
    await fs.writeFile(output,JSON.stringify(trace,null,2)+'\n');console.log(output);
    const frames=trace.events.filter(e=>e.type==='complete'&&e.time>trace.start),times=frames.map(e=>e.gpuMs).filter(n=>n!==null).sort((a,b)=>a-b);
    console.log({frames:frames.length,direct:frames.filter(e=>e.backend==='direct').length,gpu:{median:times[Math.floor(times.length/2)],p95:times[Math.floor(times.length*.95)],worst:times.at(-1)},longTasks:trace.events.filter(e=>e.type==='long-task')});


    if(process.argv.includes('--primitives')){
        await evaluate(`window.benchmark=await import('./benchmark.js');window.primitiveProgress='starting';window.primitiveDefinition=(await (await fetch('./benchmarks/phase1.json')).json()).definition;benchmark.benchmark(primitiveDefinition,text=>primitiveProgress=text,{frames:5,cases:['face-on','navigation','section-detail','parameter-edit','four-views']}).then(r=>window.primitiveResult=r,e=>window.primitiveError=String(e));true`);
        let previous='';for(let i=0;i<1200;i++){const s=await evaluate(`({done:!!window.primitiveResult,error:window.primitiveError,progress:window.primitiveProgress})`);if(s.error)throw Error(s.error);if(previous!==s.progress){console.log('BENCH '+s.progress);previous=s.progress;}if(s.done)break;await wait(500);}
        const result=await evaluate('window.primitiveResult');assert.ok(result);await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3-primitives.json'),JSON.stringify(result,null,2)+'\n');
    }
    if(process.argv.includes('--curves')){
        await evaluate(`window.construction=await import('./construction.js');window.benchmark=await import('./benchmark.js');window.curveBenchProgress='starting';window.curveBenchError=null;(async()=>{const reports=[];for(const [count,points]of [[1,3],[4,8],[4,24]]){const field=structuredClone(app.study.field);field.edits=[];field.components=Array.from({length:count},(_,i)=>{const c=construction.makeComponent('curve');c.name='Curve '+(i+1);c.density=.6;c.rotation=[i*.13,i*Math.PI*2/count,i*.06];c.textured=true;c.curve={closed:false,points:Array.from({length:points},(_,j)=>{const t=j/(points-1),r=.08+t*.65,angle=t*4.4;return {position:[r*Math.cos(angle),.08*Math.sin(t*8+i),r*Math.sin(angle)],width:.025+.035*(.5+.5*Math.sin(t*6+i)),thickness:.012+.018*t,strength:.4+.6*(1-t)}})};return c;});const result=await benchmark.benchmark(field,text=>curveBenchProgress=count+' x '+points+': '+text,{frames:5,backends:['sampled','procedural','auto'],cases:['face-on','section-detail','parameter-edit','four-views']});reports.push({curves:count,controlPoints:points,result});}return reports;})().then(r=>window.curveBenchResult=r,e=>window.curveBenchError=String(e));true`);
        let previous='';for(let i=0;i<1800;i++){const s=await evaluate(`({done:!!window.curveBenchResult,error:window.curveBenchError,progress:window.curveBenchProgress})`);if(s.error)throw Error(s.error);if(previous!==s.progress){console.log('BENCH '+s.progress);previous=s.progress;}if(s.done)break;await wait(500);}
        const result=await evaluate('window.curveBenchResult');assert.ok(result);await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3-curves.json'),JSON.stringify(result,null,2)+'\n');
    }
    assert.deepEqual(errors,[]);
} finally {ws?.close();chrome.kill();server.closeAllConnections();server.close();}
