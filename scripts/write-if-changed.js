// Write JSON only when something other than timestamps changed, so scheduled
// runs don't create a commit (and a redeploy) every 15 minutes for nothing.
import { readFile, writeFile } from 'node:fs/promises';

const TIMESTAMPS = new Set(['fetchedAt', 'generatedAt', 'dataFetchedAt']);
const strip = (obj) => JSON.stringify(obj, (k, v) => (TIMESTAMPS.has(k) ? undefined : v));

/** Returns true if the file was written. */
export async function writeJsonIfChanged(file, obj) {
  try {
    const old = JSON.parse(await readFile(file, 'utf8'));
    if (strip(old) === strip(obj)) return false;
  } catch {}
  await writeFile(file, JSON.stringify(obj, null, 2));
  return true;
}
