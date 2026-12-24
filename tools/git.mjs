// Plain JavaScript because the project has no Node types; git.d.mts describes the exports.
import { spawnSync } from 'node:child_process';

function git(...options) {
  const { status, stdout } = spawnSync('git', options, { encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
}

export function describeCommit() {
  return { commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
}
