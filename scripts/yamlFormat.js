// @ts-check
import { parseDocument, isMap, isSeq, isScalar, Scalar } from 'yaml';

/** Standard worldbuilding layout, retaining nodes so comments and custom fields survive.
 * @param {import('yaml').Document} doc
 */
export function formatSceneDocument(doc) {
    if (isMap(doc.contents)) doc.contents.flow = false;
    const locations = isMap(doc.contents) ? doc.contents.get('Locations', true) : null;
    /** @param {import('yaml').YAMLSeq} list */
    function formatEntries(list) {
        list.flow = false;
        for (const entry of list.items) {
            if (!isMap(entry)) continue;
            entry.flow = false;
            const fields = ['name', 'type', 'info', 'contains'];
            const rank = (/** @type {unknown} */ key) => { const index = fields.indexOf(String(key)); return index < 0 ? fields.length : index; };
            entry.items.sort((a,b) => rank(isScalar(a.key) ? a.key.value : a.key) - rank(isScalar(b.key) ? b.key.value : b.key));
            const types = entry.get('type', true);
            if (isSeq(types)) types.flow = true;
            const info = entry.get('info', true);
            if (isScalar(info) && typeof info.value === 'string') info.type = Scalar.QUOTE_DOUBLE;
            const children = entry.get('contains', true);
            if (isSeq(children)) formatEntries(children);
        }
    }
    if (isSeq(locations)) formatEntries(locations);
    const text = doc.toString({ indent: 2, lineWidth: 0, flowCollectionPadding: false, doubleQuotedAsJSON: true });
    // Use four spaces below Locations, then two below each entry's contains key.
    // Together these give the requested four-space step for successive outline levels.
    const formatted = parseDocument(text);
    const sequence = isMap(formatted.contents) ? formatted.contents.get('Locations', true) : null;
    if (!isSeq(sequence) || !sequence.items.length || !sequence.range) return text;
    const start = text.lastIndexOf('\n', sequence.range[0] - 1) + 1;
    const end = sequence.range[1];
    return text.slice(0, start) + text.slice(start, end).replace(/^(?=\S|[ \t]+\S)/gm, '  ') + text.slice(end);
}

/** Format without applying invalid YAML to the scene. @param {string} text */
export function formatSceneYAML(text) {
    if (!text.trim()) return text;
    const doc = parseDocument(text, { keepSourceTokens: true });
    if (doc.errors.length) throw new Error(doc.errors[0].message);
    doc.toJS({ maxAliasCount: 0 });
    return formatSceneDocument(doc);
}
