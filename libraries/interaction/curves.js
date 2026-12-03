// @ts-check
import {createPointController,createScalarController} from './controller.js';

/** The caller supplies coordinates/channels, independently of its curve evaluator.
 * Catmull–Rom, Bezier, and graph curves can all expose the same point handles.
 * @param {{point:(index:number)=>number[],setPoint:(index:number,value:number[])=>void,
 * channel?:(index:number,name:string)=>number,setChannel?:(index:number,name:string,value:number)=>void,
 * begin?:(label:string)=>void,commit?:()=>void,cancel?:()=>void}} binding */
export function createCurveController(binding) {
    /** @type {Set<ReturnType<typeof createPointController>|ReturnType<typeof createScalarController>>} */const owned=new Set();
    /** @type {object|null} */let owner=null;
    /** @template T @param {string} label @param {()=>T} read @param {(value:T)=>void} preview */
    function adapter(label,read,preview) {
        const token={};
        return {read,preview,begin(){if(owner)throw Error('Another curve handle owns this edit.');owner=token;try{binding.begin?.(label);}catch(error){owner=null;throw error;}},
            commit(){owner=null;binding.commit?.();},cancel(/** @type {T} */before){owner=null;if(binding.cancel)binding.cancel();else preview(before);}};
    }
    return {
        /** @param {number} index */point(index) {
            const c=createPointController(adapter('Move curve point',()=>binding.point(index),value=>binding.setPoint(index,value)));owned.add(c);return c;
        },
        /** @param {number} index @param {string} name @param {{min?:number,max?:number}} [range] */
        channel(index,name,range={}) {
            if(!binding.channel||!binding.setChannel)throw Error('This curve has no editable channels.');
            const read=binding.channel,set=binding.setChannel;
            const c=createScalarController({...adapter(`Edit ${name}`,()=>read(index,name),value=>set(index,name,value)),...range});owned.add(c);return c;
        },
        dispose(){for(const c of owned)c.dispose();owned.clear();}
    };
}

/** Generic ring data. Optional rim is a 3D point in the ring's local space.
 * The host derives radius and orientation from that point in one edit.
 * @param {{center:import('./controller.js').Binding<number[]>,radius:import('./controller.js').Binding<number>,rim?:import('./controller.js').Binding<number[]>}} binding */
export function createRingController(binding) {
    /** @type {object|null} */let owner=null;
    /** @template T @param {import('./controller.js').Binding<T>} source */
    function exclusive(source) {
        const token={};
        return {...source,begin(){if(owner)throw Error('Another ring handle owns this edit.');owner=token;try{source.begin?.();}catch(error){owner=null;throw error;}},
            commit(/** @type {T} */value,/** @type {T} */before){owner=null;source.commit?.(value,before);},
            cancel(/** @type {T} */before){owner=null;if(source.cancel)source.cancel(before);else source.preview(before);}};
    }
    const center=createPointController(exclusive(binding.center)),radius=createScalarController({...exclusive(binding.radius),min:0});
    const rim=binding.rim?createPointController({...exclusive(binding.rim),validate(value){
        if(value.length!==3)throw Error('A ring rim requires a 3D position.');
        binding.rim?.validate?.(value);
    }}):null;
    return {center,radius,rim,dispose(){center.dispose();radius.dispose();rim?.dispose();}};
}

/** Uniform Catmull–Rom interpolation in any number of dimensions. A graph may use
 * 2 dimensions; a spatial curve uses 3. Scalar channel profiles are evaluated separately.
 * @param {number[][]} points @param {number} t @param {boolean} [closed] */
export function sampleCatmullRom(points,t,closed=false) {
    if(!points.length||!Number.isFinite(t))throw Error('A curve requires points and a finite parameter.');
    const dimensions=points[0].length;
    if(!dimensions||points.some(p=>p.length!==dimensions||!p.every(Number.isFinite)))throw Error('Curve dimensions must match.');
    const intervals=closed?points.length:Math.max(1,points.length-1),u=Math.max(0,Math.min(1,t))*intervals;
    const i=Math.min(intervals-1,Math.floor(u)),f=u-i;
    /** @param {number} n */const point=n=>points[closed?(n%points.length+points.length)%points.length:Math.max(0,Math.min(points.length-1,n))];
    const a=point(i-1),b=point(i),c=point(i+1),d=point(i+2);
    return b.map((value,k)=>0.5*((2*value)+(-a[k]+c[k])*f+(2*a[k]-5*value+4*c[k]-d[k])*f*f+(-a[k]+3*value-3*c[k]+d[k])*f*f*f));
}

/** A graph is a function of its horizontal coordinate, not spline time. This
 * monotone-domain profile uses smoothstep per interval without overshooting values.
 * @param {number[][]} points @param {number} x */
export function sampleScalarProfile(points,x) {
    if(!Number.isFinite(x)||!points.length||points.some((p,i)=>p.length!==2||!p.every(Number.isFinite)||(i>0&&p[0]<=points[i-1][0])))throw Error('A profile needs finite points in increasing domain order.');
    if(x<=points[0][0])return points[0][1];
    for(let i=1;i<points.length;i++)if(x<=points[i][0]){const a=points[i-1],b=points[i],t=(x-a[0])/(b[0]-a[0]),s=t*t*(3-2*t);return a[1]+(b[1]-a[1])*s;}
    return points[points.length-1][1];
}
