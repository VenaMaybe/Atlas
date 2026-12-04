// Reprocess raw evidence without rewriting the original recording/provenance.
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { summarizeRun } from './metrics.mjs';
const directory = process.argv[2];
if (!directory) throw Error('Usage: node test/atlas-baseline/summarize.mjs <baseline-directory>');
const runs = JSON.parse(gunzipSync(await fs.readFile(path.join(directory, 'samples.json.gz'))));
const report = { processedAt: new Date().toISOString(), metricsSha256: createHash('sha256').update(await fs.readFile(new URL('./metrics.mjs', import.meta.url))).digest('hex'),
    note: 'Projection-key floating-point roundoff normalized. Original controller-pan event keys were captured too early; its latency is invalid and superseded by motion.json. Original baseline.json and raw evidence are unchanged.',
    runs: runs.map(run => ({ name: run.name, summary: summarizeRun(run.data, run.summary.durationMs) })) };
await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.runs.map(run => ({ name: run.name, preparation: run.summary.preparationMsPerView, latency: run.summary.scriptedInput })), null, 2));
