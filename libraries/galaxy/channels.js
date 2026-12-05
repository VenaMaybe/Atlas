// @ts-check
import {readGalaxyDefinition} from './definition.js';
import {sampleChannels,sampleBoundChannels} from './operators.js';
import {transformPoint} from './field.js';

export {readChannelModel,channelUnits,channelRequirements} from './channelModel.js';
import {readChannelModel,channelUnits,channelRequirements,coefficients} from './channelModel.js';
/** @typedef {import('./channelModel.js').ChannelMode} ChannelMode */
/** @typedef {import('./channelModel.js').ChannelSample} ChannelSample */
/** @typedef {import('./channelModel.js').MaterialRequest} MaterialRequest */
/** @typedef {import('./operators.js').Vector} Vector */
const ids=/** @type {const} */(['stellar','emission','dust']);

/** Build a validated immutable CPU evaluator. New modes retain owner-local
 * geometry/modulation/operator order but use additive nonnegative source fields.
 * Calibration converts each final channel once, after root operations; scaling
 * geometry does not secretly conserve mass or alter coefficients.
 * @param {unknown} recipeInput @param {unknown} [modelInput] */
export function createChannelEvaluator(recipeInput,modelInput){
    const recipe=readGalaxyDefinition(recipeInput),model=readChannelModel(modelInput??recipe.channels??{version:1,mode:'legacy'},recipe.field);
    if(model.mode!=='legacy'&&(recipe.emissivity??0)!==0)throw Error('Explicit channel bindings cannot also use legacy emissivity; migrate that coupling deliberately.');
    const bindings=model.mode==='legacy'?null:new Map(model.bindings.map(b=>[b.componentId,b.weights]));
    const scales=model.mode==='calibrated'?model.calibration:{stellar:1,emission:1,dust:1};
    return {
        get recipe(){return structuredClone(recipe);},get model(){return structuredClone(model);},
        /** Positions/footprints are recipe-local units, just like sampleChannels.
         * @param {Vector} position @param {number} [footprint] @returns {ChannelSample} */
        sample(position,footprint=0){
            if(!Array.isArray(position)||position.length!==3||!position.every(Number.isFinite)||!Number.isFinite(footprint)||footprint<0)throw Error('A finite local position and nonnegative footprint are required.');
            const raw=bindings?sampleBoundChannels(recipe,bindings,position,footprint):sampleChannels(recipe,position,footprint);
            const channels={stellar:raw.stellar*scales.stellar,emission:raw.emission*scales.emission,dust:raw.dust*scales.dust};
            coefficients(channels); // Reject overflow rather than publishing invalid physical coefficients.
            return {version:1,mode:model.mode,channels};
        },
        /** @param {MaterialRequest} request */requirements:request=>channelRequirements(model.mode,request)
    };
}

/** Combine media at one spatial point, before projection/material mapping.
 * Mixed semantics require explicit conversion, never a silent unit relabel.
 * Caller ordering can differ by floating-point roundoff; not by clamping loss.
 * @param {ChannelMode} mode @param {ChannelSample[]} samples @returns {ChannelSample} */
export function composeChannelSamples(mode,samples){
    channelUnits(mode);
    const channels={stellar:0,emission:0,dust:0};
    for(const sample of samples){
        if(sample.version!==1||sample.mode!==mode)throw Error('Cannot compose different channel semantics without explicit conversion.');
        const value=coefficients(sample.channels);for(const id of ids)channels[id]+=value[id];
    }
    if(mode==='legacy')channels.stellar=Math.min(1,channels.stellar);
    coefficients(channels);return {version:1,mode,channels};
}

/** Small canonical world-space oracle; not a replacement for the production BVH.
 * Source geometry rotation and physical scale apply exactly once. Calibrated
 * coefficients are per ly regardless of recipe field-unit length or instance size.
 * @typedef {{id:string,recipe:unknown,model:unknown,positionLy:Vector,scale:number}} ChannelSource
 * @param {ChannelMode} mode @param {ChannelSource[]} sources */
export function createChannelScene(mode,sources){
    channelUnits(mode);const seen=new Set();
    const compiled=sources.map(source=>{
        if(!source.id||seen.has(source.id)||!Array.isArray(source.positionLy)||source.positionLy.length!==3||!source.positionLy.every(Number.isFinite)||!Number.isFinite(source.scale)||source.scale<=0)throw Error('Invalid channel source identity or transform.');
        seen.add(source.id);const evaluator=createChannelEvaluator(source.recipe,source.model),recipe=evaluator.recipe;
        if(evaluator.model.mode!==mode)throw Error('A channel scene cannot mix normalized, legacy and calibrated sources.');
        const length=recipe.fieldUnitLy*source.scale;if(!Number.isFinite(length)||length<=0)throw Error('Invalid physical field length.');
        const transform={center:[...source.positionLy],rotation:recipe.rotation,scale:[length,length,length]};
        return {evaluator,transform,length};
    });
    return {
        /** @param {Vector} positionLy @param {number} [footprintLy] */
        sample(positionLy,footprintLy=0){
            if(!Array.isArray(positionLy)||positionLy.length!==3||!positionLy.every(Number.isFinite)||!Number.isFinite(footprintLy)||footprintLy<0)throw Error('A finite world position and nonnegative physical footprint are required.');
            return composeChannelSamples(mode,compiled.map(({evaluator,transform,length})=>evaluator.sample(
                transformPoint(positionLy,/** @type {import('./field.js').Component} */(/** @type {unknown} */(transform)),true),footprintLy/length)));
        }
    };
}
