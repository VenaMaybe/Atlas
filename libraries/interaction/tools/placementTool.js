// @ts-check
import * as THREE from 'three';
import {unitsPerPixel} from '../spatial.js';
import {axesForPlane,isGroundVisible} from '../planes.js';
import {createScalarController,createPointController} from '../controller.js';
import {createControlLock} from '../pointer.js';
import {precisionScale} from '../precision.js';

/**
 * Reusable position tool: hold right mouse, scroll to set height, release to confirm.
 * The callback decides what gets created. This module never writes to the world store.
 * @template {import('./types.js').ToolView} V
 * @param {object} options
 * @param {THREE.Scene} options.scene
 * @param {V[]} options.views
 * @param {import('./types.js').Cursor<V>} options.cursor
 * @param {import('./types.js').ToolContext} options.context
 * @param {(position: import('./types.js').Position, placement?:{view:V,diameter:number|null}) => void} options.onConfirm
 * @param {()=>boolean} [options.sizing] Enable screen-sized placement for this gesture.
 * @param {(position:THREE.Vector3,view:V,diameter:number)=>void} [options.onSizePreview]
 * @param {()=>void} [options.onPreviewEnd]
 * @param {(view:V)=>HTMLCanvasElement} options.getSurface
 * @param {{group:THREE.Object3D,stem:THREE.Object3D,footprint:THREE.Object3D,setPosition:(position:THREE.Vector3,floor:number)=>void,dispose:()=>void}} options.preview
 * @param {number} options.footprintSizePixels
 * @param {number} options.footprintRadius
 * @param {() => boolean} [options.isEnabled]
 */
