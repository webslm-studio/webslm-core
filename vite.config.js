import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'core-downloads',
    // Vite leaves ordinary <a download> targets out of the production build.
    generateBundle() {
      for (const fileName of ['LICENSE', 'NOTICE', 'sample-note.txt']) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(fileName, import.meta.url)) });
      }
    },
  }],
});
