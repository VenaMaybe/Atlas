// @ts-check
import * as THREE from 'three';
import {isGroundVisible} from '../planes.js';
import {projectPoint,pickScreenPoint} from '../spatial.js';
import {createControlLock} from '../pointer.js';
import {createSpatialPointDrag,createGroundPanDrag} from '../spatialDrag.js';

/** Direct manipulation previews positions across all views; only release writes history.
 * @template {import('./types.js').ToolView} V
 * @param {object} options
 * @param {V[]} options.views
 * @param {import('./types.js').ToolContext} options.context
 * @param {{getMoveTargets:(view:V)=>{id:string,position:import('./types.js').Position}[],setMovePreview:(positions:null)=>void}} options.targets
 * @param {import('./types.js').Cursor<V>} options.cursor
 * @param {(id:string)=>ReturnType<typeof import('../controller.js').createPointController>} options.createEdit
 * @param {(id:string)=>void} options.onFocus
 * @param {((listener:()=>void)=>()=>void)[]} options.subscribeInvalidation
 * @param {(view:V)=>HTMLCanvasElement} options.getSurface
 * @param {(view:V)=>boolean} options.isFreeOrbit
 * @param {() => boolean} options.isEnabled
 * @param {() => boolean} options.isBlocked
 * @param {() => void} options.onStart
 * @param {(message: string) => void} options.report
 */
