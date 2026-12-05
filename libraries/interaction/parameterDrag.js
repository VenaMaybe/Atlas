// @ts-check
import {Vector2} from 'three';
import {projectPoint} from './spatial.js';
import {createPrecisionMotion} from './precision.js';
/** Project a dimension's real endpoint without camera-dependent repositioning.
 * `axis` is a world displacement per local parameter unit, including transforms.
 * @param {{origin:import('three').Vector3,axis:import('three').Vector3,value:number,camera:import('./spatial.js').MapCamera,size:{width:number,height:number}}} options */
export function projectParameterAxis({origin,axis,value,camera,size}){
    const p=projectPoint(origin,camera,size),q=projectPoint(origin.clone().add(axis),camera,size),end=projectPoint(origin.clone().addScaledVector(axis,value),camera,size);if(!p||!q||!end)return null;
    const direction=new Vector2(q.x-p.x,q.y-p.y),scale=direction.length(),degenerate=scale<.000001;
    if(degenerate)direction.set(0,0);else direction.normalize();
    return {origin:p,x:end.x,y:end.y,direction,unitsPerPixel:degenerate?0:1/scale,degenerate};
}
/** Pointer movement is projected onto the displayed guide, never an arbitrary
 * sum of screen X/Y. Orthogonal motion contributes zero. Also used for channels.
 * @param {{start:{clientX:number,clientY:number},initial:number,direction:number[],unitsPerPixel:number,min?:number,max?:number}} options */
export function createParameterDrag({start,initial,direction,unitsPerPixel,min=-Infinity,max=Infinity}){
    const axis=new Vector2(...direction).normalize(),motion=createPrecisionMotion([0]);
    if(!axis.lengthSq()||!(unitsPerPixel>0)||!Number.isFinite(unitsPerPixel))throw Error('Parameter drag needs a visible axis and positive scale.');
    return {
        /** @param {{clientX:number,clientY:number,shiftKey?:boolean}} event */
        move(event){
        const dx=event.clientX-start.clientX,dy=event.clientY-start.clientY,along=dx*axis.x+dy*axis.y;
        // Ignore subpixel event-serialization noise so perpendicular drags do not create phantom undo entries.
        const raw=(Math.abs(along)<=Math.max(.0001,Number.EPSILON*Math.max(1,Math.abs(dx),Math.abs(dy))*8)?0:along)*unitsPerPixel;
        return Math.max(min,Math.min(max,initial+motion.update([raw],event)[0]));
    }};
}
/** Use the very same guide metadata for presentation and dragging.
 * @param {Element} handle @param {{clientX:number,clientY:number}} start @param {number} initial */
export function parameterDragFromHandle(handle,start,initial){
    if(handle.getAttribute('data-axis-degenerate')==='true')return null;
    return createParameterDrag({start,initial,direction:[Number(handle.getAttribute('data-axis-x')),Number(handle.getAttribute('data-axis-y'))],unitsPerPixel:Number(handle.getAttribute('data-units-per-pixel')),min:Number(handle.getAttribute('data-min')??-Infinity),max:Number(handle.getAttribute('data-max')??Infinity)});
}
