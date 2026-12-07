import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldStore} from '../scripts/worldStore.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {createEditingContext} from '../scripts/editingContext.js';
import {createHistory} from '../scripts/history.js';
import {createEditorCommands} from '../scripts/editorCommands.js';
import {createGalaxyAuthoring,galaxyAddKinds} from '../scripts/galaxyAuthoring.js';
import {densityOf,emptyDensity} from '../scripts/densityOwnership.js';
import {resolveDensityFields,galaxyToWorld,sampleWorldChannels} from '../scripts/galaxyField.js';
import {galaxyChildren,galaxyTargetPosition} from '../scripts/galaxyTargets.js';
import {createAtlasDocuments} from '../scripts/atlasDocuments.js';
import {parseProject,serializeProject,validateProject} from '../scripts/projectData.js';
import {projectFromOutline,synchronizeOutline} from '../scripts/sceneOutline.js';
import {sampleChannels} from '../libraries/galaxy/operators.js';
import {createEntityMovePlan} from '../scripts/entityMovement.js';
import {getRenderEntries} from '../scripts/celestialScene.js';
import {selectionBounds} from '../scripts/selectionBounds.js';

function setup(){
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection),context=createEditingContext(store.getSpace('galaxy'));
    let service,preview=null,framed=null;
    const commands=createEditorCommands({store,selection,history,context,navigation:{focusAt(){},enterSpace(){},reset(){},frameBounds(min,max){framed={min,max};}},isBusy:()=>!!service?.active,cancelTools(){service?.cancel();}});
    service=createGalaxyAuthoring({store,selection,history,commands,fieldUnitLy:()=>10,galaxyScene:{setDefinitionPreview(value){preview=value;}},invalidate(){}});
    const documents=createAtlasDocuments({store,selection,history,commands,atlasPresentation:{preview(){}}});
    return {store,selection,history,commands,service,documents,get preview(){return preview;},get framed(){return framed;},close(){documents.dispose();service.dispose();}};
}


const point={x:0,y:0,z:0};
const probe=app=>sampleWorldChannels(resolveDensityFields(app.store.getSnapshot()),point,'normalized').stellar;

test('framing uses authored density dimensions, including descendants, without sampling tails or group origins',()=>{
    const app=setup();try{
        const id=app.service.add('gaussian','',{x:12,y:3,z:-8},20);
        const bounds=selectionBounds(app.store.getSnapshot(),[id]);
        assert.ok(Math.abs(bounds.max[0]-bounds.min[0]-20)<1e-10);
        assert.ok(Math.abs((bounds.max[0]+bounds.min[0])/2-12)<1e-10);
        app.selection.setIds([id]);app.commands.frameSelected();assert.deepEqual(app.framed,bounds,'the shared Frame Selection command uses authored bounds');
        const group=app.store.addCelestialGroup('Distant origin',{x:1000,y:0,z:0});
        app.store.updateEntity(id,{parentGroupId:group.id});
        assert.deepEqual(selectionBounds(app.store.getSnapshot(),[group.id]),selectionBounds(app.store.getSnapshot(),[id]));
        app.store.updateEntity(id,{placed:false});
        assert.throws(()=>selectionBounds(app.store.getSnapshot(),[id]),/Select a placed/);
    }finally{app.close();}
});

test('legacy density groups and rotated components frame the same authored dimensions as native shapes',()=>{
    const app=setup();try{
        const id=app.service.add('bar','',point,20),shape=app.store.getEntity(id);
        const recipe=structuredClone(shape.density);recipe.field.components[0].rotation=[0,Math.PI/2,0];
        app.store.updateEntity(id,{density:recipe});
        const native=selectionBounds(app.store.getSnapshot(),[id]);
        assert.ok(Math.abs(native.max[2]-native.min[2]-20)<1e-10,'rotation swaps the long axis');
        const group=app.store.addCelestialGroup('Legacy',point,'galaxy',null,'galaxy');
        app.store.updateEntity(group.id,{galaxy:recipe});
        assert.deepEqual(selectionBounds(app.store.getSnapshot(),[group.id]),native);
    }finally{app.close();}
});

