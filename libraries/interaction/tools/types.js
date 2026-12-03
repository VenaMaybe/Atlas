// @ts-check
/** @typedef {{x:number,y:number,z:number}} Position */
/** @typedef {import('../spatial.js').MapCamera} Camera */
/** @typedef {object} ToolView
 * @property {Camera} camera
 * @property {{enabled:boolean,target:import('three').Vector3,update:()=>unknown,dispatchEvent:(event:{type:'end'})=>unknown,saveState:()=>void,reset:()=>void}} controls
 * @property {import('../planes.js').ViewPlane} [plane]
 * @property {HTMLElement} element
 * @property {(mode?:'view'|'home')=>void} [reset]
 * @property {()=>void} [framed]
 */
/** @typedef {{getOrigin:()=>import('three').Vector3,gridScale:number,subscribe:(listener:()=>void)=>()=>void}} ToolContext */
/** @typedef {{getIds:()=>string[],setIds:(ids:Iterable<string>)=>void,clear:()=>void}} Selection */
/** @template {ToolView} V
 * @typedef {{readPosition:(view:V,event:{clientX:number,clientY:number})=>import('three').Vector3|null,setPosition:(position:import('three').Vector3)=>void,setFollowingPointer:(following:boolean)=>void}} Cursor
 */
export {};
