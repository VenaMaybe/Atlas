// @ts-check
import * as THREE from 'three';
import { createMapView, replaceMapCamera, resizeMapViews, disposeMapViews } from './views.js';
import { cameraForSettings, directionPlane } from './mapCamera.js';
import { createMapViewControls } from './mapViewControls.js';
import { createAddEditor, paletteDragType, paletteItems } from './addEditor.js';
import { createMapViewToolbar } from './mapViewToolbar.js';

/** @param {import('../libraries/blender-workspace/types').Json | undefined} value */
function record(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
/** @param {unknown} value @returns {value is [number, number, number]} */
function isVector(value) { return Array.isArray(value) && value.length === 3 && value.every(number => typeof number === 'number' && Number.isFinite(number)); }

/** One map editor, with independent direction and lens settings in every window.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {Record<string, import('../libraries/blender-workspace/workspace.js').EditorDefinition>}
 */
export function createMapEditors(session) {
    return { map: { label: 'Map view', icon: '', symbol: 'view_in_ar',
        create(host, saved, editor) {
            host.classList.add('map-view');
            const state = record(saved);
            /** @type {import('./mapCamera.js').CameraSettings} */
            let settings = {
                direction: ['top', 'front', 'right', 'free'].includes(String(state.direction)) ? /** @type {import('./mapCamera.js').MapDirection} */ (state.direction) : 'free',
                projection: state.projection === 'orthographic' ? 'orthographic' : 'perspective', reverse: state.reverse === true
            };
            const target = isVector(state.target) ? new THREE.Vector3(...state.target) : session.context.getOrigin();
            const camera = cameraForSettings(settings, target, undefined, 20 / 0.9 * session.context.gridScale);
            if (isVector(state.position)) camera.position.fromArray(state.position);
            // Up follows the current camera mode; older saved views may contain a
            // top-view Z-up vector that must not become the perspective orbit axis.
            if (typeof state.zoom === 'number' && Number.isFinite(state.zoom) && state.zoom > 0) camera.zoom = state.zoom;
            if (typeof state.viewHeight === 'number' && Number.isFinite(state.viewHeight) && state.viewHeight > 0) camera.userData.viewHeight = state.viewHeight;
            const view = createMapView(host, camera);
            view.plane = directionPlane(settings.direction);
            view.controls.target.copy(target); view.controls.update(); view.controls.saveState();
            view.renderer.domElement.tabIndex = 0;
            const events = new AbortController();
            const canvas = view.renderer.domElement;
            const toolbar = createMapViewToolbar(host, () => canvas.focus(), session.toolState);
            canvas.addEventListener('dragover', event => {
                if (!event.dataTransfer?.types.includes(paletteDragType)) return;
                event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
                host.classList.add('map-drop-target');
            }, { signal: events.signal });
            canvas.addEventListener('dragleave', () => host.classList.remove('map-drop-target'), { signal: events.signal });
            canvas.addEventListener('drop', event => {
                host.classList.remove('map-drop-target');
                const item = paletteItems.find(item => item.type === event.dataTransfer?.getData(paletteDragType));
                if (!item) return;
                event.preventDefault(); session.placePaletteItemAt(view, event, item.type); canvas.focus();
            }, { signal: events.signal });
            window.addEventListener('dragend', () => host.classList.remove('map-drop-target'), { signal: events.signal });
            let visible = false;
            const controls = createMapViewControls(editor.header, host, patch => {
                const next = { ...settings, ...patch };
                const target = view.controls.target.clone();
                applyCamera(next, cameraForSettings(next, target, view.camera), target);
            });
            const studyLink = document.createElement('a');
            studyLink.href = new URL('../test/galaxy-atlas/', import.meta.url).href;
            studyLink.textContent = 'Galaxy lab'; studyLink.title = 'Open the separate galaxy material study';
            studyLink.target = '_blank'; studyLink.rel = 'noopener'; studyLink.className = 'map-study-link';
            editor.header.append(studyLink);
            /** @param {import('./mapCamera.js').CameraSettings} next
             * @param {import('./views.js').MapCamera} camera @param {THREE.Vector3} target */
            function applyCamera(next, camera, target) {
                if (visible) session.removeView(view);
                view.controls.removeEventListener('end', editor.changed); view.controls.removeEventListener('change', updateGizmo);
                replaceMapCamera(view, camera, target);
                settings = next; view.plane = directionPlane(settings.direction);
                bindControls();
                if (visible) session.addView(view);
                updateControls(); editor.changed();
            }
            view.reset = () => {
                const target = session.context.getOrigin();
                const camera = cameraForSettings(settings, target, undefined, 20 / 0.9 * session.context.gridScale);
                applyCamera(settings, camera, target);
            };
            function updateGizmo() {
                // Named perspective directions are starting angles, not rotation locks.
                // Panning keeps the name; orbiting away from the axis changes it to Free.
                if (settings.projection === 'perspective' && settings.direction !== 'free') {
                    const expected = new THREE.Vector3();
                    expected[settings.direction === 'top' ? 'y' : settings.direction === 'front' ? 'z' : 'x'] = settings.reverse ? 1 : -1;
                    // OrbitControls nudges exact poles by 1e-6 radians for stability.
                    if (view.camera.getWorldDirection(new THREE.Vector3()).distanceTo(expected) > 1e-5) {
                        settings = { ...settings, direction: 'free', reverse: false };
                        view.camera.userData.freeOrbit = true;
                        view.camera.userData.mapDirection = 'free'; view.camera.userData.reverse = false;
                        view.plane = 'xz'; updateControls();
                    }
                }
                controls.updateGizmo(view.camera);
            }
            function bindControls() {
                view.controls.addEventListener('end', editor.changed);
                view.controls.addEventListener('change', updateGizmo);
            }
            function updateControls() {
                host.dataset.mapView = settings.direction; host.dataset.projection = settings.projection;
                host.dataset.reverse = String(settings.reverse);
                view.renderer.domElement.setAttribute('aria-label', settings.direction + ' map view');
                controls.update(settings, view.camera);
            }
            bindControls(); updateControls();
            return {
                save: () => ({ ...settings, position: view.camera.position.toArray(), target: view.controls.target.toArray(),
                    up: view.camera.up.toArray(), zoom: view.camera.zoom, viewHeight: /** @type {number} */ (view.camera.userData.viewHeight) }),
                resize() { resizeMapViews([view]); updateGizmo(); },
                visibility(shown) {
                    if (visible === shown) return;
                    visible = shown;
                    if (shown) session.addView(view); else session.removeView(view);
                },
                dispose() {
                    events.abort();
                    toolbar.dispose();
                    session.removeView(view); controls.dispose();
                    view.controls.removeEventListener('end', editor.changed); view.controls.removeEventListener('change', updateGizmo);
                    disposeMapViews([view]);
                }
            };
        }
    }, add: createAddEditor(session) };
}
