// @ts-check
import * as THREE from 'three';
import {curveSegments} from './curve.js';
import {transformPoint} from './field.js';
import {createPointController,createCurveController,createFloorPointer,bindPointerDrag,projectPoint,createSvgOverlay,createPrecisionMotion} from '../../libraries/interaction/index.js';
/** Sharp DOM/SVG editing overlays are independent of pigment resolution and GPU frames.
 * @param {HTMLElement} host @param {HTMLCanvasElement} canvas
 * @param {ReturnType<import('./study.js').createStudy>} study
 * @param {ReturnType<import('./construction.js').createConstruction>} editor
 * @param {()=>{camera:import('../../scripts/views.js').MapCamera,settings:import('../../scripts/mapCamera.js').CameraSettings,rotation:THREE.Matrix4,controls:import('three/addons/controls/OrbitControls.js').OrbitControls}} view */
export function createCurveOverlay(host,canvas,study,editor,view){
    const overlay=createSvgOverlay(host,{className:'curve-overlay',label:'Galaxy construction overlays'}),svg=overlay.element;
    const hint=document.createElement('div');hint.className='construction-view-hint';host.append(hint);
    const events=new AbortController();let frame=0,disposed=false;
    const planePointer=createFloorPointer(),rotation=new THREE.Matrix4();
    let width=1,height=1;
    /** @type {Map<import('./field.js').Component,THREE.Matrix4>} */const transforms=new Map();
    /** @param {number[]} local @param {import('./field.js').Component} c */
    function world(local,c){let matrix=transforms.get(c);if(!matrix){const localMatrix=new THREE.Matrix4().compose(new THREE.Vector3(...c.center),new THREE.Quaternion().setFromEuler(new THREE.Euler(...c.rotation,'XYZ')),new THREE.Vector3(...c.scale));matrix=rotation.clone().multiply(new THREE.Matrix4().makeScale(50,50,50)).multiply(localMatrix);transforms.set(c,matrix);}return new THREE.Vector3(local[0],local[1],local[2]).applyMatrix4(matrix);}
    /** @param {THREE.Vector3} p */function project(p){const camera=view().camera,v=p.clone().project(camera),screen=projectPoint(p,camera,{width,height});return {x:screen?.x??0,y:screen?.y??0,visible:!!screen&&v.z>-1&&v.z<1};}
    /** @param {string} tag @param {Record<string,string|number>} attributes */
    function element(tag,attributes){return overlay.add(tag,attributes);}
    function render(){frame=0;if(disposed)return;host.dataset.toolMode=editor.mode;width=host.clientWidth;height=host.clientHeight;if(!width||!height)return;transforms.clear();overlay.beginFrame(width,height);svg.style.display=editor.overlays?'':'none';
        const {camera,settings}=view();camera.updateMatrixWorld();rotation.makeRotationX(THREE.MathUtils.degToRad(study.appearance.tilt));
        const interactive=['select','edit'].includes(editor.mode);
        hint.hidden=editor.mode!=='draw';hint.textContent=`Draw curve · ${editor.plane} plane at ${editor.depth.toLocaleString()} ly · Click points · Enter finish · Esc cancel`;
        if(!editor.overlays)return;
        if(editor.mode==='draw'){
            const axis=editor.plane==='top'?1:editor.plane==='front'?2:0,coords=axis===1?[0,2]:axis===2?[0,1]:[2,1];
            const corners=[[-40,-40],[40,-40],[40,40],[-40,40],[-40,-40]].map(([a,b])=>{const p=new THREE.Vector3();p.setComponent(axis,editor.depth/1000);p.setComponent(coords[0],a);p.setComponent(coords[1],b);return project(p.applyMatrix4(rotation));});
            element('path',{d:corners.map((p,i)=>(i?'L':'M')+p.x+','+p.y).join(' '),class:'construction-plane'});
        }
        const handles=/** @type {Element[]} */([]);
        for(const c of study.field.components){if(!c.enabled)continue;const selected=editor.selected===c.id;
            if(c.curve){
                let d='';for(const s of curveSegments(c.curve)){const a=project(world(s.a,c)),b=project(world(s.b,c));if(a.visible&&b.visible)d+=`M${a.x},${a.y}L${b.x},${b.y}`;}
                const path=element('path',{d,class:selected?'curve-centerline selected':'curve-centerline','data-component':c.id,'data-point':-1});path.style.pointerEvents=interactive?'stroke':'none';
                if(selected||editor.mode==='select')c.curve.points.forEach((p,i)=>{const v=project(world(p.position,c));if(!v.visible)return;const circle=element('circle',{cx:v.x,cy:v.y,r:selected&&editor.point===i?6:4.5,class:selected&&editor.point===i?'curve-handle selected':'curve-handle','data-component':c.id,'data-point':i,tabindex:interactive?0:-1,role:'button','aria-label':`${c.name} point ${i+1}`});circle.style.pointerEvents=interactive?'all':'none';handles.push(circle);});
            }
            if(!c.curve&&interactive&&(selected||editor.mode==='select')){const p=project(world([0,0,0],c));if(p.visible)element('rect',{x:p.x-4,y:p.y-4,width:8,height:8,class:'component-origin','data-component':c.id,'data-point':-1,role:'button','aria-label':`Move ${c.name}`}).style.pointerEvents='all';}
        }
        for(const handle of handles)svg.append(handle);
        svg.dataset.plane=settings.direction;
    }
    function refresh(){if(!frame&&!disposed)frame=requestAnimationFrame(render);}
    /** @param {PointerEvent} event @param {number} axis @param {number} coordinate */
    function pick(event,axis,coordinate){
        const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return null;
        const pointer=new THREE.Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2),{camera}=view();
        rotation.makeRotationX(THREE.MathUtils.degToRad(study.appearance.tilt));
        const normal=new THREE.Vector3().setComponent(axis,1).applyMatrix4(rotation),origin=normal.clone().multiplyScalar(coordinate*50);
        const hit=planePointer.intersectNormal(camera,pointer,origin,normal,new THREE.Vector3());
        return hit?hit.applyMatrix4(rotation.clone().invert()).multiplyScalar(0.02):null;
    }
    const axisFor=(/** @type {string} */direction)=>direction==='top'?1:direction==='front'?2:0;
    const pointerDrag=bindPointerDrag(svg,{captureElement:host,onError:error=>study.report(String(error)),start(event){
        if(event.button!==0||!['edit','select'].includes(editor.mode))return null;
        const target=event.target instanceof Element?event.target.closest('[data-component]'):null;if(!target)return null;
        event.preventDefault();event.stopImmediatePropagation();canvas.focus();
        const id=target.getAttribute('data-component'),index=Number(target.getAttribute('data-point'));
        editor.select(id,index);const c=editor.component,{camera,settings,controls}=view();
        if(!c||!(camera instanceof THREE.OrthographicCamera)||settings.direction==='free')return null;
        const whole=event.shiftKey||index<0,p=whole?c.center:transformPoint(c.curve?.points[index]?.position??[0,0,0],c),axis=axisFor(settings.direction),hit=pick(event,axis,p[axis]);
        if(!hit)return null;const offset=new THREE.Vector3(...p).sub(hit),coordinate=p[axis],motion=createPrecisionMotion(p);
        const curve=createCurveController({point:i=>[...(study.field.components.find(v=>v.id===c.id)?.curve?.points[i].position??[0,0,0])],
            setPoint(i,value){const current=study.field.components.find(v=>v.id===c.id);if(!current?.curve)throw Error('The edited curve no longer exists.');study.component(c.id,{curve:{...current.curve,points:current.curve.points.map((point,k)=>k===i?{...point,position:/** @type {[number,number,number]} */(value)}:point)}});},
            begin:label=>study.beginEdit(label),commit:study.commitEdit,cancel:study.cancelEdit});
        const controller=whole?createPointController({read:()=>[...c.center],preview:value=>study.component(c.id,{center:/** @type {[number,number,number]} */(value)}),begin:()=>study.beginEdit('Move component'),commit:study.commitEdit,cancel:study.cancelEdit}):curve.point(index);
        controller.begin();
        return {controls:[controls],move(event){
            const hit=pick(event,axis,coordinate),current=study.field.components.find(v=>v.id===c.id);if(!hit||!current)return;
            const position=/** @type {[number,number,number]} */(motion.update(hit.add(offset).toArray(),event));
            controller.update(whole?position:transformPoint(position,current,true));refresh();
        },end(){try{controller.commit();}finally{curve.dispose();controller.dispose();refresh();}},
        cancel(){try{controller.cancel();}finally{curve.dispose();refresh();}}};
    }});
    canvas.addEventListener('pointerdown',event=>{if(editor.mode!=='draw'||event.button!==0)return;canvas.focus();event.preventDefault();event.stopImmediatePropagation();
        const {camera,settings}=view();if(!(camera instanceof THREE.OrthographicCamera)||settings.direction!==editor.plane){study.report(`Draw in a ${editor.plane} orthographic view, or change Construction plane.`);return;}
        const hit=pick(event,axisFor(editor.plane),editor.depth/50000),c=editor.component;if(hit&&c)editor.addPoint(transformPoint(/** @type {[number,number,number]} */(hit.toArray()),c,true));refresh();
    },{capture:true,signal:events.signal});
    canvas.addEventListener('dblclick',event=>{if(editor.mode==='draw'){event.preventDefault();event.stopImmediatePropagation();editor.finishDraw();}},{capture:true,signal:events.signal});
    host.addEventListener('keydown',event=>{
        if(event.code==='Escape'&&(pointerDrag.active||editor.mode==='draw')){event.preventDefault();event.stopImmediatePropagation();pointerDrag.cancel();editor.cancel();}
        if(event.code==='Enter'&&editor.mode==='draw'){event.preventDefault();editor.finishDraw();}
        if((event.ctrlKey||event.metaKey)&&event.code==='KeyZ'){event.preventDefault();event.stopImmediatePropagation();if(event.shiftKey)study.redo();else study.undo();}
        if(event.target instanceof Element&&event.target.matches('.curve-handle')&&event.code==='Enter')editor.select(event.target.getAttribute('data-component'),Number(event.target.getAttribute('data-point')));
    },{capture:true,signal:events.signal});
    const unsubscribe=editor.subscribe(()=>{cancelAnimationFrame(frame);frame=0;render();});refresh();
    return {refresh,dispose(){disposed=true;cancelAnimationFrame(frame);pointerDrag.dispose();unsubscribe();events.abort();overlay.dispose();hint.remove();}};
}