test('root shapes are independent scene objects; choosing a tool creates nothing and undo preserves IDs',()=>{
    const app=setup();try{
        app.service.choosePlacement('gaussian','');assert.equal(app.store.getEntities().length,0);
        app.service.place({x:12,y:3,z:-8},20);
        const id=app.selection.getIds()[0],before=app.store.getSnapshot(),shape=app.store.getEntity(id);
        assert.equal(before.celestialGroups.length,0);assert.equal(before.celestialObjects.length,1);
        assert.equal(shape.parentGroupId,null);assert.ok(shape.density);assert.equal(app.service.target(id).native,true);
        assert.deepEqual(galaxyTargetPosition(before,id),{x:12,y:3,z:-8});
        const field=resolveDensityFields(before)[0],c=field.definition.field.components[0];assert.ok(Math.abs(c.parameters[0]*2*field.fieldUnitRoot-20)<1e-10,'requested size describes the editing outline, not the five-sigma support bounds');
        assert.ok(Math.abs(sampleChannels(field.definition,[c.parameters[0],0,0]).stellar-Math.exp(-.5))<1e-12,'the outline passes through meaningful Gaussian density');
        app.history.undo();assert.equal(app.store.getEntities().length,0);app.history.redo();assert.deepEqual(app.store.getSnapshot(),before);
        assert.throws(()=>app.service.add('invalid',''));assert.deepEqual(app.store.getSnapshot(),before);
    }finally{app.close();}
});

test('shapes share ordinary membership with stars and nested groups; grouping does not change the field',()=>{
    const app=setup();try{
        const a=app.service.add('gaussian','',point,20),b=app.service.add('ring','',{x:2,y:0,z:0},10),star=app.store.addCelestialObject('Star','star',point);
        const before=probe(app),group=app.store.groupEntities([a,b,star.id]);
        assert.equal(app.store.getEntity(a).parentGroupId,group.id);assert.equal(group.density,undefined);
        assert.equal(probe(app),before);
        const nested=app.store.groupEntities([group.id]);assert.equal(probe(app),before);
        app.store.ungroupCelestialGroups([nested.id,group.id]);assert.equal(probe(app),before);
        assert.equal(app.store.getEntity(a).parentGroupId,null);
        const parent=app.store.addCelestialGroup('Inside',{x:100,y:2,z:3},'galaxy',null,'custom'),id=app.service.add('disk',parent.id,point,4);
        assert.equal(app.store.getEntity(id).parentGroupId,parent.id);assert.equal(app.store.getEntity(parent.id).density,undefined);
        assert.deepEqual(galaxyTargetPosition(app.store.getSnapshot(),id),point);
    }finally{app.close();}
});

test('all source and operation kinds are native records, with explicit independent targets',()=>{
    const app=setup();try{
        const source=app.service.add('gaussian','',point,10);
        for(const kind of galaxyAddKinds.filter(k=>k!=='group')){
            const id=app.service.add(kind,'',point,10,source),record=app.store.getEntity(id);
            assert.equal(record.parentGroupId,null);assert.equal(app.service.target(id).native,true);
            if(['add','carve','noise','warp','mask','brush'].includes(kind))assert.equal(record.densityTarget,source);
        }
        assert.equal(app.store.getCelestialGroups().length,0);
    }finally{app.close();}
});

