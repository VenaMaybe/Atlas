// @ts-check
/** The current page contains raw scalar coefficients, never display colors.
 * Population/color bindings remain authored metadata until a material requests
 * RGB or population fields. Changing those bindings must not rebake scalar pages.
 * @param {import('./channelModel.js').ChannelModel|undefined} model */
export function numericChannelModel(model){
    if(!model||model.mode==='legacy')return null;
    return {version:model.version,mode:model.mode,bindings:model.bindings.map(b=>({componentId:b.componentId,weights:b.weights})).sort((a,b)=>a.componentId.localeCompare(b.componentId)),...(model.mode==='calibrated'?{calibration:model.calibration}:{})};
}
/** @param {import('./operators.js').Recipe} recipe */
export const channelMode=recipe=>recipe.channels?.mode??'legacy';
/** World pages may combine calibrated fields only when the same preview scale
 * can recover relative source strength. Different cohorts stay separate in the
 * spatial integrator; raw coefficients still add in diagnostics by physical unit.
 * @param {import('./operators.js').Recipe} recipe */
export const channelCohort=recipe=>JSON.stringify([channelMode(recipe),recipe.channels?.mode==='calibrated'?recipe.channels.calibration:null]);
/** Explicit artistic source-strength preview, not physical transport. Zero
 * calibration contributes no signal and needs no reciprocal. P06 materials will
 * request the raw coefficients instead of this preview normalization.
 * @param {import('./operators.js').Recipe} recipe @param {number[]} values */
export function channelPreviewValues(recipe,values){
    const c=recipe.channels;
    return c?.mode==='calibrated'?[c.calibration.stellar,c.calibration.emission,c.calibration.dust].map((n,i)=>n===0?0:values[i]/n):values;
}
/** Log coefficients avoid overflowing reciprocal metadata for very small
 * calibration. They affect preview only; raw atlas coefficients stay untouched.
 * @param {import('./operators.js').Recipe} recipe @returns {[number,number,number]} */
export function channelPreviewMetadata(recipe){const c=recipe.channels;return c?.mode==='calibrated'?/** @type {[number,number,number]} */([c.calibration.stellar,c.calibration.emission,c.calibration.dust].map(n=>n===0?2048:Math.log2(n))):[1,1,1];}
/** Include the numeric layout/version in all intrinsic and worker keys.
 * Physical positioning/rotation remain instance metadata.
 * @param {import('./operators.js').Recipe} recipe */
export const numericRecipeKey=recipe=>JSON.stringify([recipe.field,recipe.groups,recipe.operators,recipe.emissivity,numericChannelModel(recipe.channels),recipe.sceneSources?.map(s=>[s.id,s.position,s.rotation,s.scale,s.bounds,s.key,s.sign])]);
