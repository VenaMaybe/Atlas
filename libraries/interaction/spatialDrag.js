// @ts-check
import {Quaternion,Vector2,Vector3} from 'three';
import {axesForPlane,isGroundVisible} from './planes.js';
import {createFloorPointer} from './planePointer.js';
import {unitsPerPixel} from './spatial.js';
import {createPrecisionMotion,precisionScale} from './precision.js';

/** @typedef {{clientX:number,clientY:number,shiftKey?:boolean,ctrlKey?:boolean}} PointerPosition */
/** Drag a point in a fixed 3D plane, camera-facing by default. Unlike map body/
 * footprint dragging, both pointer axes move the point directly; no wheel depth.
 * @param {{camera:import('./spatial.js').MapCamera,surface:Pick<HTMLElement,'getBoundingClientRect'>,
 * position:Vector3,normal?:Vector3,start:PointerPosition}} options */
export function createPlanePointDrag({camera,surface,position,normal=camera.getWorldDirection(new Vector3()),start}) {
    const pointer=createFloorPointer(),origin=position.clone(),planeNormal=normal.clone();
    let motion=createPrecisionMotion([0,0,0]);const delta=new Vector3();
    const lastPointer={clientX:start.clientX,clientY:start.clientY};
    /** @param {PointerPosition} event */
    function hit(event){const r=surface.getBoundingClientRect();if(!r.width||!r.height)return null;
        return pointer.intersectNormal(camera,new Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2),origin,planeNormal,new Vector3());}
    let first=hit(start);if(!first)return null;
    return {
        /** @param {PointerPosition} event */
        move(event){lastPointer.clientX=event.clientX;lastPointer.clientY=event.clientY;
            const point=hit(event);if(point&&first)delta.fromArray(motion.update(point.sub(first).toArray(),event));return delta.clone();},
        /** Shift the drag plane with a depth edit and rebase without a pointer jump.
         * @param {Vector3} offset */
        translate(offset){origin.add(offset);delta.add(offset);
            // WheelEvent coordinates may be rounded to integers; retain the last
            // precise PointerEvent coordinates when rebasing the plane.
            first=hit(lastPointer);motion=createPrecisionMotion([0,0,0],delta.toArray());return delta.clone();}};
}

/** Wheel depth follows the point's viewing ray in perspective; orthographic rays
 * are parallel. Normalize line/page wheels and preserve Shift fine control.
 * @param {import('./spatial.js').MapCamera} camera @param {number} height
 * @param {Vector3} position @param {PointerPosition & {deltaY:number,deltaMode:number}} event */
function viewDepthOffset(camera,height,position,event){
    const units=unitsPerPixel(camera,height,position);if(units===null)return null;
    const factor=event.deltaMode===1?16:event.deltaMode===2?height:1;
    let distance=event.deltaY*factor*.5*precisionScale(event)*units;
    const direction='fov' in camera?position.clone().sub(camera.getWorldPosition(new Vector3())):camera.getWorldDirection(new Vector3());
    // Pull toward the eye without passing through it in one wheel event.
    if('fov' in camera)distance=Math.max(distance,-direction.length()*.95);
    return direction.normalize().multiplyScalar(distance);
}

/** Default spatial point policy shared by scene objects and handle adapters:
 * locked views drag in their editing plane; Free body drags change Y; a footprint
 * moves in X/Z. Wheel adds depth/height, and Shift makes either action ten times finer.
 * Returned deltas stay relative, preserving small moves at large world coordinates.
 * @param {{camera:import('./spatial.js').MapCamera,surface:Pick<HTMLElement,'getBoundingClientRect'|'clientHeight'>,
 * position:Vector3,origin?:Vector3,plane?:import('./planes.js').ViewPlane,body?:boolean,freeOrbit?:boolean,
 * start:PointerPosition,threshold?:number}} options */
