import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createPointController,createScalarController,createCurveController,createRingController,
    createChannelPointController,createFloorPointer,projectPoint,createControlLock,bindPointerDrag,
    sampleCatmullRom,sampleScalarProfile,pickScreenPoint,createPrecisionMotion,createSpatialPointDrag,createGroundPanDrag,bindCameraSurface} from '../libraries/interaction/index.js';

test('orthographic projection and picking include the rear half of the scene column', () => {
    const camera=new THREE.OrthographicCamera(-100,100,100,-100,-200,200);
    camera.position.set(0,10,10);camera.lookAt(0,0,0);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    const point=new THREE.Vector3(0,0,100),size={width:500,height:500};
    assert.ok(point.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()))<0);
    const screen=projectPoint(point,camera,size);assert.ok(screen,'rear column points have screen positions');
    const ndc=new THREE.Vector2(screen.x/250-1,1-screen.y/250);
    const hit=createFloorPointer().intersect(camera,ndc,new THREE.Vector3(),new THREE.Vector3());
    assert.ok(hit.distanceTo(point)<1e-10,'the cursor and footprint hit the same rear-column grid point');
    const perspective=new THREE.PerspectiveCamera(60,1,.1,200);perspective.position.copy(camera.position);perspective.quaternion.copy(camera.quaternion);
    assert.equal(projectPoint(point,perspective,size),null,'perspective still rejects points behind its eye');
});

test('point transactions copy input, isolate previews, and commit once with the original value',()=>{
    let saved=[1,2,3],preview=null;const commits=[];
    const controller=createPointController({read:()=>saved,preview:v=>{preview=v;},commit:(value,before)=>{commits.push({value,before});saved=value;}});
    controller.begin();const value=[4,5,6];controller.update(value);value[0]=100;
    assert.deepEqual(saved,[1,2,3]);assert.deepEqual(preview,[4,5,6]);
    controller.value[0]=200;assert.deepEqual(controller.value,[4,5,6]);
    controller.commit();controller.commit();assert.deepEqual(commits,[{value:[4,5,6],before:[1,2,3]}]);
});

test('invalid dimensions, failed preview/commit, and disposal restore the gesture baseline',()=>{
    for(const fail of ['preview','commit','dimension','dispose']){
        let value=[0,0];const c=createPointController({read:()=>value,preview:v=>{value=v;if(fail==='preview')throw Error('preview failed');},commit:()=>{if(fail==='commit')throw Error('commit failed');},cancel:v=>{value=v;}});
        c.begin();if(fail==='preview'||fail==='dimension')assert.throws(()=>c.update(fail==='dimension'?[1,2,3]:[1,2]));
        else{c.update([1,2]);if(fail==='commit')assert.throws(()=>c.commit());else c.dispose();}
        assert.deepEqual(value,[0,0]);assert.equal(c.active,false);
    }
});

test('curve points and scalar channels share a transaction owner while retaining independent meaning',()=>{
    const points=[{position:[0,0,0],density:.5},{position:[2,1,0],density:.9}];let backup,commits=0;
    const curve=createCurveController({point:i=>points[i].position,setPoint:(i,v)=>{points[i].position=v;},channel:(i,name)=>points[i][name],setChannel:(i,name,v)=>{points[i][name]=v;},begin:()=>{backup=structuredClone(points);},commit:()=>{commits++;},cancel:()=>{points.splice(0,points.length,...backup);}});
    const point=curve.point(0),density=curve.channel(0,'density',{min:0,max:1});
    point.begin();assert.throws(()=>density.begin());point.update([3,4,5]);point.commit();
    density.begin();density.update(.8);density.cancel();assert.equal(points[0].density,.5);assert.deepEqual(points[0].position,[3,4,5]);assert.equal(commits,1);
    curve.dispose();
});

test('a point can edit position and several channels atomically without adding spatial dimensions',()=>{
    let value={position:[1,2,3],channels:{density:.5,gas:.1}},commits=0;let before;
    const point=createChannelPointController({read:()=>value,preview:v=>{value=v;},begin:()=>{before=structuredClone(value);},commit:()=>{commits++;},cancel:()=>{value=before;}});
    point.begin();point.setPosition([4,5,6]);point.setChannel('density',.8);point.setChannel('gas',.3);point.commit();
    assert.equal(commits,1);assert.equal(value.position.length,3);assert.deepEqual(value.channels,{density:.8,gas:.3});
    point.begin();point.setChannel('gas',.9);point.cancel();assert.equal(value.channels.gas,.3);
    assert.throws(()=>point.setChannel('missing',1));
});

