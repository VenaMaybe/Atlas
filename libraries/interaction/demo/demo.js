// @ts-check
import * as THREE from 'three';
import {initialShapes,createShapeExamples} from './shapes.js';
import {createCameraControls,bindCameraSurface} from '../cameraControls.js';
import {projectParameterAxis,parameterDragFromHandle,createScalarController,createCurveController,createRingController,createChannelPointController,createSvgOverlay,
    bindPointerDrag,projectPoint,sampleCatmullRom,sampleScalarProfile,createSpatialPointDrag,createPrecisionMotion,createGroundPanDrag,createPlanePointDrag} from '../index.js';

/** @template {HTMLElement} T @param {string} id @returns {T} */
function element(id){const node=document.getElementById(id);if(!node)throw Error(`Missing ${id}`);return /** @type {T} */(node);}
const host=element('viewport'),graph=element('graph'),status=element('status');
const kind=/** @type {HTMLSelectElement} */(element('kind')),view=/** @type {HTMLSelectElement} */(element('view'));
const transformed=/** @type {HTMLInputElement} */(element('transform')),linked=/** @type {HTMLInputElement} */(element('linked'));
/** @param {number[]} position */const point=position=>({position,channels:{width:0.8,thickness:0.4,density:0.72,gas:0.3}});
const initial={shapes:initialShapes(),point:point([-2,0,0]),curve:[point([-5,0,-2]),point([-2,1,2]),point([2,-1,2]),point([5,0,-1])],ring:{center:[0,0,0],radius:4,width:.8,thickness:.4,strength:1,orientation:[0,0,0,1]},profile:[[0,0.35],[0.3,0.85],[0.7,0.5],[1,0.9]]};
let model=structuredClone(initial),selected=1;
/** @type {string|null} */let activeHandle=null;
/** @type {string|null} */let selectedRingHandle=null;
/** @typedef {typeof initial} Model */
/** @type {{before:Model,after:Model}[]} */const past=[];
/** @type {{before:Model,after:Model}[]} */const future=[];
/** @type {Model|null} */let before=null;
function begin(){if(before)throw Error('Finish the active gesture first.');before=structuredClone(model);status.textContent='Editing — Escape cancels';}
function commit(){const changed=!!before&&JSON.stringify(before)!==JSON.stringify(model);if(before&&changed){past.push({before,after:structuredClone(model)});if(past.length>32)past.shift();future.length=0;}before=null;status.textContent=changed?'Committed one undo step':'Ready (no value change)';render();}
function cancel(){if(before)model=before;before=null;status.textContent='Cancelled';render();}
const lifecycle={begin,commit,cancel};
const scene=new THREE.Scene();scene.background=new THREE.Color('#f6f5ee');
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));host.append(renderer.domElement);
renderer.domElement.tabIndex=0;
const grid=new THREE.GridHelper(24,24,0xa3b7b6,0xd0d8d2);scene.add(grid);
const lines=new THREE.Group();scene.add(lines);
const overlay=createSvgOverlay(host),profileOverlay=createSvgOverlay(graph,{label:'2D profile handles'});
const matrix=new THREE.Matrix4(),inverse=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3();
/** @type {THREE.OrthographicCamera|THREE.PerspectiveCamera} */let camera;
/** @type {import('three/addons/controls/OrbitControls.js').OrbitControls} */let controls;
/** @type {ReturnType<typeof bindPointerDrag>|undefined} */let spatialDrag;
/** @type {ReturnType<typeof bindPointerDrag>|undefined} */let graphDrag;
/** @type {ReturnType<typeof bindPointerDrag>|undefined} */let panDrag;
let width=1,height=1,graphWidth=1,graphHeight=1;
function setCamera(){
    spatialDrag?.cancel();panDrag?.cancel();controls?.dispose();
    const direction=view.value;
    camera=direction==='free'?new THREE.PerspectiveCamera(50,1,0.01,1000):new THREE.OrthographicCamera(-10,10,7.5,-7.5,0.01,1000);
    camera.position.set(...(/** @type {[number,number,number]} */(direction==='top'?[0,20,0]:direction==='front'?[0,0,20]:direction==='right'?[20,0,0]:[12,10,14])));
    camera.up.set(0,direction==='top'?0:1,direction==='top'?-1:0);camera.lookAt(0,0,0);
    controls=createCameraControls(camera,renderer.domElement);
    controls.addEventListener('change',render);resize();
}
function resize(){width=host.clientWidth;height=host.clientHeight;graphWidth=graph.clientWidth;graphHeight=graph.clientHeight;renderer.setSize(width,height);
    if(camera instanceof THREE.PerspectiveCamera)camera.aspect=width/height;else{camera.left=-7.5*width/height;camera.right=-camera.left;camera.top=7.5;camera.bottom=-7.5;}
    camera.updateProjectionMatrix();render();
}
/** @param {number[]} local */function world(local){return new THREE.Vector3(...local).applyMatrix4(matrix);}
/** @param {number[]} local */function project(local){return projectPoint(world(local),camera,{width,height});}
/** @param {number[][]} points @param {number} color */function line(points,color){const geometry=new THREE.BufferGeometry().setFromPoints(points.map(world));lines.add(new THREE.Line(geometry,new THREE.LineBasicMaterial({color})));}
/** @param {string} id @param {number[]} local @param {string} label @param {boolean} [active] */
function anchor(id,local,label,active=false){overlay.spatialPoint({id,position:world(local),camera,size:{width,height},label,selected:active});}
/** @param {string} id @param {number[]} local @param {string} label @param {string} value */
function parameter(id,local,label,value){const p=project(local);if(!p)return;
    overlay.add('rect',{x:p.x-4,y:p.y-4,width:8,height:8,class:'handle parameter-handle','data-handle':id,role:'button',tabindex:0,'aria-label':`${label} ${value}`});
    const text=overlay.add('text',{x:p.x+10,y:p.y+4,class:'parameter-label'});text.textContent=`${label} ${value}`;
}
/** @param {number[]} local @param {string} id @param {number} value @param {number} offset @param {string} label */
function channelHandle(local,id,value,offset,label){const p=project(local);if(!p)return;
    overlay.channel({id,x:p.x,y:p.y,label,value,offset,active:activeHandle===id,className:id==='point:gas'||id.startsWith('gas:')?'gas':''});
}
/** Project ring-local dimensions. When an axis points into the camera, use a
 * clearly visible screen rail so its parameter remains editable in every view.
 * @param {'width'|'thickness'} key */
