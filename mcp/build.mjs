// Bundles the server (and the parts of the extension's core it reuses) into one file.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  // The MCP SDK and zod are installed as dependencies, not bundled.
  external: Object.keys(pkg.dependencies),
  banner: { js: '#!/usr/bin/env node' },
  define: {
    __VERSION__: JSON.stringify(pkg.version),
    // The "Desktop app" OAuth client built into the published package (optional;
    // without it users set MARKUNIFY_GOOGLE_CLIENT_ID themselves).
    __DEFAULT_CLIENT_ID__: JSON.stringify(process.env.MARKUNIFY_DEFAULT_GOOGLE_CLIENT_ID?.trim() ?? ''),
    __DEFAULT_CLIENT_SECRET__: JSON.stringify(process.env.MARKUNIFY_DEFAULT_GOOGLE_CLIENT_SECRET?.trim() ?? ''),
  },
  legalComments: 'none',
});
console.log(`Built dist/index.js (markunify-mcp ${pkg.version}).`);
