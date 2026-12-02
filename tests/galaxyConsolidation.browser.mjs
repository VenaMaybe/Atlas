// Real Chrome, including shader compilation, pigment pixels and pointer painting.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'galaxy-atlas-'));
const baseline = Object.fromEntries(['volume.js','density.js'].map(name=>[name,execFileSync('git',['-c','safe.directory='+root.replace(/\\/g,'/').replace(/\/$/,''),'show','6a21903:test/galaxy-atlas/'+name],{cwd:root,encoding:'utf8'})]));
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        if(url.pathname.startsWith('/__baseline/')){const source=baseline[url.pathname.slice(12)];if(!source)throw Error('Unknown baseline');res.setHeader('Content-Type','text/javascript');res.end(source);return;}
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
        setTimeout(() => { if (pending.delete(id)) reject(Error('Timeout: ' + method)); }, 120000).unref();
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
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/test/galaxy-atlas/?diagnostic=multiscale` });
    for (let i = 0; i < 150; i++) { if (await evaluate(`document.querySelectorAll('[data-rendered="true"]').length===4`)) break; await wait(100); }
    await evaluate(`window.app=await import('./main.js');window.state=id=>app.workspace.getLayout().areas.find(a=>a.id===id).states.galaxy;`);


    await evaluate(`window.fixture=await import('./multiscale.js');window.probe=await import('./densityProbe.js');window.fields=await import('./field.js');true`);
    await check(`app.study.field.components.length===5&&app.study.appearance.semantic===false`,'isolated deterministic diagnostic starts without semantic fading');
    const clickText=async text=>evaluate(`(()=>{const b=[...document.querySelectorAll('.study-panel button')].find(b=>b.textContent===${JSON.stringify(text)});if(!b)throw Error('Missing '+${JSON.stringify(text)});b.click();return true;})()`);
    const resolutions=[];
    for(const index of [0,1,2,3]){
        const name=await evaluate(`fixture.diagnosticViews[${index}].name`);await clickText(name);await wait(650);
        await evaluate(`await app.viewports.volume.cache.ready();await app.viewports.volume.readyShaders();true`);await wait(250);
        const row=await evaluate(`(()=>{const f=app.study.field,preset=fixture.diagnosticViews[${index}],entry=app.viewports.volume.cache.front(${index===0?'"overview"':'"local"'});if(!entry)throw Error('Missing diagnostic cache');const points=f.components.filter(c=>c.kind==='gaussian').map(c=>c.center);const actual=probe.probeDensity(app.viewports.renderer,f,points);const sampled=probe.probeDensity(app.viewports.renderer,f,points,0,{texture:entry.target.texture,bounds:entry.spec.bounds});return {preset,cache:entry.spec,cellLy:entry.spec.bounds.max.map((n,a)=>(n-entry.spec.bounds.min[a])*50000/entry.spec.size[a]),features:points.map((p,i)=>({position:p,canonical:app.study.sampleDensity(p),direct:actual[i],cached:sampled[i]}))};})()`);
        for(const feature of row.features){feature.insideCache=feature.position.every((n,a)=>n>=row.cache.bounds.min[a]&&n<=row.cache.bounds.max[a]);if(!feature.insideCache){feature.rawClampedTextureSample=feature.cached;feature.cached=null;}}
        assert.ok(row.features.every(p=>Math.abs(p.canonical-p.direct)<.001),JSON.stringify(row));resolutions.push(row);await screenshot('multiscale-'+index);
    }
    const cavity=await evaluate(`app.study.field.components.find(c=>c.id==='diagnostic-cavity').center`);
    assert.ok(resolutions[3].features.at(-1).cached>resolutions[0].features.at(-1).cached+.2,'local cache resolves the small knot missed by overview');
    await evaluate(`app.study.style({sectionOnly:true,section:0});true`);await wait(300);await evaluate(`await app.viewports.volume.readyShaders();true`);await wait(300);
    for(let i=0;i<200;i++){if(await evaluate(`document.querySelectorAll('[data-rendered="true"]').length===4`))break;await wait(100);}
    await screenshot('multiscale-section');
    await check(`document.querySelector('[data-area="top"] .view-readout').textContent.includes('section density')`,'section inspection is explicit and uses the same diagnostic field');
    await check(`document.querySelectorAll('[data-rendered="true"]').length===4&&document.querySelector('[data-area="top"] .view-readout').textContent.includes('section-density')`,'finished section views clear their shader-preparation status');
    await evaluate(`app.viewports.construction.mode='edit';true`);
    await check(`document.querySelector('select[aria-label="Tool"]').value==='edit'`,'brush mode control stays synchronized during curve editing');
    const stored=await evaluate(`localStorage.getItem('starmap.galaxy-material-study.v1')`);assert.equal(stored,null,'fixture does not write the ordinary study key');
    await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3_5-multiscale.json'),JSON.stringify({version:1,units:'ly',resolutionResults:resolutions,notes:['Direct probes use full definition; sampled values reconstruct R8 caches at arbitrary feature centers.','Cell dimensions are measured, not claims of guaranteed feature resolution.','Integrated pigment and section use different density interpretations; compare the Top screenshots.','Out-of-bounds local-cache probes are null; raw clamp-to-edge samples are not valid density estimates there. The renderer uses overview context outside the local volume.']},null,2)+'\n');
    await evaluate(`app.workspace.dispose();app.viewports.dispose();true`);await wait(200);
    if(!process.argv.includes('--study-only')){
    await evaluate(`window.boundedProgress='initializing';(${boundedComparison.toString()})().then(r=>window.boundedResult=r,e=>window.boundedError=String(e));true`);
    let progress='';for(let i=0;i<600;i++){const state=await evaluate(`({done:!!window.boundedResult,error:window.boundedError,progress:window.boundedProgress})`);if(state.error)throw Error(state.error);if(state.progress!==progress){progress=state.progress;console.log('COMPARE '+progress);}if(state.done)break;await wait(200);}
    const comparison=await evaluate(`window.boundedResult`);assert.ok(comparison,'bounded comparison completed');
    await fs.writeFile(path.join(root,'test/galaxy-atlas/benchmarks/phase3_5-bounded-comparison.json'),JSON.stringify(comparison,null,2)+'\n');console.log(JSON.stringify(comparison.rows));
    assert.ok(comparison.rows.every(r=>r.rmsFromOriginal===undefined||r.rmsFromOriginal<1),'matched texture/material renders agree within one 8-bit RMS level');
    }
    assert.deepEqual(errors,[],'no browser or shader errors');console.log('PASS consolidation browser checks'+(process.argv.includes('--study-only')?'':' and bounded-prototype comparison'));
} finally {ws?.close();chrome.kill();server.closeAllConnections();server.close();}

// Serialized into the browser. Baseline modules come directly from the checkpoint's Git objects.
async function boundedComparison(){
    window.boundedProgress='loading original Git modules';
    const THREE=await import('three'),legacy=await import('/__baseline/volume.js'),density=await import('/__baseline/density.js');
    const modern=await import('./volume.js'),fields=await import('./field.js'),cameras=await import('../../scripts/mapCamera.js');
    const renderer=new THREE.WebGLRenderer({antialias:false});renderer.autoClear=false;renderer.setSize(480,320,false);
    const gl=renderer.getContext(),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2'),debug=gl.getExtension('WEBGL_debug_renderer_info');
    const device={renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),gpuTimerSupported:!!timer};
    const pause=()=>new Promise(r=>setTimeout(r,0));
    const stats=values=>{const a=[...values].sort((a,b)=>a-b);return {samples:a.length,median:a.length%2?a[Math.floor(a.length/2)]:(a[a.length/2-1]+a[a.length/2])/2,p95:a[Math.ceil(a.length*.95)-1],worst:a.at(-1)};};
    const complete=()=>{const p=new Uint8Array(4);gl.finish();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);};
    window.boundedProgress='original CPU bake';const cpuBake=[];let data;
    for(let i=0;i<3;i++){const t=performance.now();const baked=density.buildDensity(density.defaultStructure);cpuBake.push(performance.now()-t);if(!data)data=baked;await pause();}
    const original=legacy.createVolume(data),field=fields.fieldFromStructure(density.defaultStructure),current=modern.createVolume(field);
    const appearance={...modern.defaultAppearance,interactive:false,semantic:false,grain:0,contours:0,resolution:1,backend:'reference'};
    const fixed={min:[-1,-.24,-1],max:[1,.24,1]};
    const rows=[];
    try{
        for(const [width,height]of [[480,320],[1200,800]]){
            renderer.setSize(width,height,false);
            for(const direction of ['top','free']){
                const camera=cameras.cameraForSettings({direction,projection:direction==='top'?'orthographic':'perspective',reverse:false},new THREE.Vector3(),undefined,120);
                if(camera.isPerspectiveCamera)camera.aspect=width/height;else{camera.left=-60*width/height;camera.right=-camera.left;}
                camera.updateProjectionMatrix();camera.updateMatrixWorld();
                const pixels=[];
                for(const name of ['original','current-identical-texture']){
                    window.boundedProgress=width+' x '+height+' '+direction+' '+name;
                    const draw=()=>{renderer.setClearColor(appearance.paper,1);renderer.clear();if(name==='original'){original.prepare(camera,appearance,1);renderer.render(original.scene,camera);}else{
                        current.prepare(camera,appearance,1,new THREE.Vector3(),120,false);const u=current.material.uniforms;
                        u.field.value=original.texture;u.boundsMin.value.fromArray(fixed.min);u.boundsMax.value.fromArray(fixed.max);u.cacheMin.value.fromArray(fixed.min);u.cacheMax.value.fromArray(fixed.max);u.focusRadius.value=10;
                        current.render(renderer,camera,appearance,false);
                    }};
                    for(let i=0;i<2;i++){draw();complete();await pause();}
                    const gpu=[],wall=[],cpu=[];
                    for(let i=0;i<7;i++){
                        const q=timer?gl.createQuery():null;if(q)gl.beginQuery(timer.TIME_ELAPSED_EXT,q);
                        const t=performance.now();draw();cpu.push(performance.now()-t);if(q)gl.endQuery(timer.TIME_ELAPSED_EXT);complete();wall.push(performance.now()-t);
                        if(q){while(!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))await pause();if(!gl.getParameter(timer.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);gl.deleteQuery(q);}await pause();
                    }
                    const image=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,image);pixels.push(image);
                    const row={name,viewport:[width,height],direction,gpuMs:gpu.length?stats(gpu):null,cpuSubmissionMs:stats(cpu),completedWallMs:stats(wall)};
                    if(name!=='original'){let sum=0;for(let i=0;i<image.length;i+=4)for(let c=0;c<3;c++)sum+=(image[i+c]-pixels[0][i+c])**2;row.rmsFromOriginal=Math.sqrt(sum/(width*height*3));}
                    rows.push(row);
                }
            }
        }
        window.boundedProgress='localized paint and GPU generations';const paintCpu=[];for(let i=0;i<7;i++){const copy=data.slice(),t=performance.now();density.paintDensity(copy,{x:.3,y:0,z:.2,radius:.05,amount:.22});paintCpu.push(performance.now()-t);}
        const generation=[];
        for(let i=0;i<3;i++){
            const next=structuredClone(field);next.components[0].density+=i*.01;current.cache.update(next);
            const t=performance.now();current.cache.request(renderer,'overview',{bounds:fixed,size:[128,48,128]});await current.cache.ready();
            const entry=current.cache.front();generation.push({wallMs:performance.now()-t,gpuMs:entry.gpuMilliseconds});
        }
        return {version:1,baselineCommit:'6a21903',device,configuration:{samples:112,contours:0,grain:0,pigmentResolution:1,texture:[128,48,128],bounds:fixed,components:3,detailStrength:0,warmups:2,measuredFrames:7},rows,cpuOriginalBakeMs:stats(cpuBake),cpuOriginalSmallStampMs:stats(paintCpu),gpuOverviewGeneration:generation,
            notes:['Both renderers sample the identical original R8 texture, with identical bounds, cameras, samples, pigment and full output dimensions.','Current test uses its CPU-reference selection only to bind an externally supplied texture; no CPU bake is timed in render rows. Focus radius covers the complete ray, giving the same 112 positions as the original.','Current output has the extra pigment/composite pass. Grain/contours are disabled for a controlled absorption comparison; no draft reductions or Auto pixel caps are used.','Legacy CPU build and localized in-place painting timings exclude GPU upload/draw. GPU generation wall includes scheduling/fences; GPU arithmetic is separate. These operations are not equal latency/quality equivalents.','Seven frames make p95 the largest sample. Synchronous readback occurs only in this test. The original cannot represent the new density curves without an adapter; historical prototype measurements use its supported primitive scene.']};
    }finally{original.dispose();current.dispose();renderer.dispose();}
}
