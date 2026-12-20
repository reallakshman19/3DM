import { copyFile, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup } from 'rollup';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIR = path.join(ROOT, '_site');
const ASSET_DIR = path.join(SITE_DIR, 'assets');
// What the site serves. Anything the app loads at run time must be listed here.
const SITE_CONTENT = ['.nojekyll', 'index.html', 'geometry-workbench.html', 'favicon.ico', 'favicon.svg', 'src', 'vendor', 'samples', 'catalogues', 'viewer'];
const VERSION = 'input-persistent-root-card-20260629-o';

function rewriteEntryAssetVersions(html, version) {
  return html.replace(/(\.\/src\/[^"'?\s>]+\.(?:js|css))\?v=[^"'&\s>]+/g, `$1?v=${version}`);
}

await rm(SITE_DIR, { recursive: true, force: true });
await copyStaticSite(ROOT, SITE_DIR);
await ensurePagesIndexArtifact();
await mkdir(ASSET_DIR, { recursive: true });
await buildBundle('src/app-bundle-entry.js', 'assets/app.bundle.js');
await buildBundle('src/static-shell-bundle-entry.js', 'assets/static-shell.bundle.js');
await injectBundleManifest();
await assertFile(path.join(SITE_DIR, 'index.html'), 'Pages index artifact');
await assertFile(path.join(ASSET_DIR, 'app.bundle.js'), 'Pages app bundle artifact');
await assertFile(path.join(ASSET_DIR, 'static-shell.bundle.js'), 'Pages static shell bundle artifact');
console.log('Built GitHub Pages artifact with bundled app/static shell assets.');

async function copyStaticSite(from, to) { await mkdir(to, { recursive: true }); for (const name of SITE_CONTENT) await cp(path.join(from, name), path.join(to, name), { recursive: true }); }
async function ensurePagesIndexArtifact() { const sourceIndex = path.join(ROOT, 'index.html'); const siteIndex = path.join(SITE_DIR, 'index.html'); await assertFile(sourceIndex, 'source index.html'); await mkdir(path.dirname(siteIndex), { recursive: true }); await copyFile(sourceIndex, siteIndex); await assertFile(siteIndex, 'Pages index artifact after explicit copy'); }
async function assertFile(filePath, label) { const info = await stat(filePath).catch(() => null); if (!info?.isFile()) throw new Error(`${label} missing at ${filePath}`); }
async function buildBundle(input, output) { const bundle = await rollup({ input: path.join(ROOT, input), external: (id) => id === 'three' || id === 'lucide' || id.startsWith('three/'), plugins: [stripVersionQueryPlugin()] }); await bundle.write({ file: path.join(SITE_DIR, output), format: 'es', inlineDynamicImports: true, sourcemap: false }); await bundle.close(); }
function stripVersionQueryPlugin() { return { name: 'strip-version-query', async resolveId(source, importer) { if (!source.includes('?v=')) return null; const clean = source.split('?')[0]; if (!clean.startsWith('.')) return { id: clean, external: true }; const resolved = await this.resolve(clean, importer, { skipSelf: true }); return resolved || null; } }; }
async function injectBundleManifest() { const indexPath = path.join(SITE_DIR, 'index.html'); let html = rewriteEntryAssetVersions(await readFile(indexPath, 'utf8'), VERSION); const scriptOpen = '<' + 'script>'; const scriptClose = '<' + '/script>'; const manifest = [`<link rel="modulepreload" href="./assets/app.bundle.js?v=${VERSION}" />`, `<link rel="modulepreload" href="./assets/static-shell.bundle.js?v=${VERSION}" />`, scriptOpen, `  window.__3D_MARKUP_BUNDLED_ASSETS__ = {`, `    version: ${JSON.stringify(VERSION)},`, `    app: './assets/app.bundle.js?v=${VERSION}',`, `    shell: './assets/static-shell.bundle.js?v=${VERSION}'`, '  };', scriptClose].join('\n'); if (!html.includes('__3D_MARKUP_BUNDLED_ASSETS__')) { const moduleScriptAnchors = ['  <' + 'script type="module" src="./src/render-context-prebridge.js', '  <' + 'script type="module" src="./src/safe-ui-bootstrap.js', '  <' + 'script type="module" src="./src/app-loader.js']; const anchor = moduleScriptAnchors.find((candidate) => html.includes(candidate)); if (!anchor) throw new Error('Pages bundle manifest injection anchor missing from index.html'); html = html.replace(anchor, `${manifest}\n${anchor}`); } if (!html.includes('__3D_MARKUP_BUNDLED_ASSETS__')) throw new Error('Pages bundle manifest marker missing after injection'); await writeFile(indexPath, html, 'utf8'); }
