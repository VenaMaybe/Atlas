import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldStore} from '../scripts/worldStore.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {createHistory} from '../scripts/history.js';
import {jsonChanges,applyChanges,unpackHistory} from '../scripts/historyWire.js';

test('compact shared history roundtrips deletion of several array entries and redo branches',()=>{
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    history.execute('three groups',()=>{for(let i=0;i<3;i++)store.addCelestialGroup(`Group ${i}`,{x:i,y:0,z:0});});
    const full=store.getSnapshot();
    history.execute('remove groups',()=>store.removeEntities(store.getEntities().map(e=>e.id)));
    const empty=store.getSnapshot();
    const changes=jsonChanges(full,empty);
    assert.deepEqual(applyChanges(full,changes,true),empty);
    assert.deepEqual(applyChanges(empty,changes,false),full);
    history.undo();
    const wire=JSON.parse(JSON.stringify(history.exportState()));
    const target=createWorldStore();target.restoreSnapshot(store.getSnapshot());
    const copy=createHistory(target,createSelectionState());copy.restoreState(unpackHistory(target.getSnapshot(),wire));
    copy.redo();assert.deepEqual(target.getSnapshot(),empty);
    copy.undo();assert.deepEqual(target.getSnapshot(),full);
    copy.undo();assert.equal(target.getEntities().length,0);
});

test('shared history rejects unsafe paths without changing the supplied project',()=>{
    const project=createWorldStore().getSnapshot(),saved=structuredClone(project);
    assert.throws(()=>applyChanges(project,[{path:['__proto__','polluted'],after:true}],true));
    assert.deepEqual(project,saved);
    assert.throws(()=>unpackHistory(project,{past:[{label:'bad',changes:[],beforeIds:[null],afterIds:[]}],future:[]}));
});
