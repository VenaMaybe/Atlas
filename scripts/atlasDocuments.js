// @ts-check
import {densityOf} from './densityOwnership.js';
import { compileAtlas, builtInStyleIds, validateAtlas } from '../libraries/atlas/styles.js';
import { compatibilityMaterial, validateMaterial } from '../libraries/atlas/materials.js';
import {parseDocument,isScalar,isMap} from 'yaml';
import { same, parseSource, sourceFor, patchSource, mergeValues, formatSource } from '../libraries/atlas/documents.js';
import {activeAssetKey,assetState,createAsset,insertAsset,activateAsset,removeAsset} from '../libraries/atlas/assets.js';
import {addReferencePreset} from '../libraries/atlas/presets.js';
import {isGalaxyDocument,readGalaxyDocument,patchGalaxyDocument} from './galaxyDocumentData.js';
import {galaxyChildren,parseGalaxyTarget} from './galaxyTargets.js';

/** @typedef {Record<string,unknown>} Value */
/** @param {string} key */
function identity(key){const split=key.indexOf(':');return {kind:key.slice(0,split),id:key.slice(split+1)};}
/** Validate the entire checkpoint before changing any document or project. @param {unknown} value */
export function validateAtlasDrafts(value){
    if(!Array.isArray(value)||value.length>2048)throw Error('Invalid atlas draft checkpoint.');
    for(const draft of value)if(!draft||typeof draft.target!=='string'||draft.target.length>512||!/^(style|material|entity|galaxy|galaxyPart):.+/.test(draft.target)||typeof draft.text!=='string'||draft.text.length>1000000||typeof draft.baseSource!=='string'||draft.baseSource.length>1000000||!draft.base||typeof draft.base!=='object'||Array.isArray(draft.base))throw Error('Invalid atlas draft.');
    return /** @type {{target:string,text:string,base:Value,baseSource:string}[]} */(value);
}
/** Shared target documents. Windows own only a target key and a follow-selection flag.
 * @param {Pick<ReturnType<import('./mapScene.js').createMapScene>,'store'|'history'|'commands'|'atlasPresentation'>} session */
