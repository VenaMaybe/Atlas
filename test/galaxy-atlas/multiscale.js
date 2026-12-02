// @ts-check
import {defaultStructure} from './density.js';
import {defaultAppearance} from './appearance.js';
import {makeComponent,curvePoint} from './construction.js';
import {readField} from './field.js';

/** Fixed camera targets are in the lab's kly scene units, not normalized field units. */
export const diagnosticViews = Object.freeze([
    {name:'Overview · 120 kly',span:120,target:[0,0,0]},
    {name:'Region · 8 kly',span:8,target:[17.5,0,7.5]},
    {name:'Local · 800 ly',span:0.8,target:[17.5,0,7.5]},
    {name:'Fine · 80 ly',span:0.08,target:[17.3,0,7.3]}
]);
export const diagnosticLandmarks = [
    {name:'Concentration · 400 ly σ',position:[17.5,0,7.5]},
    {name:'Filament · 40 ly σ',position:[17.5,0,7.95]},
    {name:'Cavity · 75 ly σ',position:[17.8,0,7.2]},
    {name:'Knot · 10 ly σ',position:[17.3,0,7.3]}
];

/** A deterministic resolution test, with ordinary editable components and no random detail.
 * Smooth material and disabled semantic fading expose structure rather than grain/contours.
 * No scene data or caches are shared with the user's ordinary study. */
export function createMultiscaleStudy(){
    const arm=makeComponent('curve','diagnostic-arm');arm.name='Broad arm · 4,000 ly σ';arm.density=0.22;
    arm.curve={closed:false,points:[[-0.7,0,-0.1],[0,0,0.1],[0.7,0,0.2]].map(position=>({...curvePoint(/** @type {[number,number,number]} */(position)),width:0.08,thickness:0.025}))};
    /** @param {string} id @param {string} name @param {[number,number,number]} center @param {[number,number,number]} sigmas @param {number} density */
    function gaussian(id,name,center,sigmas,density){const c=makeComponent('gaussian',id);return {...c,name,center,parameters:/** @type {[number,number,number,number]} */([...sigmas,0]),density};}
    const concentration=gaussian('diagnostic-concentration','Concentration · 400 ly σ',[0.35,0,0.15],[0.008,0.004,0.008],0.45);
    const filament=makeComponent('curve','diagnostic-filament');filament.name='Filament · 40 ly σ';filament.density=0.65;filament.center=[0.35,0,0.159];
    filament.curve={closed:false,points:[[-0.012,0,-0.003],[0,0,0],[0.012,0,0.003]].map(position=>({...curvePoint(/** @type {[number,number,number]} */(position)),width:0.0008,thickness:0.0006}))};
    const cavity=gaussian('diagnostic-cavity','Cavity · 75 ly σ',[0.356,0,0.144],[0.0015,0.0015,0.0015],-0.65);
    const knot=gaussian('diagnostic-knot','Knot · 10 ly σ',[0.346,0,0.146],[0.002,0.002,0.002],0.65);knot.scale=[0.1,0.1,0.1];
    return {version:3,kind:'galaxy-material-study',template:{...defaultStructure,irregularity:0},
        appearance:{...defaultAppearance,backend:/** @type {const} */('auto'),semantic:false,grain:0,contours:0,systems:true,section:0,diagnostics:true},
        field:readField({version:1,seed:123,irregularity:0,detail:{strength:0,octaves:6},components:[arm,concentration,filament,cavity,knot],edits:[]})};
}
