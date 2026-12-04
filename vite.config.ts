import { defineConfig } from 'vite';

// base './' makes every asset path relative, so the built site works at any
// address (e.g. https://<user>.github.io/<repo>/) without configuration.
// Two pages: the synth (index.html) and the ocean (ocean.html).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: { input: { main: 'index.html', ocean: 'ocean.html' } },
  },
});
