// @ts-check
import * as THREE from 'three';
import {createPointController,createScalarController,createEllipsoidController,createDiskProfileController,createSpiralProfileController,projectPoint,createSpatialPointDrag,projectParameterAxis,parameterDragFromHandle} from '../index.js';
/** @typedef {{center:number[],parameters:number[],strength:number,radius:number,amount:number,weights:{stellar:number,emission:number,dust:number}}} Shape */
/** Independent abstract records; no galaxy schema/evaluator is imported. */
export function initialShapes(){
 /** @param {number[]} parameters @param {number} [strength] @returns {Shape} */
 const shape=(parameters,strength=1)=>({center:[0,1,0],parameters,strength,radius:2,amount:.5,weights:{stellar:1,emission:.4,dust:.2}});
 return {ellipsoid:shape([3,1.4,2,0]),bar:shape([4,.6,1,0]),void:shape([2,1.5,2,0],-1),disk:shape([3,.6,0,0]),spiral:{...shape([3,1.5,.8,.4]),radius:4.3},group:shape([0,0,0,0]),operator:shape([0,0,0,0]),brush:shape([0,0,0,0]),weights:shape([0,0,0,0])};
}
/** @param {object} options
 * @param {()=>ReturnType<typeof initialShapes>} options.read
 * @param {()=>string} options.kind
 * @param {()=>THREE.OrthographicCamera|THREE.PerspectiveCamera} options.camera
 * @param {()=>string} options.view
 * @param {HTMLCanvasElement} options.surface
 * @param {()=>import('three/addons/controls/OrbitControls.js').OrbitControls} options.controls
 * @param {(p:number[])=>THREE.Vector3} options.world
 * @param {(delta:THREE.Vector3)=>THREE.Vector3} options.localDelta
 * @param {(p:number[][],color:number)=>void} options.line
 * @param {(id:string,p:number[],label:string,selected?:boolean)=>void} options.anchor
 * @param {(id:string,p:number[],label:string,value:string)=>void} options.parameter
 * @param {ReturnType<typeof import('../svg.js').createSvgOverlay>} options.overlay
 * @param {()=>void} options.render
 * @param {{begin:()=>void,commit:()=>void,cancel:()=>void}} options.lifecycle
 * @param {(id:string)=>boolean} options.isActive
 * @param {(id:string|null)=>void} options.active */
