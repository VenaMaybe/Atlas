// @ts-check
import {recipeParts,partValue,replacePart} from '../libraries/galaxy/authoring.js';
import {transformPoint} from '../libraries/galaxy/field.js';
import {curvePoint} from '../libraries/galaxy/operators.js';
import {convertDistance} from './units.js';
import {curveSegments} from '../libraries/galaxy/curve.js';
import {resolveDensityOwners as resolveGalaxies,galaxyToWorld,worldToGalaxy} from './galaxyField.js';
import {createCoordinateResolver} from './celestialScene.js';
import {densityOf,setDensity} from './densityOwnership.js';
/** @typedef {import('../libraries/galaxy/authoring.js').Part} Part */
/** @typedef {import('../libraries/galaxy/operators.js').Vector} Vector */
/** @typedef {import('./projectData.js').Project} Project */
/** @param {string} galaxyId @param {Part} part */
export const galaxyTargetId=(galaxyId,part)=>`galaxy-child/${encodeURIComponent(galaxyId)}/${part.kind}/${encodeURIComponent(part.id)}`;
/** @param {string} id */
export function parseGalaxyTarget(id){const p=id.split('/');if(p.length!==4||p[0]!=='galaxy-child'||!['component','group','operator','brush'].includes(p[2]))return null;try{return {galaxyId:decodeURIComponent(p[1]),part:{kind:/** @type {Part['kind']} */(p[2]),id:decodeURIComponent(p[3])}};}catch{return null;}}
/** @param {Project} project @param {string} id */
export function resolveGalaxyTarget(project,id){
    const native=project.celestialObjects.find(o=>o.id===id&&o.density);
    if(native?.density){const entry=recipeParts(native.density)[0];if(!entry)return null;const value=partValue(native.density,entry);if(!value)return null;return {id,owner:native,recipe:native.density,part:{kind:entry.kind,id:entry.id},name:native.name,parentId:native.parentGroupId,value,native:true};}
    const ref=parseGalaxyTarget(id);if(!ref)return null;
    const owner=project.celestialGroups.find(g=>g.id===ref.galaxyId),recipe=densityOf(owner);if(!owner||!recipe)return null;
    const entry=recipeParts(recipe).find(p=>p.kind===ref.part.kind&&p.id===ref.part.id),value=partValue(recipe,ref.part);if(!entry||!value)return null;
    return {id,owner,recipe,part:ref.part,name:entry.name,parentId:entry.parent?galaxyTargetId(owner.id,entry.parent):owner.id,value,native:false};
}
/** @param {Project} project @param {string} ownerId */
export function galaxyChildren(project,ownerId){const direct=resolveGalaxyTarget(project,ownerId);if(direct?.native)return [{id:direct.id,name:direct.name,kind:direct.part.kind,parentId:direct.parentId}];const recipe=densityOf(project.celestialGroups.find(g=>g.id===ownerId));return recipe?recipeParts(recipe).map(p=>({id:galaxyTargetId(ownerId,p),name:p.name,kind:p.kind,parentId:p.parent?galaxyTargetId(ownerId,p.parent):ownerId})):[];}
/** @param {import('../libraries/galaxy/definition.js').GalaxyDefinition} recipe @param {string|null|undefined} parent @param {Vector} point @param {boolean} [inverse] @returns {Vector} */
export function groupPoint(recipe,parent,point,inverse=false){
    const chain=[];while(parent){const g=recipe.groups?.find(g=>g.id===parent);if(!g)throw Error('Missing field group.');chain.push(g);parent=g.parentId;}
    if(inverse)chain.reverse();let p=point;for(const g of chain)p=transformPoint(p,/** @type {import('../libraries/galaxy/field.js').Component} */(/** @type {unknown} */(g)),inverse);return p;
}
/** Component-local geometry/points into galaxy-local coordinates, exactly once.
 * @param {import('../libraries/galaxy/definition.js').GalaxyDefinition} recipe @param {Part} part @param {Vector} point @param {boolean} [inverse] @returns {Vector} */
export function partPoint(recipe,part,point,inverse=false){
    const value=partValue(recipe,part);if(!value)throw Error('Missing galaxy child.');
    if(part.kind==='component'){const c=/** @type {import('../libraries/galaxy/field.js').Component} */(value);return inverse?transformPoint(groupPoint(recipe,c.groupId,point,true),c,true):groupPoint(recipe,c.groupId,transformPoint(point,c));}
    if(part.kind==='group')return groupPoint(recipe,part.id,point,inverse);
    return point;
}
/** @param {Project} project @param {string} id @param {Vector} point @param {boolean} [inverse] @returns {Vector} */
export function targetPoint(project,id,point,inverse=false){
    const target=resolveGalaxyTarget(project,id),galaxy=target&&(resolveGalaxies(project).find(g=>g.id===target.owner.id)??nativeFrame(project,target));if(!target||!galaxy)throw Error('Select a placed galaxy child.');
    if(inverse)return partPoint(target.recipe,target.part,/** @type {Vector} */(worldToGalaxy(galaxy,{x:point[0],y:point[1],z:point[2]})),true);
    const p=galaxyToWorld(galaxy,partPoint(target.recipe,target.part,point));return [p.x,p.y,p.z];
}
/** Inverse of the existing curve attachment coordinates, for operator handles.
 * @param {import('../libraries/galaxy/curve.js').DensityCurve} curve @param {Vector} p @param {number} referenceLength @returns {Vector} */
