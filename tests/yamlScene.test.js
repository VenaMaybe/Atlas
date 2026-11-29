import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFromYAML, yamlFromProject } from '../scripts/yamlScene.js';
import { createCoordinateResolver, getRenderEntries, getDescendantIds, isEntityPlaced } from '../scripts/celestialScene.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createSelectionState } from '../scripts/selectionState.js';
import { createHistory } from '../scripts/history.js';
import * as THREE from 'three';
import { createMapNavigation } from '../scripts/mapNavigation.js';
import { placementBehavior, isSpatialEntity } from '../scripts/entityPlacement.js';
import { createEditorCommands } from '../scripts/editorCommands.js';
import { createEditingContext } from '../scripts/editingContext.js';
import { parseProject, serializeProject } from '../scripts/projectData.js';

const outline = `# My universe
Locations:
    - name: Heliacal Sphere
      type: [Group]
      info: "Empire's circle of influence"
      contains:
        - name: Noor
          type: [City, Planet]
          info: "one city, one planet"
    - name: Far Space
      type: [Label]
      info: "Starless space"
      contains: null
    - name: Gelidum System
      type: [Group, Star System]
      contains:
        - name: Dawn
          type: [Star]
        - name: Caelifer
          type: [Planet, Gas Giant]
          contains:
            - name: Aurion
              type: [Moon]
              contains:
                - name: Ferrin
                  type: [Moon]
`;
const all = p => [...p.celestialGroups, ...p.celestialObjects];
const named = (p, name) => all(p).find(e => e.name === name);

test('worldbuilding outline keeps tags, identity, body parents and truly unplaced objects', () => {
    const project = projectFromYAML(outline);
    assert.equal(all(project).length, 8);
    assert.equal(named(project, 'Noor').type, 'planet');
    assert.deepEqual(named(project, 'Noor').tags, ['City', 'Planet']);
    assert.equal(named(project, 'Far Space').type, 'label');
    assert.equal(named(project, 'Aurion').parentGroupId, named(project, 'Caelifer').id);
    assert.equal(named(project, 'Ferrin').parentGroupId, named(project, 'Aurion').id);
    assert.equal(getDescendantIds(project, named(project, 'Caelifer').id).size, 2);
    assert.ok(all(project).every(e => !e.placed));
    assert.deepEqual(getRenderEntries(project, 'expanded'), []);
    const again = projectFromYAML(project.sceneYAML, project);
    assert.deepEqual(all(again).map(e=>e.id), all(project).map(e=>e.id));
    assert.ok(project.sceneYAML.includes('# My universe'));
});

test('parent-relative placement moves nested bodies and does not place their siblings', () => {
    let p = projectFromYAML(outline);
    named(p, 'Gelidum System').placed = true;
    named(p, 'Gelidum System').position = {x:1, y:2, z:3};
    named(p, 'Caelifer').placed = true;
    named(p, 'Caelifer').position = {x:4, y:0, z:0};
    named(p, 'Aurion').placed = true;
    named(p, 'Aurion').position = {x:0.01, y:0, z:0};
    p = projectFromYAML(yamlFromProject(p), p);
    const id = named(p, 'Aurion').id;
    const before = createCoordinateResolver(p).positionOf(id);
    named(p, 'Gelidum System').position.x += 5;
    const after = createCoordinateResolver(p).positionOf(id);
    assert.ok(Math.abs(after.x - before.x - 5) < 1e-12);
    assert.equal(named(p, 'Dawn').placed, false);
    assert.ok(getRenderEntries(p, 'expanded').some(e=>e.entity.id===id));
    named(p, 'Caelifer').placed = false;
    assert.equal(isEntityPlaced(p,id), false);
});

test('map edits retain comments, extra worldbuilding fields, quotes and stable IDs', () => {
    const p = projectFromYAML(outline.replace('name: Noor', 'name: Noor\n          culture: "My custom lore" # keep me'));
    named(p, 'Noor').name = "New Noor";
    named(p, 'Far Space').placed = true;
    named(p, 'Far Space').position = {x:2,y:0,z:3};
    const text = yamlFromProject(p);
    assert.ok(text.includes('culture: "My custom lore" # keep me'));
    assert.ok(text.includes('# My universe'));
    assert.equal(named(projectFromYAML(text,p), 'New Noor').id, named(p,'New Noor').id);
    assert.deepEqual(parseProject(serializeProject({...p,sceneYAML:text})), {...p,sceneYAML:text});
});