export function createMoveTool({ views, context, targets, cursor, createEdit, onFocus, subscribeInvalidation, getSurface, isFreeOrbit, isEnabled, isBlocked, onStart, report }) {
    const events = new AbortController();
    /** @type {Map<V, AbortController>} */
    const bindings = new Map();
    const controlLock=createControlLock();
    /** @type {{view: V, pointerId: number, x: number, y: number,
     * position: THREE.Vector3, origin:THREE.Vector3,
     * delta: THREE.Vector3, body: boolean, moved: boolean,
     * controller:ReturnType<typeof import('../controller.js').createPointController>,gesture:NonNullable<ReturnType<typeof createSpatialPointDrag>>} | null} */
    let drag = null;
    /** @type {{view: V,pointerId:number,position:THREE.Vector3,target:THREE.Vector3,
     * enabled:boolean,gesture:NonNullable<ReturnType<typeof createGroundPanDrag>>}|null} */let pan=null;

    /** @param {boolean} [restore] */
    function finishPan(restore = false) {
        const previous = pan; pan = null;
        if (!previous) return;
        const { view } = previous, canvas = getSurface(view);
        if (restore) { view.camera.position.copy(previous.position); view.controls.target.copy(previous.target); view.controls.update(); }
        view.controls.enabled = previous.enabled;
        if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
        view.controls.dispatchEvent({ type: 'end' });
    }
    /** @param {{clientX: number, clientY: number,shiftKey?:boolean}} event */
    function updatePan(event) {
        if (!pan) return;
        const delta=pan.gesture.move(event);
        if (![delta.x, delta.z].every(Number.isFinite)) return;
        pan.view.camera.position.copy(pan.position).add(delta);
        pan.view.controls.target.copy(pan.target).add(delta);
        pan.view.controls.update();
        cursor.readPosition(pan.view, event);
    }
    /** Pick either a body marker or its visible ground footprint.
     * @param {V} view @param {{clientX: number, clientY: number}} event */
    function pick(view, event) {
        const rect = getSurface(view).getBoundingClientRect();
        const x = event.clientX - rect.left, y = event.clientY - rect.top;
        /** @type {{id:string,position:THREE.Vector3,origin:THREE.Vector3,body:boolean}[]} */
        const candidates=[];
        for(const target of targets.getMoveTargets(view)) {
            const position=new THREE.Vector3(target.position.x,target.position.y,target.position.z);
            candidates.push({id:target.id,position,origin:position,body:true});
            if(isGroundVisible(view.camera))candidates.push({id:target.id,position,origin:new THREE.Vector3(position.x,context.getOrigin().y,position.z),body:false});
        }
        /** @param {typeof candidates[number]} candidate */
        const project = candidate => projectPoint(candidate.origin,view.camera,{width:getSurface(view).clientWidth,height:getSurface(view).clientHeight});
        const hit = pickScreenPoint(candidates,{x,y},project);
        if (!hit?.body) return hit;
        // A coincident body must not steal its ground handle and turn X/Z into height.
        const footprint = candidates.find(candidate => !candidate.body && candidate.id === hit.id &&
            candidate.position.equals(hit.position));
        const bodyPoint = project(hit), floorPoint = footprint && project(footprint);
        if (footprint && bodyPoint && floorPoint && Math.hypot(bodyPoint.x-floorPoint.x,bodyPoint.y-floorPoint.y) <= 8) return footprint;
        return hit;
    }

    function finish(commit=false) {
        const previous = drag; drag = null;
        if(!commit)previous?.controller.cancel();
        targets.setMovePreview(null); cursor.setFollowingPointer(true);
        controlLock.release();
        if (previous) {
            const canvas = getSurface(previous.view);
            if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
        }
    }
    function cancel() { if (drag) finish(); finishPan(true); }
    /** @param {{clientX: number, clientY: number,shiftKey?:boolean}} event */
    function update(event) {
        if (!drag) return;
        drag.delta.copy(drag.gesture.move(event));drag.moved=drag.gesture.moved;
        if(!drag.moved)return;
        drag.controller.update(drag.delta.toArray());
        const cursorPosition = (drag.gesture.direct?drag.origin:drag.position).clone().add(drag.delta);
        // Footprint drags keep the dot at the ground center, even when scrolling changes height.
        if (!drag.body&&!drag.gesture.direct) cursorPosition.y = context.getOrigin().y;
        cursor.setPosition(cursorPosition);
    }
    /** @param {V} view */
    function addView(view) {
        if (bindings.has(view)) return;
        if (drag) controlLock.add(view.controls);
        const controller = new AbortController(); bindings.set(view, controller);
        const signal = controller.signal, canvas = getSurface(view);
        canvas.addEventListener('pointerdown', event => {
            if (pan) { event.preventDefault(); event.stopImmediatePropagation(); return; }
            if (drag) {
                if (event.button === 2) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
                return;
            }
            if (!isEnabled() || isBlocked()) return;
            if (event.button === 2) {
                event.preventDefault(); event.stopImmediatePropagation();
                if(!view.controls.enabled)return;
                const gesture=createGroundPanDrag({camera:view.camera,surface:canvas,origin:context.getOrigin(),target:view.controls.target,start:event});if(!gesture)return;
                pan={view,pointerId:event.pointerId,position:view.camera.position.clone(),target:view.controls.target.clone(),enabled:view.controls.enabled,gesture};
                view.controls.enabled = false; canvas.focus(); canvas.setPointerCapture(event.pointerId);
                return;
            }
            if (event.button !== 0 || event.altKey || event.metaKey) return;
            const target = pick(view, event);
            if (!target) return; // Empty-space drags remain ordinary camera navigation.
            event.preventDefault(); event.stopImmediatePropagation();
            try {
                const controller=createEdit(target.id);
                const gesture=createSpatialPointDrag({camera:view.camera,surface:canvas,position:target.position,origin:target.origin,
                    plane:view.plane,body:target.body,freeOrbit:isFreeOrbit(view),start:event});
                if(!gesture)return;
                onStart(); canvas.focus();
                controller.begin();
                drag = { view, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
                    position: target.position, origin:target.origin, delta: new THREE.Vector3(),
                    gesture, body: target.body, moved: false, controller };
                for (const current of views)controlLock.add(current.controls);
                cursor.readPosition(view, event);
                cursor.setFollowingPointer(false);
                cursor.setPosition(target.origin);
                canvas.setPointerCapture(event.pointerId);
            } catch (error) { cancel(); report(error instanceof Error ? error.message : String(error)); }
        }, { capture: true, signal });
        canvas.addEventListener('pointermove', event => {
            if (pan?.view === view && event.pointerId === pan.pointerId) {
                event.preventDefault(); event.stopImmediatePropagation(); updatePan(event); return;
            }
            if (drag?.view !== view || event.pointerId !== drag.pointerId) return;
            // A second mouse button produces pointermove rather than pointerdown
            // while the first button is held (Pointer Events button chording).
            if (event.buttons & 2) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); return; }
            event.preventDefault(); event.stopImmediatePropagation(); update(event);
        }, { capture: true, signal });
        canvas.addEventListener('wheel', event => {
            if (pan?.view === view) { event.preventDefault(); event.stopImmediatePropagation(); return; }
            if (drag?.view !== view) return;
            event.preventDefault(); event.stopImmediatePropagation();
            drag.gesture.wheel(event);update(event);
        }, { capture: true, passive: false, signal });
        canvas.addEventListener('pointerup', event => {
            if (event.button === 2 && pan?.view === view && pan.pointerId === event.pointerId) {
                event.preventDefault(); event.stopImmediatePropagation(); updatePan(event); finishPan(); return;
            }
            if (event.button !== 0 || drag?.view !== view || drag.pointerId !== event.pointerId) return;
            event.preventDefault(); event.stopImmediatePropagation(); update(event);
            cursor.readPosition(view, event);
            const previous = drag; finish(true);
            if (previous.moved) {
                try { previous.controller.commit(); report('Objects moved.'); }
                catch (error) { report(error instanceof Error ? error.message : String(error)); }
            } else previous.controller.cancel();
        }, { capture: true, signal });
        for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
            const pointerId = /** @type {PointerEvent} */ (event).pointerId;
            if ((drag?.view === view && drag.pointerId === pointerId) || (pan?.view === view && pan.pointerId === pointerId)) cancel();
        }, { signal });
        canvas.addEventListener('dblclick', event => {
            if (!isEnabled() || drag || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
            const target = pick(view, event);
            if (target) {
                event.preventDefault(); event.stopImmediatePropagation();
                try { onFocus(target.id); } catch (error) { report(String(error)); }
            }
        }, { capture: true, signal });
    }
    /** @param {V} view */
    function removeView(view) {
        if (drag?.view === view || pan?.view === view) cancel();
        controlLock.remove(view.controls);
        bindings.get(view)?.abort(); bindings.delete(view);
    }
    window.addEventListener('keydown', event => {
        if (event.key === 'Escape' && (drag || pan)) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
    }, { signal: events.signal });
    window.addEventListener('blur', cancel, { signal: events.signal });
    const unsubscribers = subscribeInvalidation.map(subscribe=>subscribe(cancel));
    for (const view of views) addView(view);
    return { addView, removeView, cancel, isActive: () => drag !== null || pan !== null, dispose() {
        cancel(); events.abort(); for (const view of bindings.keys()) removeView(view);
        for (const unsubscribe of unsubscribers) unsubscribe();
    } };
}
