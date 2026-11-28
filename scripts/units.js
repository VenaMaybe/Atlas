// @ts-check
/** IAU astronomical unit and parsec definition; light-year uses a Julian year. */
const meters = { ly: 299792458 * 365.25 * 86400, pc: 149597870700 * 648000 / Math.PI, au: 149597870700, km: 1000 };
/** @typedef {keyof typeof meters} DistanceUnit */
/** @param {unknown} unit @returns {unit is DistanceUnit} */
export function isDistanceUnit(unit) { return typeof unit === "string" && Object.hasOwn(meters, unit); }
/** @param {number} value @param {string} from @param {string} to */
export function convertDistance(value, from, to) {
    if (!isDistanceUnit(from) || !isDistanceUnit(to)) throw new Error("Supported distance units: ly, pc, au, km.");
    const result = value * (meters[from] / meters[to]);
    if (!Number.isFinite(value) || !Number.isFinite(result)) throw new Error("Distance must be finite.");
    return result;
}
