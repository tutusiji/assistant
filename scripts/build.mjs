import { build } from 'esbuild';
import { cp, mkdir, readdir } from 'node:fs/promises';
const outdir = 'release/extension';
await mkdir(outdir, { recursive: true });
await cp('public', outdir, { recursive: true });
const panel = await build({
  metafile: true,
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  assetNames: 'fonts/[name]',
  entryPoints: ['src/panel.tsx', 'src/worker.ts', 'src/toolbar.ts'],
  outdir,
  bundle: true,
  format: 'esm',
  target: 'chrome125',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
// A classic bundle avoids cross-origin module requests from the opaque sandbox.
const diagram = await build({
  metafile: true,
  entryPoints: ['src/diagram.ts'],
  outdir,
  bundle: true,
  format: 'iife',
  target: 'chrome125',
  minify: true,
});
const bridge = await build({
  metafile: true,
  entryPoints: ['bridge/server.mjs'],
  outfile: 'release/bridge.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  external: ['bufferutil', 'utf-8-validate'],
  banner: {
    js: `import {createRequire} from 'node:module';const require=createRequire(import.meta.url);`,
  },
});
await cp('bridge/provider.mjs', 'release/provider.mjs');
import { readFile, writeFile } from 'node:fs/promises';
await cp('scripts/configure.mjs', 'release/configure.mjs');
await import('../release/configure.mjs');
await cp('README.md', 'release/README.md');
await cp('docs', 'release/docs', { recursive: true });
const packages = new Set();
for (const result of [panel, diagram, bridge]) {
  for (const path of Object.keys(result.metafile.inputs)) {
    const dir = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (dir) packages.add(dir);
  }
}
const notices = await Promise.all(
  [...packages].sort().map(async (dir) => {
    const files = (await readdir(dir)).filter((f) => /^(licen[sc]e|copying)([.-]|$)/i.test(f));
    const pkg = JSON.parse(await readFile(dir + '/package.json', 'utf8'));
    if (!files.length && ['remark-math', 'rehype-katex'].includes(pkg.name))
      return (
        pkg.name + '@' + pkg.version + '\n' + (await readFile('scripts/remark-math.LICENSE', 'utf8'))
      );
    if (!files.length) throw Error('No license file: ' + dir);
    const texts = await Promise.all(files.map((f) => readFile(dir + '/' + f, 'utf8')));
    return [pkg.name + '@' + pkg.version, pkg.license, ...texts].join('\n');
  }),
);
await writeFile('release/THIRD-PARTY.txt', notices.join('\n\n'));
