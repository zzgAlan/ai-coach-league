import {readFileSync} from 'node:fs';
import {defineConfig} from 'vite';

export default defineConfig({
  base: './',
  build: {target: 'es2022', license: {fileName: 'third-party/licenses.md'}},
  plugins: [{
    name: 'include-game-license-notices',
    apply: 'build',
    generateBundle() {
      for (const fileName of ['LICENSE', 'NOTICE', 'vehicle-math/LICENSE-libm.txt']) {
        const source = readFileSync(new URL(fileName, import.meta.url), 'utf8');
        this.emitFile({type: 'asset', fileName, source});
      }
      // The worker bundles QuickJS separately from Vite's main bundle.
      const quickJsPackage = import.meta.resolve('@jitl/quickjs-wasmfile-release-sync/package.json');
      this.emitFile({
        type: 'asset',
        fileName: 'third-party/QuickJS-LICENSE.txt',
        source: readFileSync(new URL('LICENSE', quickJsPackage), 'utf8'),
      });
    },
  }],
  worker: {format: 'es'},
  optimizeDeps: {
    include: ['@jitl/quickjs-wasmfile-release-sync', 'quickjs-emscripten-core', 'fflate', '@noble/hashes/sha256', '@noble/hashes/utils'],
    exclude: ['@dimforge/rapier2d-deterministic-compat'],
  },
});
