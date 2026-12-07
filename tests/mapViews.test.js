import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createFloorPointer } from '../scripts/floorPointer.js';
import { zoomOrthographicAtPointer } from '../scripts/orthographicZoom.js';
import { createMapNavigation } from '../scripts/mapNavigation.js';
import { createEditingContext } from '../scripts/editingContext.js';
import { emptyProject } from '../scripts/projectData.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createCelestialLayer } from '../scripts/celestialLayer.js';
import { createSelectionState } from '../scripts/selectionState.js';
import { cameraForSettings, cameraSpan, directionPlane } from '../scripts/mapCamera.js';
import { axesForPlane } from '../scripts/viewPlane.js';
import { createCelestialVisual } from '../scripts/celestialVisual.js';
import { createRenderSettings } from '../scripts/renderSettings.js';
import { createMapGrid } from '../scripts/visualAssets.js';
import { createGridController, groundViewBlend, groundRulerDirection } from '../scripts/gridController.js';
import { worldUnitsPerPixel } from '../scripts/screenSize.js';

const orthographic = direction => cameraForSettings({ direction, projection: 'orthographic', reverse: false }, new THREE.Vector3());

test('entering and leaving editing spaces resets stale grid crossfades in every view', () => {
    const root = emptyProject().spaces[0], context = createEditingContext(root);
    const grid = createMapGrid(); context.frame.add(grid);
    const controller = createGridController(grid, context);
    const views = ['top', 'front'].map(direction => {
        const camera = orthographic(direction), target = new THREE.Vector3();
        return { camera, plane: directionPlane(direction), renderer: { domElement: { clientHeight: 500, clientWidth: 500 } },
            controls: { target, update() { camera.lookAt(target); camera.updateMatrixWorld(); }, saveState() {} } };
    });
    const navigation = createMapNavigation(views, context);
    for (const view of views) controller.prepareForView(view);
    for (const unit of ['au', 'km', 'ly']) {
        const space = unit === 'ly' ? root : { ...root, id: `local-${unit}`, unit, parentGroupId: `group-${unit}` };
        navigation.enterSpace(space, { x: 2, y: 1, z: 3 });
        for (const view of views) {
            controller.prepareForView(view);
            assert.equal(grid.userData.rulerUnit, unit);
            assert.equal(grid.material.uniforms.scaleBlend.value, 1, `${view.plane} immediately uses the new ${unit} frame`);
            assert.equal(grid.material.uniforms.previousFineSpacing.value, grid.material.uniforms.fineSpacing.value);
        }
    }
    views[0].camera.zoom = 1000; views[0].camera.updateProjectionMatrix();
    controller.prepareForView(views[0]);
    assert.ok(grid.material.uniforms.scaleBlend.value < 1, 'ordinary zoom still crossfades units within the same space');
    controller.dispose();
});

for (const projection of ['perspective','orthographic']) {
    test(`${projection} grid extent stays stable through panning and offset orbiting, and follows zoom`, () => {
        const context = createEditingContext(emptyProject().spaces[0]);
        const grid = createMapGrid(); context.frame.add(grid);
        const controller = createGridController(grid,context), target = new THREE.Vector3();
        const camera = cameraForSettings({direction:'free',projection,reverse:false},target);
        const view = {camera,controls:{target},renderer:{domElement:{clientWidth:1000,clientHeight:700}}};
        const original = camera.position.clone(), distance = original.length();
        controller.prepareForView(view);
        const radius = grid.scale.x, spacing = grid.userData.cellSpacing, unit = grid.userData.rulerUnit;
        const stable = () => {
            camera.lookAt(target); camera.updateMatrixWorld(); controller.prepareForView(view);
            assert.ok(Math.abs(grid.scale.x/radius-1)<1e-10,'panning/orbiting must not resize the fade extent');
            assert.equal(grid.userData.cellSpacing,spacing); assert.equal(grid.userData.rulerUnit,unit);
            assert.equal(grid.visible,true);
            assert.deepEqual(grid.getWorldPosition(new THREE.Vector3()),context.getOrigin());
        };
        const up = new THREE.Vector3(0,1,0).applyQuaternion(camera.quaternion).multiplyScalar(distance*.4);
        camera.position.add(up); target.add(up); stable();
        camera.position.copy(original); target.set(0,0,0);
        const floor = createFloorPointer(); camera.lookAt(target); camera.updateMatrixWorld();
        const start = floor.intersect(camera,new THREE.Vector2(),context.getOrigin(),new THREE.Vector3());
        const end = floor.intersect(camera,new THREE.Vector2(0,-.7),context.getOrigin(),new THREE.Vector3());
        const delta = start.clone().sub(end); camera.position.add(delta); target.add(delta); stable();
        target.set(distance*1.3,0,0);
        let centerBehindCamera = false;
        for (let angle=0;angle<360;angle+=15) {
            const radians = THREE.MathUtils.degToRad(angle);
            camera.position.copy(target).add(new THREE.Vector3(.8*Math.cos(radians),.6,.8*Math.sin(radians)).multiplyScalar(distance));
            stable();
            if(context.getOrigin().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()))<=0) centerBehindCamera=true;
        }
        if(projection==='perspective') assert.equal(centerBehindCamera,true,'exercise the center-behind-camera regression');
        camera.zoom=2;camera.updateProjectionMatrix();controller.prepareForView(view);
        assert.ok(Math.abs(grid.scale.x/radius-.5)<1e-10,'lens zoom still changes grid extent');
        controller.dispose();
    });
}

