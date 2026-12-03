// @ts-check
import { templateGalaxy } from './definition.js';
/** Deterministic source fixtures, not saved generated stellar populations.
 * @param {number} count @param {{spacing?:number,fieldUnitLy?:number,variants?:number,prefix?:string}} [options]
 * @returns {import('../../scripts/projectData.js').CelestialGroup[]} */
export function galaxyFixtures(count,options={}){
    if(!Number.isInteger(count)||count<1||count>10000)throw Error('Fixture count must be 1..10000.');
    if(options.variants!==undefined&&(!Number.isInteger(options.variants)||options.variants<1||options.variants>10000))throw Error('Distinct fixture seeds must be 1..10000.');
    const side=Math.ceil(Math.cbrt(count)),spacing=options.spacing??150000,prefix=options.prefix??'fixture';
    return Array.from({length:count},(_,i)=>{const galaxy=templateGalaxy();galaxy.fieldUnitLy=options.fieldUnitLy??50000;galaxy.field.seed=12+i%(options.variants??1);
        return {id:prefix+'-'+i,kind:'celestialGroup',type:'galaxy',name:'Galaxy '+(i+1),notes:'Galaxy Tools Test fixture',source:null,tags:['Group','Galaxy'],
            parentGroupId:null,spaceId:'galaxy',position:{x:(i%side-(side-1)/2)*spacing,y:(Math.floor(i/side)%side-(side-1)/2)*spacing,z:(Math.floor(i/(side*side))-(side-1)/2)*spacing},
            placed:true,primaryObjectIds:[],displayMode:'inherit',galaxy};});
}
