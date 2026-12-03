// @ts-check
import { createWorkspace } from './workspace.js';
import { createDemoEditors } from './editors.js';
import { singleArea, splitArea, readLayout } from './layout.js';
import { createDropdown } from './dropdown.js';
import { createBrowserSharedState } from './browserSharedState.js';
import { addTab, activateTab, tabLayout } from './tabs.js';
import { openEditor as openEditorState } from './windows.js';

/** @param {string} id */
function element(id) {
    const found = document.getElementById(id);
    if (!found) throw new Error(`Missing test-page element: ${id}`);
    return found;
}

/** @param {string} [preset] */
function initialLayout(preset = 'default') {
    if (preset === 'floating') {
        let demo = initialLayout('default'); demo.areas[1].editor = 'launcher';
        demo = openEditorState(demo, { editor: 'text', title: 'Floating notes', placement: 'floating',
            bounds: { x: 0.12, y: 0.15, width: 0.42, height: 0.5 } }).layout;
        return openEditorState(demo, { editor: 'timeline', title: 'Pinned timeline', placement: 'floating', pinned: true,
            bounds: { x: 0.33, y: 0.4, width: 0.36, height: 0.28 } }).layout;
    }
    if (preset === 'tabs') {
        let demo = tabLayout(initialLayout('default'));
        const main = demo.areas[0], first = main.activeTab ?? '';
        for (const [editor, title] of [['viewport', '3D Viewport 2'], ['text', 'Scene notes'], ['properties', 'Cube settings'], ['timeline', 'Timeline'], ['outliner', 'Scene outline'], ['text', 'Notes copy'], ['viewport', '3D Viewport 3']]) {
            demo = addTab(demo, main.id, editor, editor === 'viewport' ? { viewport: { direction: 'front', position: [0, 1, 14], target: [0, 1, 0] } } : {}, title);
        }
        const side = demo.areas[1];
        demo = addTab(demo, side.id, 'timeline', {}, 'Timeline');
        return activateTab(demo, main.id, first);
    }
    let layout = singleArea();
    const mainId = layout.areas[0].id;
    if (preset === 'single') return layout;
    layout = splitArea(layout, mainId, 'x', 0.76);
    const side = layout.areas[1]; side.editor = 'outliner';
    layout = splitArea(layout, side.id, 'y', 0.4);
    layout.areas[2].editor = 'properties';
    layout = splitArea(layout, mainId, 'y', preset === 'quad' ? 0.5 : 0.8);
    layout.areas[3].editor = preset === 'quad' ? 'text' : 'timeline';
    if (preset === 'quad') {
        layout = splitArea(layout, mainId, 'x', 0.5);
        layout.areas[4].editor = 'text';
    }
    return layout;
}
const requestedPreset = new URLSearchParams(location.search).get('layout');
const demoPreset = requestedPreset === 'floating' ? 'floating' : location.pathname.includes('/window-lib-demo') || requestedPreset === 'tabs' ? 'tabs' : 'default';
const storageKey = demoPreset === 'default' ? 'starmap.blender-workspace-lab.v1' : `starmap.blender-workspace-lab.${demoPreset}.v1`;
const themeStorageKey = 'starmap.blender-workspace-lab.theme.v1';
const registry = createDemoEditors();
registry.editors.launcher = {
    label: 'Window launcher', icon: '+', symbol: 'open_in_new',
    create(host, saved, context) {
        host.classList.add('launcher-editor');
        const title = document.createElement('h3'); title.textContent = 'Open an editor';
        const type = document.createElement('select'); type.setAttribute('aria-label', 'Editor to open');
        for (const id of ['text', 'timeline', 'properties', 'viewport']) type.add(new Option(registry.editors[id].label, id));
        const reuseLabel = document.createElement('label'), reuse = document.createElement('input'); reuse.type = 'checkbox';
        reuseLabel.append(reuse, ' Focus an existing matching editor');
        reuseLabel.title = 'When checked, bring the same editor and content key forward. When unchecked, open another view.';
        const position = document.createElement('select'); position.setAttribute('aria-label', 'Floating window position');
        for (const anchor of ['center','top-left','top','top-right','left','right','bottom-left','bottom','bottom-right']) position.add(new Option(anchor,anchor));
        const buttons = document.createElement('div'); buttons.className = 'launcher-actions';
        const events = new AbortController();
        for (const [placement, label] of [['tab', 'New tab'], ['split', 'New split'], ['floating', 'New floating']]) {
            const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
            button.dataset.openPlacement = placement;
            button.addEventListener('click', () => context.openEditor({ editor: type.value,
                placement: /** @type {'tab'|'split'|'floating'} */ (placement), key: `launcher/${type.value}`,
                content: { documentId: 'demo-scene' }, reuse: reuse.checked,
                position: { anchor: /** @type {import('./position.js').Anchor} */ (position.value), offsetX: 24, offsetY: 24 },
                size: { width: 440, height: 320 },
                title: registry.editors[type.value].label }), { signal: events.signal });
            buttons.append(button);
        }
        const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close this editor';
        close.addEventListener('click', () => context.closeEditor(), { signal: events.signal });
        host.append(title, type, reuseLabel, position, buttons, close);
        return { dispose() { events.abort(); } };
    }
};
const sharedState = createBrowserSharedState('starmap.blender-workspace-lab.shared.v1');
let saveTimer = 0;
let starting = initialLayout(demoPreset);
let initialMessage = '';
let startingTheme = 'visual-studio';
try {
    if (localStorage.getItem(themeStorageKey) === 'blender') startingTheme = 'blender';
    const hash = new URLSearchParams(location.hash.slice(1));
    const duplicate = hash.get('area');
    const stored = localStorage.getItem(storageKey);
    if (duplicate) {
        const area = JSON.parse(duplicate);
        starting = readLayout({ version: 1, maximized: null, areas: [{ ...area, x: 0, y: 0, width: 1, height: 1 }] });
        initialMessage = 'Shared content stays synchronized. Layout, cameras and view controls stay local.';
    } else if (stored) starting = readLayout(JSON.parse(stored));
} catch { initialMessage = 'Saved layout could not be loaded. The default workspace is shown.'; }
document.documentElement.dataset.workspaceTheme = startingTheme;
const workspace = createWorkspace(element('workspace'), {
    layout: starting,
    theme: startingTheme,
    editors: registry.editors,
    sharedState,
    onStatus(message) { element('status').textContent = message; },
    onChange(layout) {
        clearTimeout(saveTimer);
        if (location.hash.includes('area=')) return;
        saveTimer = window.setTimeout(() => {
            try { localStorage.setItem(storageKey, JSON.stringify(layout)); }
            catch { element('status').textContent = 'Browser storage is unavailable; use Save layout to keep this workspace.'; }
        }, 180);
    },
    onPopout(area) {
        const url = new URL(location.href); url.hash = new URLSearchParams({ area: JSON.stringify(area) }).toString();
        const child = window.open(url, '_blank', 'popup,width=960,height=680');
        if (!child) element('status').textContent = 'The browser blocked the popout. Allow popups for this local test page.';
    }
});
if (initialMessage) element('status').textContent = initialMessage;
element('open-floating').addEventListener('click', () => workspace.openEditor({ editor: 'launcher', placement: 'floating', title: 'Window launcher' }));