export function createShapeExamples(options){
 const {read,kind,camera,view,surface,controls,world,localDelta,line,anchor,parameter,overlay,render,lifecycle,active,isActive}=options;
 const current=()=>read()[/** @type {keyof ReturnType<typeof initialShapes>} */(kind())];
 /** @param {string} id @param {number[]} c @param {number[]} axis @param {number} value @param {string} label @param {number} [max] */
 function dimension(id,c,axis,value,label,max=Infinity){const origin=world(c),guide=projectParameterAxis({origin,axis:world(c.map((v,i)=>v+axis[i])).sub(origin),value,camera:camera(),size:{width:surface.clientWidth,height:surface.clientHeight}});if(guide)overlay.parameter({id:'shape:'+id,guide,label,value,min:1e-12,max});}
 /** @param {string} id @param {string} label @param {number} value @param {number} offset @param {number} min @param {number} max */
 function rail(id,label,value,offset,min,max){const p=projectPoint(world(current().center),camera(),{width:surface.clientWidth,height:surface.clientHeight});if(p)overlay.channel({id:'shape:'+id,x:p.x,y:p.y,label,value,offset,min,max,length:110,active:isActive('shape:'+id)});}
 /** @param {number[]} c @param {number} rx @param {number} rz @param {number} [ry] */function ellipse(c,rx,rz,ry=0){line(Array.from({length:65},(_,i)=>{const a=i/64*Math.PI*2;return [c[0]+Math.cos(a)*rx,c[1]+(rx===0?Math.cos(a):Math.sin(a))*ry,c[2]+Math.sin(a)*rz];}),kind()==='void'?0xb16b65:0x537b89);}
 function draw(){const s=current(),c=s.center,a=s.parameters,k=kind();anchor('shape:center',c,'Move '+k+' center',true);
  if(['ellipsoid','bar','void'].includes(k)){ellipse(c,a[0],a[2]);ellipse(c,a[0],0,a[1]);ellipse(c,0,a[2],a[1]);}
  else if(k==='disk'){ellipse(c,a[0],a[0]);ellipse([c[0],c[1]+a[1],c[2]],a[0],a[0]);ellipse([c[0],c[1]-a[1],c[2]],a[0],a[0]);}
  else if(k==='spiral'){ellipse(c,a[2],0,a[3]);ellipse(c,s.radius,s.radius);dimension('radius',c,[1,0,0],s.radius,'Outer radius');const low=Math.floor(a[0]),f=a[0]-low,t=f*f*(3-2*f);for(const [count,weight]of [[low,1-t],[low+1,t]]){if(weight===0)continue;const color=new THREE.Color(0x537b89).lerp(new THREE.Color(0xf6f5ee),1-weight).getHex();for(let arm=0;arm<count;arm++)line(Array.from({length:80},(_,i)=>{const q=.07+i/79*.85,r=q*s.radius,angle=Math.log(q)*a[1]+arm/count*Math.PI*2;return [c[0]+r*Math.cos(angle),c[1],c[2]+r*Math.sin(angle)];}),color);}}
  else if(k==='operator'||k==='brush'){ellipse(c,s.radius,s.radius);ellipse(c,s.radius,0,s.radius);dimension('radius',c,[1,0,0],s.radius,'Radius');rail('amount','Amount',s.amount,-65,-4,4);}
  else if(k==='group'){line([[c[0]-3,c[1],c[2]-2],[c[0]+3,c[1],c[2]-2],[c[0]+3,c[1],c[2]+2],[c[0]-3,c[1],c[2]+2],[c[0]-3,c[1],c[2]-2]],0x537b89);ellipse([c[0]-1,c[1],c[2]],.7,.7);ellipse([c[0]+1,c[1],c[2]],.5,.5);}
  const labels=k==='disk'?['Radial scale','Thickness']:k==='spiral'?['Arm count','Winding','Width','Thickness']:['Sigma X','Sigma Y','Sigma Z'];
  if(['ellipsoid','bar','void','disk','spiral'].includes(k))labels.forEach((label,i)=>{
   if(k==='spiral'&&i<2){rail('parameter:'+i,label,a[i],i===0?-150:-40,i===0?1:.001,10);return;}
   const axis=k==='disk'?i===1?[0,1,0]:[1,0,0]:k==='spiral'?i===3?[0,1,0]:[0,0,1]:i===0?[1,0,0]:i===1?[0,1,0]:[0,0,1];dimension('parameter:'+i,c,axis,a[i],label);
  });
  if(k==='weights')for(const [i,key]of ['stellar','emission','dust'].entries())rail('weight:'+key,key,s.weights[/** @type {keyof Shape['weights']} */(key)],-110+i*110,0,4);
  else if(!['group','operator','brush'].includes(k))rail('strength','Density strength',s.strength,k==='spiral'?150:75,-4,4);

 }
 /** @param {PointerEvent} event @param {Element} target @returns {import('../pointer.js').PointerEdit|null} */
 function start(event,target){const id=target.getAttribute('data-handle')??'',parts=id.split(':'),s=current();if(parts[0]!=='shape')return null;
  const profile=kind()==='disk'?createDiskProfileController({read:()=>current().parameters,preview:v=>{current().parameters=v;render();},...lifecycle}):kind()==='spiral'?createSpiralProfileController({read:()=>current().parameters,preview:v=>{current().parameters=v;render();},...lifecycle}):createEllipsoidController({read:()=>current().parameters,preview:v=>{current().parameters=v;render();},...lifecycle});
  const spatial=parts[1]==='center';
  const key=/** @type {'strength'|'radius'|'amount'} */(parts[1]),weight=/** @type {keyof Shape['weights']} */(parts[2]);
  const controller=spatial?createPointController({read:()=>current().center,preview:v=>{current().center=v;render();},...lifecycle}):parts[1]==='parameter'?profile.parameter(Number(parts[2])):createScalarController({read:()=>parts[1]==='weight'?current().weights[weight]:current()[key],preview:v=>{if(parts[1]==='weight')current().weights[weight]=v;else current()[key]=v;render();},min:parts[1]==='weight'?0:key==='radius'?1e-12:-4,max:parts[1]==='weight'?4:key==='radius'?Infinity:4,...lifecycle});
  const position=world(s.center),gesture=spatial?createSpatialPointDrag({camera:camera(),surface,position,origin:target.getAttribute('data-part')==='footprint'?new THREE.Vector3(position.x,0,position.z):position,plane:view()==='front'?'xy':view()==='right'?'yz':'xz',body:target.getAttribute('data-part')!=='footprint',freeOrbit:view()==='free',start:event}):null;
  if(spatial&&!gesture){profile.dispose();controller.dispose();return null;}
  const initial=structuredClone(controller.value),motion=spatial?null:parameterDragFromHandle(target,event,Number(controller.value));if(!spatial&&!motion){profile.dispose();controller.dispose();return null;}controller.begin();active(id);render();
  const scalarController=/** @type {ReturnType<typeof createScalarController>} */(controller),pointController=/** @type {ReturnType<typeof createPointController>} */(controller);
  const apply=(/** @type {THREE.Vector3} */delta)=>pointController.update(new THREE.Vector3(.../** @type {number[]} */(initial)).add(localDelta(delta)).toArray());
  return {controls:[controls()],move(e){if(gesture){apply(gesture.move(e));return;}scalarController.update(motion?.move(e)??Number(initial));},wheel(e){if(gesture)apply(gesture.wheel(e));},end(){try{active(null);controller.commit();}finally{controller.dispose();profile.dispose();render();}},cancel(){try{active(null);controller.cancel();}finally{controller.dispose();profile.dispose();render();}}};
 }
 return {has:(/** @type {string} */name)=>Object.hasOwn(read(),name),draw,start};
}