function ringDimension(key){const r=model.ring,q=new THREE.Quaternion().fromArray(r.orientation),rim=new THREE.Vector3(r.radius,0,0).applyQuaternion(q).add(new THREE.Vector3(...r.center)),axis=new THREE.Vector3(key==='width'?1:0,key==='thickness'?1:0,0).applyQuaternion(q);
    return projectParameterAxis({origin:world(rim.toArray()),axis:world(rim.clone().add(axis).toArray()).sub(world(rim.toArray())),value:r[key],camera,size:{width,height}});
}
/** @param {string} id @param {number[]} origin @param {number[]} axis @param {number} value @param {string} label @param {number} [min] */
function dimension(id,origin,axis,value,label,min=1e-12){const base=world(origin),guide=projectParameterAxis({origin:base,axis:world(origin.map((n,i)=>n+axis[i])).sub(base),value,camera,size:{width,height}});if(guide)overlay.parameter({id,guide,value,label,min});}
/** @param {{add:(tag:string,attributes:Record<string,string|number>)=>Element}} surface @param {number} x @param {number} top @param {number} bottom @param {number} value */
function rangeIndicator(surface,x,top,bottom,value){
    const y=bottom-(bottom-top)*value;
    surface.add('path',{d:`M${x},${top}V${bottom}M${x-7},${top}H${x+7}M${x-7},${bottom}H${x+7}`,class:'channel-range','data-range-indicator':''});
    surface.add('path',{d:`M${x},${bottom}V${y}`,class:'channel-range-fill'});
    for(const [label,y]of [['1',top],['0',bottom]]){const text=surface.add('text',{x:x-11,y:Number(y)+4,'text-anchor':'end',class:'range-label'});text.textContent=String(label);}
}
/** @param {number} index */function transverse(index){const a=model.curve[Math.max(0,index-1)].position,b=model.curve[Math.min(model.curve.length-1,index+1)].position;return new THREE.Vector3(-(b[2]-a[2]),0,b[0]-a[0]).normalize();}
function render(){
    if(!camera||!controls)return;
    matrix.compose(transformed.checked?new THREE.Vector3(1,1,0):new THREE.Vector3(),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,transformed.checked?0.45:0,0)),transformed.checked?new THREE.Vector3(1.15,0.8,0.9):new THREE.Vector3(1,1,1));inverse.copy(matrix).invert();normalMatrix.getNormalMatrix(matrix);
    for(const object of [...lines.children]){const line=/** @type {THREE.Line} */(object);line.geometry.dispose();/** @type {THREE.Material} */(line.material).dispose();lines.remove(line);}
    overlay.beginFrame(width,height);
    if(shapes.has(kind.value)){shapes.draw();
    }else if(kind.value==='point'){
        const p=model.point;anchor('point',p.position,'Move point',true);channelHandle(p.position,'point:density',p.channels.density,-20,'Density');channelHandle(p.position,'point:gas',p.channels.gas,55,'Gas');
    }else if(kind.value==='ring'){
        const {center,radius}=model.ring,orientation=new THREE.Quaternion().fromArray(model.ring.orientation);
        const rimPoint=(/** @type {number} */angle)=>new THREE.Vector3(radius*Math.cos(angle),0,radius*Math.sin(angle)).applyQuaternion(orientation).add(new THREE.Vector3(...center)).toArray();
        line(Array.from({length:97},(_,i)=>rimPoint(i/96*Math.PI*2)),0x537b89);
        for(const sign of [-1,1])for(const vertical of [false,true])line(Array.from({length:97},(_,i)=>{const a=i/96*Math.PI*2,r=radius+(vertical?0:sign*model.ring.width);return new THREE.Vector3(r*Math.cos(a),vertical?sign*model.ring.thickness:0,r*Math.sin(a)).applyQuaternion(orientation).add(new THREE.Vector3(...center)).toArray();}),0xb9cacc);
        line([center,rimPoint(0)],0xb9cacc);
        anchor('ring:center',center,'Move ring center',selectedRingHandle==='ring:center');
        const rimPosition=project(rimPoint(0));if(rimPosition){const selected=selectedRingHandle==='ring:radius';
            overlay.point({id:'ring:radius',x:rimPosition.x,y:rimPosition.y,label:`Radius / orientation ${radius.toFixed(2)}`,selected,radius:selected?6:5,attributes:{class:`handle spatial-body${selected?' selected':''}`}});
            const text=overlay.add('text',{x:rimPosition.x+10,y:rimPosition.y+4,class:'parameter-label'});text.textContent=`Radius / orientation ${radius.toFixed(2)}`;
        }
        for(const key of /** @type {const} */(['width','thickness'])){const guide=ringDimension(key);if(guide)overlay.parameter({id:'ring:'+key,guide,value:model.ring[key],label:key,min:1e-12});}
        const rim=project(rimPoint(0));if(rim)overlay.channel({id:'ring:strength',x:rim.x,y:rim.y,label:'Density strength',value:model.ring.strength,min:-4,max:4,length:104,offset:-65,active:activeHandle==='ring:strength'});

    }else{
        const positions=model.curve.map(p=>p.position);
        line(Array.from({length:97},(_,i)=>sampleCatmullRom(positions,i/96)),0x537b89);
        // The 2D profile contributes to the visible width of this diagnostic envelope.
        for(const sign of [-1,1])line(Array.from({length:97},(_,i)=>{const t=i/96,p=sampleCatmullRom(positions,t),a=sampleCatmullRom(positions,Math.max(0,t-.001)),b=sampleCatmullRom(positions,Math.min(1,t+.001)),normal=new THREE.Vector3(-(b[2]-a[2]),0,b[0]-a[0]).normalize(),k=Math.min(positions.length-2,Math.floor(t*(positions.length-1))),f=t*(positions.length-1)-k,w=model.curve[k].channels.width*(1-f)+model.curve[k+1].channels.width*f,d=Math.max(0,sampleScalarProfile(model.profile,t));return new THREE.Vector3(...p).addScaledVector(normal,sign*w*d).toArray();}),0xb9cacc);
        model.curve.forEach((p,i)=>anchor(`curve:${i}`,p.position,`Curve point ${i+1}`,i===selected));
        const p=model.curve[selected];
        const across=transverse(selected);
        line(Array.from({length:65},(_,i)=>new THREE.Vector3(...p.position).addScaledVector(across,Math.cos(i/64*Math.PI*2)*p.channels.width).add(new THREE.Vector3(0,Math.sin(i/64*Math.PI*2)*p.channels.thickness,0)).toArray()),0x8a63aa);
        dimension(`width:${selected}`,p.position,across.toArray(),p.channels.width,'Width');
        dimension(`thickness:${selected}`,p.position,[0,1,0],p.channels.thickness,'Thickness');
        channelHandle(p.position,`density:${selected}`,p.channels.density,-20,'Density');channelHandle(p.position,`gas:${selected}`,p.channels.gas,55,'Gas');
    }
    profileOverlay.beginFrame(graphWidth,graphHeight);
    for(let i=0;i<=4;i++){const y=20+(1-i/4)*(graphHeight-40);profileOverlay.add('path',{d:`M24,${y}H${graphWidth-24}`,stroke:'#d0d8d2',fill:'none'});}
    const toGraph=(/** @type {number[]} */p)=>[24+p[0]*(graphWidth-48),20+(1-p[1])*(graphHeight-40)];
    const d=Array.from({length:97},(_,i)=>{const p=toGraph([i/96,sampleScalarProfile(model.profile,i/96)]);return `${i?'L':'M'}${p[0]},${p[1]}`;}).join('');profileOverlay.add('path',{d,class:'graph-line'});
    model.profile.forEach((p,i)=>{const [x,y]=toGraph(p);if(activeHandle===`profile:${i}`)rangeIndicator(profileOverlay,x,20,graphHeight-20,p[1]);profileOverlay.point({id:`profile:${i}`,x,y,label:`Profile point ${i+1}`,attributes:{class:'handle'}});});
    renderer.render(scene,camera);element('data').textContent=JSON.stringify(model,null,2);
    element('selection').textContent=shapes.has(kind.value)?shapeHelp[kind.value]:kind.value.includes('curve')?`Selected curve point ${selected+1}. Width and thickness use component units; density and gas are independent channels.`:kind.value==='ring'?`Ring radius: ${model.ring.radius.toFixed(2)} component units. Drag the rim point in the view plane to resize and reorient the ring. Width extends radially from the rim; thickness follows its normal. Drag along those guides. If an axis points into the camera, orbit slightly or switch views to edit it. Density strength uses the same vertical channel control as point density/gas.`:'One point, several independent scalar channels.';
    /** @type {HTMLButtonElement} */(element('undo')).disabled=!past.length||!!before;/** @type {HTMLButtonElement} */(element('redo')).disabled=!future.length||!!before;
}
const shapeHelp=/** @type {Record<string,string>} */({ellipsoid:'Gaussian ellipsoid: independent X/Y/Z scales.',bar:'Shape preset: an elongated Gaussian ellipsoid. Uses the same three-axis controller as Gaussian ellipsoid.',void:'Shape preset: a Gaussian ellipsoid with negative density strength. Same controller; subtracts material instead of adding it.',disk:'Disk: radial scale and vertical thickness.',spiral:'Spiral: outer radius, arm count, winding, width and thickness. Guides illustrate parameters, not a rendered galaxy.',group:'Field group: move the center and its two proxy children together.',operator:'Parameter example: the influence region of an operation. Uses shared position, radius and amount controls; the operation equation is not evaluated here.',brush:'Parameter example: a localized paint mark. Reuses the same position, radius and amount controls as operation support.',weights:'Parameter example: independent stellar, emission and dust weights using scalar channel controls. These are properties, not another shape.'});
const shapes=createShapeExamples({read:()=>model.shapes,kind:()=>kind.value,camera:()=>camera,view:()=>view.value,surface:renderer.domElement,controls:()=>controls,world,localDelta:delta=>delta.applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse)),line,anchor,parameter,overlay,render,lifecycle,isActive:id=>activeHandle===id,active:id=>{activeHandle=id;}});
function curveController(){return createCurveController({point:k=>model.curve[k].position,setPoint(k,value){model.curve[k].position=value;render();},channel:(k,name)=>model.curve[k].channels[/** @type {keyof typeof model.curve[0]['channels']} */(name)],setChannel(k,name,value){model.curve[k].channels[/** @type {keyof typeof model.curve[0]['channels']} */(name)]=value;render();},...lifecycle});}
spatialDrag=bindPointerDrag(overlay.element,{captureElement:host,onError:error=>{status.textContent=String(error);},start(event){
    if(event.button!==0)return null;const target=event.target instanceof Element?event.target.closest('[data-handle]'):null;if(!target)return null;
    renderer.domElement.focus();const id=target.getAttribute('data-handle')??'',parts=id.split(':'),index=Number(parts[1]??selected);
    if(shapes.has(kind.value))return shapes.start(event,target);
    if(parts[0]==='ring')selectedRingHandle=parts[1]==='center'?'ring:center':'ring:radius';
    if(parts[0]==='ring'&&['width','thickness','strength'].includes(parts[1])){
        const key=/** @type {'width'|'thickness'|'strength'} */(parts[1]),base=model.ring[key],motion=parameterDragFromHandle(target,event,base);if(!motion)return null;
        const channelPoint=createChannelPointController({read:()=>({position:model.ring.center,channels:{density:model.ring.strength}}),preview:value=>{model.ring.strength=value.channels.density;render();},...lifecycle});
        const scalar=key==='strength'?channelPoint.channel('density',{min:-4,max:4}):createScalarController({read:()=>model.ring[key],preview:value=>{model.ring[key]=value;render();},min:1e-12,...lifecycle});scalar.begin();activeHandle=id;render();
        return {controls:[controls],move(e){scalar.update(motion.move(e));},end(){activeHandle=null;scalar.commit();cleanup();},cancel(){activeHandle=null;scalar.cancel();cleanup();}};
        function cleanup(){scalar.dispose();channelPoint.dispose();render();}
    }
    if(parts[0]==='curve')selected=index;
    const rimOrientation=new THREE.Quaternion().fromArray(model.ring.orientation);
    const rimOffset=new THREE.Vector3(model.ring.radius,0,0).applyQuaternion(rimOrientation);
    const rimBase=new THREE.Vector3(...model.ring.center).add(rimOffset);
    const curve=curveController(),ring=createRingController({center:{read:()=>model.ring.center,preview:value=>{model.ring.center=value;render();},...lifecycle},radius:{read:()=>model.ring.radius,preview:value=>{model.ring.radius=value;render();},...lifecycle},
        rim:{read:()=>rimBase.toArray(),preview(value){
            const radial=new THREE.Vector3(...value).sub(new THREE.Vector3(...model.ring.center));model.ring.radius=radial.length();
            const orientation=rimOrientation.clone();
            if(radial.lengthSq()>0)orientation.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0).applyQuaternion(rimOrientation),radial.normalize()));
            model.ring.orientation=orientation.toArray();render();},...lifecycle}});
    const channelPoint=createChannelPointController({read:()=>kind.value==='point'?model.point:model.curve[selected],preview:value=>{if(kind.value==='point')model.point=/** @type {typeof model.point} */(value);else model.curve[selected]=/** @type {typeof model.point} */(value);render();},...lifecycle});
    const channel=parts[0]==='point'?parts[1]:parts[0],isChannel=channel==='density'||channel==='gas';
    const channelScalar=isChannel?channelPoint.channel(channel,{min:0,max:1}):null;
    const curvePoint=curve.point(selected),widthController=curve.channel(selected,'width',{min:1e-12}),thicknessController=curve.channel(selected,'thickness',{min:1e-12});
    const ringRim=parts[0]==='ring'&&parts[1]==='radius';
    const controller=isChannel?channelScalar:parts[0]==='point'?channelPoint:parts[0]==='ring'?(parts[1]==='center'?ring.center:ring.rim):parts[0]==='width'?widthController:parts[0]==='thickness'?thicknessController:curvePoint;
    const base=kind.value==='point'?model.point.position:kind.value==='ring'?model.ring.center:model.curve[selected].position;
    const spatial=!isChannel&&parts[0]!=='width'&&parts[0]!=='thickness'&&!(parts[0]==='ring'&&parts[1]==='radius');
    const footprint=target.getAttribute('data-part')==='footprint',position=world(base);
    const gesture=spatial?createSpatialPointDrag({camera,surface:renderer.domElement,position,
        origin:footprint?new THREE.Vector3(position.x,0,position.z):position,
        plane:view.value==='front'?'xy':view.value==='right'?'yz':'xz',body:!footprint,freeOrbit:view.value==='free',start:event}):null;
    const channelMotion=isChannel?parameterDragFromHandle(target,event,channelScalar?.value??0):null;
    const dimensionMotion=parts[0]==='width'||parts[0]==='thickness'?parameterDragFromHandle(target,event,model.curve[selected].channels[/** @type {'width'|'thickness'} */(parts[0])]):null;
    if((parts[0]==='width'||parts[0]==='thickness')&&!dimensionMotion){curve.dispose();ring.dispose();channelPoint.dispose();return null;}
    const oldDensity=channelPoint.value.channels.density,oldGas=channelPoint.value.channels.gas;
    if(spatial&&!gesture){status.textContent='No spatial plane hit';return null;}
    const rimNormal=view.value==='free'?camera.getWorldDirection(new THREE.Vector3()):new THREE.Vector3(view.value==='right'?1:0,view.value==='top'?1:0,view.value==='front'?1:0).applyMatrix3(normalMatrix).normalize();
    const rimGesture=ringRim?createPlanePointDrag({camera,surface:renderer.domElement,position:world(rimBase.toArray()),normal:rimNormal,start:event}):null;
    if(ringRim&&!rimGesture)return null;
    if(!controller)return null;
    controller.begin();activeHandle=id;render();
    return {controls:[controls],move(event){
        if(isChannel){const change=(channelMotion?.move(event)??0)-(channel==='density'?oldDensity:oldGas);
            channelScalar?.update(Math.max(0,Math.min(1,(channel==='density'?oldDensity:oldGas)+change)));
            if(linked.checked)channelPoint.setChannel(channel==='density'?'gas':'density',Math.max(0,Math.min(1,(channel==='density'?oldGas:oldDensity)+change)));return;}
        if(rimGesture){const delta=rimGesture.move(event).applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse));
            ring.rim?.update(rimBase.clone().add(delta).toArray());return;}
        if(gesture){applyPosition(gesture.move(event));return;}
        if(dimensionMotion){if(parts[0]==='width')widthController.update(dimensionMotion.move(event));else thicknessController.update(dimensionMotion.move(event));}

    },wheel(event){if(gesture)applyPosition(gesture.wheel(event));},
    end(){activeHandle=null;controller.commit();cleanup();},cancel(){activeHandle=null;controller.cancel();cleanup();}};
    function applyPosition(/** @type {THREE.Vector3} */delta){const value=new THREE.Vector3(...base).add(delta.applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse))).toArray();
        if(parts[0]==='point')channelPoint.setPosition(value);else if(parts[0]==='ring')ring.center.update(value);else curvePoint.update(value);}
    function cleanup(){curve.dispose();ring.dispose();channelScalar?.dispose();channelPoint.dispose();render();}
}});

