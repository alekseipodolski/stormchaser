// Plain JavaScript because the project has no Node types; lint.d.mts describes the exports.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function lintFiles(files) {
  // oxlint matches `overrides` relative to the config file, so the config is copied next to the files.
  const dir = mkdtempSync(join(tmpdir(), 'stormchaser-lint-'));
  try {
    copyFileSync(join(root, '.oxlintrc.json'), join(dir, '.oxlintrc.json'));
    for (const [path, code] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), code);
    }
    const run = spawnSync(join(root, 'node_modules/.bin/oxlint'), ['--format', 'json'], { cwd: dir, encoding: 'utf8' });
    if (run.error) throw run.error;
    if (!run.stdout.startsWith('{')) throw new Error(`oxlint did not run: ${run.stdout}${run.stderr}`);

    const report = JSON.parse(run.stdout);
    const expected = Object.keys(files).length;
    if (report.number_of_files !== expected) {
      throw new Error(`oxlint checked ${report.number_of_files} files out of ${expected}`);
    }
    return Object.fromEntries(Object.keys(files).map((path) => [
      path,
      report.diagnostics.filter(({ filename }) => filename === path).map(({ code }) => code),
    ]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function sourceFolders() {
  return readdirSync(join(root, 'src'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}