test('top and side cameras use perpendicular planes and keep pointer zoom anchored', () => {
    const origin = new THREE.Vector3(), pointer = new THREE.Vector2(0.4, -0.3);
    const floor = createFloorPointer();
    for (const [type, plane, normal] of [['top', 'xz', [0, -1, 0]], ['front', 'xy', [0, 0, -1]], ['right', 'yz', [-1, 0, 0]]]) {
        const camera = orthographic(type);
        const controls = new OrbitControls(camera, null);
        controls.enableRotate = false;
        const direction = camera.getWorldDirection(new THREE.Vector3());
        assert.ok(direction.distanceTo(new THREE.Vector3(...normal)) < 1e-10);
        const before = floor.intersect(camera, pointer, origin, new THREE.Vector3(), plane);
        assert.ok(before);
        for (let i = 0; i < 50; i++) {
            zoomOrthographicAtPointer(camera, controls.target, pointer, camera.zoom * 1.1);
            controls.update();
        }
        const after = floor.intersect(camera, pointer, origin, new THREE.Vector3(), plane);
        assert.ok(before.distanceTo(after) < 1e-8);
        assert.equal(after[axesForPlane(plane).normal], 0);
    }
});

test('focus preserves the side viewing direction instead of introducing a top-down offset', () => {
    const context = createEditingContext(emptyProject().spaces[0]);
    const camera = orthographic('front'), controls = new OrbitControls(camera, null);
    controls.enableRotate = false;
    const navigation = createMapNavigation([{ camera, controls, plane: 'xy' }], context);
    navigation.focusAt({ x: 4, y: 7, z: -5 });
    assert.equal(camera.position.x, controls.target.x);
    assert.ok(Math.abs(camera.position.y - controls.target.y) < 1e-10);
    assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-10);
});

test('side picking and selection indicators project Y rather than the top-view Z coordinate', () => {
    const store = createWorldStore(), context = createEditingContext(store.getSnapshot().spaces[0]);
    const entity = store.addCelestialObject('High planet', 'planet', { x: 2, y: 8, z: 13 });
    const selection = createSelectionState(); selection.setIds([entity.id]);
    const scene = new THREE.Scene(), layer = createCelestialLayer(scene, store, context, selection);
    const camera = orthographic('front'), controls = new OrbitControls(camera, null);
    controls.enableRotate = false;
    const view = { camera, controls, plane: 'xy', renderer: { domElement: { clientWidth: 800, clientHeight: 600 } } };
    const [hit] = layer.getFootprints(view);
    assert.equal(hit.x, 2); assert.equal(hit.z, 8);
    layer.prepareForView(view);
    assert.ok(Math.abs(camera.position.y) < 1e-10, 'preparing side view must not move it above the highest body');
    let dot;
    scene.traverse(object => { if (object.userData.role === 'selection-indicator') dot = object; });
    assert.equal(dot.visible, false, 'ground selection dots are hidden edge-on');
    assert.equal(dot.rotation.x, -Math.PI / 2, 'selection dot stays on the X/Z floor');
    camera.position.z -= 5; controls.target.z -= 5; controls.update();
    const pannedPosition = camera.position.clone(), pannedTarget = controls.target.clone();
    layer.prepareForView(view);
    assert.deepEqual(camera.position, pannedPosition, 'rendering does not push a panned side camera back');
    assert.deepEqual(controls.target, pannedTarget);
    layer.dispose();
});

