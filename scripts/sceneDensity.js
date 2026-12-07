// @ts-check
import {emptyDensityDefinition} from '../libraries/galaxy/definition.js';
import {channelCohort,numericRecipeKey} from '../libraries/galaxy/channelLayout.js';
import {operatorBounds} from '../libraries/galaxy/operators.js';
import {fieldBounds} from '../libraries/galaxy/field.js';
import {createCoordinateResolver,getDescendantIds,isEntityPlaced} from './celestialScene.js';
import {convertDistance} from './units.js';
/** Transient expression nodes join scene contributors only where an explicit operation
 * needs a combined scope. Plain grouping creates no field or cache of its own.
 * Legacy recipes retain their own samplers, clamps, seeds and calibration.
 * @param {import('./projectData.js').Project} project
 * @param {import('./galaxyField.js').WorldGalaxy[]} fields
 * @param {Map<string,import('./projectData.js').Position>|null} previews */
export function composeSceneOperations(project,fields,previews){
    const operations=project.celestialObjects.filter(o=>o.density&&(o.densityTarget!==undefined||o.density.field.components.some(c=>c.density<0))&&isEntityPlaced(project,o.id));
    /** @param {import('./projectData.js').CelestialObject} o */const scope=o=>o.densityTarget===undefined?o.parentGroupId:o.densityTarget;
    if(!operations.length)return fields;
    const resolver=createCoordinateResolver(project),entities=[...project.celestialGroups,...project.celestialObjects];
    /** @param {string|null} id */const depth=id=>{let n=0,e=entities.find(e=>e.id===id);while(e){n++;e=entities.find(p=>p.id===e?.parentGroupId);}return n;};
    const scopes=[...new Set(operations.map(scope))].sort((a,b)=>depth(b)-depth(a));
    let result=fields.map(f=>({...f,members:new Set([f.id])}));
    for(const target of scopes){
        const members=target?getDescendantIds(project,target):new Set(entities.map(e=>e.id));if(target)members.add(target);
        const selected=result.filter(f=>[...f.members].some(id=>members.has(id))),ops=operations.filter(o=>scope(o)===target);
        const cohorts=[...new Set(selected.map(f=>channelCohort(f.definition)))];if(!cohorts.length)cohorts.push(channelCohort(emptyDensityDefinition()));
        result=result.filter(f=>!selected.includes(f));
        for(const cohort of cohorts){
            let sources=selected.filter(f=>channelCohort(f.definition)===cohort);
            for(const entity of ops){const unit=sources[0]?.fieldUnitRoot??convertDistance(ops[0].density?.fieldUnitLy??1,'ly',resolver.rootUnit);
                const position=target?(previews?.get(target)??resolver.positionOf(target)):{x:0,y:0,z:0};
                const definition=/** @type {import('./galaxyField.js').WorldGalaxy['definition']} */(emptyDensityDefinition(convertDistance(unit,resolver.rootUnit,'ly')));
                if(sources[0]?.definition.channels)definition.channels=structuredClone(sources[0].definition.channels);
                else if(sources.length)definition.channels={version:1,mode:'legacy'};
                if(definition.channels&&definition.channels.mode!=='legacy')definition.channels.bindings=[];
                definition.sceneSources=sources.map(f=>({id:f.id,position:/** @type {[number,number,number]} */([(f.position.x-position.x)/unit,(f.position.y-position.y)/unit,(f.position.z-position.z)/unit]),rotation:f.definition.rotation,scale:f.fieldUnitRoot/unit,bounds:f.bounds,recipe:f.definition,key:numericRecipeKey(f.definition)}));
                const recipe=entity.density;if(!recipe)continue;const world=previews?.get(entity.id)??resolver.positionOf(entity.id),scale=convertDistance(recipe.fieldUnitLy,'ly',resolver.rootUnit)/unit,offset=[(world.x-position.x)/unit,(world.y-position.y)/unit,(world.z-position.z)/unit];
                    for(const component of recipe.field.components){const child=structuredClone(recipe);child.field.components=[{...component,density:Math.abs(component.density)}];if(child.channels&&child.channels.mode!=='legacy')child.channels.bindings=child.channels.bindings.filter(b=>b.componentId===component.id);child.field.edits=[];child.operators=[];definition.sceneSources.push({id:entity.id,position:/** @type {[number,number,number]} */(offset),rotation:recipe.rotation,scale,bounds:operatorBounds(child,fieldBounds(child.field)),recipe:child,key:numericRecipeKey(child),sign:component.density<0?-1:1});}
                    for(const op of recipe.operators??[])definition.operators?.push({...op,id:entity.id+'/'+op.id,owner:null,frame:'group',position:/** @type {[number,number,number]} */(op.position.map((n,i)=>offset[i]+n*scale)),radius:op.radius*scale,amount:op.kind==='warp'?op.amount*scale:op.amount,frequency:op.frequency/scale});
                    for(const b of recipe.field.edits)definition.field.edits.push({...b,x:offset[0]+b.x*scale,y:offset[1]+b.y*scale,z:offset[2]+b.z*scale,radius:b.radius*scale});
                sources=[{id:(target??'scene')+':operations:'+entity.id+':'+cohort,position,fieldUnitRoot:unit,definition,bounds:operatorBounds(definition,fieldBounds(definition.field)),members:new Set([...sources.flatMap(f=>[...f.members]),entity.id,...(target?[target]:[])])}];
            }
            result.push(...sources);
        }
    }
    return result;
}
