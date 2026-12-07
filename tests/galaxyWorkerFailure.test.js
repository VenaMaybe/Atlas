import test from 'node:test';
import assert from 'node:assert/strict';
import {createPageCache} from '../libraries/galaxy/pageCache.js';
import {templateGalaxy} from '../libraries/galaxy/definition.js';
import {produceBrick} from '../libraries/galaxy/producer.js';

function setup(t,count=1){
    const original=globalThis.Worker,workers=[];
    t.mock.timers.enable({apis:['setTimeout']});
    globalThis.Worker=class {
        constructor(){workers.push(this);}
        postMessage(work){this.work=work;}
        terminate(){this.terminated=true;}
    };
    const cache=createPageCache({slots:8,workers:count});
    const root=cache.register('galaxy',templateGalaxy(),{min:[-1,-1,-1],max:[1,1,1]});
    cache.request(root);
    t.after(()=>{cache.dispose();globalThis.Worker=original;});
    return {cache,root,workers,tick:ms=>t.mock.timers.tick(ms)};
}

test('an opaque startup failure replaces the worker once and publishes the previously blocked first page',t=>{
    const {cache,root,workers,tick}=setup(t);
    workers[0].onerror({});
    assert.match(cache.stats().error,/Retrying galaxy density worker.*producerWorker\.js/);
    assert.equal(cache.stats().resident,0);
    tick(100);
    assert.equal(workers[0].terminated,true);
    const work=workers[1].work;
    assert.ok(work.recipe,'the replacement worker receives the complete recipe');
    workers[0].onmessage({data:{id:workers[0].work.id,error:'stale worker'}});
    assert.equal(cache.stats().inFlight,1,'a terminated worker cannot publish into the replacement');
    workers[1].onmessage({data:{id:work.id,result:produceBrick(work.recipe,work.bounds),milliseconds:1}});
    assert.ok(cache.nodes[root].data);
    assert.equal(cache.stats().published,1);
    assert.equal(cache.stats().error,'');
    assert.equal(cache.stats().startupRestarts,1);
    const trace=cache.stats().workerStartup;
    assert.ok(trace.some(event=>event.type==='error'&&event.attempt===0&&!event.details.booted),'the first failure survives recovery');
    assert.ok(trace.some(event=>event.type==='first-response'&&event.attempt===1));
});

test('module imports start serially but density jobs run on both workers',t=>{
    const {cache,workers}=setup(t,2);
    assert.equal(workers.length,1,'a second module load cannot race the first');
    workers[0].onmessage({data:{type:'ready'}});
    assert.equal(workers.length,2);
    const other=cache.register('other',templateGalaxy(),{min:[-1,-1,-1],max:[1,1,1]});
    cache.request(other);
    assert.ok(workers[0].work);
    assert.ok(workers[1].work);
    assert.equal(cache.stats().inFlight,2,'boot staggering does not serialize density production');
});

test('a failed secondary worker does not terminate or restart a healthy worker',t=>{
    const {cache,root,workers,tick}=setup(t,2);
    workers[0].onmessage({data:{type:'ready'}});
    const other=cache.register('other',templateGalaxy(),{min:[-1,-1,-1],max:[1,1,1]});
    cache.request(other);
    const healthyJob=workers[0].work,failedJob=workers[1].work;
    workers[1].onerror({});tick(100);
    assert.equal(workers[0].terminated,undefined);
    assert.equal(workers[0].work,healthyJob);
    assert.equal(workers[1].terminated,true);
    assert.ok(workers[2].work.recipe);
    workers[1].onmessage({data:{id:failedJob.id,error:'stale error'}});
    workers[0].onmessage({data:{id:healthyJob.id,result:produceBrick(healthyJob.recipe,healthyJob.bounds),milliseconds:1}});
    assert.ok(cache.nodes[root].data);
    assert.equal(cache.stats().error,'');
    assert.equal(cache.stats().workerStartup.find(event=>event.type==='first-response').attempt,0,'attempt belongs to the worker, not the global retry counter');
    workers[2].onerror({});
    assert.equal(cache.stats().error,'','an idle failed worker cannot leave a fatal banner while another worker is producing');
    const recovered=workers[0].work;
    workers[0].onmessage({data:{id:recovered.id,result:produceBrick(healthyJob.recipe,recovered.bounds),milliseconds:1}});
    assert.ok(cache.nodes[other].data,'the healthy worker takes over a repeatedly failing worker’s job');
    assert.equal(cache.stats().inFlight,0);
    tick(10000);assert.equal(workers.length,3,'no replacement loop');
});

test('the worker ready handshake does not release ownership of an in-flight density job',t=>{
    const {cache,workers}=setup(t);
    workers[0].onmessage({data:{type:'ready',url:'http://localhost/producerWorker.js'}});
    assert.equal(cache.stats().inFlight,1);
    assert.equal(cache.stats().published,0);
    assert.ok(cache.stats().workerStartup.some(event=>event.type==='ready'));
    workers[0].onerror({});
    assert.equal(cache.stats().workerStartup.find(event=>event.type==='error').details.booted,true);
});

test('persistent opaque module-worker failure is reported without an unbounded restart loop',t=>{
    const {cache,root,workers,tick}=setup(t);
    workers[0].onerror({});tick(100);workers[1].onerror({});
    assert.match(cache.stats().error,/density worker.*producerWorker\.js/);
    assert.doesNotMatch(cache.stats().error,/Retrying/);
    for(let i=0;i<10;i++)cache.request(root);
    tick(10000);
    assert.equal(cache.stats().started,2);
    assert.equal(cache.stats().inFlight,0);
    assert.equal(workers.length,2);
});

test('disposal during worker recovery cancels the restart',t=>{
    const {cache,workers,tick}=setup(t);
    workers[0].onerror({});cache.dispose();tick(1000);
    assert.equal(workers.length,1);
    assert.equal(workers[0].terminated,true);
});

test('a removed galaxy cannot be republished by a worker restart',t=>{
    const {cache,workers,tick}=setup(t);
    workers[0].onerror({});cache.retain(new Set());tick(100);
    assert.equal(workers[1].work,undefined);
    assert.equal(cache.stats().published,0);
    assert.equal(cache.stats().inFlight,0);
});

test('numerical producer errors do not restart the pool or retry an impossible page',t=>{
    const {cache,root,workers,tick}=setup(t);
    workers[0].onmessage({data:{id:workers[0].work.id,error:'float32 overflow'}});
    cache.request(root);tick(1000);
    assert.equal(workers.length,1);
    assert.equal(cache.stats().started,1);
    assert.equal(cache.stats().startupRestarts,0);
    assert.equal(cache.stats().error,'float32 overflow');
});
