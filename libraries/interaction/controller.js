// @ts-check
/** A transaction owns one gesture, not the application's undo stack. Values are
 * copied at the boundary; adapters decide whether previews mutate data or overlays.
 * @template T
 * @typedef {{read:()=>T,preview:(value:T)=>void,begin?:()=>void,
 * commit?:(value:T,before:T)=>void,cancel?:(before:T)=>void,validate?:(value:T)=>void}} Binding
 */

/** @template T @param {Binding<T>} binding */
export function createValueController(binding) {
    /** @type {{before:T,value:T}|null} */ let edit=null;
    function begin() {
        if(edit)throw Error('This controller already owns an edit.');
        const value=structuredClone(binding.read());binding.validate?.(value);
        edit={before:structuredClone(value),value};
        try {binding.begin?.();} catch(error){edit=null;throw error;}
    }
    function cancel() {
        const previous=edit;edit=null;
        if(previous) {
            if(binding.cancel)binding.cancel(structuredClone(previous.before));
            else binding.preview(structuredClone(previous.before));
        }
    }
    /** @param {T} value */
    function update(value) {
        if(!edit)throw Error('Begin a controller edit before updating it.');
        try {binding.validate?.(value);edit.value=structuredClone(value);binding.preview(structuredClone(value));}
        catch(error){cancel();throw error;}
    }
    function commit() {
        const previous=edit;edit=null;
        if(!previous)return;
        try {binding.commit?.(structuredClone(previous.value),structuredClone(previous.before));}
        catch(error){if(binding.cancel)binding.cancel(structuredClone(previous.before));else binding.preview(structuredClone(previous.before));throw error;}
    }
    return {begin,update,commit,cancel,get active(){return edit!==null;},
        get value(){return structuredClone(edit?edit.value:binding.read());},dispose:cancel};
}

/** 2D graph points and 3D spatial points use the same transaction contract.
 * @param {Binding<number[]> & {dimensions?:number}} binding */
export function createPointController(binding) {
    const dimensions=binding.dimensions??binding.read().length;
    if(!Number.isInteger(dimensions)||dimensions<1)throw Error('Point dimensions must be a positive integer.');
    return createValueController({...binding,validate(value){
        if(!Array.isArray(value)||value.length!==dimensions||!value.every(Number.isFinite))throw Error(`Expected ${dimensions} finite point coordinates.`);
        binding.validate?.(value);
    }});
}

/** A named scalar channel can represent density, width, temperature, or any other
 * parameter. Its unit and visual mapping belong to the caller, not this library.
 * @param {Binding<number> & {min?:number,max?:number}} binding */
export function createScalarController(binding) {
    return createValueController({...binding,validate(value){
        if(!Number.isFinite(value)||value<(binding.min??-Infinity)||value>(binding.max??Infinity))throw Error('Channel value is outside its finite range.');
        binding.validate?.(value);
    }});
}

/** Several handles can participate in one atomic edit (e.g. position plus channels,
 * proportional reshaping, or linked copies). Read/preview a single aggregate value
 * when those edits share one model/history transaction; do not nest undo stacks.
 * @template T @param {Binding<T>} binding */
export const createCompositeController=createValueController;