test('incomplete, duplicate or physically invalid YAML fails before replacing the world', () => {
    const p = projectFromYAML(outline);
    const before = structuredClone(p);
    for (const text of ['Locations: [', 'Locations: null', 'Locations:\n - name: X\n   type: Planet',
        'Locations:\n - name: X\n   type: [Planet]\n   position: {x: 1, y: 2, z: .inf}',
        'Locations:\n - {name: A, type: [Star], id: same}\n - {name: B, type: [Star], id: same}']) {
        assert.throws(()=>projectFromYAML(text,p));
    }
    assert.deepEqual(p,before);
});

test('history commits YAML with map edits, including comments-only edits and branch undo', () => {
    const store=createWorldStore(), selection=createSelectionState(), history=createHistory(store,selection);
    store.restoreSnapshot(projectFromYAML(outline));
    history.beforeCommit(()=>{const p=store.getSnapshot();store.restoreSnapshot(projectFromYAML(yamlFromProject(p),p));});
    const start=store.getSnapshot(), id=named(start,'Noor').id;
    history.execute('rename',()=>store.updateEntity(id,{name:'Renamed'}));
    const renamed=store.getSnapshot();
    assert.ok(renamed.sceneYAML.includes('name: Renamed'));
    history.undo(); assert.deepEqual(store.getSnapshot(),start);
    history.redo(); assert.deepEqual(store.getSnapshot(),renamed);
    history.execute('comment',()=>store.restoreSnapshot(projectFromYAML('# New note\n'+renamed.sceneYAML,renamed)));
    history.undo(); assert.deepEqual(store.getSnapshot(),renamed);
});

test('deleting a body removes its moons and their local spaces; undo restores them', () => {
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    const p=projectFromYAML(outline);store.restoreSnapshot(p);
    const id=named(p,'Caelifer').id;
    history.execute('delete',()=>store.removeEntities([id]));
    assert.equal(store.getEntities().length,5);
    assert.ok(!store.getSnapshot().spaces.some(s=>s.parentGroupId===id));
    history.undo();assert.deepEqual(store.getSnapshot(),p);
});


test('document updates preserve sub-kilometer local offsets at galactic coordinates', () => {
    let p = projectFromYAML(`Locations:
    - name: Distant system
      type: [Group, Star System]
      position: {x: 100000000, y: 0, z: 0, unit: ly}
      contains:
        - name: Tiny offset
          type: [Moon]
          position: {x: 0.001234567890123, y: 0, z: 0, unit: km}
`);
    const local = named(p, 'Tiny offset').position.x;
    for (let i=0;i<4;i++) p = projectFromYAML(yamlFromProject(p),p);
    assert.equal(named(p,'Tiny offset').position.x,local);
});

test('editing a scalar retains its quote style and adjacent comment', () => {
    const p=projectFromYAML('Locations:\n - name: "Old name" # name note\n   type: [Planet]\n');
    named(p,'Old name').name='New name';
    assert.ok(yamlFromProject(p).includes('name: "New name" # name note'));
});


test('comments-only document edits notify project saving controls', () => {
    const store=createWorldStore();
    store.restoreSnapshot(projectFromYAML(outline));
    const changes=[];store.subscribe(change=>changes.push(change.type));
    const p=store.getSnapshot();
    store.restoreSnapshot(projectFromYAML('# Authored comment\n'+p.sceneYAML,p));
    assert.deepEqual(changes,['project-updated']);
});


