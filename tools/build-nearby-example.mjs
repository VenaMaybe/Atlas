// Build the offline example from a pinned HYG subset. --refresh fetches the upstream catalog.
// Dataset/adapted data: CC BY-SA 4.0; see examples/nearby-systems.md.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { prepareCatalogImport } from "../scripts/catalogImport.js";
import { emptyProject, serializeProject } from "../scripts/projectData.js";

const directory = new URL("../examples/", import.meta.url);
const rawPath = new URL("nearby-hyg-source.json", directory);
const selected = new Map([
    ["0", ["Solar System", "Sun; the green cube and this marker share the origin."]],
    ["71456", ["Alpha Centauri", "Representative: Alpha Centauri A (Rigil Kentaurus), not a barycenter. Alpha Centauri B and Proxima are not separate system markers in this sample."]],
    ["87665", ["Barnard's Star", "Representative: Barnard's Star."]],
    ["118720", ["Wolf 359", "Representative: Wolf 359."]],
    ["53879", ["Lalande 21185", "Representative: Lalande 21185."]],
    ["32263", ["Sirius", "Representative: Sirius A; Sirius B is not a separate system marker."]],
    ["92115", ["Ross 154", "Representative: Ross 154."]],
    ["119585", ["Ross 248", "Representative: Ross 248."]],
    ["16496", ["Epsilon Eridani", "Representative: Ran / Epsilon Eridani."]],
    ["113687", ["Lacaille 9352", "Representative: Lacaille 9352."]],
    ["57375", ["Ross 128", "Representative: Ross 128."]],
    ["37173", ["Procyon", "Representative: Procyon A; Procyon B is not a separate system marker."]],
    ["8087", ["Tau Ceti", "Representative: Tau Ceti."]]
]);

if (process.argv.includes("--refresh")) {
    const api = "https://api.github.com/repos/astronexus/HYG-Database/commits?path=hyg/CURRENT/hygdata_v41.csv&per_page=1";
    const response = await fetch(api, { headers: { "User-Agent": "starmap-nearby-example" } });
    if (!response.ok) throw new Error(`GitHub metadata: ${response.status}`);
    const commit = (await response.json())[0].sha;
    const url = `https://raw.githubusercontent.com/astronexus/HYG-Database/${commit}/hyg/CURRENT/hygdata_v41.csv`;
    const catalog = await fetch(url);
    if (!catalog.ok) throw new Error(`HYG download: ${catalog.status}`);
    // Upstream records contain ordinary quoted CSV fields, including occasional commas in names.
    const text = (await catalog.text()).replace(/^\uFEFF/, "");
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"') {
            if (quoted && text[i + 1] === '"') { field += '"'; i++; }
            else quoted = !quoted;
        } else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
            row.push(field); field = "";
            if (c !== ',') { rows.push(row); row = []; if (c === '\r' && text[i + 1] === '\n') i++; }
        } else field += c;
    }
    if (field || row.length) rows.push([...row, field]);
    const headers = rows.shift();
    const records = rows.filter(cells => selected.has(cells[0]))
        .map(cells => Object.fromEntries(headers.map((name, i) => [name, cells[i]])));
    await writeFile(rawPath, JSON.stringify({ catalog: "HYG", release: "4.1", commit, url,
        license: "CC BY-SA 4.0", documentation: "https://github.com/astronexus/HYG-Database/blob/main/hyg/README.md", records }, null, 2) + "\n");
}
const source = JSON.parse(await readFile(rawPath, "utf8"));
if (source.records.length !== selected.size) throw new Error("Missing selected HYG records.");

// Equatorial J2000 -> Galactic Cartesian, ESA Gaia DR3 documentation equation 4.62.
// https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu3ast/sec_cu3ast_intro/ssec_cu3ast_intro_tansforms.html
const matrix = [
    [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
    [ 0.4941094278755837, -0.4448296299600112,  0.7469822444972189],
    [-0.8676661490190047, -0.1980763734312015,  0.4559837761750669]
];
const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
const headers = ["name", "source_id", "x", "y", "z", "unit", "frame", "epoch", "notes", "distance_uncertainty",
    "hyg_equatorial_x_pc", "hyg_equatorial_y_pc", "hyg_equatorial_z_pc", "hyg_dist_pc", "hyg_hip", "hyg_gl", "hyg_primary", "source_url", "license"];
const lines = [headers.join(",")];
for (const [id, [name, note]] of selected) {
    const record = source.records.find(r => r.id === id);
    // HYG places Sol 0.000005 pc from zero as a plotting placeholder. Our declared Sun origin is exact.
    // Preserve that original value in provenance, but normalize the origin before rotation.
    const equatorial = id === "0" ? [0, 0, 0] : [record.x, record.y, record.z].map(Number);
    if (equatorial.some(n => !Number.isFinite(n))) throw new Error(`Invalid HYG position: ${id}`);
    const galactic = matrix.map(axis => axis.reduce((sum, value, i) => sum + value * equatorial[i], 0));
    lines.push([name, id, ...galactic, "pc", "galactic-sun", "2000.0",
        `${note}${id === "0" ? " HYG's plotting offset has been normalized to the exact Sun origin; raw coordinates are retained." : ""} Historical HYG v4.1 snapshot at epoch 2000.0; not propagated to today.`, "",
        record.x, record.y, record.z, record.dist, record.hip, record.gl, record.comp_primary, source.url, source.license].map(quote).join(","));
}
const csv = lines.join("\n") + "\n";
const result = prepareCatalogImport(csv, emptyProject(), { name: "HYG Solar-neighborhood sample", release: "4.1" });
result.project.project = { title: "Solar neighborhood — HYG sample", description:
    `Sun plus 12 selected neighboring systems, using representative stellar positions (not barycenters). HYG v4.1, epoch 2000.0. Adapted from ${source.url}. CC BY-SA 4.0. This is an incomplete historical sample, not a current census.` };
// Stable example IDs make rebuilding deterministic and diffs readable.
const catalogId = "hyg-v4.1-nearby";
result.project.sources[0].id = catalogId;
for (const system of result.project.systems) { system.id = `hyg-${system.source.objectId}`; system.source.catalogId = catalogId; }
await writeFile(new URL("nearby-systems.csv", directory), csv);
await writeFile(new URL("nearby-systems.json", directory), serializeProject(result.project));
console.log(`Built ${result.count} systems from HYG commit ${source.commit}. Files: ${fileURLToPath(directory)}`);
