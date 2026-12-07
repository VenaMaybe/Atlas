// @ts-check
import {createCoordinateResolver,getDescendantIds,isEntityPlaced} from './celestialScene.js';
import {galaxyChildren,resolveGalaxyTarget,galaxyTargetPosition,targetPoint} from './galaxyTargets.js';
import {curveSegments} from '../libraries/galaxy/curve.js';
import {convertDistance} from './units.js';

/** Authored dimensions, rather than the five-sigma tails reserved for sampling.
 * @param {import('../libraries/galaxy/field.js').Component} c @returns {number[][]} */
function componentPoints(c){
    if(c.kind==='curve'&&c.curve)return curveSegments(c.curve).flatMap(s=>[s.a,s.b].flatMap((p,j)=>{
        const r=Math.max(s.width[j],s.thickness[j]);
        return corners(p.map(n=>n-r),p.map(n=>n+r));
    }));
    const a=c.parameters;
    const r=c.kind==='spiral'?c.radius??1:c.kind==='ring'?a[0]+a[1]:a[0];
    const h=c.kind==='gaussian'?a[1]:c.kind==='spiral'?a[3]:c.kind==='disk'?a[1]:a[2];
    const extent=c.kind==='gaussian'?a.slice(0,3):[r,h,r];
    return corners(extent.map(n=>-n),extent);
}
/** @param {number[]} min @param {number[]} max */
function corners(min,max){return [min[0],max[0]].flatMap(x=>[min[1],max[1]].flatMap(y=>[min[2],max[2]].map(z=>[x,y,z])));}

/** Frame scene contents and legacy recipe children without counting cache support
 * or a nonempty container's potentially distant origin a second time.
 * @param {import('./projectData.js').Project} project @param {string[]} selected */
export function selectionBounds(project,selected){
    const resolver=createCoordinateResolver(project),ids=new Set(selected);
    for(const id of selected)for(const child of getDescendantIds(project,id))ids.add(child);
    for(const id of [...ids])for(const child of galaxyChildren(project,id))ids.add(child.id);
    // A selected legacy recipe group includes its nested recipe contents.
    for(const group of selected){
        const t=resolveGalaxyTarget(project,group);
        if(t?.part.kind!=='group')continue;
        for(const child of galaxyChildren(project,t.owner.id)){
            let parent=child.parentId;
            while(parent){if(parent===group){ids.add(child.id);break;}parent=resolveGalaxyTarget(project,parent)?.parentId??null;}
        }
    }
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    /** @param {number[]} p */
    const include=p=>p.forEach((n,i)=>{min[i]=Math.min(min[i],n);max[i]=Math.max(max[i],n);});
    const entities=[...project.celestialGroups,...project.celestialObjects];
    const containers=[];
    for(const id of ids){
        const t=resolveGalaxyTarget(project,id);
        if(t){
            if(!isEntityPlaced(project,t.owner.id))continue;
            if(t.part.kind==='group'){containers.push(id);continue;}
            if(t.part.kind==='component'){
                const c=t.recipe.field.components.find(c=>c.id===t.part.id);
                if(c)for(const p of componentPoints(c))include(targetPoint(project,id,/** @type {[number,number,number]} */(p)));
            }else{
                const p=galaxyTargetPosition(project,id);include([p.x,p.y,p.z]);
            }
            continue;
        }
        const entity=entities.find(e=>e.id===id);
        if(!entity||!isEntityPlaced(project,id))continue;
        if(entity.kind==='celestialGroup'){containers.push(id);continue;}
        const p=resolver.positionOf(id),r=entity.properties.radiusKm===null?0:convertDistance(entity.properties.radiusKm,'km',resolver.rootUnit);
        for(const corner of corners([p.x-r,p.y-r,p.z-r],[p.x+r,p.y+r,p.z+r]))include(corner);
    }
    // Empty groups are still valid frame targets.
    if(!Number.isFinite(min[0]))for(const id of containers){const p=resolveGalaxyTarget(project,id)?galaxyTargetPosition(project,id):resolver.positionOf(id);include([p.x,p.y,p.z]);}
    if(!Number.isFinite(min[0]))throw Error('Select a placed object to frame.');
    return {min,max};
}