test('group carve operates once on the combined source; other shapes and legacy recipes retain their values',()=>{
    const app=setup();try{
        const group=app.store.addCelestialGroup('Scope',point,'galaxy',null,'custom');
        app.service.add('gaussian',group.id,point,10);app.service.add('gaussian',group.id,point,10);
        app.service.add('gaussian','',point,10);
        assert.equal(probe(app),3);
        const op=app.service.add('carve','',point,10,group.id),doc=app.documents.get('galaxyPart:'+op);doc.patch(['value','amount'],.5);
        assert.equal(probe(app),2.5,'one subtraction after combining the two group shapes');
        assert.equal(app.store.getEntity(op).parentGroupId,null,'scope is not membership');
        app.commands.undo();assert.equal(probe(app),2.7);app.commands.undo();assert.equal(probe(app),3);app.commands.redo();assert.equal(probe(app),2.7);
        const copy=app.service.duplicate(op);assert.equal(probe(app),2.4);app.selection.setIds([copy]);app.commands.deleteSelected();assert.equal(probe(app),2.7);
        const legacy=app.store.addCelestialGroup('Galaxy',{x:100,y:0,z:0},'galaxy',null,'galaxy'),recipe=legacy.galaxy;
        const legacyProbe=sampleChannels(recipe,[0,0,0]);resolveDensityFields(app.store.getSnapshot());assert.deepEqual(sampleChannels(app.store.getEntity(legacy.id).galaxy,[0,0,0]),legacyProbe);
        app.selection.setIds([group.id]);app.commands.deleteSelected();assert.equal(app.store.getEntity(op),null,'deleting a target removes its operation instead of widening it');app.commands.undo();assert.equal(probe(app),2.7);
    }finally{app.close();}
});

test('ordered scene brush/mask operations and ancestor scopes are evaluated in order',()=>{
    const app=setup();try{
        const group=app.store.addCelestialGroup('Scope',point,'galaxy',null,'custom');
        app.service.add('gaussian',group.id,point,10);
        const brush=app.service.add('brush','',point,10,group.id);app.documents.get('galaxyPart:'+brush).patch(['value','amount'],.2);
        const mask=app.service.add('mask','',point,10,group.id);app.documents.get('galaxyPart:'+mask).patch(['value','amount'],.5);
        assert.ok(Math.abs(probe(app)-.6)<1e-12);
        app.service.reorder(mask,-1);assert.ok(Math.abs(probe(app)-.7)<1e-12,'mask then brush differs from brush then mask');
        const root=app.service.add('mask','',point,10,null);app.documents.get('galaxyPart:'+root).patch(['value','amount'],.5);assert.ok(Math.abs(probe(app)-.35)<1e-12);
    }finally{app.close();}
});

test('native controllers cancel/commit/undo and preserve physical scale under parent movement',()=>{
    const app=setup();try{
        const parent=app.store.addCelestialGroup('Parent',{x:100,y:2,z:3}),space=app.store.addSpace('Local','pc',parent.id),owner=app.store.addCelestialGroup('Clouds',{x:2,y:0,z:0},space.id,parent.id,'association');
        const id=app.service.add('ring',owner.id,undefined,10),before=app.store.getSnapshot(),start=galaxyTargetPosition(before,id),control=app.service.pointController(id);
        control.begin();control.update([start.x+2,start.y,start.z]);assert.deepEqual(app.store.getSnapshot(),before);assert.ok(app.preview.get(id));control.cancel();assert.deepEqual(app.store.getSnapshot(),before);
        control.begin();control.update([start.x+2,start.y,start.z]);control.commit();control.dispose();assert.equal(galaxyTargetPosition(app.store.getSnapshot(),id).x,start.x+2);app.commands.undo();assert.deepEqual(app.store.getSnapshot(),before);
        app.commands.moveEntities([parent.id],{x:4,y:0,z:0});assert.equal(galaxyTargetPosition(app.store.getSnapshot(),id).x,start.x+4);assert.equal(app.store.getEntity(id).density.fieldUnitLy,before.celestialObjects.find(o=>o.id===id).density.fieldUnitLy);
    }finally{app.close();}
});

