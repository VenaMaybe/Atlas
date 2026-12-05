// @ts-check
import {spiralArmProfile} from './spiral.js';
import { noise } from './density.js';
import { curveSegments,curveBounds,sampleCurve,maxCurvePoints,maxCurveSegments } from './curve.js';

/** @typedef {[number, number, number]} Vector */
/** Components use galaxy-local units: 1 = 50,000 ly. Euler rotations are radians, XYZ.
 * `parameters`: Gaussian sigmas XYZ; disk radial scale/height; spiral arms/winding/width/height;
 * ring radius/width/height. Transforms are translation × rotation × scale.
 * @typedef {{id:string, name:string, kind:'gaussian'|'disk'|'spiral'|'ring'|'curve', enabled:boolean, density:number,
 * center:Vector, rotation:Vector, scale:Vector, parameters:[number,number,number,number], textured:boolean,radius?:number,envelope?:'legacy'|'support',curve?:import('./curve.js').DensityCurve,groupId?:string}} Component */
/** @typedef {{strength:number, octaves:number}} Detail */
/** @typedef {{version:1, seed:number, irregularity:number, components:Component[], detail:Detail, edits:import('./density.js').Brush[]}} Field */
export const maxComponents = 16;
export const maxEdits = 5000;
/** @param {number} n */
export const clampDensity = n => Math.max(0, Math.min(1, n));
/** @param {number} lo @param {number} hi @param {number} value */
export function smoothstep(lo, hi, value) { const t = clampDensity((value - lo) / (hi - lo)); return t * t * (3 - 2 * t); }
/** Smoothly suppress frequencies unresolved by either pixel or ray sampling. @param {number} footprint @param {number} frequency */
export function frequencyWeight(footprint, frequency) { return 1 - smoothstep(0.2, 0.5, footprint * frequency); }

/** Existing sliders are a template builder; they create ordinary editable components.
 * Interior profiles retain the template equations; finite support follows the
 * authored dimensions instead of the original unit-sized crop.
 * @param {import('./density.js').Structure} s @returns {Field} */
