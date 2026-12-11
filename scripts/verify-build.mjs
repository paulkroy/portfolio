// Guards `npm run deploy`: refuse to upload a build that is missing pages.
import { existsSync, readdirSync } from 'node:fs';

// The studio runs Python on Pyodide, so its runtime and numpy must ship with the site.
const required = ['dist/index.html', 'dist/404.html', 'dist/pyodide/pyodide.js', 'dist/pyodide/pyodide.asm.wasm'];
const missing = required.filter((file) => !existsSync(file));
if (existsSync('dist/pyodide') && !readdirSync('dist/pyodide').some((f) => f.startsWith('numpy-'))) missing.push('dist/pyodide/numpy-*.whl');
if (missing.length) {
  console.error(`Build is incomplete, missing: ${missing.join(', ')}`);
  process.exit(1);
}
console.log('Build verified.');