test('ring radius is bounded independently of its center',()=>{
    let center=[0,0,0],radius=2;
    const ring=createRingController({center:{read:()=>center,preview:v=>{center=v;}},radius:{read:()=>radius,preview:v=>{radius=v;}}});
    ring.center.begin();assert.throws(()=>ring.radius.begin());ring.center.cancel();
    ring.radius.begin();ring.radius.update(4);ring.radius.commit();assert.deepEqual(center,[0,0,0]);assert.equal(radius,4);
    ring.radius.begin();assert.throws(()=>ring.radius.update(-1));assert.equal(radius,4);ring.dispose();
});

test('ring rim edits radius and rotation atomically and cancels invalid or competing edits',()=>{
    let value=[2,0,0],commits=0;
    const ring=createRingController({center:{read:()=>[0,0,0],preview(){}},radius:{read:()=>value[0],preview:r=>{value[0]=r;}},
        rim:{read:()=>value,preview:v=>{value=v;},commit(){commits++;}}});
    ring.rim.begin();ring.rim.update([3,1,2]);assert.throws(()=>ring.radius.begin(),/owns/);ring.rim.commit();
    assert.deepEqual(value,[3,1,2]);assert.equal(commits,1);
    ring.rim.begin();ring.rim.update([-4,1,2]);ring.rim.cancel();assert.deepEqual(value,[3,1,2]);
    ring.rim.begin();assert.throws(()=>ring.rim.update([1,0]));assert.deepEqual(value,[3,1,2]);
    ring.dispose();
});

test('2D and 3D curves interpolate anchors; graph profiles evaluate domain values without overshoot',()=>{
    for(const points of [[[0,1],[1,3],[2,2]],[[0,1,2],[2,3,4],[4,5,6]]]){
        assert.deepEqual(sampleCatmullRom(points,0),points[0]);assert.deepEqual(sampleCatmullRom(points,.5),points[1]);assert.deepEqual(sampleCatmullRom(points,1),points[2]);
        assert.deepEqual(sampleCatmullRom(points,1,true),points[0]);
    }
    const profile=[[0,.2],[.1,.8],[1,.3]];assert.equal(sampleScalarProfile(profile,.1),.8);assert.equal(sampleScalarProfile(profile,-1),.2);
    for(let i=0;i<=100;i++){const v=sampleScalarProfile(profile,i/100);assert.ok(v>=.2&&v<=.8);}
    assert.throws(()=>sampleScalarProfile([[0,1],[0,2]],.1));
});

test('arbitrary plane constraints support transformed components and extreme camera clip ranges',()=>{
    const matrix=new THREE.Matrix4().compose(new THREE.Vector3(1e9,5,3),new THREE.Quaternion().setFromEuler(new THREE.Euler(.3,.4,.1)),new THREE.Vector3(2,.5,3));
    const origin=new THREE.Vector3(.2,.3,.4).applyMatrix4(matrix),normal=new THREE.Vector3(0,1,0).applyMatrix3(new THREE.Matrix3().getNormalMatrix(matrix)).normalize();
    for(const camera of [new THREE.PerspectiveCamera(50,1,1e-15,1e30),new THREE.OrthographicCamera(-2,2,2,-2,1e-15,1e30)]){
        camera.position.copy(origin).addScaledVector(normal,10);camera.lookAt(origin);camera.updateMatrixWorld();camera.updateProjectionMatrix();
        const hit=createFloorPointer().intersectNormal(camera,new THREE.Vector2(0,0),origin,normal,new THREE.Vector3());
        assert.ok(hit.distanceTo(origin)<1e-6);
        const projected=projectPoint(hit,camera,{width:800,height:600});assert.ok(Math.abs(projected.x-400)<1e-3);assert.ok(Math.abs(projected.y-300)<1e-3);
    }
});

test('screen picking selects the nearest projected handle and ignores invisible candidates',()=>{
    const candidates=[{id:0,x:1,y:1},{id:1,x:4,y:4},{id:2,x:2,y:2}];
    assert.equal(pickScreenPoint(candidates,{x:3,y:3},p=>p.id===2?null:p).id,1);
    assert.equal(pickScreenPoint(candidates,{x:100,y:100},p=>p),null);
});

test('control locks restore disabled cameras and views added or removed during a gesture',()=>{
    const a={enabled:true},b={enabled:false},c={enabled:true},lock=createControlLock([a,b]);lock.add(c);lock.add(a);lock.remove(c);
    assert.equal(c.enabled,true);assert.equal(a.enabled,false);lock.release();assert.equal(a.enabled,true);assert.equal(b.enabled,false);
});

