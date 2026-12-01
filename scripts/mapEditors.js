// @ts-check
import * as THREE from 'three';
import { createMapView, resizeMapViews, disposeMapViews } from './views.js';

/** @typedef {'top' | 'side' | 'perspective'} MapEditorType */
/** Initial camera directions are independent of the workspace's layout. @param {MapEditorType} type */
export function createMapCamera(type) {
    if (type === 'perspective') {
        const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
        camera.position.set(4, 3, 6);
        return camera;
    }
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    camera.position.set(0, type === 'top' ? 50 : 0, type === 'side' ? 50 : 0);
    camera.up.set(0, type === 'top' ? 0 : 1, type === 'top' ? -1 : 0);
    camera.lookAt(0, 0, 0); camera.zoom = 0.9;
    camera.updateProjectionMatrix();
    return camera;
}

/** @param {import('../libraries/blender-workspace/types').Json | undefined} value */
function record(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
/** @param {unknown} value @returns {value is [number, number, number]} */
function isVector(value) { return Array.isArray(value) && value.length === 3 && value.every(number => typeof number === 'number' && Number.isFinite(number)); }

/** Map editor adapters own cameras and canvases; world data belongs to the shared session.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {Record<string, import('../libraries/blender-workspace/workspace.js').EditorDefinition>}
 */
export function createMapEditors(session) {
    /** @param {MapEditorType} type @param {string} label @param {string} symbol */
    function definition(type, label, symbol) {
        return {
            label, icon: '', symbol,
            /** @param {HTMLElement} host
             * @param {import('../libraries/blender-workspace/types').Json | undefined} saved
             * @param {{changed: () => void}} editor
             */
            create(host, saved, editor) {
                host.classList.add('map-view'); host.dataset.mapView = type;
                const camera = createMapCamera(type);
                const view = createMapView(host, camera);
                view.plane = type === 'side' ? 'xy' : 'xz';
                const state = record(saved);
                if (isVector(state.position)) camera.position.fromArray(state.position);
                else camera.position.multiplyScalar(session.context.gridScale).add(session.context.getOrigin());
                if (isVector(state.target)) view.controls.target.fromArray(state.target);
                else view.controls.target.copy(session.context.getOrigin());
                if (typeof state.zoom === 'number' && Number.isFinite(state.zoom) && state.zoom > 0) camera.zoom = state.zoom;
                camera.userData.viewHeight = typeof state.viewHeight === 'number' && Number.isFinite(state.viewHeight) && state.viewHeight > 0 ?
                    state.viewHeight : 20 * session.context.gridScale;
                camera.updateProjectionMatrix(); view.controls.update(); view.controls.saveState();
                view.renderer.domElement.setAttribute('aria-label', label);
                view.renderer.domElement.tabIndex = 0;
                view.controls.addEventListener('end', editor.changed);
                let visible = false;
                return {
                    save: () => ({ position: camera.position.toArray(), target: view.controls.target.toArray(),
                        zoom: camera.zoom, viewHeight: /** @type {number} */ (camera.userData.viewHeight) }),
                    resize() { resizeMapViews([view]); },
                    visibility(/** @type {boolean} */ shown) {
                        if (visible === shown) return;
                        visible = shown;
                        if (shown) session.addView(view); else session.removeView(view);
                    },
                    dispose() {
                        session.removeView(view);
                        view.controls.removeEventListener('end', editor.changed);
                        disposeMapViews([view]);
                    }
                };
            }
        };
    }
    return {
        top: definition('top', 'Top view', 'view_quilt'),
        side: definition('side', 'Side view', 'view_quilt'),
        perspective: definition('perspective', '3D map', 'view_in_ar')
    };
}
