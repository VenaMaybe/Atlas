// @ts-check
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createDropdown } from './dropdown.js';

/** @typedef {import('./layout.js').Json} Json */
/** @typedef {import('./workspace.js').EditorDefinition} EditorDefinition */
/** @param {Json | undefined} state @returns {Record<string, Json>} */
function record(state) { return state && typeof state === 'object' && !Array.isArray(state) ? state : {}; }
/** @param {Json | undefined} value @param {number[]} fallback */
function vector(value, fallback) { return Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v)) ? /** @type {number[]} */ (value) : fallback; }

/** Demo editors are deliberately separate from the workspace library. */
export function createDemoEditors() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#303034');
    scene.add(new THREE.HemisphereLight('#dce4ff', '#45414b', 2.3));
    const sun = new THREE.DirectionalLight('#fff4df', 3); sun.position.set(3, 8, 5); scene.add(sun);
    const cubeGeometry = new THREE.BoxGeometry(2, 2, 2);
    const cubeMaterial = new THREE.MeshStandardMaterial({ color: '#a4a7ae', roughness: 0.7 });
    const cube = new THREE.Mesh(cubeGeometry, cubeMaterial); cube.position.y = 1; scene.add(cube);
    const outlineGeometry = new THREE.EdgesGeometry(cubeGeometry);
    const outlineMaterial = new THREE.LineBasicMaterial({ color: '#ee923e' });
    const outline = new THREE.LineSegments(outlineGeometry, outlineMaterial); cube.add(outline);
    const grid = new THREE.GridHelper(40, 40, '#73737b', '#44444b'); scene.add(grid);
    const axes = new THREE.AxesHelper(12); axes.position.y = 0.005; scene.add(axes);
    /** One GPU context is shared by the demo views; each receives its own camera and canvas.
     * This avoids browser context limits when repeatedly splitting a 3D editor. */
    /** @type {THREE.WebGLRenderer | null} */
    let renderer = null;
    /** @type {Set<{camera: THREE.PerspectiveCamera, controls: OrbitControls, canvas: HTMLCanvasElement, visible: boolean, context: CanvasRenderingContext2D}>} */
    const views = new Set();
    let frame = 0;
    function draw() {
        frame = requestAnimationFrame(draw);
        if (!renderer) return;
        for (const view of views) {
            if (!view.visible || !view.canvas.width || !view.canvas.height) continue;
            view.controls.update();
            renderer.setSize(view.canvas.width, view.canvas.height, false);
            renderer.render(scene, view.camera);
            view.context.drawImage(renderer.domElement, 0, 0);
        }
    }

    /** @type {Record<string, EditorDefinition>} */
    const editors = {
        viewport: {
            label: '3D Viewport', icon: '◈', symbol: 'view_in_ar',
            create(host, saved, context) {
                host.classList.add('viewport-editor');
                const canvas = document.createElement('canvas'); canvas.tabIndex = 0;
                canvas.setAttribute('aria-label', 'Interactive demo 3D viewport');
                const info = document.createElement('div'); info.className = 'viewport-info';
                info.textContent = 'User Perspective\nCollection | Cube';
                const help = document.createElement('div'); help.className = 'viewport-help'; help.textContent = 'Middle drag orbit · Shift + middle pan · Wheel zoom';
                host.append(canvas, info, help);
                const drawing = canvas.getContext('2d');
                if (!drawing) throw new Error('Could not create demo canvas.');
                if (!renderer) renderer = new THREE.WebGLRenderer({ antialias: true });
                if (!frame) frame = requestAnimationFrame(draw);
                const state = record(saved);
                const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
                camera.position.fromArray(vector(state.position, [8, 6, 10]));
                const controls = new OrbitControls(camera, canvas);
                controls.target.fromArray(vector(state.target, [0, 1, 0]));
                let direction = typeof state.direction === 'string' ? state.direction : 'free';
                const directionSelect = document.createElement('select'); directionSelect.setAttribute('aria-label', 'Viewport direction');
                for (const [id, label] of [['free', 'Free orbit'], ['front', 'Front'], ['top', 'Top'], ['right', 'Right']]) directionSelect.add(new Option(label, id));
                directionSelect.value = direction;
                context.header.append(directionSelect);
                const directionDropdown = createDropdown(directionSelect);
                const themeObserver = new MutationObserver(() => directionDropdown.refresh());
                const themeRoot = context.header.closest('[data-workspace-theme]');
                if (themeRoot) themeObserver.observe(themeRoot, { attributes: true, attributeFilter: ['data-workspace-theme'] });
                const controlEvents = new AbortController();
                directionSelect.addEventListener('change', () => {
                    direction = directionSelect.value;
                    const offset = direction === 'front' ? [0, 0, 14] : direction === 'top' ? [0, 14, 0.001] : direction === 'right' ? [14, 0, 0] : [8, 5, 10];
                    camera.position.copy(controls.target).add(new THREE.Vector3().fromArray(offset));
                    controls.update(); context.changed();
                }, { signal: controlEvents.signal });
                controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
                controls.update(); controls.addEventListener('end', context.changed);
                const view = { camera, controls, canvas, context: drawing, visible: true }; views.add(view);
                return {
                    save: () => ({ position: camera.position.toArray(), target: controls.target.toArray(), direction }),
                    resize(width, height) {
                        const ratio = Math.min(devicePixelRatio, 1.5);
                        canvas.width = Math.max(1, Math.round(width * ratio)); canvas.height = Math.max(1, Math.round(height * ratio));
                        camera.aspect = width / Math.max(height, 1); camera.updateProjectionMatrix();
                    },
                    visibility(visible) { view.visible = visible; },
                    dispose() { views.delete(view); controls.dispose(); directionDropdown.dispose(); themeObserver.disconnect(); controlEvents.abort(); }
                };
            }
        },
        text: {
            label: 'Text Editor', icon: '≡', symbol: 'article',
            create(host, saved, context) {
                host.classList.add('text-editor');
                const textarea = document.createElement('textarea'); textarea.spellcheck = false;
                textarea.setAttribute('aria-label', 'Editor text');
                const state = record(saved);
                textarea.value = typeof state.text === 'string' ? state.text : `# Workspace test\n\nLocations:\n    - name: Gelidum System\n      type: [Group, Star System]\n      contains:\n        - name: Dawn\n          type: [Star, Main]\n        - name: Caelifer\n          type: [Planet, Gas Giant]\n\n# Type here, switch editors, split an area,\n# or save and reload. This text should survive.\n`;
                const gutter = document.createElement('div'); gutter.className = 'text-gutter'; gutter.setAttribute('aria-hidden', 'true');
                function update() { gutter.textContent = textarea.value.split('\n').map((_, index) => index + 1).join('\n'); }
                const events = new AbortController();
                const documentId = record(context.content).documentId;
                const textKey = `demo/document/${typeof documentId === 'string' ? documentId : 'main'}/text`;
                function receiveText() {
                    const value = context.sharedState.get(textKey, textarea.value);
                    if (typeof value === 'string' && textarea.value !== value) {
                        const start = textarea.selectionStart, end = textarea.selectionEnd;
                        const direction = textarea.selectionDirection, top = textarea.scrollTop, left = textarea.scrollLeft;
                        textarea.value = value;
                        textarea.setSelectionRange(start, end, direction);
                        textarea.scrollTop = top; textarea.scrollLeft = left;
                    }
                    update();
                }
                receiveText();
                const unsubscribe = context.sharedState.subscribe(key => { if (key === textKey) { receiveText(); context.changed(); } });
                textarea.addEventListener('input', () => { update(); context.sharedState.set(textKey, textarea.value); context.changed(); }, { signal: events.signal });
                textarea.addEventListener('scroll', () => { gutter.scrollTop = textarea.scrollTop; }, { signal: events.signal });
                textarea.addEventListener('keydown', event => {
                    if (event.key === 'Tab') {
                        event.preventDefault(); const start = textarea.selectionStart;
                        textarea.setRangeText('    ', start, textarea.selectionEnd, 'end'); update(); context.sharedState.set(textKey, textarea.value); context.changed();
                    }
                }, { signal: events.signal });
                host.append(gutter, textarea); update();
                if (typeof state.cursor === 'number') textarea.setSelectionRange(state.cursor, state.cursor);
                textarea.scrollTop = typeof state.scroll === 'number' ? state.scroll : 0;
                return { save: () => ({ text: textarea.value, cursor: textarea.selectionStart, scroll: textarea.scrollTop }), dispose() { unsubscribe(); events.abort(); } };
            }
        },
        outliner: {
            label: 'Outliner', icon: '☷', symbol: 'account_tree',
            create(host, saved, context) {
                host.classList.add('outliner-editor');
                const state = record(saved);
                const selectionKey = 'demo/scene/selection';
                let selected = context.sharedState.get(selectionKey, typeof state.selected === 'string' ? state.selected : 'Cube');
                function receiveSelection() {
                    selected = context.sharedState.get(selectionKey, 'Cube');
                    host.querySelectorAll('button').forEach(button => button.classList.toggle('selected', button.dataset.object === selected));
                }
                const unsubscribe = context.sharedState.subscribe(key => { if (key === selectionKey) { receiveSelection(); context.changed(); } });
                const heading = document.createElement('p'); heading.textContent = '▾  Scene Collection'; host.append(heading);
                const events = new AbortController();
                for (const name of ['Collection', 'Camera', 'Cube', 'Light']) {
                    const button = document.createElement('button'); button.type = 'button'; button.textContent = `${name === 'Collection' ? '▾' : '    ◇'}  ${name}`;
                    button.dataset.object = name; button.classList.toggle('selected', selected === name);
                    button.addEventListener('click', () => { context.sharedState.set(selectionKey, name); }, { signal: events.signal });
                    host.append(button);
                }
                return { save: () => ({ selected }), dispose() { unsubscribe(); events.abort(); } };
            }
        },
        properties: {
            label: 'Properties', icon: '⚙', symbol: 'tune',
            create(host, saved, context) {
                host.classList.add('properties-editor');
                const state = record(saved), events = new AbortController();
                const title = document.createElement('h3'); title.textContent = 'Object properties'; host.append(title);
                const nameLabel = document.createElement('label'); nameLabel.textContent = 'Name';
                const name = document.createElement('input'); name.value = typeof state.name === 'string' ? state.name : 'Cube'; nameLabel.append(name); host.append(nameLabel);
                const section = document.createElement('h4'); section.textContent = 'Transform'; host.append(section);
                /** @type {HTMLInputElement[]} */ const coordinates = [];
                for (const [index, axis] of ['X', 'Y', 'Z'].entries()) {
                    const label = document.createElement('label'); label.textContent = `Location ${axis}`;
                    const input = document.createElement('input'); input.type = 'number'; input.step = '0.1';
                    input.value = String(vector(state.location, [0, 0, 0])[index]); coordinates.push(input); label.append(input); host.append(label);
                }
                const note = document.createElement('p'); note.className = 'editor-note'; note.textContent = 'Demo fields test editor-state persistence. They do not edit the star-map project.'; host.append(note);
                const objectKey = 'demo/object/cube/properties';
                const save = () => ({ name: name.value, location: coordinates.map(input => Number(input.value) || 0) });
                function receiveProperties() {
                    const value = record(context.sharedState.get(objectKey, save()));
                    if (typeof value.name === 'string' && name.value !== value.name) name.value = value.name;
                    const location = vector(value.location, [0, 0, 0]);
                    coordinates.forEach((input, index) => { if (Number(input.value) !== location[index]) input.value = String(location[index]); });
                }
                receiveProperties();
                const unsubscribe = context.sharedState.subscribe(key => { if (key === objectKey) { receiveProperties(); context.changed(); } });
                host.addEventListener('input', () => { context.sharedState.set(objectKey, save()); context.changed(); }, { signal: events.signal });
                return { save, dispose() { unsubscribe(); events.abort(); } };
            }
        },
        timeline: {
            label: 'Timeline', icon: '◷', symbol: 'schedule',
            create(host, saved, context) {
                host.classList.add('timeline-editor');
                const state = record(saved), input = document.createElement('input'); input.type = 'range'; input.min = '1'; input.max = '250';
                input.value = String(typeof state.frame === 'number' ? state.frame : 1); input.setAttribute('aria-label', 'Current frame');
                const label = document.createElement('span');
                const ticks = document.createElement('div'); ticks.className = 'timeline-ticks';
                for (const n of [0, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250]) { const tick = document.createElement('span'); tick.textContent = String(n); ticks.append(tick); }
                const events = new AbortController();
                function update() { label.textContent = `Frame ${input.value}  /  250`; }
                const frameKey = 'demo/scene/current-frame';
                function receiveFrame() {
                    const value = context.sharedState.get(frameKey, Number(input.value));
                    if (typeof value === 'number') input.value = String(value);
                    update();
                }
                receiveFrame();
                const unsubscribe = context.sharedState.subscribe(key => { if (key === frameKey) { receiveFrame(); context.changed(); } });
                input.addEventListener('input', () => { context.sharedState.set(frameKey, Number(input.value)); context.changed(); }, { signal: events.signal });
                host.append(ticks, input, label);
                return { save: () => ({ frame: Number(input.value) }), dispose() { unsubscribe(); events.abort(); } };
            }
        }
    };
    return { editors, dispose() {
        cancelAnimationFrame(frame); renderer?.dispose(); cubeGeometry.dispose(); cubeMaterial.dispose();
        outlineGeometry.dispose(); outlineMaterial.dispose(); grid.geometry.dispose();
        if (Array.isArray(grid.material)) grid.material.forEach(material => material.dispose()); else grid.material.dispose();
        axes.geometry.dispose(); if (Array.isArray(axes.material)) axes.material.forEach(material => material.dispose()); else axes.material.dispose();
    } };
}