export function createPositionPlacementTool({ scene, views, cursor, context, onConfirm, getSurface, preview, footprintSizePixels, footprintRadius, isEnabled = () => true, sizing=()=>false,onSizePreview=()=>{},onPreviewEnd=()=>{} }) {
    const events = new AbortController();
    /** @type {Map<V, AbortController>} */
    const bindings = new Map();
    const basePosition = new THREE.Vector3();
    const position = new THREE.Vector3();
    // The shared cursor provides the raised dot; preview provides just stem + footprint.
    preview.group.visible = false;
    scene.add(preview.group);
    let height = 0,diameter=/** @type {number|null} */(null),lastX=0;
    const sizeController=createScalarController({read:()=>diameter??1,preview:value=>{diameter=value;},cancel(){},min:Number.MIN_VALUE});
    /** @type {{view: V, pointerId: number} | null} */
    let activeDrag = null;
    const controlLock=createControlLock();
    const controller=createPointController({read:()=>basePosition.toArray(),
        preview(value){position.fromArray(value);preview.setPosition(position,context.getOrigin().y);cursor.setPosition(position);},
        // Release capture/locks before the host commits. Shared commands must see
        // an idle tool, just as they do after a move gesture finishes.
        commit:value=>{const details=activeDrag?{view:activeDrag.view,diameter}:undefined;finish();onConfirm({x:value[0],y:value[1],z:value[2]},details);},cancel:()=>{}});

    function update() {
        if (!activeDrag) return;
        position.copy(basePosition);
        position[axesForPlane(activeDrag.view.plane).normal] += height;
        controller.update(position.toArray());
        if(diameter!==null)onSizePreview(position,activeDrag.view,diameter);
    }

    /** Shared cleanup for confirmation, Escape, lost capture, context changes, and disposal. */
    function finish() {
        const drag = activeDrag;
        activeDrag = null;
        controller.cancel();sizeController.cancel();diameter=null;onPreviewEnd();
        preview.group.visible = false;
        cursor.setFollowingPointer(true);
        controlLock.release();
        if (drag) {
            const canvas = getSurface(drag.view);
            if (canvas.hasPointerCapture(drag.pointerId)) canvas.releasePointerCapture(drag.pointerId);
        }
    }

    function cancel() { if (activeDrag) finish(); }

    /** @param {V} view */
    function addView(view) {
        if (bindings.has(view)) return;
        const events = new AbortController();
        bindings.set(view, events);
        const canvas = getSurface(view);
        canvas.addEventListener("contextmenu", event => event.preventDefault(), { signal: events.signal });

        canvas.addEventListener("pointerdown", event => {
            if (event.button !== 2 || activeDrag || !isEnabled()) return;
            const hit = cursor.readPosition(view, event);
            if (!hit) return;
            canvas.focus?.();
            basePosition.copy(hit);
            height = 0;controller.begin();
            activeDrag = { view, pointerId: event.pointerId };
            lastX=event.clientX;diameter=sizing()?(unitsPerPixel(view.camera,canvas.clientHeight,basePosition)??0)*160:null;
            if(diameter!==null&&diameter>0)sizeController.begin();else diameter=null;
            cursor.setFollowingPointer(false);
            for (const current of views) {
                controlLock.add(current.controls);
            }
            preview.group.visible = true;
            update();
            try { canvas.setPointerCapture(event.pointerId); }
            catch (error) { finish(); throw error; }
        }, { signal: events.signal });

        canvas.addEventListener('pointermove',event=>{
            if(activeDrag?.view!==view||activeDrag.pointerId!==event.pointerId||diameter===null)return;
            const dx=(event.clientX-lastX)*precisionScale(event);lastX=event.clientX;
            sizeController.update(diameter*Math.exp(dx/100));update();
        },{signal:events.signal});

        canvas.addEventListener("wheel", event => {
            if (activeDrag?.view !== view) return;
            event.preventDefault();
            // Capture phase keeps OrbitControls from consuming placement wheel events.
            event.stopImmediatePropagation();
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
            // Use the cursor's depth and camera zoom, rather than the grid's unit size.
            // One wheel pixel moves half a screen pixel's worth of world distance;
            // Shift gives ten times finer control. Line/page wheels are normalized above.
            const pixelUnits = unitsPerPixel(view.camera, canvas.clientHeight, position);
            if (pixelUnits === null) return;
            height -= event.deltaY * unit * (.5*precisionScale(event)) * pixelUnits;
            update();
        }, { capture: true, passive: false, signal: events.signal });

        canvas.addEventListener("pointerup", event => {
            if (event.button !== 2 || activeDrag?.view !== view || activeDrag.pointerId !== event.pointerId) return;
            update();
            try {
                controller.commit();
            } finally {
                finish();
            }
        }, { signal: events.signal });

        /** @param {PointerEvent} event */
        function cancelPointer(event) {
            if (activeDrag?.view === view && activeDrag.pointerId === event.pointerId) cancel();
        }
        canvas.addEventListener("pointercancel", cancelPointer, { signal: events.signal });
        canvas.addEventListener("lostpointercapture", cancelPointer, { signal: events.signal });
    }
    for (const view of views) addView(view);

    /** @param {V} view */
    function removeView(view) {
        if (activeDrag?.view === view) cancel();
        bindings.get(view)?.abort(); bindings.delete(view);
        controlLock.remove(view.controls);
    }

    window.addEventListener("keydown", event => {
        if (event.key === "Escape" && activeDrag) {
            event.preventDefault();
            cancel();
        }
    }, { signal: events.signal });
    window.addEventListener("blur", cancel, { signal: events.signal });
    const unsubscribeContext = context.subscribe(cancel);

    function dispose() {
        events.abort();
        cancel();
        for (const view of bindings.keys()) removeView(view);
        unsubscribeContext();
        preview.dispose();sizeController.dispose();controller.dispose();
    }

    /** @param {V} view */
    function scaleForView(view) {
        if (!activeDrag) return;
        const floor = new THREE.Vector3(position.x, context.getOrigin().y, position.z);
        const units = unitsPerPixel(view.camera, getSurface(view).clientHeight, floor);
        preview.stem.visible = true;
        preview.footprint.visible = units !== null && isGroundVisible(view.camera);
        if (units === null) return;
        preview.footprint.scale.setScalar(footprintSizePixels * units / (2 * footprintRadius));
        preview.footprint.rotation.set(-Math.PI / 2, 0, 0);
        preview.footprint.position.set(0, units * 0.5, 0);
    }
    return { update, cancel, scaleForView, addView, removeView, isActive: () => activeDrag !== null, dispose };
}
