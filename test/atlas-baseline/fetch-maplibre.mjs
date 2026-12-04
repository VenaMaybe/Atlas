// Explicit research refresh only. Normal experiments are offline and use the pinned files.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
const directory = new URL('./vendor/maplibre/', import.meta.url);
async function get(url) { const response = await fetch(url); if (!response.ok) throw Error(`${response.status}: ${url}`); return response.text(); }
const commit = JSON.parse(await get('https://api.github.com/repos/maplibre/maplibre-gl-js/commits/main')).sha;
const base = `https://raw.githubusercontent.com/maplibre/maplibre-gl-js/${commit}/`;
const files = ['src/symbol/grid_index.ts', 'src/symbol/placement.ts', 'src/symbol/collision_index.ts', 'src/style/style_layer/overlap_mode.ts', 'LICENSE.txt'];
const audit = { commit, retrievedAt: new Date().toISOString(), files: {} };
await fs.mkdir(directory, { recursive: true });
for (const file of files) {
    const text = await get(base + file);
    audit.files[file] = { url: base + file, sha256: createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text),
        imports: [...text.matchAll(/^import[\s\S]*?from\s+['"]([^'"]+)['"];?/gm)].map(match => ({ specifier: match[1], typeOnly: match[0].startsWith('import type ') })) };
    if (file.endsWith('grid_index.ts')) {
        await fs.writeFile(new URL('grid_index.ts', directory), text);
        const js = stripTypeScriptTypes(text, { mode: 'strip', sourceMap: false });
        await fs.writeFile(new URL('grid_index.js', directory), `// MapLibre GL JS, commit ${commit}. See LICENSE.txt. TypeScript erased for offline research.\n// @ts-nocheck\n${js}`);
    }
    if (file.endsWith('LICENSE.txt')) await fs.writeFile(new URL('LICENSE.txt', directory), text);
}
audit.adapterClosure = { runtime: ['src/symbol/grid_index.ts'], erasedTypeOnly: ['src/style/style_layer/overlap_mode.ts'], externalRuntimePackages: [],
    note: 'Grid adapter only. Placement/CollisionIndex imports are audited as rejection evidence; the whole renderer closure is not vendored.' };
await fs.writeFile(new URL('audit.json', directory), JSON.stringify(audit, null, 2));
console.log(`Pinned MapLibre grid research adapter at ${commit}`);
