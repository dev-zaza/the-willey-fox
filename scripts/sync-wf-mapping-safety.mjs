#!/usr/bin/env node
/**
 * WF-32 — sync helper for WF-mapping daily safety artifacts into SafeTag.
 *
 * Copies from the sibling WF-mapping repo into the NestJS assets folders:
 *   - city_knowledge/ and city_guides/  → apps/backend/src/assets/{city-knowledge,city-guides}
 *   - new/data/**                       → apps/backend/src/assets/area-layers  (static crime layers)
 *
 * Crime layer ingest (US/AU/JP/etc. street feeds) remains scheduled through the
 * Nest safety-engine adapters; this script keeps static guide/knowledge/layer assets
 * in sync and documents the expected ops loop for daily scores.
 *
 * Usage (from safetag/):
 *   node scripts/sync-wf-mapping-safety.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const safetagRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(safetagRoot, '..');
const wfMapping = path.join(repoRoot, 'WF-mapping');

const pairs = [
  {
    from: path.join(wfMapping, 'city_knowledge'),
    to: path.join(safetagRoot, 'apps/backend/src/assets/city-knowledge'),
  },
  {
    from: path.join(wfMapping, 'city_guides'),
    to: path.join(safetagRoot, 'apps/backend/src/assets/city-guides'),
  },
];

// Pre-built static crime layers (WF-mapping/new/data/**), served by the safety-engine
// AreaLayerService. The target folder is owned by this sync, so it is cleared first
// to drop layers that were removed upstream.
const areaLayerFrom = path.join(wfMapping, 'new/data');
const areaLayerTo = path.join(safetagRoot, 'apps/backend/src/assets/area-layers');

function copyJsonTree(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) {
    console.warn(`[skip] missing source ${fromDir}`);
    return 0;
  }
  fs.mkdirSync(toDir, { recursive: true });
  let count = 0;
  for (const name of fs.readdirSync(fromDir)) {
    if (!name.endsWith('.json')) continue;
    fs.copyFileSync(path.join(fromDir, name), path.join(toDir, name));
    count += 1;
  }
  return count;
}

function copyJsonTreeRecursive(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) {
    console.warn(`[skip] missing source ${fromDir}`);
    return 0;
  }
  fs.mkdirSync(toDir, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const src = path.join(fromDir, entry.name);
    const dst = path.join(toDir, entry.name);
    if (entry.isDirectory()) {
      count += copyJsonTreeRecursive(src, dst);
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      fs.copyFileSync(src, dst);
      count += 1;
    }
  }
  return count;
}

let total = 0;
for (const { from, to } of pairs) {
  const n = copyJsonTree(from, to);
  console.log(`[sync] ${n} files → ${path.relative(safetagRoot, to)}`);
  total += n;
}

fs.rmSync(areaLayerTo, { recursive: true, force: true });
const areaLayerFiles = copyJsonTreeRecursive(areaLayerFrom, areaLayerTo);
console.log(`[sync] ${areaLayerFiles} area-layer files → ${path.relative(safetagRoot, areaLayerTo)}`);

const stampPath = path.join(safetagRoot, 'apps/backend/src/assets/wf-mapping-sync.json');
fs.writeFileSync(
  stampPath,
  JSON.stringify(
    {
      syncedAt: new Date().toISOString(),
      filesCopied: total,
      areaLayerFiles,
      note: 'Run after WF-mapping daily pipeline. Area layers are static files served by AreaLayerService; city knowledge/guides are read from src/assets.',
    },
    null,
    2,
  ),
);
console.log(`[sync] wrote ${path.relative(safetagRoot, stampPath)}`);
console.log('[sync] done');
