// @ts-check
import { produceBrick } from './producer.js';
/** The worker keeps at most two immutable recipes; page jobs send only their key
 * once registered. A large world composition is not cloned for every brick. */
/** @type {Map<number,import('./operators.js').Recipe>} */const recipes=new Map();
/** @type {DedicatedWorkerGlobalScope} */const scope=/** @type {any} */(globalThis);
// Module worker: source data is structured-cloned, output ownership is transferred.
scope.onmessage=/** @param {MessageEvent<{id:number,key:number,bounds:import('./spatial.js').Bounds,recipe?:import('./operators.js').Recipe}>} event */event=>{
    const {id,key,bounds}=event.data;if(event.data.recipe){recipes.set(key,event.data.recipe);while(recipes.size>2)recipes.delete(/** @type {number} */(recipes.keys().next().value));}
    const recipe=recipes.get(key);
    try{if(!recipe)throw Error('Unknown producer recipe generation.');const started=performance.now(),result=produceBrick(recipe,bounds);scope.postMessage({id,result,milliseconds:performance.now()-started},[result.data.buffer]);}
    catch(error){scope.postMessage({id,error:String(error)});}
};
// This is emitted only after the complete static import graph has loaded and
// evaluated. It distinguishes startup/load failure from a failing density job.
scope.postMessage({type:'ready',url:scope.location.href});