export function createAtlasDocuments({store,history,commands,atlasPresentation}){
    /** @type {Map<string,ReturnType<typeof createDocument>>} */const documents=new Map();
    /** @type {Set<()=>void>} */const listeners=new Set();
    /** @type {{target:string,text:string,base:Value,baseSource:string}[]} */let recovered=[];
    let applying='',previewTarget='',receiving=false,replaying=false;
    /** @type {Set<string>} */let applyingTargets=new Set();
    /** @type {import('./projectData.js').Project} */let committed=store.getSnapshot();
    function notify(){for(const listener of listeners)listener();}
    /** @param {string} key @param {import('./projectData.js').Project} [project] @returns {Value|null} */
    function read(key,project=store.getSnapshot()){
        if(isGalaxyDocument(key))return readGalaxyDocument(project,key);
        const {kind,id}=identity(key),atlas=project.atlas;
        if(kind==='style'){
            if(builtInStyleIds.includes(id))return {schemaVersion:1,id,name:id==='builtin:atlas'?'Atlas':'Compatibility',extends:null,variants:{dark:{palette:compileAtlas({...atlas,activeStyleId:id},'dark').palette},light:{palette:compileAtlas({...atlas,activeStyleId:id},'light').palette}}};
            const style=atlas.styles.find(s=>s.id===id);return style?{schemaVersion:1,...style}:null;
        }
        if(kind==='material'){const material=id===compatibilityMaterial.id?compatibilityMaterial:atlas.materials?.find(m=>m.id===id);return material?{schemaVersion:1,...material}:null;}
        if(kind==='entity'&&[...project.celestialObjects,...project.celestialGroups].some(e=>e.id===id))return {schemaVersion:1,...(atlas.entityOverrides.find(e=>e.entityId===id)??{entityId:id,names:{}})};
        return null;
    }
    /** @param {string} key @param {Value} value @returns {import('../libraries/atlas/styles.js').Atlas} */
    function withValue(key,value){
        const project=store.getSnapshot(),atlas=project.atlas,{kind,id}=identity(key);
        if(isGalaxyDocument(key)){patchGalaxyDocument(project,key,value);return atlas;}
        if(!read(key,project))throw Error('Target was deleted. Export the draft or create a new asset from it.');
        if(id.startsWith('builtin:'))throw Error('Built-in assets are read-only. Duplicate to edit.');
        if(value.schemaVersion!==1)throw Error('schemaVersion must be 1.');
        const {schemaVersion,...body}=value;
        if(kind==='style'){
            if(body.id!==id)throw Error('Style identity is immutable; duplicate to create another asset.');
            atlas.styles=atlas.styles.map(s=>s.id===id?/** @type {import('../libraries/atlas/styles.js').Style} */(body):s);
        }else if(kind==='material'){
            if(body.id!==id)throw Error('Material identity is immutable.');
            atlas.materials=atlas.materials?.map(m=>m.id===id?/** @type {import('../libraries/atlas/materials.js').Material} */(body):m);
        }else if(kind==='entity'){
            if(body.entityId!==id||Object.keys(body).some(k=>!['entityId','names','label','symbol','typography','metadata'].includes(k)))throw Error('Object presentation accepts entityId, names, label, symbol, typography and metadata.');
            atlas.entityOverrides=atlas.entityOverrides.filter(e=>e.entityId!==id);
            atlas.entityOverrides.push(/** @type {import('../libraries/atlas/styles.js').EntityOverride} */(body));
        }else throw Error('Unsupported document target.');
        const entities=[...project.celestialGroups,...project.celestialObjects];
        return validateAtlas(atlas,new Set(entities.map(e=>e.id)),new Map(entities.map(e=>[e.id,e.kind==='celestialGroup'?'celestialGroup':e.type])));
    }
    /** Authored sources are advisory; validated typed records remain authoritative.
     * @param {string} key @param {Value} value @param {import('./projectData.js').Project} [project] */
    function source(key,value,project=store.getSnapshot()){
        const text=project.atlas.sources?.[key];
        if(text)try{
            const authored=parseSource(text);if(same(authored,value))return text;
            if(isGalaxyDocument(key))return patchSource(text,authored,value);
            if(identity(key).kind==='material'){
                const {schemaVersion,...body}=authored;
                if(schemaVersion===1&&same({schemaVersion:1,...validateMaterial(body)},value))return materialSource(text,authored,value);
            }
        }catch{/* Stale imported source cannot override the validated model. */}
        return sourceFor(value);
    }
    /** @param {string} target */
    function createDocument(target){
        let base=read(target),baseSource=base?source(target,base):'',text=baseSource,dirty=false,status=base?'Document is up to date.':'Target was deleted.',revision=0;
        let timer=/** @type {ReturnType<typeof setTimeout>|undefined} */(undefined),owner='',previewBase='';
        let editBatch=0,lastEdit=0,pendingMergeKey=/** @type {string|undefined} */(undefined);
        /** @type {{message:string}[]} */let diagnostics=[];
        /** @type {Set<()=>void>} */const subscribers=new Set();
        function emit(){for(const listener of subscribers)listener();notify();}
        function refresh(){
            const value=read(target);const next=value?source(target,value):'';
            if(same(base,value)&&baseSource===next)return;
            revision++;
            if(dirty||owner){status=value?'Target changed; apply will check your draft for conflicts.':'Target was deleted; your draft is retained.';emit();return;}
            base=value;baseSource=next;text=next;status=value?'Document is up to date.':'Target was deleted.';emit();
        }
        function cancelPreview(){if(!owner)return;owner='';text=previewBase;previewBase='';previewTarget='';status='Document is up to date.';atlasPresentation.preview(null);refresh();emit();}
        function reload(){clearTimeout(timer);cancelPreview();base=read(target);baseSource=base?source(target,base):'';text=baseSource;dirty=false;diagnostics=[];status=base?'Document is up to date.':'Target was deleted.';emit();}
        /** @param {string} next @param {string} [mergeKey] */
        function changeText(next,mergeKey){
            if(owner)throw Error('Apply or cancel the options preview before typing YAML for this target.');
            if(identity(target).id.startsWith('builtin:'))throw Error('Duplicate this built-in asset to edit it.');
            if(Date.now()-lastEdit>1500)editBatch++;lastEdit=Date.now();pendingMergeKey=mergeKey??`atlas-yaml:${target}:${editBatch}`;
            text=next;dirty=true;diagnostics=[];status='Editing…';clearTimeout(timer);timer=setTimeout(flush,350);emit();
        }
        function flush(){
            clearTimeout(timer);
            if(owner){status='Apply or cancel the options preview first.';emit();return false;}
            if(!dirty)return true;
            try{
                const current=read(target);if(!base||!current)throw Error('Target was deleted; draft retained. Export it before reloading.');
                const local=parseSource(text),remoteSource=source(target,current);
                let merged=local,nextText=text;
                if(!same(base,current)||baseSource!==remoteSource){
                    merged=/** @type {Value} */(mergeValues(base,local,current));
                    // Keep the side with authored comment/format edits. If both
                    // sources changed beyond their values, require a human choice.
                    if(baseSource===remoteSource||patchSource(baseSource,base,current)===remoteSource)nextText=patchSource(text,local,merged);
                    else if(patchSource(baseSource,base,local)===text)nextText=patchSource(remoteSource,current,merged);
                    else throw Error('Conflict: both sources changed comments or formatting. Export your draft, then reload and reapply it.');
                }
                const atlas=withValue(target,merged);atlas.sources={...atlas.sources,[target]:nextText};
                applying=target;
                try{if(isGalaxyDocument(target)){const project=patchGalaxyDocument(store.getSnapshot(),target,merged);project.atlas=atlas;commands.editDocumentProject(project,pendingMergeKey);}else commands.editAtlas(atlas,pendingMergeKey);}finally{applying='';}
                dirty=false;base=read(target);baseSource=base?source(target,base):'';text=baseSource;revision++;status='Document is up to date.';emit();return true;
            }catch(error){status=error instanceof Error?error.message:String(error);diagnostics=[{message:status}];emit();return false;}
        }
        /** @param {string[]} path @param {unknown} value */
        function patched(path,value){
            if(path.some(p=>['__proto__','constructor','prototype'].includes(p)))throw Error('Unsafe property path.');
            const before=parseSource(text),doc=parseSource(text);let node=doc;
            for(const key of path.slice(0,-1)){if(!node[key]||typeof node[key]!=='object'||Array.isArray(node[key]))node[key]={};node=/** @type {Value} */(node[key]);}
            const key=path.at(-1);if(!key||['id','entityId','schemaVersion'].includes(path[0]))throw Error('This property cannot be patched.');
            if(value===undefined)delete node[key];else node[key]=value;
            withValue(target,doc);return patchSource(text,before,doc);
        }
        return {
            target,refresh,flush,reload,cancelPreview,
            isHistoryReplay:()=>replaying,
            getState:()=>({target,schemaVersion:1,baseRevision:revision,text,status,diagnostics:structuredClone(diagnostics),dirty,preview:!!owner,previewOwner:owner,missing:!read(target),readOnly:identity(target).id.startsWith('builtin:'),value:base?structuredClone(base):null}),
            changeText,
            /** @param {string[]} path @param {unknown} value @param {string} [mergeKey] */
            patch(path,value,mergeKey){if(owner)throw Error('Finish the existing preview before editing this document.');if(dirty&&!flush())throw Error('Fix or reload the invalid YAML draft before editing its settings.');changeText(patched(path,value),mergeKey??`atlas-patch:${target}:${crypto.randomUUID()}`);return flush();},
            /** @param {string} token @param {string[]} path @param {unknown} value */
            preview(token,path,value){
                if(isGalaxyDocument(target))throw Error('Galaxy gestures preview through the shared interaction controllers. Form and YAML edits are live.');
                if(dirty||owner&&owner!==token)throw Error('Apply or discard this target’s draft before previewing options.');
                if(previewTarget&&previewTarget!==target)throw Error('Apply or cancel the other material/style preview first.');
                const next=patched(path,value),atlas=withValue(target,parseSource(next));
                if(!owner)previewBase=text;
                owner=token;previewTarget=target;text=next;status='Preview — Apply to save, or Cancel.';atlasPresentation.preview(atlas);emit();
            },
            /** @param {string} token */
            commitPreview(token){if(owner!==token)throw Error('This preview belongs to another options window.');owner='';previewTarget='';atlasPresentation.preview(null);dirty=true;pendingMergeKey=undefined;return flush();},
            /** @param {string} token */cancelOwnedPreview(token){if(owner===token)cancelPreview();},
            rebasePreview(){if(owner)try{atlasPresentation.preview(withValue(target,parseSource(text)));}catch(error){owner='';previewTarget='';dirty=true;status=String(error);atlasPresentation.preview(null);emit();}},
            format(){if(dirty&&!flush())return false;if(owner)throw Error('Apply or cancel the preview first.');changeText(formatSource(text));return flush();},
            exportDraft:()=>(dirty||owner)&&base?{target,text,base:structuredClone(base),baseSource}:null,
            /** @param {{text:string,base:Value,baseSource:string}} draft */restoreDraft(draft){clearTimeout(timer);cancelPreview();text=draft.text;base=draft.base;baseSource=draft.baseSource;dirty=true;diagnostics=[];status='Recovered YAML draft — syncing.';try{withValue(target,parseSource(text));timer=setTimeout(flush,350);}catch(error){status='Recovered YAML draft — '+String(error);diagnostics=[{message:status}];}emit();},
            /** @param {()=>void} listener */subscribe(listener){subscribers.add(listener);return ()=>{subscribers.delete(listener);};},
            dispose(){clearTimeout(timer);cancelPreview();subscribers.clear();}
        };
    }
    /** @param {string} target */
    function get(target){let doc=documents.get(target);if(!doc){doc=createDocument(target);documents.set(target,doc);}return doc;}
    function checkpoint(){return [...documents.values()].flatMap(doc=>{const draft=doc.exportDraft();return draft?[draft]:[];});}
    const unsubscribeCommit=history.beforeCommit(()=>{
        for(const [key,doc]of documents){const state=doc.getState();if(key===applying||applyingTargets.has(key)||(!state.dirty&&!state.preview))continue;
            if(!same(read(key,committed),read(key))||committed.atlas.sources?.[key]!==store.getSnapshot().atlas.sources?.[key])throw Error(`Finish the draft for ${key} before overwriting that target.`);
        }
    });
    const unsubscribeHistory=history.subscribe(()=>{replaying=['undo','redo'].includes(history.getDomain());try{committed=store.getSnapshot();for(const [key,doc]of documents){if(applyingTargets.has(key))continue;doc.refresh();doc.rebasePreview();}notify();}finally{replaying=false;}});
    const unsubscribeAction=history.beforeAction(()=>{
        if(receiving||!['undo','redo'].includes(history.getDomain()))return;
        const pending=[...documents].filter(([,doc])=>doc.getState().dirty||doc.getState().preview);
        if(!pending.length)return;const next=history.getReplaySnapshot();if(!next)return;
        const current=store.getSnapshot();
        for(const [key]of pending)if(!same(read(key,current),read(key,next))||current.atlas.sources?.[key]!==next.atlas.sources?.[key])
            throw Error(`Finish or reload the draft for ${key} before ${history.getDomain()}; that action changes this document.`);
    });
    const unsubscribeStore=store.subscribe(change=>{
        if(change.type==='project-replaced'){
            recovered.push(...checkpoint());for(const doc of documents.values())doc.reload();previewTarget='';atlasPresentation.preview(null);committed=store.getSnapshot();notify();
        }
    });
    return {
        get,read,
        list(){const p=store.getSnapshot();return [{key:'scene',name:'Scene outline'},...builtInStyleIds.map(id=>({key:'style:'+id,name:id==='builtin:atlas'?'Atlas (built-in)':'Compatibility (built-in)'})),...p.atlas.styles.map(s=>({key:'style:'+s.id,name:s.name})),{key:'material:'+compatibilityMaterial.id,name:compatibilityMaterial.name+' (built-in)'},...(p.atlas.materials??[]).map(m=>({key:'material:'+m.id,name:m.name})),...([...p.celestialObjects,...p.celestialGroups].map(e=>({key:'entity:'+e.id,name:e.name+' — presentation'}))),...p.celestialObjects.filter(o=>o.density).map(o=>({key:'galaxyPart:'+o.id,name:o.name+' density'})),...p.celestialGroups.filter(g=>densityOf(g)).flatMap(g=>[{key:'galaxy:'+g.id,name:g.name+' — density field'},...galaxyChildren(p,g.id).map(c=>({key:'galaxyPart:'+c.id,name:g.name+' / '+c.name}))])];},
        /** @param {string} id */selectionTarget:id=>parseGalaxyTarget(id)||store.getCelestialObjects().some(o=>o.id===id&&o.density)?'galaxyPart:'+id:'entity:'+id,
        /** Shared asset lifecycle; storage and dependency policy live in the atlas library. */
        /** @param {string} key */
        assetState(key){return assetState(store.getSnapshot().atlas,key);},
        /** Explicit opt-in art direction: retain old assets and publish the pair atomically. */
        createReferencePreset(){
            const result=addReferencePreset(store.getSnapshot().atlas,crypto.randomUUID(),crypto.randomUUID());
            commands.editAtlas(result.atlas);return result.target;
        },
        /** Create an independent asset and deliberately reference it as active. @param {'style'|'material'} kind @param {string} [from] @param {boolean} [duplicate] */
        create(kind,from,duplicate=false){
            const atlas=store.getSnapshot().atlas,originKey=from??activeAssetKey(atlas,kind),origin=read(originKey);if(!origin)throw Error('Missing source asset.');
            const {schemaVersion,...value}=origin,id=crypto.randomUUID(),next=createAsset(atlas,kind,/** @type {import('../libraries/atlas/assets.js').Asset} */(value),id,duplicate);
            if(duplicate&&from)atlas.sources={...atlas.sources,[`${kind}:${id}`]:patchSource(source(from,origin),origin,{schemaVersion:1,...next})};
            commands.editAtlas(atlas);return `${kind}:${id}`;
        },
        /** @param {string} key */activate(key){const atlas=store.getSnapshot().atlas;activateAsset(atlas,key);commands.editAtlas(atlas);},
        /** References are repaired explicitly; dangling references are never silently redirected. @param {string} key */
        remove(key){
            const before=store.getSnapshot(),plan=removeAsset(before.atlas,key);
            for(const target of plan.affectedKeys.slice(1)){
                const old=read(target,before),next=read(target,{...before,atlas:plan.atlas});
                if(old&&next)plan.atlas.sources={...plan.atlas.sources,[target]:patchSource(source(target,old,before),old,next)};
            }
            const affected=plan.affectedKeys.map(get),drafts=affected.flatMap(doc=>{const draft=doc.exportDraft();return draft?[draft]:[];});
            // Deletion ends affected previews and preserves unfinished source in recovery.
            applyingTargets=new Set(plan.affectedKeys);
            try{commands.editAtlas(plan.atlas);}finally{applyingTargets.clear();}
            recovered.push(...drafts);for(const doc of affected)doc.reload();notify();
            return plan.nextTarget;
        },
        /** Import by duplication, never by stealing another target's identity. @param {'style'|'material'} kind @param {string} text */
        importAsset(kind,text){const value=parseSource(text);if(value.schemaVersion!==1)throw Error('schemaVersion must be 1.');const {schemaVersion,...body}=value;
            const id=crypto.randomUUID(),atlas=store.getSnapshot().atlas,next={...value,id};
            const target=insertAsset(atlas,kind,/** @type {import('../libraries/atlas/assets.js').Asset} */({...body,id}));
            atlas.sources={...atlas.sources,[target]:patchSource(text,value,next)};commands.editAtlas(atlas);return target;
        },
        flush(){for(const doc of documents.values())if(!doc.flush())return false;return true;},
        hasDraft:()=>[...documents.values()].some(d=>d.getState().dirty||d.getState().preview),
        exportDrafts:()=>[...checkpoint(),...recovered],
        /** Merge remote drafts without destroying a different local draft. @param {unknown} value */
        restoreDrafts(value){const drafts=validateAtlasDrafts(value);
            receiving=true;try{for(const draft of drafts){const doc=get(draft.target);const local=doc.exportDraft();if(local&&!same(local,draft)){if(!recovered.some(r=>same(r,draft)))recovered.push(draft);continue;}doc.restoreDraft(draft);}}finally{receiving=false;}},
        recovery:()=>structuredClone(recovered),
        /** @param {number} index */recover(index){const draft=recovered[index];if(!draft)throw Error('No recovered draft.');const doc=get(draft.target);if(doc.getState().dirty||doc.getState().preview)throw Error('Finish the current draft first.');doc.restoreDraft(draft);recovered.splice(index,1);notify();return draft.target;},
        /** @param {()=>void} listener */subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};},
        dispose(){unsubscribeCommit();unsubscribeHistory();unsubscribeAction();unsubscribeStore();for(const doc of documents.values())doc.dispose();listeners.clear();}
    };
}
/** @typedef {ReturnType<typeof createAtlasDocuments>} AtlasDocuments */
/** Preserve comments on the removed selector by attaching them to quantization.
 * @param {string} text @param {Value} before @param {Value} after */
function materialSource(text,before,after){
    const original=parseDocument(text),previous=original.get('interpretation',true),patched=parseDocument(patchSource(text,before,after));
    const previousKey=isMap(original.contents)?original.contents.items.find(pair=>isScalar(pair.key)&&pair.key.value==='interpretation')?.key:null;
    const targetKey=isMap(patched.contents)?patched.contents.items.find(pair=>isScalar(pair.key)&&pair.key.value==='quantization')?.key:null;
    if(isScalar(previousKey)&&isScalar(targetKey)&&previousKey.commentBefore)targetKey.commentBefore=[targetKey.commentBefore,previousKey.commentBefore].filter(Boolean).join('\n');
    const target=patched.get('quantization',true);
    if(isScalar(previous)&&isScalar(target)){if(previous.commentBefore)target.commentBefore=[target.commentBefore,previous.commentBefore].filter(Boolean).join('\n');if(previous.comment)target.comment=[target.comment,previous.comment].filter(Boolean).join('\n');}
    return patched.toString({lineWidth:0});
}
/** @typedef {ReturnType<AtlasDocuments['get']>} AtlasDocument */