test('ground grid, footprints and Y stems do not rotate or follow the side camera', () => {
    const store = createWorldStore(), context = createEditingContext(store.getSnapshot().spaces[0]);
    context.setOrigin({x:4,y:3,z:5});
    const entity = store.addCelestialObject('Elevated body', 'planet', {x:2,y:8,z:13});
    const visual = createCelestialVisual(entity, 3), settings = createRenderSettings();
    const grid = createMapGrid(); context.frame.add(grid);
    const controller = createGridController(grid, context);
    for (const direction of ['front', 'right', 'top']) for (const reverse of [false,true]) {
        const camera = cameraForSettings({direction,projection:'orthographic',reverse}, context.getOrigin());
        const controls = new OrbitControls(camera,null); controls.target.copy(context.getOrigin()); controls.update();
        const view = {camera,controls,plane:directionPlane(direction),renderer:{domElement:{clientWidth:800,clientHeight:600}}};
        visual.scaleForView(view,settings,'ly'); controller.prepareForView(view);
        assert.deepEqual(grid.quaternion.toArray(),[0,0,0,1]);
        assert.equal(grid.visible,direction==='top');
        assert.deepEqual(context.frame.position.toArray(),[4,3,5]);
        assert.equal(visual.footprint.visible,direction==='top');
        assert.equal(visual.footprint.rotation.x,-Math.PI/2);
        assert.equal(visual.footprint.position.x,0); assert.equal(visual.footprint.position.z,0);
        assert.equal(visual.group.position.y,3);
        assert.equal(visual.stem.visible,true);
        assert.deepEqual([...visual.stem.geometry.attributes.position.array],[0,0,0,0,5,0]);
        camera.position.add(new THREE.Vector3(7,2,4)); controls.target.add(new THREE.Vector3(7,2,4)); controls.update();
        controller.prepareForView(view);
        assert.deepEqual(context.frame.position.toArray(),[4,3,5], 'panning does not move the ground');
    }
    visual.dispose(); controller.dispose();
});

test('all six named directions pick their editing plane and survive focusing without flipping', () => {
    const target = new THREE.Vector3(4, 7, 9), pointer = new THREE.Vector2(0.3, -0.2);
    const floor = createFloorPointer();
    for (const direction of ['top', 'front', 'right']) for (const reverse of [false, true]) {
        const camera = cameraForSettings({ direction, projection: 'orthographic', reverse }, target);
        const plane = directionPlane(direction), normal = axesForPlane(plane).normal;
        const controls = new OrbitControls(camera, null); controls.target.copy(target); controls.update();
        const context = createEditingContext(emptyProject().spaces[0]);
        const navigation = createMapNavigation([{camera, controls, plane}], context);
        navigation.focusAt({x:2,y:3,z:5});
        const expected = new THREE.Vector3(); expected[normal] = reverse ? 1 : -1;
        assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(expected) < 1e-10);
        const hit = floor.intersect(camera, pointer, context.getOrigin(), new THREE.Vector3(), plane);
        assert.ok(hit); assert.ok(Math.abs(hit[normal] - context.getOrigin()[normal]) < 1e-10);
    }
});

test('repeated lens changes preserve target scale and free-orbit direction at small and large scales', () => {
    const target = new THREE.Vector3();
    for (const span of [1e-12, 20, 1e10]) {
        let camera = cameraForSettings({direction:'free',projection:'orthographic',reverse:false}, target, undefined, span);
        camera.zoom = 3;
        const originalSpan = cameraSpan(camera, target);
        const originalDirection = camera.getWorldDirection(new THREE.Vector3());
        for (let index = 0; index < 20; index++) {
            camera = cameraForSettings({direction:'free',projection:index % 2 === 0 ? 'perspective' : 'orthographic',reverse:false}, target, camera);
            assert.ok(Math.abs(cameraSpan(camera, target) / originalSpan - 1) < 1e-12);
            assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(originalDirection) < 1e-10);
        }
    }
});

test('orbiting from an overhead view uses world Y as vertical instead of inheriting screen-up Z', () => {
    const target = new THREE.Vector3();
    const top = cameraForSettings({direction:'top',projection:'orthographic',reverse:false}, target);
    assert.deepEqual(top.up.toArray(), [0,0,-1]);
    for (const settings of [
        {direction:'top',projection:'perspective',reverse:false},
        {direction:'free',projection:'perspective',reverse:false},
        {direction:'free',projection:'orthographic',reverse:false}
    ]) {
        const camera = cameraForSettings(settings, target, top);
        assert.deepEqual(camera.up.toArray(), [0,1,0]);
        // A horizontal orbit must preserve altitude above the X/Z editing floor.
        const controls = new OrbitControls(camera, null);
        controls.update();
        const altitude = camera.position.y, radius = camera.position.length();
        controls._sphericalDelta.theta = 0.7;
        controls.update();
        assert.ok(Math.abs(camera.position.y - altitude) / radius < 1e-12);
    }
});

test('reset visits every visible editor once even when resetting rebinds the view list', () => {
    const context = createEditingContext(emptyProject().spaces[0]);
    const calls = [];
    const views = ['top', 'front', 'map'].map(id => ({ reset() {
        calls.push(id);
        views.splice(views.indexOf(this), 1); views.push(this);
    } }));
    createMapNavigation(views, context).reset();
    assert.deepEqual(calls, ['top', 'front', 'map']);
});