const theme = /** @type {HTMLSelectElement} */ (element('theme'));
theme.value = startingTheme;
theme.addEventListener('change', () => {
    document.documentElement.dataset.workspaceTheme = theme.value;
    workspace.setTheme(theme.value);
    for (const dropdown of toolbarDropdowns) dropdown.refresh();
    try { localStorage.setItem(themeStorageKey, theme.value); } catch { /* The theme still works without storage. */ }
});
element('undo').addEventListener('click', workspace.undo);
element('redo').addEventListener('click', workspace.redo);
const preset = /** @type {HTMLSelectElement} */ (element('preset'));
preset.value = demoPreset;
element('reset').addEventListener('click', () => {
    workspace.load(initialLayout(demoPreset)); preset.value = demoPreset;
    for (const dropdown of toolbarDropdowns) dropdown.refresh();
});
preset.addEventListener('change', () => workspace.load(initialLayout(preset.value)));
const toolbarDropdowns = [theme, preset].map(select => createDropdown(select));
element('save').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...workspace.getLayout(), sharedState: sharedState.snapshot() }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'workspace-layout.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const picker = /** @type {HTMLInputElement} */ (element('load'));
picker.addEventListener('change', async () => {
    const file = picker.files?.[0]; if (!file) return;
    try {
        const data = JSON.parse(await file.text());
        workspace.load(data);
        if (data.sharedState && typeof data.sharedState === 'object' && !Array.isArray(data.sharedState)) {
            for (const [key, value] of Object.entries(data.sharedState)) sharedState.set(key, /** @type {import('./layout.js').Json} */ (value));
        }
    }
    catch (error) { element('status').textContent = error instanceof Error ? error.message : String(error); }
    finally { picker.value = ''; }
});
const help = /** @type {HTMLDialogElement} */ (element('help'));
element('show-help').addEventListener('click', () => help.showModal());
element('close-help').addEventListener('click', () => help.close());
window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    clearTimeout(saveTimer);
    if (!location.hash.includes('area=')) try { localStorage.setItem(storageKey, JSON.stringify(workspace.getLayout())); } catch { /* Storage may be disabled. */ }
    for (const dropdown of toolbarDropdowns) dropdown.dispose();
    workspace.dispose(); registry.dispose(); sharedState.dispose();
});
// Read-only access to the same public API used by an integrating application.
Object.assign(window, { workspaceLab: workspace });
