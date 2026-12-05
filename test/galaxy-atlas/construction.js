// @ts-check
import {fieldFromStructure} from './field.js';
import {maxCurvePoints} from './curve.js';
/** @typedef {import('./field.js').Component} Component */
/** @typedef {import('./curve.js').CurvePoint} CurvePoint */
/** @param {Component['kind']|'bar'|'subtract'} kind @param {string} [id] @returns {Component} */
export function makeComponent(kind,id=crypto.randomUUID()){
    const base={id,name:kind==='curve'?'Density curve':kind==='bar'?'Central bar':kind==='subtract'?'Subtractive concentration':kind==='gaussian'?'Gaussian concentration':kind==='disk'?'Stellar disk':kind==='spiral'?'Parametric spiral':'Ring',kind:/** @type {Component['kind']} */(kind==='bar'||kind==='subtract'?'gaussian':kind),enabled:true,density:kind==='subtract'?-0.5:0.7,center:/** @type {[number,number,number]} */([0,0,0]),rotation:/** @type {[number,number,number]} */([0,0,0]),scale:/** @type {[number,number,number]} */([1,1,1]),parameters:/** @type {[number,number,number,number]} */([0.1,0.06,0.1,0]),textured:false};
    if(kind==='bar'){base.parameters=[0.3,0.035,0.05,0];return {...base,envelope:'support'};}
    if(kind==='gaussian'||kind==='subtract')return {...base,envelope:'support'};
    if(kind==='disk'){base.parameters=[0.5,0.045,0,0];base.density=0.06;}
    if(kind==='spiral')return {...base,parameters:[2,1.5,.08,.045],radius:1};
    if(kind==='ring')base.parameters=[0.57,0.08,0.04,0];
    if(kind==='curve')return {...base,curve:{closed:false,points:[curvePoint([-0.4,0,-0.2]),curvePoint([0,0,0]),curvePoint([0.4,0,0.2])]}};
    return base;
}
/** @param {[number,number,number]} position @returns {CurvePoint} */
export function curvePoint(position){return {position,width:0.065,thickness:0.025,strength:1};}
/** Explicitly approximate one parametric spiral as independent ordinary curves.
 * The analytical azimuthal Gaussian/warp/noise is not reproduced exactly.
 * @param {Component} source */
export function spiralCurves(source){
    const [arms,winding,width,height]=source.parameters,curves=[];
    for(let arm=0;arm<Math.round(arms);arm++){
        const c=makeComponent('curve');c.name=`${source.name} ${arm+1}`;c.center=[...source.center];c.rotation=[...source.rotation];c.scale=[...source.scale];c.density=source.density;c.textured=source.textured;
        const points=Array.from({length:12},(_,i)=>{const q=.09+i/11*.8,r=q*(source.radius??1),angle=Math.log(q)*winding+arm*Math.PI*2/arms;return {position:/** @type {[number,number,number]} */([r*Math.cos(angle),0,r*Math.sin(angle)]),width:width*(.45+.65*q),thickness:height,strength:.65+.35*q};});
        c.curve={closed:false,points};curves.push(c);
    }return curves;
}
/** Templates append editable components. Empty clears only with an explicit UI action.
 * @param {string} name @param {import('./density.js').Structure} structure */
export function templateComponents(name,structure){
    if(name==='empty')return [];
    const template=fieldFromStructure({...structure,shape:name==='elliptical'?'elliptical':name==='ring'?'ring':'spiral'});
    const components=/** @type {Component[]} */(template.components.map(c=>({...c,id:crypto.randomUUID()})));
    if(name==='barred')components.push(makeComponent('bar'));
    return components;
}
/** Editor selection/modes live outside the astronomical recipe and saved field.
 * @param {ReturnType<import('./study.js').createStudy>} study */
