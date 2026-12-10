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
  },
  preview: {
    port: 4400,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        // Keep the 3D engine out of the studio chunk: the stage lazy-loads, but
        // three + VRM used to land in one 860 kB bundle.
        manualChunks(id: string) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('@pixiv/three-vrm')) return 'three-vrm';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'react';
          }
          if (id.includes('node_modules/lucide-react')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
