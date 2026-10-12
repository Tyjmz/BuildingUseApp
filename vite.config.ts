import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Configures Vite to compile the Ionic React application during development and production builds. */
export default defineConfig({ plugins: [react()] });
