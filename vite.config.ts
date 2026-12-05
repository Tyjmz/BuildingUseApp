import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/** Configures Vite for Ionic React; VITE_BASE_PATH sets the sub-path used by GitHub Pages builds. */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const raw = (process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || '/').trim();
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  const base = withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
  return { base, plugins: [react()] };
});