test('placing an outline entry reuses its ID and entering an empty body keeps its editing frame', () => {
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    store.restoreSnapshot(projectFromYAML(outline));
    const context=createEditingContext(store.getSpace('galaxy'));
    const commands=createEditorCommands({store,selection,history,context,
        navigation:{focusAt:()=>{},reset:()=>{},enterSpace:(space,origin)=>{context.setSpace(space);context.setOrigin(origin);}},
        cancelTools:()=>{},isBusy:()=>false});
    history.beforeCommit(()=>{const p=store.getSnapshot();store.restoreSnapshot(projectFromYAML(yamlFromProject(p),p));});
    const group=named(store.getSnapshot(),'Gelidum System');
    commands.beginPlacement(group.id);commands.placeEntity({x:1,y:0,z:0});
    assert.equal(store.getEntities().length,8);
    assert.equal(store.getEntity(group.id).placed,true);
    assert.equal(commands.getPendingPlacementId(),null);
    const star=named(store.getSnapshot(),'Dawn');
    commands.beginPlacement(star.id);commands.placeEntity({x:1,y:0,z:0});
    commands.enterCelestialGroup(star.id);
    assert.ok(store.getSpace(context.spaceId));
    commands.setPlacementType('planet');commands.placeEntity({x:1.0001,y:0,z:0});
    const planet=store.getEntities().find(e=>e.name==='Unnamed planet');
    assert.equal(planet.parentGroupId,star.id);
    assert.ok(store.getSnapshot().sceneYAML.includes('Unnamed planet'));
    commands.undo();assert.equal(store.getEntity(planet.id),null);
});


const automaticOutline = `Locations:
    - name: Gelidum
      type: [Group, Star System]
      position: {x: 2, y: 3, z: 4, unit: ly}
      contains:
        - name: Dawn
          type: [Star, Main]
        - name: Caelifer
          type: [City, Planet]
          position: {x: 5, y: 0, z: 0, unit: au}
          contains:
            - name: Capital
              type: [City]
              info: "A settlement attached to Caelifer"
`;

test('Main uses its parent origin and City entries inherit the planet without rendering markers', () => {
    const p=projectFromYAML(automaticOutline), resolver=createCoordinateResolver(p);
    const dawn=named(p,'Dawn'), planet=named(p,'Caelifer'), city=named(p,'Capital');
    assert.equal(placementBehavior(dawn),'origin');
    assert.equal(placementBehavior(planet),'manual');
    assert.equal(placementBehavior(city),'attached');
    assert.deepEqual(resolver.positionOf(dawn.id),resolver.positionOf(named(p,'Gelidum').id));
    assert.deepEqual(resolver.positionOf(city.id),resolver.positionOf(planet.id));
    const entries=getRenderEntries(p,'expanded');
    assert.ok(entries.some(e=>e.entity.id===dawn.id));
    assert.ok(entries.some(e=>e.entity.id===planet.id));
    assert.ok(!entries.some(e=>e.entity.id===city.id));
    assert.ok(!isSpatialEntity(city));
    const text=yamlFromProject(p),again=projectFromYAML(text,p);
    assert.equal(named(again,'Capital').notes,'A settlement attached to Caelifer');
    assert.equal(named(again,'Dawn').placed,true);
    assert.ok(!text.match(/name: Dawn[\s\S]*?position:[^\n]*x: 0/));
    const before=resolver.positionOf(city.id);
    named(p,'Gelidum').position.x+=10;
    assert.equal(createCoordinateResolver(p).positionOf(city.id).x-before.x,10);
});

test('automatic entries wait for unplaced parents but never need independent placement', () => {
    const p=projectFromYAML(automaticOutline.replace('      position: {x: 2, y: 3, z: 4, unit: ly}\n',''));
    const dawn=named(p,'Dawn'),city=named(p,'Capital');
    assert.equal(dawn.placed,true);assert.equal(city.placed,true);
    assert.equal(isEntityPlaced(p,dawn.id),false);
    assert.equal(isEntityPlaced(p,city.id),false);
    assert.deepEqual(getRenderEntries(p,'expanded'),[]);
    assert.equal(placementBehavior(dawn),'origin');
    assert.equal(placementBehavior(city),'attached');
});

