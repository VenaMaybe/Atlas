// @ts-check
import * as THREE from 'three';
import {createSvgOverlay,bindPointerDrag,createSpatialPointDrag,createPlanePointDrag,projectParameterAxis,parameterDragFromHandle,projectPoint} from '../libraries/interaction/index.js';
import {curveSegments} from '../libraries/galaxy/curve.js';
import {galaxyChildren,resolveGalaxyTarget,parseGalaxyTarget,targetPoint,galaxyTargetPosition} from './galaxyTargets.js';
import {getViewCanvas} from './viewSurface.js';
/** Selected galaxy's reference-backed editing handles, shared across map views.
 * The interaction library owns capture, precision, plane/depth policy and cancel.
 * @param {ReturnType<import('./galaxyAuthoring.js').createGalaxyAuthoring>} authoring
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./editingContext.js').EditingContext} context
 * @param {(message:string)=>void} report */
export function createGalaxyHandles(authoring,selection,context,report){
    /** @type {Map<import('./views.js').View,{overlay:ReturnType<typeof createSvgOverlay>,pointer:ReturnType<typeof bindPointerDrag>,key:string,active:()=>string}>} */const views=new Map();
    const unsubscribe=authoring.subscribe(()=>{if(!authoring.active)for(const state of views.values())if(state.pointer.active)state.pointer.cancel();});
    /** @param {import('./views.js').View} view */function addView(view){
        const overlay=createSvgOverlay(view.element,{className:'galaxy-edit-handles',label:'Galaxy shape editing handles'});
        overlay.element.dataset.editorUi='';
        let activeChannel='';
        const pointer=bindPointerDrag(overlay.element,{onError:error=>report(String(error)),start(event){
            if(event.button!==0||!(event.target instanceof Element))return null;const handle=event.target.closest('[data-handle]'),id=handle?.getAttribute('data-handle');if(!id)return null;const targetId=id;
            const role=handle?.getAttribute('data-role')??'center',index=Number(handle?.getAttribute('data-index')??0),project=authoring.effectiveProject(),target=resolveGalaxyTarget(project,id);if(!target)return null;
            if(!selection.getIds().includes(id))selection.setIds([id]);
            if(role==='select')return {move(){},end(){},cancel(){},controls:[view.controls]};
            const canvas=getViewCanvas(view),component=/** @type {import('../libraries/galaxy/field.js').Component} */(target.value);
            let controller=/** @type {ReturnType<typeof authoring.pointController>|ReturnType<typeof authoring.scalarController>|null} */(null),cleanup=()=>{};
            let point=galaxyTargetPosition(project,id),start=new THREE.Vector3(point.x,point.y,point.z),scalar=false;
            if(role==='point'){authoring.selectPoint(index);const curve=authoring.curve(id);controller=curve.point(index);cleanup=curve.dispose;start.fromArray(targetPoint(project,id,component.curve?.points[index].position??[0,0,0]));}
            else if(role==='curve-width'||role==='curve-thickness'||role==='curve-strength'){authoring.selectPoint(index);const curve=authoring.curve(id),channel=role.slice(6);controller=curve.channel(index,channel,{min:channel==='strength'?0:1e-12,max:channel==='strength'?4:Infinity});cleanup=curve.dispose;scalar=true;}
            else if(role==='rim'){const ring=authoring.ring(id);controller=ring.rim;cleanup=ring.dispose;if(controller)start.fromArray(controller.value);}
            else if(role==='parameter'){const profile=authoring.profile(id);controller=profile.parameter(index);cleanup=profile.dispose;scalar=true;}
            else if(role==='density'||role==='radius'||role==='amount'){controller=authoring.scalarController(id,role,{min:Number(handle?.getAttribute('data-min')??-Infinity),max:Number(handle?.getAttribute('data-max')??Infinity)});scalar=true;}
            else controller=authoring.pointController(id);
            if(!controller)return null;const control=controller,parameterDrag=scalar&&handle?parameterDragFromHandle(handle,event,Number(control.value)):null;
            if(scalar&&!parameterDrag){control.dispose();cleanup();return null;}
            const plane=role==='rim'?createPlanePointDrag({camera:view.camera,surface:canvas,position:start,start:event}):null;
            const drag=!scalar&&!plane?createSpatialPointDrag({camera:view.camera,surface:canvas,position:start,origin:context.getOrigin(),plane:view.plane,body:handle?.getAttribute('data-part')!=='footprint',freeOrbit:view.camera.userData.mapDirection==='free',start:event}):null;
            if(!scalar&&!plane&&!drag){cleanup();return null;}
            const numeric=/** @type {ReturnType<typeof authoring.scalarController>} */(control),spatial=/** @type {ReturnType<typeof authoring.pointController>} */(control);
            activeChannel=handle?.classList.contains('channel')?`${id}/${role}/${index}`:'';
            try{control.begin();}catch(error){activeChannel='';throw error;}
            /** @param {PointerEvent} e */function move(e){
                if(parameterDrag){numeric.update(parameterDrag.move(e));return;}
                const delta=plane?.move(e)??drag?.move(e);if(!delta)return;const world=start.clone().add(delta);
                spatial.update(role==='point'?targetPoint(project,targetId,/** @type {[number,number,number]} */(world.toArray()),true):world.toArray());
            }
            return {controls:[view.controls],move,end(e){try{move(e);control.commit();}finally{activeChannel='';control.dispose();cleanup();}},cancel(){try{control.cancel();}finally{activeChannel='';control.dispose();cleanup();}},wheel(e){if(!drag)return;const world=start.clone().add(drag.wheel(e));spatial.update(role==='point'?targetPoint(project,targetId,/** @type {[number,number,number]} */(world.toArray()),true):world.toArray());}};
        }});views.set(view,{overlay,pointer,key:'',active:()=>activeChannel});
    }
    /** @param {import('./views.js').View} view */function update(view){const state=views.get(view);if(!state)return;const canvas=getViewCanvas(view),camera=view.camera;camera.updateMatrixWorld();const key=JSON.stringify([state.active(),authoring.revision,selection.getIds(),camera.matrixWorld.elements,camera.projectionMatrix.elements,canvas.clientWidth,canvas.clientHeight,context.getOrigin()]);if(key===state.key)return;state.key=key;
        const {overlay,active}=state,size={width:canvas.clientWidth,height:canvas.clientHeight};overlay.element.style.left=canvas.style.left;overlay.element.style.top=canvas.style.top;overlay.element.style.width=canvas.style.width;overlay.element.style.height=canvas.style.height;overlay.beginFrame(size.width,size.height);
        const project=authoring.effectiveProject(),ids=selection.getIds(),ownerId=parseGalaxyTarget(ids[0]??'')?.galaxyId??ids[0];if(!ownerId)return;
        overlay.element.dataset.ownerSelected=String(ids.includes(ownerId));
        const selected=new Set(ids);
        /** @param {number[]} p */const screen=p=>projectPoint(new THREE.Vector3(...p),camera,size);
        /** @param {string} id @param {number[][]} points @param {boolean} [closed] @param {number} [opacity] */function path(id,points,closed=false,opacity=1){let d='';for(const p of points){const q=screen(p);if(q)d+=`${d?'L':'M'}${q.x},${q.y}`;else d='';}if(d)overlay.add('path',{d:d+(closed?'Z':''),class:selected.has(id)?'shape selected':'shape',opacity,'data-handle':id,'data-role':'select'});}
        /** @param {string} id @param {number[]} p @param {string} role @param {string} label @param {number} [index] */function handle(id,p,role,label,index=0){const q=screen(p);if(!q)return;const h=overlay.point({id,x:q.x,y:q.y,label,selected:selected.has(id),radius:4,attributes:{'data-role':role,'data-index':index}});const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=label;h.append(title);}
        /** @param {string} id @param {number[]} origin @param {number[]} axis @param {number} value @param {string} role @param {string} label @param {number} index @param {number} [max] */
        function dimension(id,origin,axis,value,role,label,index,max=Infinity){const guide=projectParameterAxis({origin:new THREE.Vector3(...origin),axis:new THREE.Vector3(...axis),value,camera,size});if(guide)overlay.parameter({id,guide,value,label,min:1e-12,max,attributes:{'data-role':role,'data-index':index}});}
        /** @param {string} id @param {number[]} origin @param {number} value @param {string} role @param {string} label @param {number} min @param {number} max @param {number} [offset] @param {number} [index] */
        function channel(id,origin,value,role,label,min,max,offset=75,index=0){const q=screen(origin);if(q)overlay.channel({id,x:q.x,y:q.y,value,label,min,max,length:110,offset,active:active()===`${id}/${role}/${index}`,attributes:{'data-role':role,'data-index':index}});}
        for(const child of galaxyChildren(project,ownerId)){
            const t=resolveGalaxyTarget(project,child.id);if(!t)continue;let center;
            try{const p=galaxyTargetPosition(project,child.id);center=[p.x,p.y,p.z];}catch{continue;}
            if(t.part.kind==='component'){
                const c=/** @type {import('../libraries/galaxy/field.js').Component} */(t.value),world=(/** @type {number[]} */p)=>targetPoint(project,child.id,/** @type {[number,number,number]} */(p));
                if(c.kind==='curve'&&c.curve){for(const segment of curveSegments(c.curve))path(child.id,[world(segment.a),world(segment.b)]);
                    if(selected.has(child.id))c.curve.points.forEach((p,i)=>{overlay.spatialPoint({id:child.id,position:new THREE.Vector3(...world(p.position)),camera,size,label:`Curve point ${i+1}`,selected:authoring.pointIndex===i,groundHeight:context.getOrigin().y});const body=overlay.element.lastElementChild;body?.setAttribute('data-role','point');body?.setAttribute('data-index',String(i));for(const el of [...overlay.element.querySelectorAll('[data-handle]')].slice(-2))if(el.getAttribute('data-part')==='footprint'){el.setAttribute('data-role','point');el.setAttribute('data-index',String(i));}
                        if(authoring.pointIndex===i){const curve=/** @type {import('../libraries/galaxy/curve.js').DensityCurve} */(c.curve),segments=curveSegments(curve),frame=segments[Math.min(segments.length-1,i*6)],across=frame?.across??[1,0,0],up=frame?.up??[0,1,0],origin=world(p.position);
                            for(const [name,axis,value]of /** @type {[string,number[],number][]} */([['width',across,p.width],['thickness',up,p.thickness]])){const tip=world(p.position.map((n,k)=>n+axis[k]));dimension(child.id,origin,tip.map((n,k)=>n-origin[k]),value,'curve-'+name,'Point '+(i+1)+' '+name,i);}
                            channel(child.id,origin,p.strength,'curve-strength','Point strength',0,4,60,i);
                        }});
                }else{
                    const a=c.parameters;
                    if(c.kind==='spiral'){const radius=c.radius??1,low=Math.floor(a[0]),f=a[0]-low,t=f*f*(3-2*f);for(const [count,weight]of [[low,1-t],[low+1,t]]){if(weight===0)continue;for(let arm=0;arm<count;arm++)path(child.id,Array.from({length:64},(_,i)=>{const q=.07+i/63*.85,r=q*radius,angle=Math.log(q)*a[1]+arm/count*Math.PI*2;return world([r*Math.cos(angle),0,r*Math.sin(angle)]);}),false,weight);}path(child.id,Array.from({length:65},(_,i)=>world([Math.cos(i/64*Math.PI*2)*radius,0,Math.sin(i/64*Math.PI*2)*radius])),true);}
                    else{const rx=c.kind==='gaussian'?a[0]:c.kind==='ring'?a[0]:a[0],rz=c.kind==='gaussian'?a[2]:rx;path(child.id,Array.from({length:65},(_,i)=>world([Math.cos(i/64*Math.PI*2)*rx,0,Math.sin(i/64*Math.PI*2)*rz])),true);
                        if(c.kind==='gaussian')path(child.id,Array.from({length:65},(_,i)=>world([Math.cos(i/64*Math.PI*2)*rx,Math.sin(i/64*Math.PI*2)*a[1],0])),true);}
                    if(selected.has(child.id)){
                        const a=c.parameters,origin=world([0,0,0]),rim=world([a[0],0,0]);
                        if(c.kind==='spiral'){const tip=world([1,0,0]);dimension(child.id,origin,tip.map((n,k)=>n-origin[k]),c.radius??1,'radius','Outer radius',0);}
                        const count=c.kind==='disk'?2:c.kind==='spiral'?4:3;
                        for(let i=0;i<count;i++){
                            if(c.kind==='ring'&&i===0){handle(child.id,rim,'rim','Radius / orientation',i);continue;}
                            if(c.kind==='spiral'&&i<2){channel(child.id,origin,a[i],'parameter',i===0?'Arm count':'Winding',i===0?1:.001,10,i===0?-150:-40,i);continue;}
                            const axis=c.kind==='gaussian'?i:c.kind==='spiral'?i===3?1:2:c.kind==='ring'?i===1?0:1:i===1?1:0,base=c.kind==='ring'?[a[0],0,0]:[0,0,0],local=[...base];local[axis]+=1;
                            const p=world(base),tip=world(local),label=c.kind==='gaussian'?['Sigma X','Sigma Y','Sigma Z'][i]:c.kind==='disk'?['Radial scale','Thickness'][i]:c.kind==='ring'?['Radius','Width','Thickness'][i]:['Arm count','Winding','Width','Thickness'][i];
                            dimension(child.id,p,tip.map((n,k)=>n-p[k]),a[i],'parameter',label,i);
                        }
                    }
                }
            }
            if(t.part.kind!=='component'||/** @type {import('../libraries/galaxy/field.js').Component} */(t.value).kind!=='curve'||!selected.has(child.id)){
                overlay.spatialPoint({id:child.id,position:new THREE.Vector3(...center),camera,size,label:child.name,selected:selected.has(child.id),groundHeight:context.getOrigin().y});
            }
            if(selected.has(child.id)){
                if(t.part.kind==='component'){const c=/** @type {import('../libraries/galaxy/field.js').Component} */(t.value),origin=c.kind==='ring'?targetPoint(project,child.id,[c.parameters[0],0,0]):center;channel(child.id,origin,c.density,'density','Density strength',-4,4,c.kind==='spiral'?160:75);}
                else if(t.part.kind==='operator'||t.part.kind==='brush'){const v=/** @type {{amount:number,kind?:string}} */(t.value),mask=v.kind==='mask';channel(child.id,center,v.amount,'amount','Amount',mask?0:t.part.kind==='brush'?-1:-100,mask?1:t.part.kind==='brush'?1:100);}
            }
        }
    }
    /** @param {import('./views.js').View} view */function removeView(view){const state=views.get(view);if(state){state.pointer.dispose();state.overlay.dispose();views.delete(view);}}
    return {addView,removeView,update,cancel(){for(const state of views.values())state.pointer.cancel();},dispose(){unsubscribe();for(const v of [...views.keys()])removeView(v);}};
}
