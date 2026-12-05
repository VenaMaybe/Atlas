// @ts-check
import {createCompositeController,createScalarController} from './controller.js';

/** A point has spatial coordinates plus independent named scalar channels. They are
 * not a 4D Euclidean position: e.g. density must not enter a spatial distance test.
 * @typedef {{position:number[],channels:Record<string,number>}} ChannelPoint
 */
/** Compose position and channel handles over one atomic model binding. This allows
 * a combined gesture to change several channels in one history transaction.
 * @param {import('./controller.js').Binding<ChannelPoint>} binding */
export function createChannelPointController(binding) {
    const dimensions=binding.read().position.length;
    const controller=createCompositeController({...binding,validate(value){
        if(value.position.length!==dimensions||!value.position.every(Number.isFinite)||!Object.values(value.channels).every(Number.isFinite))throw Error('Point coordinates and channels must be finite.');
        binding.validate?.(value);
    }});
    /** @type {Set<ReturnType<typeof createScalarController>>} */const channels=new Set();
    /** @param {string} name @param {number} value */
    function setChannel(name,value){const point=controller.value;if(!Object.hasOwn(point.channels,name))throw Error(`Unknown point channel: ${name}`);controller.update({...point,channels:{...point.channels,[name]:value}});}
    return {...controller,
        /** Scalar parameter adapter over the same atomic point binding. A channel
         * owns the point transaction; linked updates may still call setChannel.
         * @param {string} name @param {{min?:number,max?:number}} [range] */
        channel(name,range={}){
            if(!Object.hasOwn(controller.value.channels,name))throw Error(`Unknown point channel: ${name}`);
            const handle=createScalarController({...range,read:()=>controller.value.channels[name],preview:value=>setChannel(name,value),begin:controller.begin,commit:()=>controller.commit(),cancel:()=>controller.cancel()});channels.add(handle);return handle;
        },
        dispose(){for(const handle of channels)handle.dispose();channels.clear();controller.dispose();},
        // Preserve live getters rather than the snapshot produced by object spread.
        get active(){return controller.active;},get value(){return controller.value;},
        /** @param {number[]} position */setPosition(position){controller.update({...controller.value,position});},
        setChannel
    };
}
