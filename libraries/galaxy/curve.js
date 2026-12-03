// @ts-check
/** @typedef {[number,number,number]} Vector */
/** Width and thickness are Gaussian sigmas in component-local units (1 = 50,000 ly).
 * @typedef {{position:Vector,width:number,thickness:number,strength:number}} CurvePoint */
/** @typedef {{closed:boolean,points:CurvePoint[]}} DensityCurve */
/** @typedef {{a:Vector,b:Vector,across:Vector,up:Vector,width:number[],thickness:number[],strength:number[],min:Vector,max:Vector,along:number}} Segment */
export const maxCurvePoints=24, maxCurveSegments=1024, curveSubdivisions=6;
/** @type {WeakMap<DensityCurve,Segment[]>} */ const geometry=new WeakMap();
/** Immutable CPU curve support index. Worker brick production must not scan every
 * chord of every component at every voxel. This changes search only, not kernels. */
/** @typedef {{min:number[],max:number[],segments:Segment[],children:CurveNode[]}} CurveNode */
/** @type {WeakMap<DensityCurve,CurveNode>} */const supportIndices=new WeakMap();
/** @param {Segment[]} segments @returns {CurveNode} */
function curveIndex(segments){const min=[0,1,2].map(i=>Math.min(...segments.map(s=>s.min[i]))),max=[0,1,2].map(i=>Math.max(...segments.map(s=>s.max[i])));
    if(segments.length<=4)return {min,max,segments,children:[]};const axis=max.map((n,i)=>n-min[i]).reduce((best,n,i,a)=>n>a[best]?i:best,0),sorted=segments.slice().sort((a,b)=>(a.min[axis]+a.max[axis])-(b.min[axis]+b.max[axis])),half=sorted.length>>1;
    return {min,max,segments:[],children:[curveIndex(sorted.slice(0,half)),curveIndex(sorted.slice(half))]};}
/** @param {number[]} a @param {number[]} b */const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
/** @param {number[]} v @returns {Vector} */const normalize=v=>{const n=Math.hypot(...v);return n>1e-10?/** @type {Vector} */(v.map(x=>x/n)):[1,0,0];};
/** @param {number[]} a @param {number[]} b @returns {Vector} */const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
/** Deterministic uniform Catmull–Rom, six bounded chords per control interval.
 * Profiles use smoothstep over each control interval; sampled chord endpoints interpolate
 * linearly in the evaluator. Transported cross-section axes avoid a global-up singularity.
 * @param {DensityCurve} curve @returns {Segment[]} */
export function curveSegments(curve){
    const cached=geometry.get(curve);if(cached)return cached;
    const points=curve.points,n=points.length,segments=/** @type {Segment[]} */([]);
    if(n<2){geometry.set(curve,segments);return segments;}
    /** @param {number} index */const point=index=>points[curve.closed?(index+n)%n:Math.max(0,Math.min(n-1,index))];
    /** @param {number} interval @param {number} t */
    function sample(interval,t){
        const p0=point(interval-1),p1=point(interval),p2=point(interval+1),p3=point(interval+2),t2=t*t,t3=t2*t,w=t2*(3-2*t);
        const position=/** @type {Vector} */(p1.position.map((a,i)=>0.5*((2*a)+(-p0.position[i]+p2.position[i])*t+(2*p0.position[i]-5*a+4*p2.position[i]-p3.position[i])*t2+(-p0.position[i]+3*a-3*p2.position[i]+p3.position[i])*t3)));
        return {position,width:p1.width+(p2.width-p1.width)*w,thickness:p1.thickness+(p2.thickness-p1.thickness)*w,strength:p1.strength+(p2.strength-p1.strength)*w};
    }
    /** @type {Vector|null} */let across=null;let along=0;
    for(let i=0;i<(curve.closed?n:n-1);i++)for(let j=0;j<curveSubdivisions;j++){
        const a=sample(i,j/curveSubdivisions),b=sample(i,(j+1)/curveSubdivisions),delta=b.position.map((v,k)=>v-a.position[k]),length=Math.hypot(...delta);
        if(length<1e-8)continue;
        const tangent=normalize(delta);
        if(across){const old=/** @type {Vector} */(across),projection=old.map((v,k)=>v-dot(old,tangent)*tangent[k]);across=Math.hypot(...projection)>1e-6?normalize(projection):null;}
        if(!across)across=normalize(cross(Math.abs(tangent[1])<0.95?[0,1,0]:[0,0,1],tangent));
        const up=normalize(cross(tangent,across)),radius=5*Math.max(a.width,b.width,a.thickness,b.thickness);
        segments.push({a:a.position,b:b.position,across:[...across],up,width:[a.width,b.width],thickness:[a.thickness,b.thickness],strength:[a.strength,b.strength],
            min:/** @type {Vector} */(a.position.map((v,k)=>Math.min(v,b.position[k])-radius)),max:/** @type {Vector} */(a.position.map((v,k)=>Math.max(v,b.position[k])+radius)),along});along+=length;
    }
    geometry.set(curve,segments);return segments;
}
/** A component is the maximum of its segment kernels, not a sum of overlapping chords.
 * Distinct components still add/subtract before the field clamp. Rounded endpoints use
 * the width as axial sigma; support ends at five sigmas.
 * @param {Vector} p @param {Segment} s */
export function sampleSegment(p,s){
    if(p.some((n,i)=>n<s.min[i]||n>s.max[i]))return 0;
    const d=s.b.map((n,i)=>n-s.a[i]),v=p.map((n,i)=>n-s.a[i]),len=dot(d,d),t=Math.max(0,Math.min(1,dot(v,d)/len));
    const offset=v.map((n,i)=>n-t*d[i]),w=s.width[0]+(s.width[1]-s.width[0])*t,h=s.thickness[0]+(s.thickness[1]-s.thickness[0])*t;
    const radial=dot(offset,s.across)/w,vertical=dot(offset,s.up)/h,axial=dot(offset,d)/Math.sqrt(len)/w,q=radial*radial+vertical*vertical+axial*axial;
    return q<25?Math.exp(-0.5*q)*(s.strength[0]+(s.strength[1]-s.strength[0])*t):0;
}
/** @param {DensityCurve} curve @param {Vector} p */
export function sampleCurve(curve,p){let root=supportIndices.get(curve);if(!root){root=curveIndex(curveSegments(curve));supportIndices.set(curve,root);}let value=0;
    /** @param {CurveNode} node */
    function visit(node){if(p.some((n,i)=>n<node.min[i]||n>node.max[i]))return;for(const segment of node.segments)value=Math.max(value,sampleSegment(p,segment));for(const child of node.children)visit(child);}
    visit(root);return value;}
/** @param {DensityCurve} curve */
export function curveBounds(curve){
    const segments=curveSegments(curve),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(const s of segments)for(let i=0;i<3;i++){min[i]=Math.min(min[i],s.min[i]);max[i]=Math.max(max[i],s.max[i]);}
    return segments.length?{min,max}:{min:[-0.001,-0.001,-0.001],max:[0.001,0.001,0.001]};
}
