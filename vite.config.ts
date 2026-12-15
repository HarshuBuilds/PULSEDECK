import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { agentBridge } from './server/agentBridge';

const host = process.env.PULSEDECK_HOST || '127.0.0.1';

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
    host,
    // Rootless browser deps live in .cache with recursive symlinks; watching
    // them crashes the dev server. Keep both caches out of the watcher.
    watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
  },
  preview: {
    port: 4400,
    strictPort: true,
    host,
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
        // Keep the 3D engine, sampler, and large music guide tables out of the
        // initial studio chunk so boot and chunk sizes stay lean.
        manualChunks(id: string) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('node_modules/three/examples/')) return 'three-addons';
          if (normalized.includes('node_modules/three/')) return 'three';
          if (normalized.includes('node_modules/@pixiv/three-vrm')) return 'three-vrm';
          if (normalized.includes('node_modules/smplr/')) return 'smplr';
          if (normalized.includes('node_modules/react') || normalized.includes('node_modules/scheduler')) {
            return 'react';
          }
          if (normalized.includes('node_modules/lucide-react')) return 'icons';
          if (normalized.includes('node_modules/')) return 'vendor';
          if (normalized.includes('/src/music/recipes')) return 'recipes';
          if (normalized.includes('/src/music/scriptGuide')) return 'script-guide';
          return undefined;
        },
      },
    },
  },
});