test('native fields, targets and legacy v6 recipes survive JSON, clean YAML and reparenting',()=>{
    const app=setup();try{
        const cloud=app.service.add('gaussian','',point,20),mask=app.service.add('mask','',point,10,cloud),group=app.store.addCelestialGroup('Group',point,'galaxy',null,'custom');
        let p=synchronizeOutline(app.store.getSnapshot());assert.equal(p.version,7);assert.deepEqual(parseProject(serializeProject(p)),p);
        const renamed=projectFromOutline(p.sceneYAML.replace('name: gaussian','name: Cloud'),p,new Map(),new Map([['1',cloud]]));assert.ok(renamed.celestialObjects.find(o=>o.id===cloud).density);assert.equal(renamed.celestialObjects.find(o=>o.id===mask).densityTarget,cloud);
        app.store.restoreSnapshot(renamed);app.commands.editEntity(cloud,{parentGroupId:group.id});p=app.store.getSnapshot();assert.equal(app.store.getEntity(cloud).parentGroupId,group.id);assert.equal(probe(app),.5);
        const legacy=app.store.addCelestialGroup('Galaxy',point,'galaxy',null,'galaxy'),old=app.store.getSnapshot();old.version=6;assert.deepEqual(parseProject(JSON.stringify(old)).celestialGroups.find(g=>g.id===legacy.id).galaxy,legacy.galaxy);
        const invalid=app.store.getSnapshot();invalid.celestialObjects.find(o=>o.id===mask).densityTarget='missing';const before=app.store.getSnapshot();assert.throws(()=>app.store.restoreSnapshot(invalid),/target/);assert.deepEqual(app.store.getSnapshot(),before);
    }finally{app.close();}
});


test('native Void and negative source strengths subtract from their explicit scope before clamping',()=>{
    const app=setup();try{
        const source=app.service.add('gaussian','',point,10),voidId=app.service.add('void','',point,10,source);
        assert.equal(probe(app),0);
        app.documents.get('galaxyPart:'+voidId).patch(['value','density'],-.4);assert.ok(Math.abs(probe(app)-.6)<1e-12);
        app.service.add('gaussian','',point,10);assert.ok(Math.abs(probe(app)-1.6)<1e-12,'unrelated source is not carved');
        const second=app.service.add('gaussian','',point,10);app.documents.get('galaxyPart:'+second).patch(['value','density'],-.2);assert.ok(Math.abs(probe(app)-1.4)<1e-12,'negative strength uses the scene scope when unparented');
    }finally{app.close();}
});


test('native equation-local offsets translate exactly once through point controllers',()=>{
    const app=setup();try{
        for(const kind of ['gaussian','carve','brush']){
            const id=app.service.add(kind,'',{x:10,y:0,z:0},10),doc=app.documents.get('galaxyPart:'+id);
            if(kind==='gaussian')doc.patch(['value','center'],[.3,.2,0]);else if(kind==='carve')doc.patch(['value','position'],[.3,.2,0]);else doc.patch(['value','x'],.3);
            const start=galaxyTargetPosition(app.store.getSnapshot(),id),control=app.service.pointController(id);control.begin();control.update([start.x+2,start.y+3,start.z]);control.commit();control.dispose();
            const end=galaxyTargetPosition(app.store.getSnapshot(),id);assert.ok(Math.abs(end.x-start.x-2)<1e-12);assert.ok(Math.abs(end.y-start.y-3)<1e-12);
            const legacy=app.store.addCelestialGroup('Legacy',point,'galaxy',null,'galaxy'),ref=app.service.addRecipePart('gaussian',legacy.id),snapshot=app.store.getSnapshot(),origin=app.store.getEntity(id).position;
            const plan=createEntityMovePlan(snapshot,[id,ref]);assert.equal(plan.positions({x:2,y:0,z:0}).get(id).x,origin.x+2,'native preview uses the scene position, not the equation-local center');
            assert.ok(Math.abs(galaxyTargetPosition(plan.translate({x:2,y:0,z:0}),id).x-end.x-2)<1e-12);
        }
    }finally{app.close();}
});
