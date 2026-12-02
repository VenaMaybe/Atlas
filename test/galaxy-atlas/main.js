// @ts-check
import { createWorkspace } from '../../libraries/blender-workspace/workspace.js';
import { readLayout } from '../../libraries/blender-workspace/layout.js';
import { createStudy } from './study.js';
import { createViewports } from './viewports.js';
import { createPanel } from './panel.js';
import {createMultiscaleStudy,diagnosticLandmarks} from './multiscale.js';

/** @param {string} id */
function element(id) { const node = document.getElementById(id); if (!node) throw Error('Missing ' + id); return node; }
/** @param {string} text */
function report(text) { element('status').textContent = text; }
export const study = createStudy(report);
const diagnostic=new URLSearchParams(location.search).get('diagnostic')==='multiscale';
if(diagnostic)study.load(createMultiscaleStudy());
export const viewports = createViewports(study,diagnostic?{landmarks:diagnosticLandmarks}:{});
const editors = { galaxy: viewports.editor, material: createPanel(study, viewports.tool,viewports.construction,viewports.performance) };
const initial = readLayout({ version: 1, maximized: null, areas: [
    { id: 'top', editor: 'galaxy', states: { galaxy: { direction: 'top', projection: 'orthographic' } }, x: 0, y: 0, width: 0.39, height: 0.62 },
    { id: 'orbit', editor: 'galaxy', states: { galaxy: { direction: 'free', projection: 'perspective' } }, x: 0.39, y: 0, width: 0.39, height: 0.62 },
    { id: 'front', editor: 'galaxy', states: { galaxy: { direction: 'front', projection: 'orthographic' } }, x: 0, y: 0.62, width: 0.39, height: 0.38 },
    { id: 'right', editor: 'galaxy', states: { galaxy: { direction: 'right', projection: 'orthographic' } }, x: 0.39, y: 0.62, width: 0.39, height: 0.38 },
    { id: 'material', editor: 'material', states: {}, x: 0.78, y: 0, width: 0.22, height: 1 }
] });
const storageKey = 'starmap.galaxy-material-study.v1';
let layout = initial;
try {
    const saved = diagnostic?null:localStorage.getItem(storageKey);
    if (saved) {
        const value = JSON.parse(saved);
        const candidate = readLayout(value.layout);
        if (!candidate.areas.every(area => area.editor === 'galaxy' || area.editor === 'material')) throw Error('Unknown study editor.');
        study.load(value.study); layout = candidate;
    }
} catch { report('Stored study unavailable; showing the starting galaxy.'); }
let saveTimer = 0;
function remember() {
    if(diagnostic)return; // A reproducible fixture never replaces the user's saved study.
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
        try { localStorage.setItem(storageKey, JSON.stringify({ study: study.snapshot(), layout: workspace.getLayout() })); }
        catch { report('Browser storage unavailable. Use Save study to keep your experiment.'); }
    }, 300);
}
export const workspace = createWorkspace(element('galaxy-workspace'), { layout, editors, theme: 'visual-studio', onChange: remember, onStatus: report });
const unsubscribe = study.subscribe(remember);
/** @type {unknown} */
let benchmarkReport;
const benchmarkButton = /** @type {HTMLButtonElement} */ (element('benchmark'));
benchmarkButton.addEventListener('click', async () => {
    benchmarkButton.disabled = true;
    try {
        const { benchmark } = await import('./benchmark.js');
        benchmarkReport = await benchmark(study.field, text => report('Benchmarking ' + text));
        element('save-benchmark').hidden = false; report('Benchmark complete. Save report downloads timings, device information and memory estimates.');
    } catch (error) { report(error instanceof Error ? error.message : String(error)); }
    finally { benchmarkButton.disabled = false; }
});
element('save-benchmark').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(benchmarkReport,null,2)+'\n'],{type:'application/json'}));
    const link = document.createElement('a'); link.href=url; link.download='galaxy-renderer-benchmark.json'; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
});
element('reset-layout').addEventListener('click', () => workspace.load(initial));
element('save').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(study.snapshot(), null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'galaxy-study.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); report('Galaxy study downloaded: structure, material and density brush marks.');
});
const file = /** @type {HTMLInputElement} */ (element('file'));
element('open').addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
    const selected = file.files?.[0]; if (!selected) return;
    try {
        if (selected.size > 2_000_000) throw Error('Study files must be under 2 MB.');
        study.load(JSON.parse(await selected.text())); report('Galaxy study opened.');
    } catch (error) { report(error instanceof Error ? error.message : String(error)); }
    finally { file.value = ''; }
});
window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    clearTimeout(saveTimer);
    try { if(!diagnostic)localStorage.setItem(storageKey, JSON.stringify({ study: study.snapshot(), layout: workspace.getLayout() })); } catch { /* Download remains available. */ }
    unsubscribe(); workspace.dispose(); viewports.dispose(); study.dispose();
});
