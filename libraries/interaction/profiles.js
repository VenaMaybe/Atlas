// @ts-check
import {createScalarController} from './controller.js';
/** Shared scalar handles for a parameter vector. The host owns equations/units;
 * this controller owns exclusive transactions and finite/range validation.
 * @param {import('./controller.js').Binding<number[]>} binding
 * @param {{name:string,min?:number,max?:number}[]} channels */
export function createProfileController(binding,channels){
    /** @type {object|null} */let owner=null;
    /** @type {Set<ReturnType<typeof createScalarController>>} */const handles=new Set();
    return {
        channels:channels.map(c=>({...c})),
        /** @param {number} index */parameter(index){
            const channel=channels[index];if(!channel)throw Error('Unknown profile parameter.');const token={};
            /** @type {number[]} */let baseline=[];
            const handle=createScalarController({...channel,read:()=>binding.read()[index],
                begin(){if(owner)throw Error('Another profile handle owns this edit.');owner=token;baseline=structuredClone(binding.read());try{binding.begin?.();}catch(error){owner=null;throw error;}},
                preview(value){const next=[...baseline];next[index]=value;binding.validate?.(next);binding.preview(next);},
                commit(value){owner=null;const next=[...baseline];next[index]=value;binding.commit?.(next,baseline);},
                cancel(){owner=null;if(binding.cancel)binding.cancel(baseline);else binding.preview(baseline);}});handles.add(handle);return handle;
        },
        dispose(){for(const h of handles)h.dispose();handles.clear();}
    };
}
/** @param {import('./controller.js').Binding<number[]>} binding */
export const createEllipsoidController=binding=>createProfileController(binding,[{name:'Sigma X',min:1e-12},{name:'Sigma Y',min:1e-12},{name:'Sigma Z',min:1e-12}]);
/** @param {import('./controller.js').Binding<number[]>} binding */
export const createDiskProfileController=binding=>createProfileController(binding,[{name:'Radial scale',min:1e-12},{name:'Thickness',min:1e-12}]);
/** @param {import('./controller.js').Binding<number[]>} binding */
export const createSpiralProfileController=binding=>createProfileController(binding,[{name:'Arm count',min:1},{name:'Winding',min:1e-12},{name:'Width',min:1e-12},{name:'Thickness',min:1e-12}]);