export function createConstruction(study){
    let selected=/** @type {string|null} */(null),point=-1,mode='navigate',plane='top',depth=0,overlays=true;
    const listeners=new Set();const notify=()=>{for(const listener of listeners)listener();};
    const unsubscribe=study.subscribe(()=>{if(selected&&!study.field.components.some(c=>c.id===selected)){selected=null;point=-1;if(mode==='draw')mode='edit';}const c=study.field.components.find(c=>c.id===selected);if(c?.curve&&point>=c.curve.points.length)point=c.curve.points.length-1;notify();});
    const api={
        get selected(){return selected;},get point(){return point;},get component(){return study.field.components.find(c=>c.id===selected);},
        get mode(){return mode;},set mode(value){if(mode==='draw'&&value!=='draw')api.finishDraw();mode=value;notify();},
        get plane(){return plane;},set plane(value){plane=value;notify();},get depth(){return depth;},set depth(value){depth=value;notify();},
        get overlays(){return overlays;},set overlays(value){overlays=value;notify();},
        /** @param {string|null} id @param {number} [index] */select(id,index=-1){selected=id;point=index;notify();},
        /** @param {()=>void} callback */subscribe(callback){listeners.add(callback);return()=>listeners.delete(callback);},
        /** @param {Component['kind']|'bar'|'subtract'} kind */add(kind){if(mode==='draw')api.finishDraw();const c=makeComponent(kind);study.addComponent(c);selected=c.id;point=-1;mode=kind==='curve'?'edit':'select';notify();return c;},
        draw(){if(mode==='draw')api.finishDraw();study.beginEdit('Draw density curve');const c=makeComponent('curve');c.curve={closed:false,points:[]};study.addComponent(c);selected=c.id;point=-1;mode='draw';notify();},
        extend(){if(mode==='draw')return;if(!api.component?.curve)return;study.beginEdit('Extend density curve');mode='draw';notify();},
        /** @param {[number,number,number]} position */addPoint(position){const c=api.component;if(!c?.curve)return;
            if(c.curve.points.length>=maxCurvePoints){study.report(`A curve supports ${maxCurvePoints} points.`);return;}
            const last=c.curve.points.at(-1);if(last&&Math.hypot(...position.map((n,i)=>n-last.position[i]))<1e-5)return;
            const points=[...c.curve.points,{...curvePoint(position),...(last?{width:last.width,thickness:last.thickness,strength:last.strength}:{})}];
            study.component(c.id,{curve:{...c.curve,points}});point=points.length-1;notify();},
        finishDraw(){if(mode!=='draw')return;const valid=(api.component?.curve?.points.length??0)>=2;if(valid)study.commitEdit();else study.cancelEdit();mode='edit';notify();},
        cancel(){study.cancelEdit();mode='edit';notify();},
        /** @param {Partial<CurvePoint>} patch */pointProperty(patch){const c=api.component;if(!c?.curve||point<0)return;study.component(c.id,{curve:{...c.curve,points:c.curve.points.map((p,i)=>i===point?{...p,...patch}:p)}});},
        insert(){const c=api.component;if(!c?.curve||c.curve.points.length>=maxCurvePoints)return;const i=Math.max(0,point),a=c.curve.points[i];let b=c.curve.points[(i+1)%c.curve.points.length];if(!a||!b)return;
            if(!c.curve.closed&&i===c.curve.points.length-1){const previous=c.curve.points[Math.max(0,i-1)],delta=a.position.map((n,k)=>n-previous.position[k]);if(Math.hypot(...delta)<1e-8)delta[0]=0.1;b={...a,position:/** @type {[number,number,number]} */(a.position.map((n,k)=>n+2*delta[k]))};}
            const next={position:/** @type {[number,number,number]} */(a.position.map((n,k)=>(n+b.position[k])/2)),width:(a.width+b.width)/2,thickness:(a.thickness+b.thickness)/2,strength:(a.strength+b.strength)/2};
            const points=[...c.curve.points];points.splice(i+1,0,next);study.component(c.id,{curve:{...c.curve,points}});point=i+1;notify();},
        deletePoint(){const c=api.component;if(!c?.curve||point<0)return;const points=c.curve.points.filter((_,i)=>i!==point);study.component(c.id,{curve:{...c.curve,points}});point=Math.min(point,points.length-1);notify();},
        branch(){const c=api.component,p=c?.curve?.points[point];if(!c||!p)return;const next=makeComponent('curve');next.name=`${c.name} branch`;next.center=[...c.center];next.rotation=[...c.rotation];next.scale=[...c.scale];next.curve={closed:false,points:[structuredClone(p),{...structuredClone(p),position:[p.position[0]+0.15,p.position[1]+0.03,p.position[2]+0.15]}]};study.addComponent(next);selected=next.id;point=1;mode='edit';notify();},
        dispose(){unsubscribe();listeners.clear();}
    };return api;
}
