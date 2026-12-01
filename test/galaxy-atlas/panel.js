// @ts-check
import { createDropdown } from '../../libraries/blender-workspace/dropdown.js';

/** @param {ReturnType<import('./study.js').createStudy>} study @param {ReturnType<import('./viewports.js').createViewports>['tool']} tool */
export function createPanel(study, tool) {
    /** @type {import('../../libraries/blender-workspace/workspace.js').EditorDefinition} */
    const editor = { label: 'Material & structure', icon: '', symbol: 'tune', create(host) {
        host.classList.add('study-panel');
        const events = new AbortController();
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
            input.addEventListener('input', () => { output.value = format(Number(input.value)); write(Number(input.value)); }, { signal: events.signal });
            const refresh = () => { input.value = String(read()); output.value = format(read()); }; refreshers.push(refresh); refresh();
        }
        /** @param {HTMLElement} parent @param {string} title @param {string[][]} choices @param {() => string} read @param {(s:string) => void} write */
        function select(parent, title, choices, read, write) {
            const row = label(parent, title), input = document.createElement('select'); input.setAttribute('aria-label', title);
            for (const [value, text] of choices) input.add(new Option(text, value)); row.append(input);
            input.value = read(); const dropdown = createDropdown(input); dropdowns.push(dropdown);
            input.addEventListener('change', () => write(input.value), { signal: events.signal });
            refreshers.push(() => { input.value = read(); dropdown.refresh(); });
        }
        /** @param {HTMLElement} parent @param {string} title @param {() => boolean} read @param {(v:boolean) => void} write */
        function check(parent, title, read, write) {
            const row = label(parent, title); row.className = 'check-row'; const input = document.createElement('input'); input.type = 'checkbox'; row.prepend(input);
            input.addEventListener('change', () => write(input.checked), { signal: events.signal });
            const refresh = () => { input.checked = read(); }; refreshers.push(refresh); refresh();
        }
        const shape = section('Galaxy structure', 'One shared volume · 100,000 ly across.');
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
        check(layers, 'Fade wash at local scale', () => study.appearance.semantic, v => study.style({ semantic: v }));
        check(layers, 'Coordinate grid', () => study.appearance.grid, v => study.style({ grid: v }));
        check(layers, 'Named systems', () => study.appearance.systems, v => study.style({ systems: v }));
        check(layers, 'Cut away above section', () => study.appearance.cut, v => study.style({ cut: v }));
        range(layers, 'Section height', -12, 12, 0.25, () => study.appearance.section, n => study.style({ section: n }), n => `${n} kly`);
        select(layers, 'Ray samples', [['64', 'Draft · 64'], ['112', 'Standard · 112'], ['176', 'Fine · 176']], () => String(study.appearance.quality), s => study.style({ quality: Number(s) }));
        const paint = section('Density brush', 'Paint in a Top orthographic view. Strokes lie at the section height and rotate with the galaxy.');
        select(paint, 'Tool', [['navigate', 'Navigate'], ['add', 'Add pigment'], ['carve', 'Carve void']], () => tool.mode, s => { tool.mode = s; });
        range(paint, 'Brush radius', 0.5, 12, 0.5, () => tool.radius, n => { tool.radius = n; }, n => `${n} kly`);
        const undo = document.createElement('button'); undo.textContent = 'Undo stroke'; undo.addEventListener('click', study.undoStroke, { signal: events.signal });
        const clear = document.createElement('button'); clear.textContent = 'Clear painting'; clear.addEventListener('click', study.clearPaint, { signal: events.signal }); paint.append(undo, clear);
        section('Mouse & keyboard', '3D: left drag orbits. Orthographic: left drag pans. Middle drag pans. Wheel zooms; orthographic zoom follows the cursor. Double-click a named system to explore it. Space resets this camera. Ctrl-Space maximizes. Drag window corners to split or join.');
        section('About this study', 'The blue volume is stellar density, not individual stars. The six named points are illustrative systems. Contours trace projected peak density. No astronomical catalog, images, or generated star population is used.');
        const unsubscribe = study.subscribe(() => { for (const refresh of refreshers) refresh(); });
        for (const refresh of refreshers) refresh();
        return { dispose() { clearTimeout(rebuildTimer); unsubscribe(); events.abort(); for (const dropdown of dropdowns) dropdown.dispose(); host.replaceChildren(); } };
    } };
    return editor;
}
