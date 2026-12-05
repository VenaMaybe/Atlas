// @ts-check
import * as THREE from 'three';
import { componentHeight,componentRadius, fieldBounds, sampleField, maxComponents } from './field.js';
import { volumeSize } from './density.js';
import {createCurveResources} from './curveResources.js';

/** @param {number[]} values */
function floatTexture(values) {
    const count = Math.max(1, Math.ceil(values.length / 4)), width = Math.ceil(Math.sqrt(count)), height = Math.ceil(count / width);
    const data = new Float32Array(width * height * 4); data.set(values);
    const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    return texture;
}
/** A uniform macrocell index stores function references, not sampled density.
 * @param {import('./field.js').Field} field @param {ReturnType<typeof fieldBounds>} bounds */
export function indexBrushes(field, bounds) {
    const dimensions = [16, 8, 16];
    /** @type {number[][]} */
    const cells = Array.from({ length: 16 * 8 * 16 }, () => []);
    for (let i = 0; i < field.edits.length; i++) {
        const b = field.edits[i], center = [b.x, b.y, b.z];
        const lower = dimensions.map((n, axis) => Math.max(0, Math.min(n - 1, Math.floor((center[axis] - b.radius - bounds.min[axis]) / (bounds.max[axis] - bounds.min[axis]) * n))));
        const upper = dimensions.map((n, axis) => Math.max(0, Math.min(n - 1, Math.floor((center[axis] + b.radius - bounds.min[axis]) / (bounds.max[axis] - bounds.min[axis]) * n))));
        for (let z = lower[2]; z <= upper[2]; z++) for (let y = lower[1]; y <= upper[1]; y++) for (let x = lower[0]; x <= upper[0]; x++) cells[x + 16 * (y + 8 * z)].push(i);
    }
    const entries = new Float32Array(cells.length * 4), references = [];
    // Reuse identical lists (especially empty or fully overlapping cells).
    const lists = new Map();
    for (let i = 0; i < cells.length; i++) {
        const key = cells[i].join(',');
        let offset = lists.get(key);
        if (offset === undefined) { offset = references.length / 4; lists.set(key, offset); for (const ref of cells[i]) references.push(ref, 0, 0, 0); }
        entries[i * 4] = offset; entries[i * 4 + 1] = cells[i].length;
    }
    const cellTexture = new THREE.DataTexture(entries, 64, cells.length / 64, THREE.RGBAFormat, THREE.FloatType); cellTexture.needsUpdate = true;
    const indexTexture = floatTexture(references);
    const brushTexture = floatTexture(field.edits.flatMap(b => [b.x, b.y, b.z, b.radius, b.amount, 0, 0, 0]));
    return { cellTexture, indexTexture, brushTexture, kernels: cells.map(cell => cell.map(index => field.edits[index])), references: references.length / 4,
        bytes: entries.byteLength + (indexTexture.image.data?.byteLength || 0) + (brushTexture.image.data?.byteLength || 0),
        dispose() { cellTexture.dispose(); indexTexture.dispose(); brushTexture.dispose(); } };
}

/** Renderer-owned caches, regenerated from the model. No model depends on these objects.
 * @param {import('./field.js').Field} initial */
