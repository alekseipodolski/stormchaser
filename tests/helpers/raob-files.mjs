// Plain JavaScript because the project has no Node types; raob-files.d.mts describes the exports.
import { readdirSync, readFileSync } from 'node:fs';

const folder = new URL('../soundings/', import.meta.url);

export function readRaobFiles() {
  return Object.fromEntries(readdirSync(folder).filter((file) => file.endsWith('.csv')).toSorted()
    .map((file) => [file.slice(0, -'.csv'.length), readFileSync(new URL(file, folder), 'utf8')]));
}
