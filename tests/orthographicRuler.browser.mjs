// GPU regression for orthographic side rulers. Run: node tests/orthographicRuler.browser.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'starmap-workspace-'));
const baseline = process.env.TEST_BASELINE === '1';
const earlier = name => execFileSync('git',['-c',`safe.directory=${root.replaceAll('\\','/').replace(/\/$/,'')}`,'show',`aa938a4:scripts/${name}`],{cwd:root,encoding:'utf8'}).replaceAll("from './", "from '/scripts/").replaceAll("from \"./", "from \"/scripts/");
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname === '/ruler-test') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>'); return; }
        if (baseline && ['/old-visualAssets.js','/old-cameraClipping.js','/old-gridController.js'].includes(url.pathname)) {
            res.setHeader('Content-Type','text/javascript'); res.end(earlier(url.pathname.slice(5)).replace("from '/scripts/visualAssets.js'","from '/old-visualAssets.js'").replace('from "/scripts/visualAssets.js"','from "/old-visualAssets.js"'));return;
        }
        const file = path.resolve(root, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
        if (!file.startsWith(root)) throw Error('Outside test server.');
        res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream');
        res.end(await fs.readFile(file));
    } catch { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const firefox = process.env.TEST_BROWSER === 'firefox';
const portServer = net.createServer();
await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve));
const debugPort = portServer.address().port;
await new Promise(resolve => portServer.close(resolve));
const bin = firefox ? 'C:/Program Files/Mozilla Firefox/firefox.exe' :
    process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const args = firefox ? ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${debugPort}`, 'about:blank'] :
    ['--headless=new', '--no-sandbox', '--no-first-run', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'];
const chrome = spawn(bin, args, { stdio: ['ignore','pipe','pipe'], windowsHide: true });
let browserLog = ''; chrome.stderr.on('data', data => browserLog += data); chrome.stdout.on('data', data => browserLog += data);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws, context;
try {
    for (let i = 0; i < 100; i++) {
        try { const socket = net.connect(debugPort, '127.0.0.1'); await new Promise((resolve, reject) => {socket.once('connect', resolve);socket.once('error', reject);}); socket.destroy(); break; }
        catch { if (i === 99) throw Error(browserLog); await wait(100); }
    }
    const socketUrl = firefox ? `ws://127.0.0.1:${debugPort}/session` :
        (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(target=>target.type==='page').webSocketDebuggerUrl;
    ws = new WebSocket(socketUrl);
    await new Promise((resolve,reject) => {ws.addEventListener('open', resolve, {once:true});ws.addEventListener('error',reject,{once:true});});
    let sequence = 0;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ({data}) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    });
    const call = async (method, params = {}) => {
        const message = await new Promise((resolve, reject) => {
            const id=++sequence; pending.set(id,resolve); ws.send(JSON.stringify({id,method,params}));
            setTimeout(()=>{if(pending.delete(id))reject(Error('Timeout: '+method));},15000).unref();
        });
        if (message.error || message.type === 'error') throw Error(JSON.stringify(message));
        return message.result;
    };
    if (firefox) {
        await call('session.new',{capabilities:{alwaysMatch:{acceptInsecureCerts:true}}});
        context = (await call('browsingContext.getTree')).contexts[0].context;
    }
    const evaluate = async expression => {
        if (firefox) {
            const result=await call('script.evaluate',{expression:`(async()=>JSON.stringify(await (${expression})))()`,target:{context},awaitPromise:true});
            if(result.type==='exception') throw Error(JSON.stringify(result));
            return JSON.parse(result.result.value);
        }
        const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,replMode:true});
        if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    const url=`http://127.0.0.1:${server.address().port}/ruler-test`;
    if(firefox)await call('browsingContext.navigate',{context,url,wait:'complete'});
    else {await call('Runtime.enable');await call('Page.enable');await call('Page.navigate',{url});}
    await wait(300);
    const result=await evaluate(`await (async()=>{
        const THREE=await import('three');
        const {createMapGrid}=await import('${baseline ? '/old-visualAssets.js' : '/scripts/visualAssets.js'}');
        const {createGridController}=await import('${baseline ? '/old-gridController.js' : '/scripts/gridController.js'}');
        const {updateCameraClipping}=await import('${baseline ? '/old-cameraClipping.js' : '/scripts/cameraClipping.js'}');
        const {createEditingContext}=await import('/scripts/editingContext.js');
        const {createCursorController}=await import('/scripts/cursor.js');
        const scene=new THREE.Scene();scene.background=new THREE.Color('#181c1d');
        const context=createEditingContext({id:'galaxy',unit:'ly'});scene.add(context.frame);
        const grid=createMapGrid();context.frame.add(grid);const controller=createGridController(grid,context);
        const results=[];
        for(const [width,height] of [[490,235],[1064,105]]) {
            const renderer=new THREE.WebGLRenderer({antialias:true,logarithmicDepthBuffer:true});
            renderer.setSize(width,height);document.body.append(renderer.domElement);
            renderer.domElement.style.cssText='position:fixed;inset:0;z-index:100';
            const camera=new THREE.OrthographicCamera(-40,40,40*height/width,-40*height/width,.1,1000);
            const view={camera,renderer,controls:{target:new THREE.Vector3()},plane:'xy'};
            const cursor=createCursorController(scene,[view],context);
            for(const [direction,position] of [['front',[0,0,50]],['back',[0,0,-50]],['right',[50,0,0]],['left',[-50,0,0]]]) {
                camera.position.fromArray(position);camera.lookAt(0,0,0);
                for(const zoom of [1,10,100]) {
                    camera.zoom=zoom;camera.updateProjectionMatrix();
                    for(let frame=0;frame<3;frame++) {
                        cursor.setPosition({x:2,y:1,z:3});cursor.scaleForView(view);
                        controller.prepareForView(view);updateCameraClipping(scene,camera,view.controls.target);
                        renderer.render(scene,camera);
                    }
                    const pixels=new Uint8Array(width*height*4),gl=renderer.getContext();
                    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
                    let bright=0,black=0;
                    for(let y=Math.floor(height/2)-9;y<=Math.ceil(height/2)+9;y++)for(let x=0;x<width;x++) {
                        const i=(y*width+x)*4;
                        if(pixels[i]>70)bright++;
                        if(pixels[i]<10&&pixels[i+1]<10&&pixels[i+2]<10)black++;
                    }
                    results.push({direction,width,height,zoom,bright,black});
                }
            }
            cursor.dispose();controller.removeView(view);renderer.dispose();
            if(width===490)renderer.domElement.remove();
        }
        controller.dispose();return results;
    })()`);
    for(const sample of result) {
        assert.ok(sample.bright>50, 'side ruler and labels render: '+JSON.stringify(sample));
        assert.equal(sample.black,0,'no black strip covers the ruler: '+JSON.stringify(sample));
    }
    console.log((baseline?'Earlier version':'Current version')+': PASS 24 side-view/zoom/viewport combinations in '+(firefox?'Firefox':'Chrome'));
    const shot=await call(firefox?'browsingContext.captureScreenshot':'Page.captureScreenshot',firefox?{context}:{format:'png'});
    await fs.writeFile(path.join(profile,'ruler.png'),Buffer.from(shot.data,'base64'));console.log(path.join(profile,'ruler.png'));
    assert.deepEqual(errors,[]);
}catch(error){console.error(browserLog);throw error;}finally{if(firefox&&ws?.readyState===1){ws.send(JSON.stringify({id:9999,method:'session.end',params:{}}));}ws?.close();chrome.kill();server.closeAllConnections();server.close();}
