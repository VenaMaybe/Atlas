// @ts-check
import {templateGalaxy,readGalaxyDefinition} from '../../libraries/galaxy/definition.js';
/** Small scalar-channel fixture shared by CPU, worker/GPU and measurement checks.
 * No template conversion or generated galaxy replaces the user's authored data.
 * @param {'normalized'|'calibrated'} [mode] */
export function phenomenaFixture(mode='normalized'){
    const recipe=templateGalaxy(),shape=recipe.field.components[0];
    recipe.fieldUnitLy=1;recipe.version=3;recipe.field.irregularity=0;
    recipe.field.components=[
        {...shape,id:'gas',name:'Gas cloud',density:3,center:[-.35,0,0],parameters:[.18,.12,.15,0],envelope:'support'},
        {...shape,id:'dust',name:'Dust lane',density:2,center:[.4,0,0],parameters:[.12,.08,.25,0],envelope:'support'}
    ];
    const bindings=[
        {componentId:'gas',weights:{stellar:0,emission:1,dust:0},populationId:'ionized-gas',color:'#76b6d4'},
        {componentId:'dust',weights:{stellar:0,emission:0,dust:1},color:'#7b6659'}
    ];
    recipe.channels=mode==='calibrated'?{version:1,mode,bindings,calibration:{stellar:1,emission:4,dust:.02}}:{version:1,mode,bindings};
    return readGalaxyDefinition(recipe);
}
