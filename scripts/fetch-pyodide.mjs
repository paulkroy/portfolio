// Copies the Pyodide runtime (Python compiled to WebAssembly) into public/pyodide/ so the
// studio can run Python in the browser from this site's own origin. The studio's sandbox
// blocks every other host, so nothing is loaded from a CDN at runtime.
//
// The core files come from the `pyodide` npm package. numpy is not in that package, so its
// wheel is downloaded once from Pyodide's release CDN and checked against the sha256 in
// pyodide-lock.json. Runs before every build (npm "prebuild"); files already in place are skipped.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve('pyodide/package.json'));
const { version } = JSON.parse(await readFile(path.join(pkgDir, 'package.json'), 'utf8'));
const out = path.resolve('public/pyodide');
const CORE = ['pyodide.js', 'pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const PACKAGES = ['numpy'];

await mkdir(out, { recursive: true });

const exists = (file) => stat(file).then(() => true, () => false);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const file of CORE) {
  await copyFile(path.join(pkgDir, file), path.join(out, file));
}

const lock = JSON.parse(await readFile(path.join(out, 'pyodide-lock.json'), 'utf8'));
for (const name of PACKAGES) {
  const entry = lock.packages[name];
  if (!entry) throw new Error(`${name} is not in pyodide-lock.json for Pyodide ${version}`);
  const target = path.join(out, entry.file_name);
  if ((await exists(target)) && sha256(await readFile(target)) === entry.sha256) continue;

  const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${entry.file_name}`;
  console.log(`Downloading ${entry.file_name} (Pyodide ${version})`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== entry.sha256) throw new Error(`Checksum mismatch for ${entry.file_name}`);
  await writeFile(target, buf);
}

console.log(`Pyodide ${version} ready in public/pyodide (with ${PACKAGES.join(', ')})`);
