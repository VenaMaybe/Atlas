// @ts-check
import * as THREE from 'three';
import {createCameraControls,bindCameraSurface} from '../cameraControls.js';
import {createCurveController,createRingController,createChannelPointController,createSvgOverlay,
    bindPointerDrag,createFloorPointer,projectPoint,sampleCatmullRom,sampleScalarProfile,createSpatialPointDrag,createPrecisionMotion,createGroundPanDrag,createPlanePointDrag} from '../index.js';

/** @template {HTMLElement} T @param {string} id @returns {T} */
function element(id){const node=document.getElementById(id);if(!node)throw Error(`Missing ${id}`);return /** @type {T} */(node);}
const host=element('viewport'),graph=element('graph'),status=element('status');
const kind=/** @type {HTMLSelectElement} */(element('kind')),view=/** @type {HTMLSelectElement} */(element('view'));
const transformed=/** @type {HTMLInputElement} */(element('transform')),linked=/** @type {HTMLInputElement} */(element('linked'));
/** @param {number[]} position */const point=position=>({position,channels:{width:0.8,thickness:0.4,density:0.72,gas:0.3}});
const initial={point:point([-2,0,0]),curve:[point([-5,0,-2]),point([-2,1,2]),point([2,-1,2]),point([5,0,-1])],ring:{center:[0,0,0],radius:4,orientation:[0,0,0,1]},profile:[[0,0.35],[0.3,0.85],[0.7,0.5],[1,0.9]]};
let model=structuredClone(initial),selected=1;
/** @type {string|null} */let activeHandle=null;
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
const matrix=new THREE.Matrix4(),inverse=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3(),pointer=createFloorPointer();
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
function channelHandle(local,id,value,offset,label){const p=project(local);if(!p)return;const x=p.x+offset,y=p.y-35-value*65;
    overlay.add('path',{d:`M${p.x},${p.y}L${x},${y}`,class:'guide'});
    if(activeHandle===id)rangeIndicator(overlay,x,p.y-100,p.y-35,value);
    overlay.point({id,x,y,label:`${label} ${value.toFixed(2)}`,attributes:{class:`handle channel ${id==='point:gas'||id.startsWith('gas:')?'gas':''}`}});
    const text=overlay.add('text',{x:x+9,y:y-6});text.textContent=`${label} ${value.toFixed(2)}`;
}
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
    if(kind.value==='point'){
        const p=model.point;anchor('point',p.position,'Move point',true);channelHandle(p.position,'point:density',p.channels.density,-20,'Density');channelHandle(p.position,'point:gas',p.channels.gas,55,'Gas');
    }else if(kind.value==='ring'){
        const {center,radius}=model.ring,orientation=new THREE.Quaternion().fromArray(model.ring.orientation);
        const rimPoint=(/** @type {number} */angle)=>new THREE.Vector3(radius*Math.cos(angle),0,radius*Math.sin(angle)).applyQuaternion(orientation).add(new THREE.Vector3(...center)).toArray();
        line(Array.from({length:97},(_,i)=>rimPoint(i/96*Math.PI*2)),0x537b89);
        line([center,rimPoint(0)],0xb9cacc);
        anchor('ring:center',center,'Move ring center');parameter('ring:radius',rimPoint(0),'Radius / orientation',radius.toFixed(2));
    }else{
        const positions=model.curve.map(p=>p.position);
        line(Array.from({length:97},(_,i)=>sampleCatmullRom(positions,i/96)),0x537b89);
        // The 2D profile contributes to the visible width of this diagnostic envelope.
        for(const sign of [-1,1])line(Array.from({length:97},(_,i)=>{const t=i/96,p=sampleCatmullRom(positions,t),a=sampleCatmullRom(positions,Math.max(0,t-.001)),b=sampleCatmullRom(positions,Math.min(1,t+.001)),normal=new THREE.Vector3(-(b[2]-a[2]),0,b[0]-a[0]).normalize(),k=Math.min(positions.length-2,Math.floor(t*(positions.length-1))),f=t*(positions.length-1)-k,w=model.curve[k].channels.width*(1-f)+model.curve[k+1].channels.width*f,d=Math.max(0,sampleScalarProfile(model.profile,t));return new THREE.Vector3(...p).addScaledVector(normal,sign*w*d).toArray();}),0xb9cacc);
        model.curve.forEach((p,i)=>anchor(`curve:${i}`,p.position,`Curve point ${i+1}`,i===selected));
        const p=model.curve[selected];
        const across=transverse(selected);
        line(Array.from({length:65},(_,i)=>new THREE.Vector3(...p.position).addScaledVector(across,Math.cos(i/64*Math.PI*2)*p.channels.width).add(new THREE.Vector3(0,Math.sin(i/64*Math.PI*2)*p.channels.thickness,0)).toArray()),0x8a63aa);
        for(const sign of [-1,1])parameter(`width:${selected}`,new THREE.Vector3(...p.position).addScaledVector(across,sign*p.channels.width).toArray(),sign>0?'Width':'',sign>0?p.channels.width.toFixed(2):'');
        if(view.value!=='top')parameter(`thickness:${selected}`,[p.position[0],p.position[1]+p.channels.thickness,p.position[2]],'Thickness',p.channels.thickness.toFixed(2));
        channelHandle(p.position,`density:${selected}`,p.channels.density,-20,'Density');channelHandle(p.position,`gas:${selected}`,p.channels.gas,55,'Gas');
    }
    profileOverlay.beginFrame(graphWidth,graphHeight);
    for(let i=0;i<=4;i++){const y=20+(1-i/4)*(graphHeight-40);profileOverlay.add('path',{d:`M24,${y}H${graphWidth-24}`,stroke:'#d0d8d2',fill:'none'});}
    const toGraph=(/** @type {number[]} */p)=>[24+p[0]*(graphWidth-48),20+(1-p[1])*(graphHeight-40)];
    const d=Array.from({length:97},(_,i)=>{const p=toGraph([i/96,sampleScalarProfile(model.profile,i/96)]);return `${i?'L':'M'}${p[0]},${p[1]}`;}).join('');profileOverlay.add('path',{d,class:'graph-line'});
    model.profile.forEach((p,i)=>{const [x,y]=toGraph(p);if(activeHandle===`profile:${i}`)rangeIndicator(profileOverlay,x,20,graphHeight-20,p[1]);profileOverlay.point({id:`profile:${i}`,x,y,label:`Profile point ${i+1}`,attributes:{class:'handle'}});});
    renderer.render(scene,camera);element('data').textContent=JSON.stringify(model,null,2);
    element('selection').textContent=kind.value==='curve'?`Selected curve point ${selected+1}. Width and thickness use component units; density and gas are independent channels.`:kind.value==='ring'?`Ring radius: ${model.ring.radius.toFixed(2)} component units. Drag the rim point in the view plane to resize and reorient the ring. Perspective uses a camera-facing plane; no wheel needed.`:'One point, several independent scalar channels.';
    /** @type {HTMLButtonElement} */(element('undo')).disabled=!past.length||!!before;/** @type {HTMLButtonElement} */(element('redo')).disabled=!future.length||!!before;
}
/** @param {PointerEvent} event @param {number[]} local */
function pick(event,local){const r=renderer.domElement.getBoundingClientRect(),ndc=new THREE.Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2);
    const normal=view.value==='free'?camera.getWorldDirection(new THREE.Vector3()):new THREE.Vector3(view.value==='right'?1:0,view.value==='top'?1:0,view.value==='front'?1:0).applyMatrix3(normalMatrix).normalize();
    const hit=pointer.intersectNormal(camera,ndc,world(local),normal,new THREE.Vector3());return hit?.applyMatrix4(inverse)??null;
}
function curveController(){return createCurveController({point:k=>model.curve[k].position,setPoint(k,value){model.curve[k].position=value;render();},channel:(k,name)=>model.curve[k].channels[/** @type {keyof typeof model.curve[0]['channels']} */(name)],setChannel(k,name,value){model.curve[k].channels[/** @type {keyof typeof model.curve[0]['channels']} */(name)]=value;render();},...lifecycle});}
spatialDrag=bindPointerDrag(overlay.element,{captureElement:host,onError:error=>{status.textContent=String(error);},start(event){
    if(event.button!==0)return null;const target=event.target instanceof Element?event.target.closest('[data-handle]'):null;if(!target)return null;
    renderer.domElement.focus();const id=target.getAttribute('data-handle')??'',parts=id.split(':'),index=Number(parts[1]??selected);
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
    const curvePoint=curve.point(selected),widthController=curve.channel(selected,'width',{min:.02}),thicknessController=curve.channel(selected,'thickness',{min:.02});
    const ringRim=parts[0]==='ring'&&parts[1]==='radius';
    const controller=isChannel?channelPoint:parts[0]==='point'?channelPoint:parts[0]==='ring'?(parts[1]==='center'?ring.center:ring.rim):parts[0]==='width'?widthController:parts[0]==='thickness'?thicknessController:curvePoint;
    const base=kind.value==='point'?model.point.position:kind.value==='ring'?model.ring.center:model.curve[selected].position;
    const spatial=!isChannel&&parts[0]!=='width'&&parts[0]!=='thickness'&&!(parts[0]==='ring'&&parts[1]==='radius');
    const footprint=target.getAttribute('data-part')==='footprint',position=world(base);
    const gesture=spatial?createSpatialPointDrag({camera,surface:renderer.domElement,position,
        origin:footprint?new THREE.Vector3(position.x,0,position.z):position,
        plane:view.value==='front'?'xy':view.value==='right'?'yz':'xz',body:!footprint,freeOrbit:view.value==='free',start:event}):null;
    const start=spatial||ringRim?new THREE.Vector3():pick(event,base),channelMotion=createPrecisionMotion([event.clientY],[0]),parameterMotion=createPrecisionMotion([0,0,0]);
    const oldDensity=channelPoint.value.channels.density,oldGas=channelPoint.value.channels.gas;
    if(!start||(spatial&&!gesture)){status.textContent='No spatial plane hit';return null;}
    const baseWidth=model.curve[selected].channels.width,baseThickness=model.curve[selected].channels.thickness;
    const rimNormal=view.value==='free'?camera.getWorldDirection(new THREE.Vector3()):new THREE.Vector3(view.value==='right'?1:0,view.value==='top'?1:0,view.value==='front'?1:0).applyMatrix3(normalMatrix).normalize();
    const rimGesture=ringRim?createPlanePointDrag({camera,surface:renderer.domElement,position:world(rimBase.toArray()),normal:rimNormal,start:event}):null;
    if(ringRim&&!rimGesture)return null;
    const side=Math.sign(start.clone().sub(new THREE.Vector3(...base)).dot(transverse(selected)))||1;
    if(!controller)return null;
    controller.begin();activeHandle=id;render();
    return {controls:[controls],move(event){
        if(isChannel){const change=-channelMotion.update([event.clientY],event)[0]/65;
            channelPoint.setChannel(channel,Math.max(0,Math.min(1,(channel==='density'?oldDensity:oldGas)+change)));
            if(linked.checked)channelPoint.setChannel(channel==='density'?'gas':'density',Math.max(0,Math.min(1,(channel==='density'?oldGas:oldDensity)+change)));return;}
        if(rimGesture){const delta=rimGesture.move(event).applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse));
            ring.rim?.update(rimBase.clone().add(delta).toArray());return;}
        if(gesture){applyPosition(gesture.move(event));return;}
        const hit=pick(event,base);if(!hit)return;const delta=new THREE.Vector3().fromArray(parameterMotion.update(hit.sub(start).toArray(),event));
        if(parts[0]==='width')widthController.update(Math.max(.02,baseWidth+side*delta.dot(transverse(selected))));
        else if(parts[0]==='thickness')thicknessController.update(Math.max(.02,baseThickness+delta.y));
    },wheel(event){if(gesture)applyPosition(gesture.wheel(event));},
    end(){activeHandle=null;controller.commit();cleanup();},cancel(){activeHandle=null;controller.cancel();cleanup();}};
    function applyPosition(/** @type {THREE.Vector3} */delta){const value=new THREE.Vector3(...base).add(delta.applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse))).toArray();
        if(parts[0]==='point')channelPoint.setPosition(value);else if(parts[0]==='ring')ring.center.update(value);else curvePoint.update(value);}
    function cleanup(){curve.dispose();ring.dispose();channelPoint.dispose();render();}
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
element('reset').addEventListener('click',()=>{spatialDrag?.cancel();graphDrag?.cancel();model=structuredClone(initial);past.length=future.length=0;render();});
setCamera();bindCameraSurface(renderer.domElement,()=>({camera,controls}));const observer=new ResizeObserver(resize);observer.observe(host);observer.observe(graph);
window.addEventListener('pagehide',()=>{spatialDrag?.dispose();graphDrag?.dispose();panDrag?.dispose();observer.disconnect();controls.dispose();overlay.dispose();profileOverlay.dispose();renderer.dispose();});
// Read-only snapshots make the standalone examples easy to inspect/test.
export const inspect=()=>({model:structuredClone(model),undo:past.length,redo:future.length,active:!!before,camera:{position:camera.position.toArray(),target:controls.target.toArray(),zoom:camera.zoom}});
