// Run from map2: node test/atlas-baseline/measure.mjs [new-output-directory]
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { launchChrome, wait } from './chrome.mjs';
import { summarizeRun } from './metrics.mjs';
import { createAtlasFixture } from './fixture.js';
import { cameraPaths } from './cameras.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = process.argv[2] ? path.resolve(process.argv[2]) : await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-baseline-results-'));
if (process.argv[2]) { await fs.mkdir(path.dirname(output), { recursive: true }); await fs.mkdir(output); }
const hash = data => createHash('sha256').update(data).digest('hex');
async function sources() {
    const result = {};
    async function walk(dir) {
        for (const entry of await fs.readdir(path.join(root, dir), { withFileTypes: true })) {
            const name = path.posix.join(dir, entry.name);
            if (entry.isDirectory()) await walk(name);
            else if (/\.(js|mjs|css|json)$/.test(entry.name)) result[name] = hash(await fs.readFile(path.join(root, name)));
        }
    }
    for (const dir of ['scripts', 'libraries']) await walk(dir);
    for (const file of ['fixture.js', 'cameras.js', 'browser.js', 'measurement.js', 'measure.mjs', 'metrics.mjs']) {
        const name = 'test/atlas-baseline/' + file; result[name] = hash(await fs.readFile(path.join(root, name)));
    }
    return result;
}
const sourceHashes = await sources();
const browser = await launchChrome(root);
try {
    const { call, evaluate } = browser;
    const until = async (expression, timeout = 30000) => {
        const start = Date.now();
        do { if (await evaluate(expression)) return true; await wait(100); } while (Date.now() - start < timeout);
        return false;
    };
    await call('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `${browser.origin}/test/atlas-baseline/` });
    assert.ok(await until(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`), 'fixture boot');
    await evaluate(`(async()=>{window.fixtureAPI=await (await import('/test/atlas-baseline/browser.js')).ready;window.meter=(await import('/test/atlas-baseline/measurement.js')).instrumentFixture(fixtureAPI);return true})()`);
    assert.ok(await until(`meter.ready()`), 'capture live views');
    const cold = { observedAtNavigationMs: await evaluate('performance.now()'), state: await evaluate('meter.snapshot()') };
    const coldAllViewsReady = await until(`meter.snapshot().galaxy.pigment?.views.length===4&&meter.snapshot().galaxy.pigment.views.every(v=>v.ready)`, 30000);
    cold.allViewsReady = coldAllViewsReady; cold.readyAtNavigationMs = await evaluate('performance.now()'); cold.after = await evaluate('meter.snapshot()');
    const system = await call('SystemInfo.getInfo').catch(() => null); // Page target may not expose browser-only SystemInfo.
    const hardware = await evaluate(`(()=>{const gl=fixtureAPI.app.mapRendering.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return {userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,deviceMemory:navigator.deviceMemory??null,renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),vendor:gl.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR),webglVersion:gl.getParameter(gl.VERSION),timerQuery:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),dpr:devicePixelRatio}})()`);
    console.log('Cold readiness recorded:', coldAllViewsReady, hardware.renderer);
    const runs = [];
    async function checkpoint() {
        await fs.writeFile(path.join(output, 'samples.json.gz'), gzipSync(JSON.stringify(runs), { level: 6 }));
        await fs.writeFile(path.join(output, 'progress.json'), JSON.stringify({ complete: false, hardware, cold, runs: runs.map(r => ({ name: r.name, summary: r.summary })) }, null, 2));
    }
    for (const name of ['approach', 'inside-turn', 'label-density']) {
        await evaluate(`meter.move(${JSON.stringify(name)},0);true`); await wait(2000);
        const before = await evaluate('meter.snapshot()');
        await evaluate('meter.start();true'); const start = Date.now();
        const duration = cameraPaths[name].durationSeconds * 1000, steps = Math.round(duration / 200);
        for (let i = 0; i <= steps; i++) {
            await evaluate(`meter.move(${JSON.stringify(name)},${i / steps});true`);
            await wait(Math.max(0, start + (i + 1) * 200 - Date.now()));
        }
        await wait(800);
        const durationMs = Date.now() - start, data = await evaluate('meter.stop()');
        runs.push({ name, before, data, summary: summarizeRun(data, durationMs) });
        await checkpoint();
        console.log(name, JSON.stringify(runs.at(-1).summary.activeView));
    }
    // Saturated live motion, without per-input label-export work or editor rebuilds.
    await evaluate(`meter.move('inside-turn',0,false);true`); await wait(1000);
    await evaluate('meter.start();true');
    const continuousStart = Date.now();
    await evaluate(`new Promise((resolve,reject)=>{let start;function step(now){try{start??=now;const t=Math.max(0,Math.min(1,(now-start)/8000));meter.move('inside-turn',t,false);if(t<1)requestAnimationFrame(step);else resolve(true);}catch(error){reject(error);}}requestAnimationFrame(step);})`);
    await wait(800);
    const continuous = await evaluate('meter.stop()');
    runs.push({ name: 'continuous-inside-turn', drive: 'requestAnimationFrame, eight-second path plus drain', data: continuous, summary: summarizeRun(continuous, Date.now() - continuousStart) });
    await checkpoint();
    console.log('continuous-inside-turn', JSON.stringify(runs.at(-1).summary.activeView));
    // Exercise the actual interaction library with trusted middle-button panning events.
    await evaluate(`fixtureAPI.setPose('dense');true`); await wait(800);
    const rect = await evaluate(`(()=>{const r=document.querySelector('[data-area="map"] canvas').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await evaluate('meter.start();true'); const controllerStart = Date.now();
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'middle', buttons: 4, clickCount: 1 });
    for (let i = 1; i <= 16; i++) { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + i * 4, y: rect.y + i, button: 'middle', buttons: 4 }); await wait(100); }
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + 64, y: rect.y + 16, button: 'middle', buttons: 0, clickCount: 1 });
    await wait(800);
    const controllerData = await evaluate('meter.stop()');
    runs.push({ name: 'controller-pan', data: controllerData, summary: summarizeRun(controllerData, Date.now() - controllerStart) });
    await checkpoint();
    assert.ok(controllerData.inputs.length > 0, 'trusted controller events captured');
    assert.ok(runs.at(-1).summary.controllerInput.freshVolumeCopyMs.count > 0, 'controller input produces matching volume images');
    assert.ok(runs.every(run => run.data.trace.length > 0), 'real volume submissions measured in every run');
    await evaluate('meter.dispose();true');
    const screenshots = [];
    for (const theme of ['dark', 'light']) {
        // Use the existing theme editor rather than adding a fixture-only theme implementation.
        await evaluate(`(()=>{const a=fixtureAPI.app,l=a.workspace.getLayout();a.workspace.addTab('top','theme');for(const scope of ['ui','atlas']){const el=document.querySelector('[data-theme-scope="'+scope+'"]');el.checked=${theme === 'light'};el.dispatchEvent(new Event('change'));}a.workspace.load(l);return true})()`);
        for (const pose of ['exterior', 'interior', 'dense']) {
            await evaluate(`fixtureAPI.setPose(${JSON.stringify(pose)});true`); await wait(2000);
            const name = `${theme}-${pose}-dpr1.webp`;
            const image = await call('Page.captureScreenshot', { format: 'webp', quality: 75 });
            await fs.writeFile(path.join(output, name), Buffer.from(image.data, 'base64'));
            screenshots.push({ file: name, theme, pose, viewport: [1500, 1000], dpr: 1, state: await evaluate('fixtureAPI.app.galaxyScene.stats()') });
        }
    }
    await call('Emulation.setDeviceMetricsOverride', { width: 1000, height: 760, deviceScaleFactor: 2, mobile: false });
    await evaluate(`fixtureAPI.app.selectionState.setIds([]);fixtureAPI.setPose('interior');true`); await wait(2000);
    const image = await call('Page.captureScreenshot', { format: 'webp', quality: 75 });
    await fs.writeFile(path.join(output, 'light-interior-dpr2-unselected.webp'), Buffer.from(image.data, 'base64'));
    screenshots.push({ file: 'light-interior-dpr2-unselected.webp', theme: 'light', pose: 'interior', viewport: [1000, 760], dpr: 2, selected: false, state: await evaluate('fixtureAPI.app.galaxyScene.stats()') });
    assert.deepEqual(browser.errors, [], 'no browser errors');
    assert.deepEqual(await sources(), sourceHashes, 'runtime source did not change during recording');
    const report = { version: 1, recordedAt: new Date().toISOString(), fixture: createAtlasFixture().metadata.revision,
        fixtureSha256: hash(JSON.stringify(createAtlasFixture())), gitHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
        sourceHashes, hardware: { ...hardware, platform: os.platform(), arch: os.arch(), cpu: os.cpus()[0]?.model, totalMemoryBytes: os.totalmem(), system },
        method: { profile: 'fresh headless Chrome', viewCount: 4, updateCadenceMs: 200, timestamps: 'performance.now, same page clock',
            latency: 'event/script to matching-camera canvas copy; volume copy additionally requires matching submission; GPU fence is a completion proxy, not display scanout',
            memory: 'reported JS heap and backend allocations only; not total process/GPU residency', warmState: 'source caches reused after cold observation; no convergence assumed' },
        cold, runs: runs.map(run => ({ name: run.name, drive: run.drive, before: run.before, after: run.data.snapshot, summary: run.summary })),
        rawSamples: 'samples.json.gz', screenshots, errors: browser.errors };
    await fs.writeFile(path.join(output, 'baseline.json'), JSON.stringify(report, null, 2));
    await fs.unlink(path.join(output, 'progress.json'));
    console.log(`Saved baseline: ${output}`);
} finally { await browser.close(); }