export function fieldFromStructure(s) {
    /** @param {string} id @param {Component['kind']} kind @param {number} density @param {Component['parameters']} parameters @param {boolean} textured @returns {Component} */
    const component = (id, kind, density, parameters, textured) => ({ id, name: id, kind, density, parameters, textured, enabled: true, center: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
    const components = [component('Bulge', 'gaussian', 0.65, [s.bulge / Math.sqrt(3.6), s.bulge * 0.6 / Math.sqrt(3.6), s.bulge / Math.sqrt(3.6), 0], false)];
    if (s.shape === 'spiral') {
        components.push(component('Disk', 'disk', 0.055, [0.5, s.thickness, 0, 0], true));
        components.push(component('Arms', 'spiral', 0.82, [s.arms, s.winding, s.width, s.thickness], true));
    } else if (s.shape === 'ring') components.push(component('Ring', 'ring', 1, [0.57, s.width, s.thickness, 0], true));
    else components.push(component('Ellipsoid', 'gaussian', 1, [0.35, s.thickness * 1.5, 0.24, 0], true));
    return { version: 1, seed: s.seed, irregularity: s.irregularity, components, detail: { strength: 0, octaves: 6 }, edits: [] };
}
/** @param {Vector} p @param {Component} c @param {boolean} [inverse] @returns {Vector} */
export function transformPoint(p, c, inverse = false) {
    let [x, y, z] = p;
    const [rx, ry, rz] = c.rotation;
    /** @param {number} a @param {number} b @param {number} angle */
    const turn = (a, b, angle) => [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)];
    if (inverse) {
        x -= c.center[0]; y -= c.center[1]; z -= c.center[2];
        [y, z] = turn(y, z, -rx); [z, x] = turn(z, x, -ry); [x, y] = turn(x, y, -rz);
        return [x / c.scale[0], y / c.scale[1], z / c.scale[2]];
    }
    x *= c.scale[0]; y *= c.scale[1]; z *= c.scale[2];
    [x, y] = turn(x, y, rz); [z, x] = turn(z, x, ry); [y, z] = turn(y, z, rx);
    return [x + c.center[0], y + c.center[1], z + c.center[2]];
}
/** @param {Component} c */
export function componentHeight(c) {
    if(c.kind==='curve')return 0;
    const height = c.kind === 'gaussian' ? c.parameters[1] : c.kind === 'spiral' ? c.parameters[3] : c.kind === 'disk' ? c.parameters[1] : c.parameters[2];
    return height*5+(c.kind==='gaussian'?0:.035);
}
/** Finite numerical support follows authored dimensions, never a fixed unit box.
 * Five Gaussian sigmas / exponential scale lengths are tail approximations,
 * not maximum object sizes. A spiral has an explicitly authored outer radius.
 * @param {Component} c */
export function componentRadius(c){
    if(c.kind==='disk')return c.parameters[0]*5;
    if(c.kind==='ring')return c.parameters[0]+c.parameters[1]*5+.05;
    if(c.kind==='gaussian')return Math.max(c.parameters[0],c.parameters[2])*5;
    return c.radius??1;
}
/** @param {Component} c */
export function componentBounds(c){
    if(c.kind==='curve'&&c.curve)return curveBounds(c.curve);
    if(c.kind==='gaussian')return {min:c.parameters.slice(0,3).map(n=>-5*n),max:c.parameters.slice(0,3).map(n=>5*n)};
    const h=componentHeight(c),r=componentRadius(c);return {min:[-r,-h,-r],max:[r,h,r]};
}
/** Conservative finite support, including transformed components and all brush spheres. @param {Field} field */
export function fieldBounds(field) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    /** @param {Vector} p */
    const include = p => { for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i]); max[i] = Math.max(max[i], p[i]); } };
    for (const c of field.components) if (c.enabled) {
        const b=componentBounds(c);
        for (const x of [b.min[0],b.max[0]]) for (const y of [b.min[1],b.max[1]]) for (const z of [b.min[2],b.max[2]]) include(transformPoint([x,y,z],c));
    }
    for (const b of field.edits) for (const sign of [-1, 1]) include([b.x + sign * b.radius, b.y + sign * b.radius, b.z + sign * b.radius]);
    // Empty fields have a preview box; actual fields use relative padding so
    // small shapes and displaced components do not inherit a fixed-size domain.
    if(!min.every(Number.isFinite))return {min:[-.015,-.015,-.015],max:[.015,.015,.015]};
    const margin=max.map((n,i)=>(n-min[i])*.0075);
    return { min: min.map((n,i) => n-margin[i]), max: max.map((n,i) => n+margin[i]) };
}
/** Continuous bounded contribution before composition. @param {Vector} position @param {Component} c @param {number} irregularity @param {number} coarse */
export function sampleComponent(position, c, irregularity = 0, coarse = 0) {
    if (!c.enabled) return 0;
    const [x, y, z] = transformPoint(position, c, true), r = Math.hypot(x, z), a = c.parameters;
    if(c.kind==='curve')return c.curve?c.density*sampleCurve(c.curve,[x,y,z]):0;
    if(c.kind==='gaussian'){
        const q=(x/a[0])**2+(y/a[1])**2+(z/a[2])**2;return q<25?c.density*Math.exp(-0.5*q):0;
    }
    if (r >= componentRadius(c) || Math.abs(y) >= componentHeight(c)) return 0;
    const warp = irregularity * 0.035 * Math.sin(x * 8 + z * 5);
    const h = c.kind === 'spiral' ? a[3] : c.kind === 'disk' ? a[1] : a[2];
    const vertical = Math.exp(-0.5 * ((y - warp) / h) ** 2);
    let shape,edge;
    if (c.kind === 'disk'){const q=r/a[0];shape=Math.exp(-q)*(.65+.175*q);edge=1-smoothstep(4,5,q);}
    else if (c.kind === 'ring'){const q=(r-a[0]+coarse*irregularity*.1)/a[1];shape=Math.exp(-.5*q*q);edge=1-smoothstep(4,5,Math.abs(q));}
    else {
        const radius=c.radius??1,q=r/radius,phase = Math.atan2(z, x) - Math.log(Math.max(q, 0.07)) * a[1] + coarse * irregularity * 0.8;
        shape = spiralArmProfile(phase,a[0],Math.max(r,.1*radius)/(a[2]*(0.45+0.65*q))) * (0.65+0.35*q);
        edge=1-smoothstep(.8,1,q);
    }
    return c.density * shape * vertical * edge;
}
/** @param {Vector} p @param {Field} field @param {number} [footprint] */
export function multiscaleDetail(p, field, footprint = 0) {
    let value = 0, amplitude = 0.5, frequency = 32;
    for (let octave = 0; octave < field.detail.octaves; octave++) {
        const weight = frequencyWeight(footprint, frequency); if (weight <= 0) break;
        value += amplitude * weight * (noise(p[0] * frequency, p[1] * frequency, p[2] * frequency, field.seed + 31 + octave) * 2 - 1);
        frequency *= 2; amplitude *= 0.65;
    }
    return value * field.detail.strength;
}
/** Ordered sculpt operations clamp after each stamp, preserving Add/Carve order.
 * @param {number} density @param {Vector} p @param {import('./density.js').Brush[]} edits */
export function applyEdits(density, p, edits) {
    for (const b of edits) {
        const q = Math.hypot(p[0] - b.x, p[1] - b.y, p[2] - b.z) / b.radius;
        if (q < 1) density = clampDensity(density + b.amount * (1 - smoothstep(0, 1, q)));
    }
    return density;
}
/** Canonical CPU evaluator. `footprint=0` gives the full finite-band definition.
 * @param {Field} field @param {Vector} p @param {number} [footprint] @param {import('./density.js').Brush[]} [edits] */
