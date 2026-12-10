import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { agentBridge } from './server/agentBridge';

// PulseDeck always lives on http://localhost:4400 so external agents can rely on
// a stable bridge origin. strictPort makes a squatting process fail loudly
// instead of silently moving the studio to another port.
//
// The agentBridge plugin mounts the zero-dependency local REST + SSE bridge at
// /agent on both the dev server and `vite preview`.
export default defineConfig({
  plugins: [react(), tailwindcss(), agentBridge()],
  server: {
    port: 4400,
    strictPort: true,
    host: true,
    // Rootless browser deps live in .cache with recursive symlinks; watching
    // them crashes the dev server. Keep both caches out of the watcher.
    watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
  },
  preview: {
    port: 4400,
    strictPort: true,
  },
  build: {
    // The advisory is about minified bytes, not transfer. Three.js ships as one
    // ESM module, so its core cannot be split below ~600 kB; it is lazy-loaded
    // with the 3D stage and gzips to 150 kB. The entry chunk stays just over
    // 500 kB for the same reason (app code, 153 kB gzip). 620 kB records both
    // as accepted sizes instead of warning on every build.
    chunkSizeWarningLimit: 620,
    rollupOptions: {
      output: {
        // Keep the 3D engine out of the studio chunk: the stage lazy-loads, but
        // three + VRM used to land in one 860 kB bundle.
        //
        // Three.js ships as one ESM module (`build/three.module.js`), so the
        // core cannot be split further by path. The postprocessing/loader
        // addons are separate modules and do come out, and the remaining
        // studio dependencies get their own vendor chunk.
        manualChunks(id: string) {
          if (id.includes('node_modules/three/examples/')) return 'three-addons';
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('node_modules/@pixiv/three-vrm-animation')) return 'three-vrm';
          if (id.includes('node_modules/@pixiv/three-vrm')) return 'three-vrm';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'react';
          }
          if (id.includes('node_modules/lucide-react')) return 'icons';
          if (id.includes('node_modules/')) return 'vendor';
          return undefined;
        },
      },
    },
  },
});