export function createFieldResources(initial) {
    let curveStride=1;
    let field = initial, bounds = fieldBounds(field), brushes = indexBrushes(field, bounds),curves=createCurveResources(field,bounds,curveStride);
    let cacheValid = false, bakeMilliseconds = 0;
    function emptyCache() {
        const texture = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1);
        texture.format = THREE.RedFormat; texture.type = THREE.UnsignedByteType; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.unpackAlignment = 1;
        return texture;
    }
    let texture = emptyCache();
    const uniforms = {
        ...curves.uniforms,componentRadius:{value:new Float32Array(maxComponents)},
        fieldSeed: { value: field.seed }, irregularity: { value: field.irregularity }, detailStrength: { value: field.detail.strength }, detailOctaves: { value: field.detail.octaves },
        componentCount: { value: 0 }, componentLocal: { value: Array.from({ length: maxComponents }, () => new THREE.Matrix4()) },
        componentShape: { value: Array.from({ length: maxComponents }, () => new THREE.Vector4()) }, componentMeta: { value: Array.from({ length: maxComponents }, () => new THREE.Vector4()) },
        boundsMin: { value: new THREE.Vector3(...bounds.min) }, boundsMax: { value: new THREE.Vector3(...bounds.max) },
        editCount: { value: field.edits.length }, brushData: { value: brushes.brushTexture }, brushCells: { value: brushes.cellTexture }, brushIndices: { value: brushes.indexTexture },
        brushDataSize: { value: new THREE.Vector2() }, brushIndexSize: { value: new THREE.Vector2() }
    };
    /** @param {import('./field.js').Field} next */
    function update(next,stride=curveStride) {
        const nextBounds=fieldBounds(next),sameBounds=JSON.stringify(nextBounds)===JSON.stringify(bounds);
        const sameBrushes=next.edits===field.edits&&sameBounds,sameCurves=next.components===field.components&&sameBounds&&stride===curveStride;curveStride=stride;
        field = next; bounds = nextBounds; cacheValid = false; bakeMilliseconds = 0;
        texture.dispose(); texture = emptyCache();
        if(!sameBrushes){brushes.dispose(); brushes = indexBrushes(field, bounds);}
        if(!sameCurves){curves.dispose();curves=createCurveResources(field,bounds,curveStride);for(const [key,uniform]of Object.entries(curves.uniforms))/** @type {Record<string,THREE.IUniform>} */(uniforms)[key].value=uniform.value;}
        uniforms.fieldSeed.value = field.seed; uniforms.irregularity.value = field.irregularity;
        uniforms.detailStrength.value = field.detail.strength; uniforms.detailOctaves.value = field.detail.octaves;
        uniforms.componentCount.value = field.components.length;
        field.components.forEach((c, i) => {
            const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...c.rotation, 'XYZ'));
            uniforms.componentLocal.value[i].compose(new THREE.Vector3(...c.center), quaternion, new THREE.Vector3(...c.scale)).invert();
            uniforms.componentShape.value[i].fromArray(c.parameters);
            uniforms.componentMeta.value[i].set(['gaussian', 'disk', 'spiral', 'ring','curve'].indexOf(c.kind), c.enabled ? c.density : 0, c.textured ? 1 : 0, componentHeight(c));
            uniforms.componentRadius.value[i]=componentRadius(c);
        });
        uniforms.boundsMin.value.fromArray(bounds.min); uniforms.boundsMax.value.fromArray(bounds.max);
        uniforms.editCount.value = field.edits.length;
        uniforms.brushData.value = brushes.brushTexture; uniforms.brushCells.value = brushes.cellTexture; uniforms.brushIndices.value = brushes.indexTexture;
        uniforms.brushDataSize.value.set(brushes.brushTexture.image.width, brushes.brushTexture.image.height);
        uniforms.brushIndexSize.value.set(brushes.indexTexture.image.width, brushes.indexTexture.image.height);
    }
    function ensureCache() {
        if (cacheValid) return;
        const started = performance.now(), size = volumeSize;
        const data = new Uint8Array(size.x * size.y * size.z);
        const extent = bounds.max.map((n, i) => n - bounds.min[i]);
        const footprint = Math.max(extent[0] / size.x, extent[1] / size.y, extent[2] / size.z);
        for (let z = 0; z < size.z; z++) for (let y = 0; y < size.y; y++) for (let x = 0; x < size.x; x++) {
            const p = /** @type {import('./field.js').Vector} */ ([x, y, z].map((n, axis) => bounds.min[axis] + (n + 0.5) / [size.x, size.y, size.z][axis] * extent[axis]));
            const cell = p.map((v, axis) => Math.max(0, Math.min([16,8,16][axis] - 1, Math.floor((v - bounds.min[axis]) / extent[axis] * [16,8,16][axis]))));
            const edits = brushes.kernels[cell[0] + 16 * (cell[1] + 8 * cell[2])];
            data[x + size.x * (y + size.y * z)] = Math.round(sampleField(field, p, footprint, edits) * 255);
        }
        texture.image = { data, width: size.x, height: size.y, depth: size.z }; texture.needsUpdate = true;
        cacheValid = true; bakeMilliseconds = performance.now() - started;
    }
    update(field);
    return { uniforms, get texture() { return texture; }, update,ensureCache,setCurveStride(/** @type {number} */stride){if(stride!==curveStride)update(field,stride);},get field() { return field; }, get bounds() { return bounds; },
        stats: () => ({ cacheBytes: cacheValid ? texture.image.data?.byteLength || 0 : 0, brushIndexBytes: brushes.bytes, brushReferences: brushes.references, componentUniformBytes: maxComponents * (16 + 4 + 4+1) * 4, bakeMilliseconds,curveBytes:curves.bytes,curveSegments:curves.count,curveStride }),
        dispose() { texture.dispose(); brushes.dispose();curves.dispose(); }
    };
}
