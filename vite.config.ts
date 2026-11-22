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
});
