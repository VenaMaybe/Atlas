// @ts-check
import { childBounds, intersects } from './spatial.js';
import { cacheDomain } from './invalidation.js';
import { brickInterior,brickBorder } from './producer.js';
/** @typedef {ReturnType<import('./producer.js').produceBrick>} Brick */
/** @typedef {{id:number,key:string,bounds:import('./spatial.js').Bounds,level:number,children:number,slot:number,data:Brick|null,used:number,pending:boolean,epoch:number,empty:boolean}} Page */
/** @typedef {{type:string,time:number,worker:number,attempt:number,url:string,details:Record<string,unknown>}} WorkerStartupEvent */
/** Bounded, host-independent page residency and asynchronous production. A coarse
 * parent remains usable while children arrive. Published pages always match their
 * recipe revision; moving a source does not touch this cache.
 * @param {{slots?:number,maxNodes?:number,workers?:number,changed?:()=>void,produced?:(page:Page)=>void,workerEvent?:(event:WorkerStartupEvent)=>void}} [options] */
export function createPageCache(options={}){
    const slots=options.slots??512,maxNodes=options.maxNodes??65536,changed=options.changed??(()=>{});
    /** @type {Map<string,{recipe:import('./operators.js').Recipe,root:number,epoch:number,moments:Brick|null}>} */const recipes=new Map();
    /** @type {Page[]} */const nodes=[];
    /** @type {{worker:Worker,busy:number|null,keys:number[],ready:boolean}[]} */const workers=[];
    let workerLimit=options.workers??2,nextWorker=0;
    /** @type {Map<number,{page:Page,recipe:import('./operators.js').Recipe,priority:number}>} */const queue=new Map();
    let clock=0,serial=0,generation=0,disposed=false,started=0,published=0,cancelled=0,evicted=0,error='',producerMilliseconds=0,startupRestarts=0;
    /** @type {ReturnType<typeof setTimeout>|null} */let restartTimer=null;
    /** @type {WorkerStartupEvent[]} */const workerStartup=[];
    /** @param {string} type @param {number} worker @param {string} url @param {Record<string,unknown>} [details] @param {number} [attempt] */
    function trace(type,worker,url,details={},attempt=startupRestarts){const event={type,time:performance.now(),worker,attempt,url,details};workerStartup.push(event);if(workerStartup.length>24)workerStartup.shift();options.workerEvent?.(event);}
    /** Plans persist between draws. Only their bounded union may consume slots. */
    /** @type {Map<object,Map<number,number>>} */const plans=new Map();
    /** @type {Set<number>} */let desired=new Set();
    /** @type {Map<number,number>|null} */let planning=null;
    /** @type {Map<number,{page:Page,epoch:number,priority:number}>} */const jobs=new Map();
    /** A failed numerical page waits for a new recipe generation, rather than
     * resubmitting the same impossible float32 job on every frame.
     * @type {Map<number,{epoch:number,message:string}>} */const failures=new Map();
    function errorMessage(){return [...failures].find(([id,f])=>nodes[id]?.key&&nodes[id].epoch===f.epoch)?.[1].message??error;}
    /** @param {string} key @param {import('./spatial.js').Bounds} bounds @param {number} level @returns {Page} */
    function make(key,bounds,level,id=nodes.length){const page={id,key,bounds,level,children:-1,slot:-1,data:null,used:clock,pending:false,epoch:recipes.get(key)?.epoch??0,empty:false};nodes[id]=page;return page;}
    /** Border sample centers extend 1.5 voxels beyond a page's interior. A
     * nearby edit must invalidate those neighbors as well as intersecting pages.
     * @param {Page} page @param {import('./spatial.js').Bounds} dirty */
    function affected(page,dirty){const padding=page.bounds.max.map((n,i)=>(n-page.bounds.min[i])/brickInterior*(brickBorder-.5));return intersects({min:page.bounds.min.map((n,i)=>n-padding[i]),max:page.bounds.max.map((n,i)=>n+padding[i])},dirty);}
    /** @param {Page} page @returns {number} */
    function allocate(page){const occupied=new Map(nodes.filter(n=>n.slot>=0).map(n=>[n.slot,n]));for(let i=0;i<slots;i++)if(!occupied.has(i))return i;
        const protectedSlots=new Set(nodes.filter(p=>p.slot>=0&&desired.has(p.id)).map(p=>p.slot));
        const candidates=[...occupied.values()].filter(n=>!protectedSlots.has(n.slot)).sort((a,b)=>a.used-b.used);const victim=candidates[0];if(!victim)return -1;
        const slot=victim.slot;for(const owner of nodes)if(owner.slot===slot){owner.slot=-1;owner.data=null;}evicted++;return slot;}
    function pump(){if(disposed)return;
        for(const worker of workers){if(worker.busy!==null)continue;const work=[...queue.values()].sort((a,b)=>b.priority-a.priority||a.page.level-b.page.level)[0];if(!work)break;
            queue.delete(work.page.id);const id=++serial;worker.busy=id;jobs.set(id,{page:work.page,epoch:work.page.epoch,priority:work.priority});started++;
            const key=work.page.epoch,known=worker.keys.includes(key);if(!known){worker.keys.push(key);if(worker.keys.length>2)worker.keys.shift();}
            worker.worker.postMessage({id,key,...(known?{}:{recipe:work.recipe}),bounds:work.page.bounds});}
    }
    /** @param {Page} page @param {number} priority */
    function request(page,priority){page.used=clock;if(page.data||page.empty||page.pending||failures.get(page.id)?.epoch===page.epoch)return;const recipe=recipes.get(page.key);if(!recipe)return;
        page.pending=true;queue.set(page.id,{page,recipe:recipe.recipe,priority});pump();}
    // Start the next module worker only after its predecessor has evaluated its
    // imports. Concurrent same-URL starts fail before evaluation in affected
    // Firefox profiles. Density jobs still run concurrently once the pool boots.
    function init(){if(disposed||restartTimer!==null||workers.length>=workerLimit||workers.some(entry=>!entry.ready))return;
        const workerURL=new URL('./producerWorker.js',import.meta.url).href;
        const worker=new Worker(workerURL,{type:'module'}),entry={worker,busy:/** @type {number|null} */(null),keys:/** @type {number[]} */([]),ready:false};workers.push(entry);
        const workerIndex=nextWorker++,attempt=startupRestarts,createdAt=performance.now();let booted=false,responded=false;
        /** @param {string} type @param {Record<string,unknown>} [details] */
        const workerTrace=(type,details={})=>trace(type,workerIndex,workerURL,details,attempt);
        workerTrace('created',{stack:new Error('Worker creation').stack??''});
        worker.onmessage=event=>{if(disposed||!workers.includes(entry))return;
            if(event.data.type==='ready'){booted=true;entry.ready=true;workerTrace('ready',{workerURL:event.data.url});init();pump();return;}
            if(!responded){responded=true;entry.ready=true;workerTrace('first-response',{booted,ageMs:performance.now()-createdAt,error:event.data.error??''});init();}
            const {id,result,milliseconds}=event.data,job=jobs.get(id);jobs.delete(id);entry.busy=null;
            if(job){const {page,epoch}=job;page.pending=false;const recipe=recipes.get(page.key);
                if(!recipe||epoch!==recipe.epoch){cancelled++;}else if(event.data.error){failures.set(page.id,{epoch,message:event.data.error});}else{
                    producerMilliseconds+=milliseconds;
                    if(page.level===0)recipe.moments={...result,data:new Float32Array(0)};
                    // Zero sampled density is not proof of empty procedural support.
                    page.empty=false;
                    const slot=desired.has(page.id)?allocate(page):-1;
                    if(page.empty||slot>=0){page.slot=slot;page.data=result;published++;options.produced?.(page);}else page.pending=false;
                }changed();}pump();};
        worker.onerror=event=>{
            if(disposed||!workers.includes(entry))return;
            workerTrace('error',{booted,responded,ageMs:performance.now()-createdAt,eventType:event.type??'',eventClass:event.constructor?.name??'',message:event.message??'',filename:event.filename??'',line:event.lineno??0,column:event.colno??0,error:event.error?String(event.error):'',trusted:event.isTrusted??false,job:entry.busy});
            // Module-worker load failures can arrive as an opaque Event without
            // a message (notably in Firefox). Never silently blacklist the page.
            const message=event.message?.trim()||(event.error?String(event.error):`Galaxy density worker could not load or execute producerWorker.js (${workerURL}). Check the browser console for the failed module request.`);
            const job=entry.busy===null?null:jobs.get(entry.busy);
            if(entry.busy!==null)jobs.delete(entry.busy);
            if(job)job.page.pending=false;
            worker.terminate();workers.splice(workers.indexOf(entry),1);
            // Replace only the failed worker, once. Healthy workers keep their
            // jobs and recipe caches, and may take over the interrupted page.
            if(!responded&&startupRestarts===0){
                startupRestarts++;error=workers.length?'':`Retrying galaxy density worker: ${message}`;
                restartTimer=setTimeout(()=>{
                    restartTimer=null;if(disposed)return;
                    error='';trace('restart',-1,workerURL);init();
                    changed();pump();
                },100);
            }else{
                workerLimit--;
                if(!workers.length){
                    error=message;
                    if(job)failures.set(job.page.id,{epoch:job.epoch,message});
                    for(const work of queue.values()){work.page.pending=false;failures.set(work.page.id,{epoch:work.page.epoch,message});}queue.clear();
                }
            }
            if(job&&workerLimit>0&&nodes[job.page.id]===job.page&&job.page.epoch===job.epoch&&recipes.get(job.page.key)?.epoch===job.epoch)request(job.page,job.priority);
            changed();pump();
        };}
    return {
        nodes,recipes,
        beginFrame(){clock++;},
        /** @param {object} view */beginPlan(view){planning=new Map();plans.set(view,planning);},
        endPlan(){planning=null;const priorities=new Map();for(const plan of plans.values())for(const [id,priority] of plan)priorities.set(id,Math.max(priority,priorities.get(id)??-Infinity));
            desired=new Set([...priorities].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,slots).map(([id])=>id));
            for(const [id,work] of queue)if(!desired.has(id)&&recipes.get(work.page.key)?.moments){queue.delete(id);work.page.pending=false;}
            for(const id of desired){const page=nodes[id];if(page?.key)request(page,priorities.get(id)??0);}pump();},
        /** @param {object} view */removePlan(view){plans.delete(view);},
        /** @param {string} key @param {import('./operators.js').Recipe} recipe @param {import('./spatial.js').Bounds} bounds */
        register(key,recipe,bounds){init();const existing=recipes.get(key);if(existing)return existing.root;let root=nodes.findIndex(n=>!n.key);if(root<0)root=nodes.length;if(root>=maxNodes)throw Error('Galaxy page metadata budget exhausted.');recipes.set(key,{recipe,root,epoch:++generation,moments:null});make(key,cacheDomain(bounds),0,root);return root;},
        /** Reuse unaffected pages when a non-shared recipe changes. Intersecting
         * old/new support and every ancestor are regenerated from the full recipe,
         * never by subtracting a clamped or previously painted voxel value.
         * @param {string} oldKey @param {string} newKey @param {import('./operators.js').Recipe} recipe
         * @param {import('./spatial.js').Bounds} dirty @param {import('./spatial.js').Bounds} support */
        revise(oldKey,newKey,recipe,dirty,support){const previous=recipes.get(oldKey);if(!previous||recipes.has(newKey))return false;const root=nodes[previous.root];
            if(support.min.some((n,i)=>n<root.bounds.min[i]||support.max[i]>root.bounds.max[i]))return false;
            previous.epoch=++generation;recipes.delete(oldKey);recipes.set(newKey,{recipe,root:previous.root,epoch:previous.epoch,moments:null});
            for(const page of nodes)if(page.key===oldKey){page.key=newKey;page.epoch=previous.epoch;
                if(affected(page,dirty)){page.data=null;page.slot=-1;page.empty=false;const queued=queue.delete(page.id);if(queued)page.pending=false;}}
            changed();return true;},
        /** Copy-on-write keeps other instances of a shared recipe unchanged. Clean
         * pages alias the same physical slot; dirty pages get new ownership.
         * @param {string} oldKey @param {string} newKey @param {import('./operators.js').Recipe} recipe
         * @param {import('./spatial.js').Bounds} dirty @param {import('./spatial.js').Bounds} support */
        fork(oldKey,newKey,recipe,dirty,support){const old=recipes.get(oldKey);if(!old||recipes.has(newKey))return false;const root=nodes[old.root];
            if(support.min.some((n,i)=>n<root.bounds.min[i]||support.max[i]>root.bounds.max[i])||nodes.length+nodes.filter(n=>n.key===oldKey).length>maxNodes)return false;
            const newRoot=nodes.length;recipes.set(newKey,{recipe,root:newRoot,epoch:++generation,moments:null});
            /** @param {Page} source @param {number} id */
            function clone(source,id){const page=make(newKey,source.bounds,source.level,id);if(!affected(source,dirty)){page.data=source.data;page.slot=source.slot;}
                if(source.children>=0){page.children=nodes.length;for(let i=0;i<8;i++)make(newKey,childBounds(source.bounds,i),source.level+1);for(let i=0;i<8;i++)clone(nodes[source.children+i],page.children+i);}}
            clone(root,newRoot);changed();return true;},
        /** @param {number} id @param {number} [priority] */
        request(id,priority=0){init();const page=nodes[id];if(page){if(planning)planning.set(id,Math.max(priority,planning.get(id)??-Infinity));else{desired.add(id);request(page,priority);}}},
        /** Unresolved sources retain moments without pinning a full density page.
         * @param {number} id */
        moment(id){const page=nodes[id];if(page&&!recipes.get(page.key)?.moments)request(page,50);},
        /** @param {number} id */
        split(id){const page=nodes[id];if(page.children>=0)return page.children;
            const root=nodes[recipes.get(page.key)?.root??id].bounds;
            if(page.bounds.min.some((n,i)=>{const hi=page.bounds.max[i],middle=(n+hi)/2,extent=root.max[i]-root.min[i],lo=Math.fround((n-root.min[i])/extent),upper=Math.fround((hi-root.min[i])/extent),mid=Math.fround((lo+upper)/2);return middle<=n||middle>=hi||mid<=lo||mid>=upper;}))return -1;
            let first=-1;for(let start=0;start+7<nodes.length;start++){if(nodes.slice(start,start+8).every(n=>!n.key)){first=start;break;}}
            if(first<0&&nodes.length+8>maxNodes){for(const parent of nodes){if(parent.children<0)continue;const children=nodes.slice(parent.children,parent.children+8);
                    if(children.every(n=>n.children<0&&!n.pending&&!desired.has(n.id)&&n.used<clock-2)){first=parent.children;parent.children=-1;for(const child of children){child.key='';child.slot=-1;child.data=null;}break;}}if(first<0)return -1;}
            page.children=first<0?nodes.length:first;for(let i=0;i<8;i++)make(page.key,childBounds(page.bounds,i),page.level+1,page.children+i);changed();return page.children;},
        /** @param {number} id @param {number} priority */
        touch(id,priority){const page=nodes[id];if(page){page.used=clock;if(planning)planning.set(id,Math.max(priority,planning.get(id)??-Infinity));else request(page,priority);}},
        /** Cancel queued and in-flight ownership; old worker completions cannot publish.
         * @param {Set<string>} retained */
        retain(retained){for(const [key,recipe] of recipes)if(!retained.has(key)){recipe.epoch=++generation;recipes.delete(key);for(const page of nodes)if(page.key===key){page.key='';page.data=null;page.slot=-1;page.children=-1;page.empty=false;page.epoch=-1;queue.delete(page.id);for(const plan of plans.values())plan.delete(page.id);desired.delete(page.id);}}},
        error:errorMessage,
        stats:()=>({slots,resident:new Set(nodes.filter(n=>n.slot>=0).map(n=>n.slot)).size,pageReferences:nodes.filter(n=>n.slot>=0).length,nodes:nodes.length,queued:queue.size,inFlight:jobs.size,started,published,cancelled,evicted,producerMilliseconds,startupRestarts,workerStartup:workerStartup.map(event=>({...event,details:{...event.details}})),error:errorMessage()}),
            dispose(){disposed=true;if(restartTimer!==null)clearTimeout(restartTimer);restartTimer=null;for(const entry of workers)entry.worker.terminate();workers.length=0;queue.clear();jobs.clear();failures.clear();nodes.length=0;recipes.clear();plans.clear();desired.clear();}
    };
}