test('Main overrides explicit coordinates, works at root and remains implicit in saved YAML', () => {
    const p=projectFromYAML('Locations:\n - name: Origin\n   type: [Group, Main]\n   position: {x: 100, y: 2, z: 3, unit: ly}\n');
    assert.deepEqual(named(p,'Origin').position,{x:0,y:0,z:0});
    assert.ok(!p.sceneYAML.includes('position:'));
    assert.ok(!yamlFromProject(p).includes('position:'));
    assert.deepEqual(parseProject(serializeProject(p)),p);
});

test('one Main per parent is enforced; different parents can each have their own Main', () => {
    const duplicate='Locations:\n - {name: A, type: [Star, Main]}\n - {name: B, type: [Planet, main]}\n';
    assert.throws(()=>projectFromYAML(duplicate),/only one Main/);
    assert.doesNotThrow(()=>projectFromYAML(`Locations:
    - name: A
      type: [Group]
      contains:
        - {name: A star, type: [Star, Main]}
    - name: B
      type: [Group]
      contains:
        - {name: B star, type: [Star, Main]}
`));
    assert.throws(()=>projectFromYAML('Locations:\n - {name: City without a planet, type: [City]}\n'),/put a City inside/);
});

test('a group containing only attached information retains its own marker', () => {
    const p=projectFromYAML('Locations:\n - name: Group\n   type: [Group, Main]\n   contains:\n    - {name: City, type: [City]}\n');
    assert.deepEqual(getRenderEntries(p,'expanded').map(e=>e.entity.name),['Group']);
});


test('surface labels are attached information while ordinary labels remain spatial', () => {
    const p=projectFromYAML(`Locations:
 - name: World
   type: [Planet, Main]
   contains:
    - {name: South Western Coast, type: [Label, Surface]}
    - {name: Daulbian, type: [Label, Surface]}
    - {name: Sandstedt, type: [Label, Surface]}
 - {name: Far Space, type: [Label]}
`);
    for (const name of ['South Western Coast','Daulbian','Sandstedt']) {
        const entity=named(p,name);
        assert.equal(placementBehavior(entity),'attached');
        assert.equal(isSpatialEntity(entity),false);
        assert.deepEqual(createCoordinateResolver(p).positionOf(entity.id),{x:0,y:0,z:0});
    }
    assert.equal(placementBehavior(named(p,'Far Space')),'manual');
    assert.deepEqual(getRenderEntries(p,'expanded').map(e=>e.entity.name),['World']);
    const again=projectFromYAML(yamlFromProject(p),p);
    assert.equal(placementBehavior(named(again,'Daulbian')),'attached');
    assert.throws(()=>projectFromYAML('Locations: [{name: Coast, type: [Label, Surface]}]'),/inside its planet/);
});

test('Place and Move preserve both camera views across root, AU and km editing frames', () => {
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    store.restoreSnapshot(projectFromYAML(automaticOutline.replace('- name: Capital', '- {name: Moon, type: [Moon]}\n            - name: Capital')));
    const context=createEditingContext(store.getSpace('galaxy'));
    const cameras=[new THREE.PerspectiveCamera(60,1,0.1,1000),new THREE.OrthographicCamera(-12,12,9,-9,0.1,1000)];
    cameras[0].position.set(9,5,8);cameras[1].position.set(3,40,2);cameras[1].zoom=4;
    const views=cameras.map(camera=>({camera,controls:{target:new THREE.Vector3(2,1,3),update(){},saveState(){},reset(){}}}));
    const navigation=createMapNavigation(views,context);
    const commands=createEditorCommands({store,selection,history,context,navigation,cancelTools:()=>{},isBusy:()=>false});
    const snapshot=()=>cameras.map((camera,i)=>({position:camera.position.toArray(),rotation:camera.quaternion.toArray(),zoom:camera.zoom,
        target:views[i].controls.target.toArray(),projection:camera.projectionMatrix.toArray()}));
    const before=snapshot(),gridScale=context.gridScale;
    for (const name of ['Caelifer','Moon','Gelidum','Caelifer']) {
        commands.beginPlacement(named(store.getSnapshot(),name).id);
        assert.deepEqual(snapshot(),before);
        assert.ok(Math.abs(context.gridScale/gridScale-1)<1e-12);
        commands.cancelPendingPlacement();
    }
    assert.equal(context.unit,'au');
});
