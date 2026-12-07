// @ts-check
import { compileAtlas } from '../libraries/atlas/styles.js';
import { resolveMaterial } from '../libraries/atlas/materials.js';
/** Host adapter: one revision-cached resolver per palette variant. No density resources.
 * @param {import('./worldStore.js').WorldStore} store
 * @param {(palette:import('../libraries/atlas/styles.js').Palette)=>void} apply
 * @param {(material:import('../libraries/atlas/materials.js').Material)=>void} [applyMaterial]
 * @param {(visibility:import('../libraries/atlas/styles.js').Visibility)=>void} [applyVisibility] */
export function createAtlasPresentation(store, apply, applyMaterial, applyVisibility) {
    /** @type {Set<()=>void>} */const listeners=new Set();
    let atlas=store.getSnapshot().atlas;
    let densityIds=new Set(store.getCelestialObjects().filter(o=>o.density).map(o=>o.id));
    /** @type {import('../libraries/atlas/styles.js').Variant} */let variant='dark';
    let compiled=compileAtlas(atlas,variant);
    let constantNames=Object.freeze(compiled.resolve().names);
    /** @type {import('../libraries/atlas/styles.js').Atlas|null} */let preview=null;
    function refresh() { atlas=preview??store.getSnapshot().atlas;compiled=compileAtlas(atlas,variant);constantNames=Object.freeze(compiled.resolve().names);apply(compiled.palette);applyMaterial?.(resolveMaterial(atlas));applyVisibility?.(compiled.visibility);for(const listener of listeners)listener(); }
    const unsubscribe=store.subscribe(change=>{if(change.entity){if(change.type!=='entity-removed'&&change.entity.kind==='celestialObject'&&change.entity.density)densityIds.add(change.entity.id);else densityIds.delete(change.entity.id);}if(change.type==='project-replaced')densityIds=new Set(store.getCelestialObjects().filter(o=>o.density).map(o=>o.id));if(change.type==='atlas-updated'||change.type==='project-replaced')refresh();});
    return {
        /** @param {import('../libraries/atlas/styles.js').Variant} next */
        setVariant(next) {variant=next;refresh();},
        /** Transient validated presentation; never enters project/history. @param {import('../libraries/atlas/styles.js').Atlas|null} next */
        preview(next){preview=next;refresh();},
        /** @param {import('../libraries/atlas/styles.js').Context} [context] */
        resolve(context) {return compiled.resolve(context);},
        /** @param {import('../libraries/atlas/styles.js').Context} context */
        resolveNames(context) {return compiled.hasContextNames?compiled.resolve(context).names:constantNames;},
        /** @param {string} type @param {string} [entityId] */
        resolveSymbol(type,entityId){return compiled.resolveSymbol(entityId&&densityIds.has(entityId)?'density':type,entityId);},
        /** @param {string} [entityId] */
        resolveTypography(entityId){return compiled.resolveTypography(entityId);},
        /** @param {string} [entityId] */resolveLabels(entityId){return compiled.resolveLabels(entityId);},
        /** @param {string} entityId */
        metadata(entityId){return compiled.metadata(entityId);},
        getVariant:()=>variant,
        /** @param {()=>void} listener */subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};},
        dispose(){unsubscribe();listeners.clear();}
    };
}
