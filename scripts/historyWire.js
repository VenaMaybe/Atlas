// @ts-check
import {validateProject} from './projectData.js';
/** @typedef {import('../libraries/blender-workspace/types').Json} Json */
/** @typedef {{path:(string|number)[],before?:Json,after?:Json}} Change */
/** @typedef {{label:string,before:import('./projectData.js').Project,after:import('./projectData.js').Project,beforeIds:string[],afterIds:string[],mergeKey:string|undefined}} HistoryEntry */
/** @typedef {{label:string,changes:Change[],beforeIds:string[],afterIds:string[],mergeKey?:string}} WireEntry */
/** @typedef {{past:WireEntry[],future:WireEntry[]}} HistoryWire */
/** Minimal JSON changes keep repeated unmodified recipes out of transport history.
 * @param {Json} before @param {Json} after */
export function jsonChanges(before,after){
 /** @type {Change[]} */const changes=[];
 /** @param {Json|undefined} a @param {Json|undefined} b @param {(string|number)[]} path */
 function visit(a,b,path){if(JSON.stringify(a)===JSON.stringify(b))return;
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)){if(Array.isArray(a)&&Array.isArray(b)){for(let i=0;i<Math.min(a.length,b.length);i++)visit(a[i],b[i],[...path,i]);for(let i=a.length-1;i>=b.length;i--)visit(a[i],undefined,[...path,i]);for(let i=a.length;i<b.length;i++)visit(undefined,b[i],[...path,i]);}else{for(const key of new Set([...Object.keys(a),...Object.keys(b)]))visit(/** @type {Record<string,Json>} */(a)[key],/** @type {Record<string,Json>} */(b)[key],[...path,key]);}}
  else changes.push({path,...(a===undefined?{}:{before:structuredClone(a)}),...(b===undefined?{}:{after:structuredClone(b)})});
 }visit(before,after,[]);return changes;
}
/** @param {import('./projectData.js').Project} snapshot @param {Change[]} changes @param {boolean} forward */
export function applyChanges(snapshot,changes,forward){let result=/** @type {Json} */(structuredClone(snapshot));const ordered=forward?changes:[...changes].reverse();
 for(const change of ordered){if(!Array.isArray(change.path)||change.path.some(k=>typeof k!=='string'&&!(Number.isInteger(k)&&k>=0)||['__proto__','prototype','constructor'].includes(String(k))))throw Error('Invalid shared history path.');const field=forward?'after':'before',exists=Object.hasOwn(change,field),value=change[field];if(!change.path.length){if(!exists)throw Error('Invalid shared history root.');result=/** @type {Json} */(structuredClone(value));continue;}
  let owner=/** @type {Record<string,Json>|Json[]} */(result);for(const part of change.path.slice(0,-1)){owner=/** @type {Record<string,Json>|Json[]} */(/** @type {Record<string,Json>} */(owner)[part]);if(!owner||typeof owner!=='object')throw Error('Invalid shared history parent.');}const key=change.path.at(-1);if(key===undefined)throw Error('Invalid shared history key.');
  if(Array.isArray(owner)){if(typeof key!=='number'||key>owner.length)throw Error('Invalid shared array edit.');if(exists)owner[key]=/** @type {Json} */(structuredClone(value));else owner.splice(key,1);}else if(exists)owner[key]=/** @type {Json} */(structuredClone(value));else delete owner[key];
 }return validateProject(result);
}
/** @type {WeakMap<HistoryEntry,{after:import('./projectData.js').Project,value:WireEntry}>} */const cached=new WeakMap();
/** @param {HistoryEntry[]} past @param {HistoryEntry[]} future @returns {HistoryWire} */
export function packHistory(past,future){
 /** @param {HistoryEntry} e */function pack(e){const found=cached.get(e);if(found?.after===e.after)return found.value;const value={label:e.label,changes:jsonChanges(/** @type {Json} */(e.before),/** @type {Json} */(e.after)),beforeIds:e.beforeIds,afterIds:e.afterIds,...(e.mergeKey?{mergeKey:e.mergeKey}:{})};cached.set(e,{after:e.after,value});return value;}return {past:past.map(pack),future:future.map(pack)};}
/** Decode and validate everything before replacing an active history.
 * @param {import('./projectData.js').Project} project @param {HistoryWire} wire */
export function unpackHistory(project,wire){if(!wire||!Array.isArray(wire.past)||!Array.isArray(wire.future)||wire.past.length+wire.future.length>50)throw Error('Invalid shared history.');
 /** @param {WireEntry[]} source @param {boolean} past */
 function decode(source,past){/** @type {HistoryEntry[]} */const entries=[];let cursor=project;for(let i=source.length-1;i>=0;i--){const entry=source[i];if(typeof entry.label!=='string'||!Array.isArray(entry.changes)||![entry.beforeIds,entry.afterIds].every(ids=>Array.isArray(ids)&&ids.every(id=>typeof id==='string')))throw Error('Invalid shared history entry.');const other=applyChanges(cursor,entry.changes,!past);entries[i]={label:entry.label,before:past?other:cursor,after:past?cursor:other,beforeIds:[...entry.beforeIds],afterIds:[...entry.afterIds],mergeKey:entry.mergeKey};cursor=other;}return entries;}
 return {past:decode(wire.past,true),future:decode(wire.future,false)};
}
