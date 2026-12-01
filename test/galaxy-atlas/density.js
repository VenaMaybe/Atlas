// @ts-check
// Galaxy structure is data. It has no dependency on Three.js, cameras or pigment.
/** @typedef {{shape: string, seed: number, arms: number, winding: number, width: number, thickness: number, bulge: number, irregularity: number}} Structure */
/** @typedef {{x: number, y: number, z: number, radius: number, amount: number}} Brush */
/** @type {Readonly<Structure>} */
export const defaultStructure = Object.freeze({ shape: 'spiral', seed: 12, arms: 3, winding: 1.5, width: 0.1, thickness: 0.045, bulge: 0.18, irregularity: 0.55 });
export const volumeSize = Object.freeze({ x: 128, y: 48, z: 128 });
// Coordinates are fractions of a 50,000 ly radius. The box is 100 × 24 × 100 kly.
export const halfHeight = 0.24;
/** @param {number} n */
const smooth = n => n * n * (3 - 2 * n);
/** @param {number} x @param {number} y @param {number} z @param {number} seed */
function hash(x, y, z, seed) {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
/** Continuous seeded 3D noise; changing the camera never changes this field.
 * @param {number} x @param {number} y @param {number} z @param {number} seed */
export function noise(x, y, z, seed) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const u = smooth(x - ix), v = smooth(y - iy), w = smooth(z - iz);
    let value = 0;
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        value += hash(ix + i, iy + j, iz + k, seed) * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
    }
    return value;
}
/** @param {number} x @param {number} y @param {number} z @param {Structure} p */
export function densityAt(x, y, z, p) {
    const r = Math.hypot(x, z);
    if (r > 0.99) return 0;
    const coarse = noise(x * 5, y * 10, z * 5, p.seed) - 0.5;
    const fine = noise(x * 22, y * 32, z * 22, p.seed + 9);
    const warp = p.irregularity * 0.035 * Math.sin(x * 8 + z * 5);
    const height = Math.exp(-0.5 * ((y - warp) / p.thickness) ** 2);
    const edge = 1 - smooth(Math.max(0, Math.min(1, (r - 0.78) / 0.2)));
    const core = Math.exp(-((r / p.bulge) ** 2 + (y / (p.bulge * 0.6)) ** 2) * 1.8);
    let shape;
    if (p.shape === 'elliptical') {
        shape = Math.exp(-((x / 0.7) ** 2 + (z / 0.48) ** 2 + (y / (p.thickness * 3)) ** 2) * 2);
    } else if (p.shape === 'ring') {
        shape = Math.exp(-0.5 * ((r - 0.57 + coarse * p.irregularity * 0.1) / p.width) ** 2) * height;
    } else {
        const phase = Math.atan2(z, x) - Math.log(Math.max(r, 0.07)) * p.winding + coarse * p.irregularity * 0.8;
        const offset = Math.atan2(Math.sin(phase * p.arms), Math.cos(phase * p.arms)) / p.arms;
        const distance = Math.abs(offset) * Math.max(r, 0.1);
        const arm = Math.exp(-0.5 * (distance / (p.width * (0.45 + 0.65 * r))) ** 2);
        shape = (arm * 0.82 + 0.055 * Math.exp(-r * 2)) * height * (0.65 + 0.35 * r);
    }
    const mottling = 0.65 + coarse * p.irregularity * 0.7 + fine * 0.35;
    return Math.max(0, Math.min(1, (shape * mottling + core * 0.65) * edge));
}
/** @param {Structure} p */
export function buildDensity(p) {
    const { x: nx, y: ny, z: nz } = volumeSize;
    const data = new Uint8Array(nx * ny * nz);
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        data[x + nx * (y + ny * z)] = Math.round(255 * densityAt((x + 0.5) / nx * 2 - 1, ((y + 0.5) / ny * 2 - 1) * halfHeight, (z + 0.5) / nz * 2 - 1, p));
    }
    return data;
}
/** Paint affects density, never creates fictional star systems.
 * @param {Uint8Array} data @param {Brush} b */
export function paintDensity(data, b) {
    const { x: nx, y: ny, z: nz } = volumeSize;
    const lower = (/** @type {number} */ v, /** @type {number} */ r, /** @type {number} */ n, /** @type {number} */ half) => Math.max(0, Math.floor(((v - r) / half + 1) * n / 2));
    const upper = (/** @type {number} */ v, /** @type {number} */ r, /** @type {number} */ n, /** @type {number} */ half) => Math.min(n - 1, Math.ceil(((v + r) / half + 1) * n / 2));
    for (let z = lower(b.z, b.radius, nz, 1); z <= upper(b.z, b.radius, nz, 1); z++) {
        for (let y = lower(b.y, b.radius, ny, halfHeight); y <= upper(b.y, b.radius, ny, halfHeight); y++) {
            for (let x = lower(b.x, b.radius, nx, 1); x <= upper(b.x, b.radius, nx, 1); x++) {
                const d = Math.hypot((x + 0.5) / nx * 2 - 1 - b.x, ((y + 0.5) / ny * 2 - 1) * halfHeight - b.y, (z + 0.5) / nz * 2 - 1 - b.z) / b.radius;
                if (d >= 1) continue;
                const index = x + nx * (y + ny * z);
                data[index] = Math.max(0, Math.min(255, data[index] + b.amount * 255 * (1 - smooth(d))));
            }
        }
    }
}
