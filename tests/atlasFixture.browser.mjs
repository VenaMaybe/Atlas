// Real main-map integration, isolated profile. Run: node tests/atlasFixture.browser.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = await fs.mkdtemp(path.join(os.tmpdir(), 'starmap-atlas-fixture-'));
const profile = path.join(output, 'chrome-profile');
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        const file = path.resolve(root, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
        const relative = path.relative(root, file);
        if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('Outside test server.');
        res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream');
        res.end(await fs.readFile(file));
    } catch { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const bin = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--no-first-run', '--disable-features=BackForwardCache', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore', windowsHide: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
    let port;
    for (let i = 0; i < 100; i++) {
        try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
        catch { await wait(100); }
    }
    assert.ok(port, 'Chrome exposes its debugging endpoint');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
    let sequence = 0;
    const pending = new Map(), errors = [];
    ws.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
        const callback = pending.get(message.id);
        if (callback) { pending.delete(message.id); callback(message); }
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence;
        const timeout = setTimeout(() => { pending.delete(id); reject(Error(`Timeout: ${method}`)); }, 30000);
        pending.set(id, message => { clearTimeout(timeout); message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result); });
        ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
    };
    const until = async (expression, label) => {
        for (let i = 0; i < 300; i++) { if (await evaluate(expression)) return; await wait(100); }
        console.error('Browser errors:', errors, 'Artifacts:', output);
        console.error(await evaluate(`window.fixtureAPI?({rendering:fixtureAPI.app.mapRendering.stats(),failure:fixtureAPI.app.galaxyScene.stats().failure}):document.body.innerText`));
        throw Error(`Timeout: ${label}`);
    };
    await call('Runtime.enable'); await call('Page.enable');
    const origin = `http://127.0.0.1:${server.address().port}`;
    // Seed ordinary project/layout records before visiting the isolated development page.
    await call('Page.navigate', { url: `${origin}/index.html` });
    await until(`document.querySelectorAll('#map-workspace canvas').length===4`, 'ordinary map');
    const before = await evaluate(`(()=>{
        localStorage.setItem('starmap.map-workspace.v2', JSON.stringify({sentinel:'keep-layout'}));
        const session=sessionStorage.getItem('starmap.live-session');
        localStorage.setItem('starmap.live/'+session+'/fixture-sentinel','keep-project');
        return {session};
    })()`);
    // pagehide saves the ordinary layout; remember the final value after navigation.
    await call('Page.navigate', { url: `${origin}/test/atlas-baseline/` });
    await until(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`, 'fixture boot');
    await evaluate(`(async()=>{window.fixtureAPI=await (await import('/test/atlas-baseline/browser.js')).ready;return true})()`);
    const ordinaryLayout = await evaluate(`localStorage.getItem('starmap.map-workspace.v2')`);
    assert.equal(await evaluate(`fixtureAPI.app.worldStore.getSnapshot().celestialObjects.length`), 281);
    assert.equal(await evaluate(`fixtureAPI.app.worldStore.getSnapshot().celestialGroups.length`), 2);
    assert.equal(await evaluate(`fixtureAPI.app.mapRendering.stats().contexts`), 1);
    assert.equal(await evaluate(`fixtureAPI.app.mapRendering.stats().surfaces`), 4);
    assert.equal(await evaluate(`sessionStorage.getItem('starmap.live-session')`), before.session);
    assert.equal(await evaluate(`new URL(location.href).searchParams.get('mapWindow')`), 'fixture');
    console.log('PASS deterministic fixture loads into the real shared main map in an isolated session');

    for (const pose of ['exterior', 'edge', 'interior', 'inside-cross', 'outward', 'dense', 'sparse']) {
        const count = await evaluate(`(()=>{fixtureAPI.setPose(${JSON.stringify(pose)});return fixtureAPI.app.mapRendering.stats().surfaces})()`);
        assert.equal(count, 4, 'camera staging disposes old view resources');
        await wait(150);
    }
    await evaluate(`fixtureAPI.setPath('inside-turn',0.5);true`);
    assert.deepEqual(await evaluate(`fixtureAPI.app.workspace.getLayout().areas.find(a=>a.id==='map').states.map.target`), [8000, 100, -14000]);
    await evaluate(`fixtureAPI.app.commands.editEntity('landmark',{name:'Temporary edit'});fixtureAPI.app.commands.undo();true`);
    assert.equal(await evaluate(`fixtureAPI.app.worldStore.getEntity('landmark').name`), 'κ — Harbor of Many Suns');
    console.log('PASS all poses/path staging retain four surfaces and editing remains undoable');

    await evaluate(`fixtureAPI.setPose('interior');true`);
    await until(`fixtureAPI.app.mapRendering.stats().windows.every(w=>w.frames>0)`, 'all four rendered windows');
    // Require a real volume draw, not just the foreground symbols. Do not require converged LOD.
    await until(`fixtureAPI.app.galaxyScene.stats().pigment?.views.some(v=>v.ready)`, 'galaxy image');
    const diagnostics = await evaluate(`({rendering:fixtureAPI.app.mapRendering.stats(),galaxy:fixtureAPI.app.galaxyScene.stats(),userAgent:navigator.userAgent,dpr:devicePixelRatio})`);
    assert.ok(!diagnostics.galaxy.failure, diagnostics.galaxy.failure);
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(output, 'interior-smoke.png'), Buffer.from(screenshot.data, 'base64'));
    await fs.writeFile(path.join(output, 'smoke-diagnostics.json'), JSON.stringify(diagnostics, null, 2));
    assert.equal(await evaluate(`localStorage.getItem('starmap.map-workspace.v2')`), ordinaryLayout);
    assert.equal(await evaluate(`localStorage.getItem('starmap.live/'+${JSON.stringify(before.session)}+'/fixture-sentinel')`), 'keep-project');
    await call('Page.navigate', { url: `${origin}/index.html` });
    await until(`document.querySelectorAll('#map-workspace canvas').length===4`, 'return to ordinary map');
    assert.equal(await evaluate(`Object.keys(localStorage).some(k=>k.startsWith('starmap.live/atlas-fixture-')||k.startsWith('starmap.popout-layout/atlas-fixture-'))`), false,
        'fixture visit cleans up its transient storage after the main application flush');
    assert.deepEqual(errors, [], 'no browser or WebGL errors');
    console.log('PASS real volume output, ordinary-session isolation, no browser/WebGL errors');
    console.log(`Smoke artifacts (not performance baselines): ${output}`);
} finally {
    ws?.close(); chrome.kill(); server.closeAllConnections(); server.close();
    await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), wait(2000)]);
    if (path.dirname(path.resolve(profile)) !== path.resolve(output) || path.basename(profile) !== 'chrome-profile') throw Error('Unsafe test profile cleanup path');
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
