// @ts-check
import {createCompositeController} from './controller.js';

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
    return {...controller,
        // Preserve live getters rather than the snapshot produced by object spread.
        get active(){return controller.active;},get value(){return controller.value;},
        /** @param {number[]} position */setPosition(position){controller.update({...controller.value,position});},
        /** @param {string} name @param {number} value */setChannel(name,value){const point=controller.value;if(!Object.hasOwn(point.channels,name))throw Error(`Unknown point channel: ${name}`);controller.update({...point,channels:{...point.channels,[name]:value}});}
    };
}
