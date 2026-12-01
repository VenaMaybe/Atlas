import test from 'node:test';
import assert from 'node:assert/strict';
import {cacheKey,localBounds,wantsLocal} from '../test/galaxy-atlas/cachePolicy.js';
import {createGpuCache} from '../test/galaxy-atlas/gpuCache.js';

const spec={bounds:{min:[-1,-0.3,-1],max:[1,0.3,1]},size:[128,48,128]};
function harness(failure=false){
    let time=0,id=0;const frames=new Map(),generations=[];
    const cache=createGpuCache({},()=>{}, {now:()=>time,requestFrame:callback=>{frames.set(++id,callback);return id;},cancelFrame:id=>frames.delete(id),
        generate:()=>{
            if(failure)throw Error('Framebuffer unavailable');
            const job={target:{disposed:false,dispose(){this.disposed=true;}},layers:0,milliseconds:12,gpuMilliseconds:2,
                complete:false,disposed:false,step(){this.layers++;return this.complete;},dispose(keep=false){this.disposed=true;if(!keep)this.target.dispose();}};
            generations.push(job);return job;
        }});
    return {cache,generations,renderer:{},tick(ms=16){time+=ms;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn());},get pending(){return frames.size;},fail(v){failure=v;}};
}
test('cache identity includes revision, bounds and filter footprint; local neighborhoods have hysteresis',()=>{
    assert.notEqual(cacheKey(1,spec.bounds,spec.size),cacheKey(2,spec.bounds,spec.size));
    assert.notEqual(cacheKey(1,spec.bounds,spec.size),cacheKey(1,spec.bounds,[64,48,128]));
    assert.notEqual(cacheKey(1,spec.bounds,spec.size),cacheKey(1,{...spec.bounds,max:[2,0.3,1]},spec.size));
    const a=localBounds([0,0,0],6);assert.equal(localBounds([0.01,0,0],5.9,a),a);
    assert.notDeepEqual(localBounds([2,0,0],6,a),a);
    assert.equal(wantsLocal(18,false,false),false);assert.equal(wantsLocal(18,true,false),true);assert.equal(wantsLocal(1,true,true),false);
});
test('complete publication is atomic, old front remains stale, edits coalesce and obsolete jobs cannot publish',()=>{
    const h=harness(),renderer={};h.cache.request(renderer,'overview',spec);h.tick();
    assert.equal(h.cache.stats().slots[0].state,'generating');assert.equal(h.cache.front(),null);
    h.generations[0].complete=true;h.tick();const front=h.cache.front();assert.ok(front);assert.equal(front.revision,0);assert.equal(h.pending,0);
    h.cache.update({seed:1});h.cache.request(renderer,'overview',spec);h.tick(70);
    assert.equal(h.cache.front(),front);assert.equal(h.cache.stats().slots[0].stale,true);
    const obsolete=h.generations[1];h.cache.update({seed:2});h.cache.update({seed:3});h.cache.request(renderer,'overview',spec);obsolete.complete=true;h.tick(10);
    assert.equal(h.generations.length,2);assert.equal(obsolete.disposed,true);assert.equal(h.cache.front(),front);
    h.tick(60);h.generations[2].complete=true;h.tick();
    assert.equal(h.cache.front().revision,3);assert.equal(front.target.disposed,true);assert.equal(h.cache.stats().published,2);
    assert.equal(h.cache.stats().slots[0].stale,false);h.cache.dispose();assert.equal(h.pending,0);assert.equal(h.generations[2].target.disposed,true);
});
test('GPU failures stop retry loops, retain the last usable cache and recover on a new revision',()=>{
    const h=harness();h.cache.request(h.renderer,'overview',spec);h.tick();h.generations[0].complete=true;h.tick();const front=h.cache.front();
    h.fail(true);h.cache.update({});h.cache.request(h.renderer,'overview',spec);h.tick(70);
    assert.equal(h.cache.stats().slots[0].state,'failed');assert.match(h.cache.stats().slots[0].error,/Framebuffer/);assert.equal(h.cache.front(),front);assert.equal(h.pending,0);
    h.cache.request(h.renderer,'overview',spec);assert.equal(h.pending,0);
    h.fail(false);h.cache.update({});h.cache.request(h.renderer,'overview',spec);h.tick(70);h.generations[1].complete=true;h.tick();assert.equal(h.cache.stats().slots[0].state,'ready');h.cache.dispose();
});
test('one overview and one local slot bound memory, cancellation and disposal release in-flight targets',()=>{
    const h=harness();h.cache.request(h.renderer,'overview',spec);h.cache.request(h.renderer,'local',{...spec,size:[96,96,96]});
    h.tick();h.generations[0].complete=true;h.tick();h.tick();h.generations[1].complete=true;h.tick();
    assert.equal(h.cache.stats().allocatedBytes,786432+884736);
    h.cache.request(h.renderer,'local',{bounds:localBounds([1,0,0],6),size:[96,96,96]});h.tick();assert.equal(h.cache.stats().allocatedBytes,786432+884736*2);
    h.cache.dispose();assert.equal(h.pending,0);assert.equal(h.cache.stats().allocatedBytes,0);assert.ok(h.generations.every(g=>g.target.disposed));
});
test('context loss discards GPU-only contents; restoration requires a fresh complete generation',()=>{
    const h=harness();h.renderer.domElement=new EventTarget();h.cache.request(h.renderer,'overview',spec);h.tick();h.generations[0].complete=true;h.tick();
    h.renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
    assert.equal(h.cache.front(),null);assert.equal(h.cache.stats().slots[0].state,'failed');assert.equal(h.pending,0);
    h.renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    assert.equal(h.cache.stats().slots[0].state,'invalidated');h.cache.request(h.renderer,'overview',spec);h.tick(70);h.generations[1].complete=true;h.tick();
    assert.equal(h.cache.stats().slots[0].state,'ready');assert.throws(()=>h.cache.request({},'overview',spec),/contexts/);h.cache.dispose();
});
