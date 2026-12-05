// @ts-check
/** Render presets are policy, not GPU capability detection. The integrated profile
 * uses the user's working 120k budget and historical inside-navigation evidence.
 * Balanced and native are estimates for faster hardware, not measured guarantees.
 * Future, if needed: active-view allocation, separate interaction/settled budgets,
 * target-FPS adaptation, and streaming work budgets. Keep current appearance stable.
 * @typedef {Pick<import('../libraries/galaxy/backend.js').Settings,'renderMode'|'densityBlocks'|'pixelBudget'|'pixelBudgetUnit'|'steps'|'errorPixels'|'maxLevel'|'maxInFlight'>} Quality */
/** @type {{id:string,label:string,description:string,settings:Quality}[]} */
export const renderPresets=[
 {id:'integrated',label:'Integrated graphics',description:'120,000 shared pixels. A conservative starting point for integrated graphics.',settings:{renderMode:'sparse',densityBlocks:512,pixelBudget:120000,pixelBudgetUnit:'pixels',steps:32,errorPixels:3,maxLevel:null,maxInFlight:1}},
 {id:'balanced',label:'Balanced',description:'400,000 shared pixels with more ray samples. An estimated starting point for faster hardware.',settings:{renderMode:'sparse',densityBlocks:1024,pixelBudget:400000,pixelBudgetUnit:'pixels',steps:64,errorPixels:1.5,maxLevel:null,maxInFlight:1}},
 {id:'native',label:'High / native resolution',description:'100% of each visible Map View drawing buffer. An estimated profile for stronger GPUs.',settings:{renderMode:'sparse',densityBlocks:2048,pixelBudget:100,pixelBudgetUnit:'percent',steps:112,errorPixels:1,maxLevel:null,maxInFlight:1}},
 {id:'reference',label:'Procedural reference',description:'Direct density evaluation with 512 ray samples and 60,000 shared pixels. Avoids voxel interpolation artifacts. Renders in a background CPU worker and can take substantially longer; pause navigation for the finished image.',settings:{renderMode:'reference',densityBlocks:512,pixelBudget:60000,pixelBudgetUnit:'pixels',steps:512,errorPixels:1.5,maxLevel:null,maxInFlight:1}}
];
/** @param {import('../libraries/galaxy/backend.js').Settings} settings */
export function matchingPreset(settings){return renderPresets.find(p=>Object.keys(p.settings).every(k=>p.settings[/** @type {keyof Quality} */(k)]===settings[/** @type {keyof Quality} */(k)]))?.id??'custom';}