export function sampleField(field, p, footprint = 0, edits = field.edits) {
    const coarse = (noise(p[0] * 5, p[1] * 10, p[2] * 5, field.seed) - 0.5) * frequencyWeight(footprint, 10);
    const fine = 0.5 + (noise(p[0] * 22, p[1] * 32, p[2] * 22, field.seed + 9) - 0.5) * frequencyWeight(footprint, 32);
    const mottle = 0.65 + coarse * field.irregularity * 0.7 + fine * 0.35;
    let plain = 0, textured = 0;
    for (const c of field.components) {
        const value = sampleComponent(p, c, field.irregularity, coarse);
        if (c.textured) textured += value; else plain += value;
    }
    const base = clampDensity(plain + textured * mottle * (1 + multiscaleDetail(p, field, footprint)));
    return applyEdits(base, p, edits);
}

/** Validate on import and on component edits, before mutating a live study. @param {unknown} value @returns {Field} */
export function readField(value) {
    const f = /** @type {Field} */ (value);
    /** @param {unknown} n @param {number} lo @param {number} hi */
    const valid = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
    const vector = (/** @type {unknown} */ v) => Array.isArray(v) && v.length === 3 && v.every(n => typeof n==='number'&&Number.isFinite(n));
    if (!f || f.version !== 1 || !valid(f.seed, 0, 999999) || !Number.isInteger(f.seed) || !valid(f.irregularity, 0, 1)) throw Error('Invalid density field.');
    if (!f.detail || !valid(f.detail.strength, 0, 1) || !Number.isInteger(f.detail.octaves) || !valid(f.detail.octaves, 0, 6)) throw Error('Invalid procedural detail.');
    if (!Array.isArray(f.components) || f.components.length > maxComponents) throw Error(`This experiment supports at most ${maxComponents} components.`);
    const ids = new Set();let segments=0;
    for (const c of f.components) {
        if (!c || typeof c.id !== 'string' || !c.id || ids.has(c.id) || typeof c.name !== 'string' || typeof c.enabled !== 'boolean' || typeof c.textured !== 'boolean') throw Error('Invalid or duplicate component.');
        ids.add(c.id);
        if(c.groupId!==undefined&&(typeof c.groupId!=='string'||!c.groupId))throw Error('Invalid component field group reference.');
        if (!['gaussian', 'disk', 'spiral', 'ring','curve'].includes(c.kind) || !vector(c.center) || !vector(c.rotation) || !vector(c.scale) || c.scale.some(n => n < 1e-12) || !valid(c.density, -4, 4)) throw Error('Invalid component transform or density.');
        if(c.radius!==undefined&&!valid(c.radius,1e-12,Infinity))throw Error('Spiral outer radius must be finite and positive.');
        if(c.envelope!==undefined&&!['legacy','support'].includes(c.envelope))throw Error('Invalid component envelope.');
        if(c.kind==='curve'){
            if(!c.curve||typeof c.curve.closed!=='boolean'||!Array.isArray(c.curve.points)||c.curve.points.length>maxCurvePoints)throw Error(`A curve supports 0–${maxCurvePoints} control points.`);
            for(const p of c.curve.points)if(!p||!vector(p.position)||!valid(p.width,1e-12,Infinity)||!valid(p.thickness,1e-12,Infinity)||!valid(p.strength,0,4))throw Error('Invalid curve point or profile (positive width and thickness required).');
            segments+=curveSegments(c.curve).length;
        }
        if (!Array.isArray(c.parameters) || c.parameters.length !== 4 || !c.parameters.every(n => valid(n, 0, Infinity))) throw Error('Invalid component parameters.');
        const positive = c.kind==='curve'?[]:c.kind === 'spiral' ? [0, 1, 2, 3] : c.kind === 'disk' ? [0, 1] : [0, 1, 2];
        if(c.kind==='spiral'&&c.parameters[0]<1)throw Error('Spiral arm count must be at least 1.');
        if (positive.some(i => c.parameters[i] < 1e-12)) throw Error('Component dimensions must be positive.');
    }
    if(segments>maxCurveSegments)throw Error(`This study supports at most ${maxCurveSegments} derived curve segments; no points were discarded.`);
    if (!Array.isArray(f.edits) || f.edits.length > maxEdits) throw Error(`This experiment supports at most ${maxEdits.toLocaleString()} brush marks; no marks were discarded.`);
    for (const b of f.edits) if (!b || ![b.x, b.y, b.z].every(n => valid(n, -Infinity, Infinity)) || !valid(b.radius, 1e-12, Infinity) || !valid(b.amount, -1, 1)) throw Error('Invalid density edit.');
    return structuredClone(f);
}
