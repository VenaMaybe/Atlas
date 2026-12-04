// Compact supplemental run: real continuous motion and corrected trusted-input timing.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { launchChrome, wait } from './chrome.mjs';
import { summarizeRun } from './metrics.mjs';
const output = process.argv[2];
if (!output) throw Error('Usage: node test/atlas-baseline/measure-motion.mjs <existing-baseline-directory>');
const root = fileURLToPath(new URL('../../', import.meta.url));
const files = ['measurement.js', 'metrics.mjs', 'measure-motion.mjs', 'chrome.mjs'];
async function hashes() { return Object.fromEntries(await Promise.all(files.map(async file => [file, createHash('sha256').update(await fs.readFile(new URL(file, import.meta.url))).digest('hex')]))); }
const sourceHashes = await hashes(), browser = await launchChrome(root);
try {
    const { evaluate, call } = browser;
    await call('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `${browser.origin}/test/atlas-baseline/` });
    for (let i = 0; i < 300; i++) {
        if (await evaluate(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`)) break;
        await wait(100);
    }
    await evaluate(`(async()=>{window.fixtureAPI=await (await import('/test/atlas-baseline/browser.js')).ready;window.meter=(await import('/test/atlas-baseline/measurement.js')).instrumentFixture(fixtureAPI);return true})()`);
    await wait(4000);
    await evaluate(`meter.move('inside-turn',0,false);true`); await wait(1000);
    const before = await evaluate('meter.snapshot()');
    await evaluate('meter.start();true'); const start = Date.now();
    await evaluate(`new Promise((resolve,reject)=>{let start;function step(now){try{start??=now;const t=Math.max(0,Math.min(1,(now-start)/8000));meter.move('inside-turn',t,false);if(t<1)requestAnimationFrame(step);else resolve(true);}catch(error){reject(error);}}requestAnimationFrame(step);})`);
    await wait(800);
    const continuous = await evaluate('meter.stop()'), continuousSummary = summarizeRun(continuous, Date.now() - start);
    console.log('Continuous:', JSON.stringify(continuousSummary.activeView));
    await evaluate(`fixtureAPI.setPose('dense');true`); await wait(1000);
    const rect = await evaluate(`(()=>{const r=document.querySelector('[data-area="map"] canvas').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await evaluate('meter.start();true'); const controllerStart = Date.now();
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'middle', buttons: 4, clickCount: 1 });
    for (let i = 1; i <= 16; i++) { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + i * 4, y: rect.y + i, button: 'middle', buttons: 4 }); await wait(100); }
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + 64, y: rect.y + 16, button: 'middle', buttons: 0, clickCount: 1 });
    await wait(800);
    const controller = await evaluate('meter.stop()'), controllerSummary = summarizeRun(controller, Date.now() - controllerStart);
    console.log('Controller:', JSON.stringify(controllerSummary.controllerInput));
    assert.ok(continuous.trace.length > 0);
    assert.ok(controllerSummary.controllerInput.freshVolumeCopyMs.count > 0);
    const hardware = await evaluate(`(()=>{const gl=fixtureAPI.app.mapRendering.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return {userAgent:navigator.userAgent,renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),hardwareConcurrency:navigator.hardwareConcurrency,dpr:devicePixelRatio}})()`);
    await evaluate('meter.dispose();true');
    assert.deepEqual(browser.errors, []); assert.deepEqual(await hashes(), sourceHashes);
    await fs.writeFile(path.join(output, 'motion-samples.json.gz'), gzipSync(JSON.stringify({ continuous, controller })));
    await fs.writeFile(path.join(output, 'motion.json'), JSON.stringify({ recordedAt: new Date().toISOString(), sourceHashes,
        hardware: { ...hardware, cpu: os.cpus()[0]?.model }, before, continuous: continuousSummary, controller: controllerSummary,
        after: controller.snapshot, errors: browser.errors,
        method: 'Fresh profile; same four-view bounded fixture. Eight-second rAF-paced live camera path, then trusted CDP middle-button pan. No editor reconstruction in timed sections. Direction projection export disabled for continuous motion. Numerical projection-key roundoff normalized; trusted input keys captured in a task after all event listeners. Display scanout not measured.' }, null, 2));
} finally { await browser.close(); }