export function createSpatialPointDrag(options) {
    const {camera,surface}=options,plane=options.plane??'xz',origin=(options.origin??options.position).clone();
    // Choose the gesture at pointer-down, so releasing Ctrl cannot jump an active drag.
    if(options.start.ctrlKey){
        const normal=options.freeOrbit?undefined:new Vector3();
        if(normal)normal[axesForPlane(plane).normal]=1;
        const gesture=createPlanePointDrag({camera,surface,position:origin,normal,start:options.start});
        if(!gesture)return null;
        let moved=false;const delta=new Vector3(),x=options.start.clientX,y=options.start.clientY;
        return {direct:true,
            /** @param {PointerPosition} event */
            move(event){if('deltaY' in event)return delta.clone();
                if((event.clientX-x)**2+(event.clientY-y)**2>(options.threshold??4)**2)moved=true;
                if(moved)delta.copy(gesture.move(event));return delta.clone();},
            /** @param {PointerPosition & {deltaY:number,deltaMode:number}} event */
            wheel(event){const offset=viewDepthOffset(camera,surface.clientHeight,options.position.clone().add(delta),event);
                if(offset&&offset.lengthSq()){moved=true;delta.copy(gesture.translate(offset));}return delta.clone();},
            get delta(){return delta.clone();},get moved(){return moved;}};
    }
    const startEvent={clientX:options.start.clientX,clientY:options.start.clientY,shiftKey:options.start.shiftKey},body=options.body??true,vertical=body&&options.freeOrbit;
    const currentPointer={...startEvent};
    const pointer=createFloorPointer(),motion=createPrecisionMotion([0,0,0]);
    const verticalUnits=vertical?unitsPerPixel(camera,surface.clientHeight,options.position):null;
    /** @param {PointerPosition} event */
    function hit(event){const r=surface.getBoundingClientRect();if(!r.width||!r.height)return null;
        return pointer.intersect(camera,new Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2),origin,new Vector3(),plane);}
    const start=vertical?origin.clone():hit(startEvent);
    if(!start||(vertical&&verticalUnits===null))return null;
    const startPoint=start;
    const delta=new Vector3(),depthOffset=new Vector3();let height=0,moved=false;
    /** @param {PointerPosition} event */
    function move(event){
        if(!('deltaY' in event)){currentPointer.clientX=event.clientX;currentPointer.clientY=event.clientY;}
        if((currentPointer.clientX-startEvent.clientX)**2+(currentPointer.clientY-startEvent.clientY)**2>(options.threshold??4)**2)moved=true;
        if(!moved)return delta.clone();
        const raw=new Vector3();
        if(vertical&&verticalUnits!==null)raw.y=(startEvent.clientY-currentPointer.clientY)*verticalUnits;
        else{const point=hit(currentPointer);if(!point)return delta.clone();raw.copy(point).sub(startPoint);raw[axesForPlane(plane).normal]=0;}
        delta.fromArray(motion.update(raw.toArray(),event));delta[vertical?'y':axesForPlane(plane).normal]+=height;
        delta.add(depthOffset);
        return delta.clone();
    }
    return {move,direct:false,
        /** @param {PointerPosition & {deltaY:number,deltaMode:number}} event */
        wheel(event){if(event.ctrlKey){const offset=viewDepthOffset(camera,surface.clientHeight,options.position.clone().add(delta),event);
                if(offset&&offset.lengthSq()){depthOffset.add(offset);moved=true;}return move(event);}
            const units=unitsPerPixel(camera,surface.clientHeight,options.position.clone().add(delta));if(units===null)return delta.clone();
            const factor=event.deltaMode===1?16:event.deltaMode===2?surface.clientHeight:1;
            height-=event.deltaY*factor*.5*precisionScale(event)*units;moved=true;return move(event);},
        get delta(){return delta.clone();},get moved(){return moved;}
    };
}

/** Right-drag navigation across the ground, including edge-on views. The caller
 * applies the delta to camera and orbit target; this never edits model data.
 * @param {{camera:import('./spatial.js').MapCamera,surface:Pick<HTMLElement,'getBoundingClientRect'|'clientHeight'>,
 * origin:Vector3,target:Vector3,start:PointerPosition}} options */
export function createGroundPanDrag(options) {
    const camera=options.camera.clone(),origin=options.origin.clone(),pointer=createFloorPointer();
    const units=unitsPerPixel(camera,options.surface.clientHeight,options.target);if(units===null)return null;
    /** @param {PointerPosition} event */function hit(event){const r=options.surface.getBoundingClientRect();if(!r.width||!r.height)return null;
        return pointer.intersect(camera,new Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2),origin,new Vector3(),'xz');}
    const start=isGroundVisible(camera)?hit(options.start):null,initialX=options.start.clientX,initialY=options.start.clientY;
    const right=new Vector3(1,0,0).applyQuaternion(camera.getWorldQuaternion(new Quaternion()));right.y=0;right.normalize();
    const forward=camera.getWorldDirection(new Vector3());forward.y=0;forward.normalize();
    const previous=new Vector3();
    return {
        /** @param {PointerPosition} event */
        move(event){const delta=new Vector3();
        if(start){const point=hit(event);if(!point)return previous.clone();delta.copy(start).sub(point);delta.y=0;}
        else delta.copy(right).multiplyScalar((initialX-event.clientX)*units).addScaledVector(forward,(event.clientY-initialY)*units);
        return previous.copy(delta).clone();}};
}
