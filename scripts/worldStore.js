// @ts-check

/** Purpose:
 *      Functions to add and get records of planets.
*/

/**
 * @typedef {object} Planet
 * @property {string} id
 * @property {string} name
 * @property {{x: number, y: number, z: number}} position
 */

/**
 * Create an in-memory collection of planet records.
 */
export function createWorldStore() {
    /** @type {Map<string, Planet>} */
    const planets = new Map();

    /**
     * Add a planet and return a copy of its record.
     * @param {string} name
     * @param {{x: number, y: number, z: number}} position
     * @returns {Planet}
     */
    function addPlanet(name, position) {
        const planet = {
            id: crypto.randomUUID(),
            name,
            position: { ...position }
        };

        planets.set(planet.id, planet);

        return structuredClone(planet);
    }

    /**
     * Return copies of all planet records.
     * @returns {Planet[]}
     */
    function getPlanets() {
        return structuredClone([...planets.values()]);
    }

    return { addPlanet, getPlanets };
}