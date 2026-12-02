// @ts-check
import {mountConstructionPanel} from './constructionPanel.js';
import { createDropdown } from '../../libraries/blender-workspace/dropdown.js';
import {diagnosticViews} from './multiscale.js';

/** @param {ReturnType<import('./study.js').createStudy>} study @param {ReturnType<import('./viewports.js').createViewports>['tool']} tool
 * @param {ReturnType<import('./construction.js').createConstruction>} construction @param {ReturnType<import('./performance.js').createPerformance>} performanceTrace */
export function createPanel(study, tool, construction, performanceTrace) {
    /** @type {import('../../libraries/blender-workspace/workspace.js').EditorDefinition} */
    const editor = { label: 'Galaxy editor', icon: '', symbol: 'tune', create(host) {
        host.classList.add('study-panel');
        const events = new AbortController();
        const constructionHost=document.createElement('section');host.append(constructionHost);
        const constructionPanel=mountConstructionPanel(constructionHost,study,construction);
        /** @type {ReturnType<typeof createDropdown>[]} */
        const dropdowns = [];
        /** @type {(() => void)[]} */
        const refreshers = [];
        /** @param {string} title @param {string} [description] */
        function section(title, description = '') {
            const group = document.createElement('section'), heading = document.createElement('h2'); heading.textContent = title;
            group.append(heading); if (description) { const p = document.createElement('p'); p.textContent = description; group.append(p); }
            host.append(group); return group;
        }
        /** @param {HTMLElement} parent @param {string} text */
        function label(parent, text) { const row = document.createElement('label'); row.textContent = text; parent.append(row); return row; }
        /** @param {HTMLElement} parent @param {string} title @param {number} min @param {number} max @param {number} step @param {() => number} read @param {(n:number) => void} write @param {(n:number) => string} [format] */
        function range(parent, title, min, max, step, read, write, format = n => Math.round(n * 100) + '%') {
            const row = label(parent, title), output = document.createElement('output'), input = document.createElement('input');
            input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.setAttribute('aria-label', title);
            row.append(output, input);
            let ownsEdit=false;
            input.addEventListener('pointerdown',()=>{if(!study.editing){study.beginEdit(title);ownsEdit=true;}},{signal:events.signal});
            input.addEventListener('pointerup',()=>{if(!ownsEdit)return;ownsEdit=false;if(Object.keys(pendingShape).length){clearTimeout(rebuildTimer);const patch=pendingShape;pendingShape={};study.shape(patch);}study.commitEdit();},{signal:events.signal});
            input.addEventListener('pointercancel',()=>{if(!ownsEdit)return;ownsEdit=false;clearTimeout(rebuildTimer);pendingShape={};study.cancelEdit();},{signal:events.signal});
            input.addEventListener('input', () => { output.value = format(Number(input.value)); write(Number(input.value)); }, { signal: events.signal });
            const refresh = () => { input.value = String(read()); output.value = format(read()); }; refreshers.push(refresh); refresh();
        }
        /** @param {HTMLElement} parent @param {string} title @param {string[][]} choices @param {() => string} read @param {(s:string) => void} write */
        function select(parent, title, choices, read, write) {
            const row = label(parent, title), input = document.createElement('select'); input.setAttribute('aria-label', title);
            for (const [value, text] of choices) input.add(new Option(text, value)); row.append(input);
            input.value = read(); const dropdown = createDropdown(input); dropdowns.push(dropdown);
            input.addEventListener('change', () => write(input.value), { signal: events.signal });
            const refresh=() => { input.value = read(); dropdown.refresh(); };refreshers.push(refresh);return refresh;
        }
        /** @param {HTMLElement} parent @param {string} title @param {() => boolean} read @param {(v:boolean) => void} write */
        function check(parent, title, read, write) {
            const row = label(parent, title); row.className = 'check-row'; const input = document.createElement('input'); input.type = 'checkbox'; row.prepend(input);
            input.addEventListener('change', () => write(input.checked), { signal: events.signal });
            const refresh = () => { input.checked = read(); }; refreshers.push(refresh); refresh();
        }
        const diagnostic=section('Resolution study');
        if(new URLSearchParams(location.search).get('diagnostic')==='multiscale'){
            host.prepend(diagnostic);
            const text=document.createElement('p');text.textContent='Fixed structures from 4,000 ly to 10 ly. This page does not overwrite your saved study. Save study keeps your edits.';diagnostic.append(text);
            for(const preset of diagnosticViews){const button=document.createElement('button');button.textContent=preset.name;button.addEventListener('click',()=>tool.frameStudy(preset.target,preset.span),{signal:events.signal});diagnostic.append(button);}
            check(diagnostic,'Section density at Y = 0',()=>study.appearance.sectionOnly,value=>study.style({sectionOnly:value,section:0}));
            const note=document.createElement('p');note.textContent='Inspect Top for the section; Front/Right see that plane edge-on. Switch the window backend to GPU cache to compare overview-only with Auto refinement. Local wash fading and random detail start disabled.';diagnostic.append(note);
        }else{
            const link=document.createElement('a');link.href='?diagnostic=multiscale';link.target='_blank';link.rel='noopener';link.textContent='Open multiscale diagnostic';diagnostic.append(link);
        }
        const rendering = section('Density renderer', 'Auto shares an overview cache and refines the active regional view. Window headers can override it.');
        const autoButton=document.createElement('button');autoButton.textContent='Use Auto in all views';autoButton.addEventListener('click',tool.useAuto,{signal:events.signal});rendering.append(autoButton);
        select(rendering, 'Density backend', [['auto','Auto / Hybrid'],['procedural','Direct procedural field'],['sampled','GPU overview cache'],['reference','CPU reference (blocks input)']], () => study.appearance.backend, backend => study.style({ backend: /** @type {import('./appearance.js').Backend} */ (backend) }));
        select(rendering, 'Pigment resolution', [['0.25','Quarter'],['0.5','Half'],['0.75','Three quarters'],['1','Full']], () => String(study.appearance.resolution), n => study.style({ resolution: Number(n) }));
        check(rendering, 'Reduce quality while navigating', () => study.appearance.interactive, v => study.style({ interactive: v }));
        range(rendering, 'Procedural detail', 0, 1, 0.01, () => study.field.detail.strength, n => study.detail({ strength: n }));
        range(rendering, 'Detail frequencies', 0, 6, 1, () => study.field.detail.octaves, n => study.detail({ octaves: n }), String);
        check(rendering, 'Fade wash at local scale', () => study.appearance.semantic, v => study.style({ semantic: v }));
        check(rendering, 'Inspect section density (no fade)', () => study.appearance.sectionOnly, v => study.style({ sectionOnly: v }));
        select(rendering,'Interactive preset',[['balanced','Balanced'],['performance','Integrated graphics'],['unlimited','Full settled resolution']],()=>study.appearance.previewPreset,value=>study.style({previewPreset:/** @type {'balanced'|'performance'|'unlimited'} */(value)}));
        const traceButton=document.createElement('button');traceButton.textContent='Download interaction trace';rendering.append(traceButton);traceButton.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(performanceTrace.snapshot(),null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='galaxy-interaction-trace.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},{signal:events.signal});
        check(rendering, 'Rendering diagnostics', () => study.appearance.diagnostics, v => study.style({diagnostics:v}));
        const shape = section('Legacy generator', 'These sliders update the original generator components and can recreate them after deletion. Appended construction templates and custom curves use their own inspectors. Painting is retained.');
        select(shape, 'Shape', [['spiral', 'Spiral'], ['ring', 'Ring'], ['elliptical', 'Elliptical']], () => study.structure.shape, value => study.shape({ shape: value }));
        // Rebuild only after the slider settles. Pigment changes never rebuild the field.
        let rebuildTimer = 0;
        /** @type {Partial<import('./density.js').Structure>} */
        let pendingShape = {};
        /** @param {Partial<import('./density.js').Structure>} patch */
        function reshape(patch) {
            pendingShape = { ...pendingShape, ...patch }; clearTimeout(rebuildTimer);
            rebuildTimer = window.setTimeout(() => { const next = pendingShape; pendingShape = {}; study.shape(next); }, 120);
        }
        range(shape, 'Arms', 1, 6, 1, () => study.structure.arms, n => reshape({ arms: n }), String);
        range(shape, 'Winding', 0.3, 3, 0.05, () => study.structure.winding, n => reshape({ winding: n }), n => n.toFixed(2));
        range(shape, 'Arm width', 0.025, 0.22, 0.005, () => study.structure.width, n => reshape({ width: n }), n => `${Math.round(n * 50000).toLocaleString()} ly`);
        range(shape, 'Disk thickness', 0.015, 0.14, 0.005, () => study.structure.thickness, n => reshape({ thickness: n }), n => `${Math.round(n * 100000).toLocaleString()} ly`);
        range(shape, 'Core radius', 0.07, 0.4, 0.01, () => study.structure.bulge, n => reshape({ bulge: n }), n => `${Math.round(n * 50000).toLocaleString()} ly`);
        range(shape, 'Irregularity', 0, 1, 0.01, () => study.structure.irregularity, n => reshape({ irregularity: n }));
        range(shape, 'Galaxy tilt', -80, 80, 1, () => study.appearance.tilt, n => study.style({ tilt: n }), n => `${n}°`);
        const seedRow = label(shape, 'Seed'), seed = document.createElement('input'); seed.type = 'number'; seed.min = '0'; seed.max = '999999'; seed.step = '1'; seedRow.append(seed);
        seed.addEventListener('change', () => { const n = Number(seed.value); if (Number.isInteger(n) && n >= 0 && n <= 999999) study.shape({ seed: n }); }, { signal: events.signal });
        refreshers.push(() => { seed.value = String(study.structure.seed); });
        const material = section('Cartographic pigment');
        select(material, 'Interpretation', [['wash', 'Watercolor wash'], ['contour', 'Density contours'], ['bands', 'Tonal bands']], () => study.appearance.style, s => study.style({ style: s }));
        range(material, 'Pigment density', 0, 1, 0.01, () => study.appearance.pigment, n => study.style({ pigment: n }));
        range(material, 'Contour intensity', 0, 1, 0.01, () => study.appearance.contours, n => study.style({ contours: n }));
        range(material, 'Paper granulation', 0, 1, 0.01, () => study.appearance.grain, n => study.style({ grain: n }));
        const colors = document.createElement('div'); colors.className = 'color-row'; material.append(colors);
        for (const key of /** @type {const} */ (['color', 'paper'])) {
            const row = label(colors, key === 'color' ? 'Pigment' : 'Paper'), input = document.createElement('input'); input.type = 'color'; row.append(input);
            input.addEventListener('input', () => study.style({ [key]: input.value }), { signal: events.signal });
            refreshers.push(() => { input.value = study.appearance[key]; });
        }
        const layers = section('Scale & layers');
        check(layers, 'Coordinate grid', () => study.appearance.grid, v => study.style({ grid: v }));
        check(layers, 'Named systems', () => study.appearance.systems, v => study.style({ systems: v }));
        check(layers, 'Cut away above section', () => study.appearance.cut, v => study.style({ cut: v }));
        range(layers, 'Section height', -12, 12, 0.25, () => study.appearance.section, n => study.style({ section: n }), n => `${n} kly`);
        select(layers, 'Ray samples', [['64', 'Draft · 64'], ['112', 'Standard · 112'], ['176', 'Fine · 176']], () => String(study.appearance.quality), s => study.style({ quality: Number(s) }));
        const paint = section('Density brush', 'Paint in a Top orthographic view. Strokes lie at the section height and rotate with the galaxy.');
        const refreshTool=select(paint, 'Tool', [['navigate', 'Navigate'], ['select','Select components'], ['edit','Edit curves'], ['draw','Drawing curve'], ['add', 'Add pigment'], ['carve', 'Carve void']], () => tool.mode, s => { if(s==='draw')construction.draw();else tool.mode = s; });
        const unsubscribeTool=construction.subscribe(refreshTool);
        range(paint, 'Brush radius', 0.5, 12, 0.5, () => tool.radius, n => { tool.radius = n; }, n => `${n} kly`);
        const undo = document.createElement('button'); undo.textContent = 'Undo stroke'; undo.addEventListener('click', study.undoStroke, { signal: events.signal });
        const clear = document.createElement('button'); clear.textContent = 'Clear painting'; clear.addEventListener('click', study.clearPaint, { signal: events.signal }); paint.append(undo, clear);
        section('Mouse & keyboard', '3D: left drag orbits. Orthographic: left drag pans. Middle drag pans. Wheel zooms; orthographic zoom follows the cursor. Double-click a named system to explore it. Space resets this camera. Ctrl-Space maximizes. Drag window corners to split or join.');
        section('About this study', 'The blue volume is stellar density, not individual stars. The six named points are illustrative systems. Contours trace projected peak density. No astronomical catalog, images, or generated star population is used.');
        const unsubscribe = study.subscribe(() => { for (const refresh of refreshers) refresh(); });
        for (const refresh of refreshers) refresh();
        return { dispose() { unsubscribeTool();constructionPanel.dispose();clearTimeout(rebuildTimer); unsubscribe(); events.abort(); for (const dropdown of dropdowns) dropdown.dispose(); host.replaceChildren(); } };
    } };
    return editor;
}