class Surface extends EventTarget {
    captured=null;
    setPointerCapture(id){this.captured=id;}
    hasPointerCapture(id){return this.captured===id;}
    releasePointerCapture(id){if(this.captured===id){this.captured=null;this.dispatchEvent(pointerEvent('lostpointercapture',{pointerId:id}));}}
}
function pointerEvent(type,values={}){return Object.assign(new Event(type,{cancelable:true}),{pointerId:1,button:0,buttons:1,...values});}
test('pointer sessions filter pointer IDs, commit once, and cancel on Escape, blur, capture loss, and failed release',()=>{
    const previous=globalThis.window;globalThis.window=new EventTarget();
    try{for(const reason of ['end','Escape','blur','lostpointercapture','pointercancel','failure']){
        const surface=new Surface(),control={enabled:false};let moves=0,commits=0,cancels=0,errors=0;
        const binding=bindPointerDrag(surface,{start:e=>e.button===0?{controls:[control],move:()=>{moves++;},end:()=>{if(reason==='failure')throw Error('failed');commits++;},cancel:()=>{cancels++;}}:null,onError:()=>{errors++;}});
        surface.dispatchEvent(pointerEvent('pointerdown'));surface.dispatchEvent(pointerEvent('pointermove',{pointerId:2}));surface.dispatchEvent(pointerEvent('pointermove'));assert.equal(moves,1);
        if(reason==='Escape')window.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'}));
        else if(reason==='blur')window.dispatchEvent(new Event('blur'));
        else surface.dispatchEvent(pointerEvent(reason==='end'||reason==='failure'?'pointerup':reason));
        assert.equal(binding.active,false);assert.equal(control.enabled,false);assert.equal(commits,reason==='end'?1:0);assert.equal(cancels,reason==='end'?0:1);assert.equal(errors,reason==='failure'?1:0);binding.dispose();
    }}finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});


test('Shift precision integrates motion without jumping when the modifier changes',()=>{
    const motion=createPrecisionMotion([0],[5]);
    assert.deepEqual(motion.update([10]),[15]);
    assert.deepEqual(motion.update([10],{shiftKey:true}),[15]);
    assert.deepEqual(motion.update([20],{shiftKey:true}),[16]);
    assert.deepEqual(motion.update([20]),[16]);
    assert.deepEqual(motion.update([30]),[26]);
});

test('default spatial points use map body/footer semantics and one-tenth Shift movement and wheel height',()=>{
    const camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,1000);camera.position.set(20,15,30);camera.lookAt(0,0,0);camera.updateMatrixWorld();
    const surface={clientHeight:500,getBoundingClientRect:()=>({left:0,top:0,width:500,height:500})};
    const position=new THREE.Vector3(1,2,3),p=projectPoint(position,camera,{width:500,height:500}),start={clientX:p.x,clientY:p.y};
    for(const fine of [false,true]){
        const body=createSpatialPointDrag({camera,surface,position,body:true,freeOrbit:true,start});
        const delta=body.move({...start,clientY:start.clientY-50,shiftKey:fine});
        assert.equal(delta.x,0);assert.equal(delta.z,0);assert.ok(Math.abs(delta.y-(fine?.2:2))<1e-10);
        const raised=body.wheel({...start,clientY:start.clientY-50,deltaY:-20,deltaMode:0,shiftKey:fine});
        assert.ok(Math.abs(raised.y-(fine?.24:2.4))<1e-10);
        const floor=new THREE.Vector3(position.x,0,position.z),f=projectPoint(floor,camera,{width:500,height:500});
        const footer=createSpatialPointDrag({camera,surface,position,origin:floor,body:false,freeOrbit:true,start:{clientX:f.x,clientY:f.y}});
        assert.equal(footer.move({clientX:f.x+30,clientY:f.y+20,shiftKey:fine}).y,0);
    }
});


test('ground camera panning ignores Shift in ground-facing and edge-on views',()=>{
    const surface={clientHeight:500,getBoundingClientRect:()=>({left:0,top:0,width:500,height:500})};
    for(const eye of [[20,15,30],[0,0,30]]){
        const camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,1000);
        camera.position.fromArray(eye);camera.lookAt(0,0,0);camera.updateMatrixWorld();
        const options={camera,surface,origin:new THREE.Vector3(),target:new THREE.Vector3(),start:{clientX:250,clientY:250}};
        const normal=createGroundPanDrag(options),shift=createGroundPanDrag(options);
        const event={clientX:280,clientY:265};
        assert.deepEqual(shift.move({...event,shiftKey:true}).toArray(),normal.move(event).toArray());
        assert.ok(normal.move(event).length()>0);
    }
});