test('ground ruler blends continuously and reverses signed distances with the side camera', () => {
    assert.deepEqual(groundViewBlend(0), {surface:0,edge:1});
    assert.deepEqual(groundViewBlend(1), {surface:1,edge:0});
    let last = 1;
    for (let degree = 0; degree <= 10; degree += 0.25) {
        const blend = groundViewBlend(Math.sin(degree * Math.PI / 180));
        assert.ok(blend.edge <= last); assert.ok(Math.abs(blend.edge + blend.surface - 1) < 1e-12);
        assert.deepEqual(groundViewBlend(-Math.sin(degree * Math.PI / 180)),blend);
        last = blend.edge;
    }
    assert.ok(groundViewBlend(Math.sin(5*Math.PI/180)).edge > 0 && groundViewBlend(Math.sin(5*Math.PI/180)).edge < 1);
    for (const [direction,reverse,axis,sign] of [
        ['front',false,'x',1],['front',true,'x',-1],['right',false,'z',-1],['right',true,'z',1]
    ]) {
        const frame = groundRulerDirection(cameraForSettings({direction,reverse,projection:'orthographic'},new THREE.Vector3()));
        assert.equal(frame.axis,axis); assert.equal(frame.sign,sign); assert.equal(frame.right.y,0);
    }
});

test('perspective grid collapse follows the editing floor instead of the orbit target height', () => {
    const context=createEditingContext(emptyProject().spaces[0]);
    const grid=createMapGrid();context.frame.add(grid);
    const controller=createGridController(grid,context);
    const camera=new THREE.PerspectiveCamera(75,1,.1,1000);
    const target=new THREE.Vector3(0,40,0);
    const view={camera,controls:{target},renderer:{domElement:{clientWidth:800,clientHeight:600}}};
    let ruler;
    context.frame.traverse(object=>{if(object.userData.role==='ground-ruler')ruler=object;});
    try{
        camera.position.set(0,0,100);camera.lookAt(target);camera.updateMatrixWorld();
        controller.prepareForView(view);
        assert.equal(grid.visible,false,'the floor is edge-on even when orbiting an elevated point');
        assert.equal(ruler.material.opacity,1);
        camera.position.y=40;camera.lookAt(target);camera.updateMatrixWorld();
        controller.prepareForView(view);
        assert.equal(grid.material.uniforms.viewOpacity.value,1,'looking horizontally does not collapse a lower floor');
        assert.equal(ruler.parent.visible,false);
        context.setOrigin({x:0,y:40,z:0});
        controller.prepareForView(view);
        assert.equal(grid.visible,false,'changing the editing floor updates the transition without moving the camera');
        assert.equal(ruler.material.opacity,1);
        view.camera=cameraForSettings({direction:'front',projection:'orthographic',reverse:false},target);
        context.setOrigin({x:0,y:0,z:0});
        controller.prepareForView(view);
        assert.equal(grid.visible,false,'parallel side-view rays stay edge-on to an offset floor');
        assert.equal(ruler.material.opacity,1);
    }finally{controller.dispose();}
});

test('edge-on ground ruler is anchored to the ground and maintains pixel-sized ticks through zoom', () => {
    const context = createEditingContext(emptyProject().spaces[0]);
    context.setOrigin({x:4,y:7,z:9});
    const grid = createMapGrid(); context.frame.add(grid);
    const controller = createGridController(grid,context);
    let ruler;
    context.frame.traverse(object=>{if(object.userData.role==='ground-ruler')ruler=object;});
    for (const direction of ['front','right']) {
        const camera=cameraForSettings({direction,reverse:false,projection:'orthographic'},context.getOrigin());
        const view={camera,plane:directionPlane(direction),renderer:{domElement:{clientWidth:800,clientHeight:600}}};
        for(const zoom of [1,10,100]) {
            camera.zoom=zoom;camera.updateProjectionMatrix();
            controller.prepareForView(view);context.frame.updateMatrixWorld(true);
            assert.equal(ruler.parent.visible,true);assert.equal(grid.visible,false);
            assert.deepEqual(ruler.getWorldPosition(new THREE.Vector3()).toArray(),[4,7,9]);
            for(const end of [-1,1]) assert.ok(Math.abs(ruler.localToWorld(new THREE.Vector3(end,0,0)).y-7)<1e-10);
            const pixel=worldUnitsPerPixel(camera,view.renderer.domElement,context.getOrigin());
            assert.ok(Math.abs(ruler.scale.y*context.gridScale/pixel-8)<1e-10);
            assert.equal(ruler.material.opacity,1);
        }
    }
    const camera=orthographic('top');
    controller.prepareForView({camera,renderer:{domElement:{clientWidth:800,clientHeight:600}}});
    assert.equal(ruler.parent.visible,false);assert.equal(grid.visible,true);
    controller.dispose();assert.equal(context.frame.children.length,0);
});
