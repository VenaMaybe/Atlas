// @ts-check
import * as THREE from 'three';
import { sourcePoint, transformedBounds, intersects } from './spatial.js';
import { createLodMetric } from './lod.js';
/** @typedef {{camera:THREE.PerspectiveCamera|THREE.OrthographicCamera,controls:{target:THREE.Vector3},element:HTMLElement}} View */
/** @param {View} view @param {import('./spatial.js').Bounds} bounds @param {number} width @param {number} height */
export function projectBounds(view,bounds,width,height){
    view.camera.updateMatrixWorld();const points=/** @type {number[][]} */([]);let minDepth=Infinity,maxDepth=-Infinity;
    for(const x of [bounds.min[0],bounds.max[0]])for(const y of [bounds.min[1],bounds.max[1]])for(const z of [bounds.min[2],bounds.max[2]]){
        const p=new THREE.Vector3(x,y,z),q=p.clone().applyMatrix4(view.camera.matrixWorldInverse);minDepth=Math.min(minDepth,-q.z);maxDepth=Math.max(maxDepth,-q.z);
        p.project(view.camera);points.push([(p.x+1)*width/2,(p.y+1)*height/2]);}
    if(view.camera instanceof THREE.PerspectiveCamera&&maxDepth<=0)return null;
    if(view.camera instanceof THREE.PerspectiveCamera&&minDepth<=0)return {min:[0,0],max:[width,height],diameter:Math.max(width,height)};
    const min=[0,1].map(i=>Math.min(...points.map(p=>p[i]))),max=[0,1].map(i=>Math.max(...points.map(p=>p[i])));
    if(max[0]<0||max[1]<0||min[0]>width||min[1]>height)return null;
    return {min,max,diameter:Math.max(max[0]-min[0],max[1]-min[1])};
}
/** Select nonempty support by screen error. Physical brick size varies with level;
 * several views can request the same intrinsic page. Metadata/request work is bounded.
 * @param {View} view @param {import('./spatial.js').Source[]} sources
 * @param {ReturnType<import('./pageCache.js').createPageCache>} cache
 * @param {{width:number,height:number,errorPixels:number,maxLevel?:number|null,requestLimit:number}} settings */
export function planView(view,sources,cache,settings){
    const resolved=/** @type {{source:import('./spatial.js').Source,root:number,screen:NonNullable<ReturnType<typeof projectBounds>>}[]} */([]),far=/** @type {typeof resolved} */([]);
    let requests=0,degraded=0;cache.beginPlan(view);const admitted=new Set(),requested=new Set();
    /** @type {{source:import('./spatial.js').Source,id:number,error:number,metric:ReturnType<typeof createLodMetric>}[]} */const frontier=[];
    const projected=sources.map(source=>({source,screen:projectBounds(view,transformedBounds(source.bounds,p=>sourcePoint(source,p)),settings.width,settings.height)})).filter(e=>e.screen!==null).sort((a,b)=>(b.screen?.diameter??0)-(a.screen?.diameter??0));
    for(const {source,screen} of projected){if(!screen)continue;
        const root=cache.register(source.key,source.recipe,source.bounds),entry=cache.recipes.get(source.key);
        if(screen.diameter<4||!admitted.has(root)&&admitted.size>=Math.max(1,Math.floor(settings.requestLimit/2))){if(screen.diameter>=4)degraded++;if(!entry?.moments)cache.moment(root);far.push({source,root,screen});continue;}
        admitted.add(root);
        resolved.push({source,root,screen});
        cache.touch(root,10000);if(!requested.has(root)){requested.add(root);requests++;}const metric=createLodMetric(view,source,settings.width,settings.height);frontier.push({source,id:root,error:metric(cache.nodes[root].bounds),metric});
    }
    // Breadth by visual error, rather than depth-first refinement of the first
    // corner. Coarse parents always outrank descendants and survive eviction.
    while(frontier.length&&requests+8<=settings.requestLimit){frontier.sort((a,b)=>b.error-a.error);const next=frontier.shift();if(!next)break;
        const node=cache.nodes[next.id];if(!node.data||next.error<=settings.errorPixels||settings.maxLevel!=null&&node.level>=settings.maxLevel)continue;
        const children=cache.split(node.id);if(children<0)continue;
        for(let i=0;i<8;i++){const child=cache.nodes[children+i];if(!intersects(child.bounds,next.source.bounds))continue;
            const projected=projectBounds(view,transformedBounds(child.bounds,p=>sourcePoint(next.source,p)),settings.width,settings.height);if(!projected)continue;
            const error=next.metric(child.bounds);cache.touch(child.id,1000+Math.min(7000,1000*Math.log2(1+error/settings.errorPixels)));if(!requested.has(child.id)){requested.add(child.id);requests++;}frontier.push({source:next.source,id:child.id,error,metric:next.metric});}
    }
    cache.endPlan();return {resolved,far,requests,degraded};
}

/** Project conserved 3D channel mass into a filtered 2D footprint. A minimum filter
 * radius changes amplitude inversely, retaining energy instead of painting a minimum
 * opaque icon. Orthographic projection has no distance attenuation.
 * @param {View} view @param {import('./spatial.js').Source} source
 * @param {NonNullable<ReturnType<import('./pageCache.js').createPageCache>['recipes'] extends Map<string,infer V>?V:never>['moments']} moments
 * @param {number} width @param {number} height @param {number} frameUnit */
export function projectMoments(view,source,moments,width,height,frameUnit){
    if(!moments)return null;
    const center=sourcePoint(source,/** @type {[number,number,number]} */(moments.center)),p=new THREE.Vector3(...center),eye=p.clone().applyMatrix4(view.camera.matrixWorldInverse);
    if(view.camera instanceof THREE.PerspectiveCamera&&eye.z>=0)return null;
    const screen=p.clone().project(view.camera),jacobian=/** @type {number[][]} */([]);
    for(let i=0;i<3;i++){const local=/** @type {[number,number,number]} */([...moments.center]);local[i]+=.001;const q=new THREE.Vector3(...sourcePoint(source,local)).project(view.camera);jacobian.push([(q.x-screen.x)*width/2/.001,(q.y-screen.y)*height/2/.001]);}
    const [xx,yy,zz,xy,xz,yz]=moments.covariance,C=[[xx,xy,xz],[xy,yy,yz],[xz,yz,zz]];
    /** @param {number} a @param {number} b */
    const covariance=(a,b)=>jacobian.reduce((sum,j,i)=>sum+j[a]*jacobian.reduce((n,k,l)=>n+C[i][l]*k[b],0),0);
    const a=Math.max(.49,covariance(0,0)+.49),b=covariance(0,1),c=Math.max(.49,covariance(1,1)+.49),det=Math.max(.01,a*c-b*b);
    const pixelWorld=view.camera instanceof THREE.OrthographicCamera?(view.camera.top-view.camera.bottom)/view.camera.zoom/height:2*Math.abs(eye.z)*Math.tan(THREE.MathUtils.degToRad(view.camera.fov/2))/view.camera.zoom/height;
    const integral=source.scale**3/(pixelWorld*pixelWorld*frameUnit);
    return {center:[screen.x,screen.y],extent:[3*Math.sqrt(a),3*Math.sqrt(c)],inverse:[c/det,-b/det,a/det],mass:moments.mass.map(n=>n*integral/(2*Math.PI*Math.sqrt(det)))};
}
