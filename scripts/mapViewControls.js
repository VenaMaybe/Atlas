// @ts-check
import { createDropdown } from '../libraries/blender-workspace/dropdown.js';
import { createAxisGizmo } from './visualAssets.js';

/** Map-specific header controls and onscreen navigation; no window-layout logic.
 * @param {HTMLElement} header @param {HTMLElement} host
 * @param {(patch: Partial<import('./mapCamera.js').CameraSettings>) => void} change
 */
export function createMapViewControls(header, host, change) {
    header.classList.add('map-camera-header'); header.setAttribute('data-editor-ui', '');
    const events = new AbortController();
    /** @param {string} label @param {string[][]} options */
    function select(label, options) {
        const control = document.createElement('select'); control.setAttribute('aria-label', label);
        for (const [value, text] of options) control.add(new Option(text, value));
        header.append(control); return control;
    }
    const direction = select('View direction', [['top', 'Top'], ['front', 'Front'], ['right', 'Right'], ['free', 'Free orbit']]);
    const projection = select('Projection', [['orthographic', 'Orthographic'], ['perspective', 'Perspective']]);
    const reverse = document.createElement('button'); reverse.type = 'button'; reverse.className = 'map-reverse-view';
    reverse.textContent = '⇄'; reverse.title = 'Reverse view direction'; reverse.setAttribute('aria-label', reverse.title); header.append(reverse);
    const dropdowns = [direction, projection].map(control => createDropdown(control));
    /** @type {import('./mapCamera.js').CameraSettings} */
    let settings = { direction: 'top', projection: 'orthographic', reverse: false };
    direction.addEventListener('change', () => change({ direction: /** @type {import('./mapCamera.js').MapDirection} */ (direction.value), reverse: false }), { signal: events.signal });
    projection.addEventListener('change', () => change({ projection: /** @type {'orthographic'|'perspective'} */ (projection.value) }), { signal: events.signal });
    reverse.addEventListener('click', () => change({ reverse: !settings.reverse }), { signal: events.signal });
    const gizmo = createAxisGizmo(); host.append(gizmo.element);
    /** @param {Event} event */
    function chooseAxis(event) {
        const target = event.target instanceof Element ? event.target.closest('[data-direction]') : null;
        if (!(target instanceof SVGElement)) return;
        event.preventDefault(); event.stopPropagation();
        const direction = /** @type {import('./mapCamera.js').MapDirection} */ (target.dataset.direction);
        let reverse = target.dataset.reverse === 'true';
        if (settings.direction === direction && settings.reverse === reverse) reverse = !reverse;
        change({ direction, reverse });
    }
    gizmo.element.addEventListener('click', chooseAxis, { signal: events.signal });
    gizmo.element.addEventListener('keydown', event => { if (event.key === 'Enter' || event.code === 'Space') chooseAxis(event); }, { signal: events.signal });
    /** @param {import('./mapCamera.js').CameraSettings} next @param {import('three').Camera} camera */
    function update(next, camera) {
        settings = next; direction.value = settings.direction; projection.value = settings.projection;
        for (const option of direction.options) option.text = option.value === 'top' ? (settings.reverse && settings.direction === 'top' ? 'Bottom' : 'Top') :
            option.value === 'front' ? (settings.reverse && settings.direction === 'front' ? 'Back' : 'Front') :
            option.value === 'right' ? (settings.reverse && settings.direction === 'right' ? 'Left' : 'Right') : 'Free orbit';
        reverse.disabled = settings.direction === 'free'; reverse.setAttribute('aria-pressed', String(settings.reverse));
        for (const dropdown of dropdowns) dropdown.refresh();
        gizmo.update(camera);
    }
    return { update, updateGizmo: gizmo.update,
        dispose() { events.abort(); for (const dropdown of dropdowns) dropdown.dispose(); header.replaceChildren(); gizmo.element.remove(); }
    };
}
