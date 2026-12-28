// Turns what was given as --build into folders and serves them.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileName, splitBuild } from './options.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));

function run(cwd, command, ...options) {
  // A build outside the repository must not take the commit of another one around it for its own, see vite.config.ts.
  const env = cwd === root ? process.env : { ...process.env, GIT_DIR: '/dev/null' };
  const { status, stdout, stderr } = spawnSync(command, options, { cwd, encoding: 'utf8', env });
  if (status !== 0) throw new Error(`${command} ${options.join(' ')}\n${stdout}${stderr}`);
  return stdout.trim();
}

/** Builds the commit in the output folder, once, with the packages of its own bun.lock. */
function buildCommit(commit, out) {
  const folder = join(out, 'builds', commit.slice(0, 7));
  if (existsSync(folder)) return folder;
  const source = `${folder}-source-${process.pid}`;
  mkdirSync(source, { recursive: true });
  try {
    run(root, 'git', 'archive', '--output', join(source, 'source.tar'), commit);
    run(source, 'tar', '-xf', 'source.tar');
    run(source, process.execPath, 'install', '--frozen-lockfile');
    run(source, process.execPath, '--bun', 'vite', 'build', '--outDir', 'built');
    renameSync(join(source, 'built'), folder);
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
  return folder;
}

function findBuild(given, out) {
  if (existsSync(given)) {
    const folder = resolve(given);
    if (!existsSync(join(folder, 'index.html')) || !existsSync(join(folder, 'assets'))) {
      throw new Error(`${folder} is not a built folder. Make one with: bun run build --outDir <new folder>`);
    }
    // Every worktree has a "dist", so that says nothing.
    return { name: basename(folder) === 'dist' ? basename(dirname(folder)) : basename(folder), folder };
  }
  let commit;
  try {
    commit = run(root, 'git', 'rev-parse', '--verify', '--quiet', '--end-of-options', `${given}^{commit}`);
  } catch (error) {
    throw new Error(`--build ${given} is neither a folder nor a commit or branch`, { cause: error });
  }
  const folder = buildCommit(commit, out);
  console.log(`${given} is ${commit.slice(0, 7)}, built in ${folder}`);
  return { name: given, folder };
}

/** The builds with a name for files and output. The same name twice would write over the first pictures. */
export function findBuilds(given, out) {
  const builds = given.map((text) => {
    const { place, address } = splitBuild(text);
    const { name, folder } = findBuild(place, out);
    return { name: fileName(`${name} ${address}`), folder, address };
  });
  const names = builds.map(({ name }) => name);
  if (new Set(names).size < names.length) throw new Error(`Two builds have the same name: ${names.join(', ')}. Rename a folder`);
  return builds;
}

/** Serves every build under its number: /0/, /1/. Port 0 takes any free one. The server is a part of this process and ends with it. */
export function serve(builds, port) {
  try {
    return Bun.serve({
      port,
      hostname: 'localhost',
      async fetch(request) {
        const [, number, path] = /^\/(\d+)\/(.*)$/.exec(new URL(request.url).pathname) ?? [];
        const build = builds[Number(number)];
        const file = build && Bun.file(join(build.folder, path || 'index.html'));
        return file && await file.exists() ? new Response(file) : new Response('Not found', { status: 404 });
      },
    });
  } catch (error) {
    if (error.code === 'EADDRINUSE') throw new Error(`Port ${port} is taken. Leave --port out to get a free one`, { cause: error });
    throw error;
  }
}

/** The file that says that somebody measures the time of a frame, in the main checkout. Nobody else draws meanwhile. */
export function timingMarker() {
  const common = run(root, 'git', 'rev-parse', '--path-format=absolute', '--git-common-dir');
  return join(dirname(common), '.scratch/performance/tools/frame/MEASURING');
}
