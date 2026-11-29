// @ts-check
/** Placement meaning is shared by YAML, map tools, and forms.
 * @param {{kind: string, type: string, tags?: string[]}} entity
 * @returns {'manual' | 'origin' | 'attached'}
 */
export function placementBehavior(entity) {
    const tags = entity.tags?.map(tag => tag.toLowerCase().trim()) ?? [];
    // A physical type wins over the descriptive City tag, e.g. [City, Planet].
    if (entity.kind === 'celestialObject' && ((entity.type === 'other' && tags.includes('city')) ||
        (entity.type === 'label' && tags.includes('surface')))) return 'attached';
    return tags.includes('main') ? 'origin' : 'manual';
}

/** Attached information stays in the outline and inspector, without its own map marker.
 * @param {import('./projectData.js').CelestialEntity} entity
 */
export function isSpatialEntity(entity) { return placementBehavior(entity) !== 'attached'; }