panDrag=bindPointerDrag(renderer.domElement,{onError:error=>{status.textContent=String(error);},start(event){
    if(event.button!==2)return null;
    const gesture=createGroundPanDrag({camera,surface:renderer.domElement,origin:new THREE.Vector3(),target:controls.target,start:event});if(!gesture)return null;
    const position=camera.position.clone(),target=controls.target.clone();
    return {controls:[controls],move(event){const delta=gesture.move(event);camera.position.copy(position).add(delta);controls.target.copy(target).add(delta);controls.update();},
        end(){controls.dispatchEvent({type:'end'});},cancel(){camera.position.copy(position);controls.target.copy(target);controls.update();}};
}});
renderer.domElement.addEventListener('contextmenu',event=>event.preventDefault());

graphDrag=bindPointerDrag(profileOverlay.element,{captureElement:graph,onError:error=>{status.textContent=String(error);},start(event){
    if(event.button!==0)return null;const target=event.target instanceof Element?event.target.closest('[data-handle]'):null;if(!target)return null;
    const index=Number(target.getAttribute('data-handle')?.split(':')[1]);
    const curve=createCurveController({point:i=>model.profile[i],setPoint(i,value){model.profile[i]=value;render();},...lifecycle}),controller=curve.point(index);
    const r=graph.getBoundingClientRect();
    const toGraph=(/** @type {PointerEvent} */e)=>[(e.clientX-r.left-24)/(r.width-48),1-(e.clientY-r.top-20)/(r.height-40)];
    const motion=createPrecisionMotion(toGraph(event),model.profile[index]);
    controller.begin();activeHandle=`profile:${index}`;render();
    return {move(event){const p=motion.update(toGraph(event),event);controller.update([Math.max(index?model.profile[index-1][0]+.01:0,Math.min(index<model.profile.length-1?model.profile[index+1][0]-.01:1,p[0])),Math.max(0,Math.min(1,p[1]))]);},
        end(){activeHandle=null;controller.commit();curve.dispose();render();},cancel(){activeHandle=null;controller.cancel();curve.dispose();render();}};
}});
for(const select of [kind,view])select.addEventListener('change',()=>{spatialDrag?.cancel();graphDrag?.cancel();if(select===view)setCamera();else render();});
transformed.addEventListener('change',()=>{spatialDrag?.cancel();render();});
element('undo').addEventListener('click',()=>{spatialDrag?.cancel();graphDrag?.cancel();const entry=past.pop();if(entry){future.push(entry);model=structuredClone(entry.before);render();}});
element('redo').addEventListener('click',()=>{const entry=future.pop();if(entry){past.push(entry);model=structuredClone(entry.after);render();}});
element('reset').addEventListener('click',()=>{spatialDrag?.cancel();graphDrag?.cancel();model=structuredClone(initial);selectedRingHandle=null;past.length=future.length=0;render();});
setCamera();bindCameraSurface(renderer.domElement,()=>({camera,controls}));const observer=new ResizeObserver(resize);observer.observe(host);observer.observe(graph);
window.addEventListener('pagehide',()=>{spatialDrag?.dispose();graphDrag?.dispose();panDrag?.dispose();observer.disconnect();controls.dispose();overlay.dispose();profileOverlay.dispose();renderer.dispose();});
// Read-only snapshots make the standalone examples easy to inspect/test.
export const inspect=()=>({model:structuredClone(model),undo:past.length,redo:future.length,active:!!before,camera:{position:camera.position.toArray(),target:controls.target.toArray(),zoom:camera.zoom}});
