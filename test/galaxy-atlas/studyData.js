// @ts-check
import { defaultAppearance } from './appearance.js';
import { fieldFromStructure, readField } from './field.js';

/** @param {unknown} value */
export function readStudy(value) {
    if (!value || typeof value !== 'object') throw Error('Choose a galaxy study JSON file.');
    const doc = /** @type {Record<string, any>} */ (value);
    if (![1, 2,3].includes(doc.version) || doc.kind !== 'galaxy-material-study') throw Error('This is not a supported galaxy study.');
    const s = doc.version === 1 ? doc.structure : doc.template;
    if (!s || !doc.appearance) throw Error('Incomplete galaxy study.');
    /** @param {unknown} n @param {number} lo @param {number} hi */
    const inRange = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
    for (const [key, lo, hi] of /** @type {[string,number,number][]} */ ([['seed',0,999999],['arms',1,6],['winding',0.3,3],['width',0.025,0.22],['thickness',0.015,0.14],['bulge',0.07,0.4],['irregularity',0,1]])) {
        if (!inRange(s[key], lo, hi)) throw Error('Invalid structure setting: ' + key);
    }
    if (!Number.isInteger(s.arms) || !Number.isInteger(s.seed) || !['spiral','ring','elliptical'].includes(s.shape)) throw Error('Invalid galaxy shape.');
    const a = { ...defaultAppearance, ...doc.appearance };
    if (doc.version === 1) { a.backend = 'sampled'; a.resolution = 1; a.interactive = false; }
    for (const key of ['pigment','contours','grain']) if (!inRange(a[key],0,1)) throw Error('Invalid pigment setting: ' + key);
    if (!inRange(a.section,-12,12) || !inRange(a.tilt,-80,80) || ![64,112,176].includes(a.quality) || !['wash','contour','bands'].includes(a.style)) throw Error('Invalid rendering settings.');
    if (!['auto','procedural','sampled','reference'].includes(a.backend) || ![0.25,0.5,0.75,1].includes(a.resolution)) throw Error('Invalid rendering backend or resolution.');
    if(!['balanced','performance','unlimited'].includes(a.previewPreset))throw Error('Invalid preview preset.');
    for (const key of ['color','paper']) if (typeof a[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(a[key])) throw Error('Invalid color.');
    for (const key of ['semantic','grid','systems','cut','sectionOnly','interactive','diagnostics']) if (typeof a[key] !== 'boolean') throw Error('Invalid layer setting.');
    const template = /** @type {import('./density.js').Structure} */ ({ shape:s.shape, seed:s.seed, arms:s.arms, winding:s.winding, width:s.width, thickness:s.thickness, bulge:s.bulge, irregularity:s.irregularity });
    const field = doc.version === 1 ? { ...fieldFromStructure(template), edits: doc.brushes } : doc.field;
    return { template, appearance: /** @type {import('./appearance.js').Appearance} */ (a), field: readField(field) };
}