export function attachedPoint(curve,p,referenceLength){
    const segments=curveSegments(curve),last=segments.at(-1);if(!last)return p;const total=last.along+Math.hypot(...last.b.map((n,i)=>n-last.a[i])),along=p[0]/referenceLength*total;
    const s=segments.find(s=>s.along+Math.hypot(...s.b.map((n,i)=>n-s.a[i]))>=along)??last,len=Math.hypot(...s.b.map((n,i)=>n-s.a[i])),t=(along-s.along)/len;
    return /** @type {Vector} */(s.a.map((n,i)=>n+(s.b[i]-n)*t+s.across[i]*p[1]+s.up[i]*p[2]));
}
/** @param {Project} project @param {string} id @returns {import('./projectData.js').Position} */
export function galaxyTargetPosition(project,id){
    const t=resolveGalaxyTarget(project,id);if(!t)throw Error('Missing galaxy child.');let local=/** @type {Vector} */([0,0,0]);
    if(t.part.kind==='component'||t.part.kind==='group'){const p=targetPoint(project,id,local);return {x:p[0],y:p[1],z:p[2]};}
    if(t.part.kind==='brush'){const b=/** @type {import('../libraries/galaxy/density.js').Brush} */(t.value);local=[b.x,b.y,b.z];}
    else{const op=/** @type {import('../libraries/galaxy/operators.js').Operator} */(t.value);local=op.position;
        if(op.frame==='group')local=groupPoint(t.recipe,op.owner,local);
        else{const c=t.recipe.field.components.find(c=>c.id===op.owner);if(!c)throw Error('Missing operator owner.');if(op.frame==='curve'&&c.curve)local=attachedPoint(c.curve,local,op.referenceLength);local=partPoint(t.recipe,{kind:'component',id:c.id},local);}}
    const galaxy=resolveGalaxies(project).find(g=>g.id===t.owner.id)??nativeFrame(project,t);if(!galaxy)throw Error('Galaxy is unplaced.');return galaxyToWorld(galaxy,local);
}
/** Update a reference-backed target in the owning recipe, never a copied scene body.
 * @param {Project} project @param {string} id @param {import('./projectData.js').Position} world */
export function setGalaxyTargetPosition(project,id,world){
    const t=resolveGalaxyTarget(project,id);if(t?.native){const r=createCoordinateResolver(project),center=galaxyTargetPosition(project,id),origin=r.positionOf(id);t.owner.position=r.fromWorld({x:origin.x+world.x-center.x,y:origin.y+world.y-center.y,z:origin.z+world.z-center.z},t.owner.spaceId);return project;}const galaxy=t&&resolveGalaxies(project).find(g=>g.id===t.owner.id);if(!t||!galaxy)throw Error('Select a placed density child.');
    const root=/** @type {Vector} */(worldToGalaxy(galaxy,world)),value=structuredClone(t.value);
    if(t.part.kind==='component'){const c=/** @type {import('../libraries/galaxy/field.js').Component} */(value);c.center=groupPoint(t.recipe,c.groupId,root,true);}
    else if(t.part.kind==='group'){const g=/** @type {import('../libraries/galaxy/operators.js').FieldGroup} */(value);g.center=groupPoint(t.recipe,g.parentId,root,true);}
    else if(t.part.kind==='brush')Object.assign(value,{x:root[0],y:root[1],z:root[2]});
    else{const op=/** @type {import('../libraries/galaxy/operators.js').Operator} */(value);if(op.frame==='group')op.position=groupPoint(t.recipe,op.owner,root,true);else{const c=t.recipe.field.components.find(c=>c.id===op.owner);if(!c)throw Error('Missing operator owner.');const local=partPoint(t.recipe,{kind:'component',id:c.id},root,true);op.position=op.frame==='curve'&&c.curve?curvePoint(c.curve,local,op.referenceLength):local;}}
    const recipe=replacePart(t.recipe,t.part,value);const owner=project.celestialGroups.find(g=>g.id===t.owner.id);if(owner)setDensity(owner,recipe);return project;
}
/** @param {Project} project @param {string[]} ids */
export function rootGalaxyTargets(project,ids){const selected=new Set(ids);return ids.filter(id=>{let t=resolveGalaxyTarget(project,id);if(!t)return false;let parent=/** @type {string|null} */(t.parentId);while(parent){if(selected.has(parent))return false;const child=resolveGalaxyTarget(project,parent);parent=child?child.parentId:project.celestialGroups.find(g=>g.id===parent)?.parentGroupId??null;}return true;});}
/** Generic names share the same identities and implementation as legacy target APIs. */
export const densityChildren=galaxyChildren,resolveDensityTarget=resolveGalaxyTarget,densityTargetId=galaxyTargetId;

/** @param {Project} project @param {NonNullable<ReturnType<typeof resolveGalaxyTarget>>} target */
function nativeFrame(project,target){if(!target.native)return null;const r=createCoordinateResolver(project);return {id:target.id,definition:target.recipe,position:r.positionOf(target.id),fieldUnitRoot:convertDistance(target.recipe.fieldUnitLy,'ly',r.rootUnit),bounds:{min:[0,0,0],max:[0,0,0]}};}
