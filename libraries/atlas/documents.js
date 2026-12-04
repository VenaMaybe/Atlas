// @ts-check
import { parseDocument, stringify, isScalar } from 'yaml';
/** @typedef {Record<string,unknown>} RecordValue */
/** @param {unknown} v @returns {v is RecordValue} */
function record(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
/** Mapping order is authoring syntax, not a value change. @param {unknown} a @param {unknown} b @returns {boolean} */
export function same(a,b){
    if(Object.is(a,b))return true;
    if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
    if(record(a)&&record(b)){const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&same(a[key],b[key]));}
    return false;
}
/** Strict, bounded data parsing; errors include YAML line/column. @param {string} text */
export function parseSource(text){
    if(text.length>1000000)throw Error('Document exceeds 1 MB.');
    const doc=parseDocument(text,{uniqueKeys:true});
    if(doc.errors.length)throw doc.errors[0];
    const value=doc.toJS({maxAliasCount:32});
    if(!record(value))throw Error('Document must be a mapping.');
    return value;
}
/** Patch only changed paths. Existing scalar nodes retain inline comments and quoting.
 * Arrays are atomic; no sequence element is matched by an unstable index.
 * @param {string} source @param {unknown} before @param {unknown} after */
export function patchSource(source,before,after){
    const doc=parseDocument(source);if(doc.errors.length)throw doc.errors[0];
    /** @param {unknown} a @param {unknown} b @param {string[]} path */
    function patch(a,b,path){
        if(same(a,b))return;
        if(record(a)&&record(b)){for(const key of new Set([...Object.keys(a),...Object.keys(b)]))patch(a[key],b[key],[...path,key]);return;}
        if(b===undefined){doc.deleteIn(path);return;}
        const node=doc.getIn(path,true);
        if(isScalar(node)&&!record(b)&&!Array.isArray(b))node.value=b;
        else doc.setIn(path,b);
    }
    patch(before,after,[]);return doc.toString({lineWidth:0});
}
/** Three-way merge by leaf path; lists are atomic and deletions conflict with descendant changes.
 * @param {unknown} base @param {unknown} local @param {unknown} remote @param {string} [path] @returns {unknown} */
export function mergeValues(base,local,remote,path='$'){
    if(same(local,base))return structuredClone(remote);
    if(same(remote,base)||same(local,remote))return structuredClone(local);
    if(record(base)&&record(local)&&record(remote)){
        /** @type {RecordValue} */const result={};
        for(const key of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])){
            if(['__proto__','constructor','prototype'].includes(key))throw Error('Unsafe document key.');
            const value=mergeValues(base[key],local[key],remote[key],`${path}.${key}`);if(value!==undefined)result[key]=value;
        }return result;
    }
    throw Error(`Conflict at ${path}. Keep your draft or reload the committed document.`);
}
/** @param {unknown} value */
export function sourceFor(value){return stringify(value,{lineWidth:0});}
/** @param {string} source */
export function formatSource(source){parseSource(source);return parseDocument(source).toString({lineWidth:0});}
