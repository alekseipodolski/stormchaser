import { describe, expect, it } from 'bun:test';
import { lintFiles, sourceFolders } from './helpers/lint.mjs';

// The module table from docs/PLAN.md. `.oxlintrc.json` has to agree with it for every pair.
const rapier = '@dimforge/rapier3d';
const mayImport: Record<string, { modules: string[]; packages: string[] }> = {
  config: { modules: [], packages: [] },
  atmosphere: { modules: ['config'], packages: [] },
  storm: { modules: ['config', 'atmosphere'], packages: [] },
  world: { modules: ['config'], packages: [] },
  vehicle: { modules: ['config', 'atmosphere', 'storm', 'world'], packages: [rapier] },
  radar: { modules: ['config', 'atmosphere', 'storm'], packages: [] },
  render: { modules: ['config', 'atmosphere', 'storm', 'world'], packages: ['three', 'three/webgpu', 'three/tsl'] },
  audio: { modules: ['config', 'atmosphere', 'storm', 'vehicle'], packages: [] },
  game: {
    modules: ['config', 'atmosphere', 'storm', 'world', 'vehicle', 'radar', 'render', 'audio'],
    packages: [],
  },
  debug: {
    modules: ['config', 'atmosphere', 'storm', 'world', 'vehicle', 'radar', 'render', 'audio', 'game', 'main'],
    packages: ['three', 'three/webgpu', 'three/tsl', rapier, 'bun:test'],
  },
};
const modules = Object.keys(mayImport);
const packages = ['three', 'three/webgpu', 'three/tsl', rapier, 'bun:test'];

// Modules whose result may depend only on their inputs and the seed.
const simulation = ['config', 'atmosphere', 'storm', 'world', 'vehicle', 'radar'];

const importRule = 'eslint(no-restricted-imports)';
const globalRule = 'eslint(no-restricted-globals)';
const propertyRule = 'eslint(no-restricted-properties)';
const variableImportRule = 'import(no-dynamic-require)';
const inlineTypeRule = 'typescript(consistent-type-imports)';
const libReferenceRule = 'typescript(triple-slash-reference)';
const dependencyRules = [
  importRule, globalRule, propertyRule, variableImportRule, inlineTypeRule, libReferenceRule,
];

interface Case { name: string; path: string; code: string; rules: string[] }

function check(title: string, cases: Case[]) {
  describe(title, () => {
    const found = lintFiles(Object.fromEntries(cases.map(({ path, code }) => [path, code])));
    it.each(cases)('$name', ({ path, rules }) => {
      // Other lint rules may also object to these snippets, and that is not what is tested here.
      expect(found[path]?.filter((rule) => dependencyRules.includes(rule))).toEqual(rules);
    });
  });
}

function importCase(from: string, folder: string, specifier: string, allowed: boolean): Case {
  return {
    name: `${from} ${allowed ? 'may' : 'may not'} import ${specifier}`,
    path: `src/${from}/${folder}${specifier.replaceAll(/\W+/g, '_')}.ts`,
    code: `export * from '${specifier}';\n`,
    rules: allowed ? [] : [importRule],
  };
}

it('covers every folder in src', () => {
  expect(modules).toEqual(expect.arrayContaining(sourceFolders()));
});

check('imports between modules', Object.entries(mayImport).flatMap(([from, allowed]) =>
  [...modules, 'main'].filter((to) => to !== from).flatMap((to) => [
    importCase(from, '', `../${to}`, allowed.modules.includes(to)),
    importCase(from, '', `../${to}/types`, allowed.modules.includes(to)),
    importCase(from, 'nested/', `../../${to}/types`, allowed.modules.includes(to)),
  ])));

check('imports of packages', Object.entries(mayImport).flatMap(([from, allowed]) =>
  packages.map((name) => importCase(from, '', name, allowed.packages.includes(name)))));

check('imports inside a module', modules.flatMap((from) => [
  importCase(from, '', './types', true),
  importCase(from, 'nested/', '../types', true),
]));

check('forms of import', [
  ['side effect', `import 'three';`, importRule],
  ['value', `import { Color } from 'three';\nexport const color = new Color();`, importRule],
  ['namespace', `import * as THREE from 'three';\nexport const color = new THREE.Color();`, importRule],
  ['type', `import type { Color } from 'three';\nexport type Tint = Color;`, importRule],
  ['re-export', `export { Color } from 'three';`, importRule],
  ['type re-export', `export type { Color } from 'three';`, importRule],
  ['dynamic', `export const three = import('three');`, importRule],
  ['dynamic with a variable', `export const load = (name: string) => import(name);`, variableImportRule],
  ['inline type', `export type Tint = import('three').Color;`, inlineTypeRule],
  ['DOM lib reference', `/// <reference lib="dom" />\nexport const x = 1;`, libReferenceRule],
].map(([name = '', code = '', rule = ''], i) => ({ name, path: `src/storm/${i}.ts`, code: `${code}\n`, rules: [rule] })));

check('clock and randomness', modules.flatMap((from) => [
  ['Math.random()', 'Math.random()', propertyRule],
  ['Math.random by destructuring', '(({ random } = Math) => random())()', propertyRule],
  ['Date.now()', 'Date.now()', globalRule],
  ['new Date()', 'new Date()', globalRule],
  ['performance.now()', 'performance.now()', globalRule],
  ['Temporal.Now', 'Temporal.Now.instant()', globalRule],
  ['crypto', 'crypto.randomUUID()', globalRule],
  ['globalThis', 'globalThis.Math.random()', globalRule],
  ['window', 'window.performance.now()', globalRule],
  ['self', 'self.performance.now()', globalRule],
].map(([name = '', expression = '', rule = ''], i) => {
  const forbidden = simulation.includes(from);
  return {
    name: `${from} ${forbidden ? 'may not' : 'may'} use ${name}`,
    path: `src/${from}/${i}.ts`,
    code: `export const value = ${expression};\n`,
    rules: forbidden ? [rule] : [],
  };
})));