test('Ctrl wheel pushes along the viewing ray with fine control and rebases the drag plane',()=>{
    const surface={clientHeight:500,getBoundingClientRect:()=>({left:0,top:0,width:500,height:500})};
    for(const camera of [new THREE.PerspectiveCamera(50,1,.1,1000),new THREE.OrthographicCamera(-10,10,10,-10,.1,1000)]){
        camera.position.set(12,8,16);camera.lookAt(0,0,0);camera.updateMatrixWorld();
        const position=new THREE.Vector3(2,1,0),p=projectPoint(position,camera,{width:500,height:500});
        const start={clientX:p.x,clientY:p.y,ctrlKey:true},options={camera,surface,position,freeOrbit:true,start};
        const wheel={...start,clientX:Math.round(start.clientX),clientY:Math.round(start.clientY),deltaY:-20,deltaMode:0};
        const drag=createSpatialPointDrag(options),pulled=drag.wheel(wheel),ray=camera.isPerspectiveCamera?position.clone().sub(camera.position).normalize():camera.getWorldDirection(new THREE.Vector3());
        assert.ok(drag.move(wheel).distanceTo(pulled)<1e-10,'a wheel update must not move the point laterally');
        assert.ok(pulled.dot(ray)<0);assert.ok(pulled.clone().cross(ray).length()<1e-10);assert.ok(drag.moved);
        const fine=createSpatialPointDrag(options).wheel({...wheel,shiftKey:true});assert.ok(fine.distanceTo(pulled.clone().multiplyScalar(.1))<1e-10);
        const pushed=createSpatialPointDrag(options).wheel({...wheel,deltaY:20});assert.ok(pushed.dot(ray)>0);
        const projected=projectPoint(position.clone().add(pulled),camera,{width:500,height:500});assert.ok(Math.hypot(projected.x-p.x,projected.y-p.y)<1e-8);
        const delta=drag.move({...start,clientX:p.x+25,clientY:p.y-10});
        const after=projectPoint(position.clone().add(delta),camera,{width:500,height:500});assert.ok(Math.hypot(after.x-p.x-25,after.y-p.y+10)<1e-8);
        const normal=createSpatialPointDrag({...options,start:{...start,ctrlKey:false}});
        assert.ok(normal.wheel(wheel).distanceTo(pulled)<1e-10,'Ctrl wheel also works during a normal point drag');
    }
});

test('camera surface zoom follows replaced controls and yields to edits and disposal',()=>{
    const surface=new EventTarget();surface.getBoundingClientRect=()=>({left:0,top:0,width:500,height:500});
    function view(){const camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,1000);camera.position.set(0,0,30);camera.updateMatrixWorld();
        return {camera,controls:{enabled:true,enableZoom:true,zoomSpeed:2,minZoom:0,maxZoom:Infinity,target:new THREE.Vector3(),update(){}}};}
    let current=view();const first=current;
    const events=new AbortController(),binding=bindCameraSurface(surface,()=>current,events.signal);
    function wheel(){const event=Object.assign(new Event('wheel',{cancelable:true}),{clientX:300,clientY:250,deltaY:-40,deltaMode:0,buttons:0,shiftKey:true});surface.dispatchEvent(event);return event;}
    const expected=Math.pow(.95,2*-.4);
    assert.equal(wheel().defaultPrevented,true);assert.ok(Math.abs(current.camera.zoom-expected)<1e-12);
    assert.notEqual(current.controls.target.x,0,'zoom remains centered on the pointer');
    current=view();wheel();assert.equal(first.camera.zoom,current.camera.zoom,'new camera uses the same zoom speed');
    current.controls.enabled=false;assert.equal(wheel().defaultPrevented,false);assert.equal(current.camera.zoom,expected);
    current.controls.enabled=true;events.abort();assert.equal(wheel().defaultPrevented,false);assert.equal(current.camera.zoom,expected);
    binding.dispose();
});


test('point channel handles are bounded scalar parameters over one exclusive atomic binding',()=>{
    let value={position:[1,2,3],channels:{density:1,gas:.3}},commits=0;
    const point=createChannelPointController({read:()=>value,preview:v=>{value=v;},commit:()=>{commits++;}});
    const density=point.channel('density',{min:-4,max:4}),gas=point.channel('gas',{min:0,max:1});
    density.begin();assert.throws(()=>gas.begin());assert.throws(()=>point.begin());
    density.update(-2);point.setChannel('gas',.6);density.commit();
    assert.deepEqual(value,{position:[1,2,3],channels:{density:-2,gas:.6}});assert.equal(commits,1);
    density.begin();density.update(3);assert.throws(()=>density.update(5));
    assert.deepEqual(value.channels,{density:-2,gas:.6});assert.equal(point.active,false);
    gas.begin();gas.update(.9);point.dispose();assert.equal(value.channels.gas,.6);
    assert.throws(()=>point.channel('missing'));assert.equal(commits,1);
});
