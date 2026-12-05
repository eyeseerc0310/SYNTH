import { defineConfig } from 'vite';

// base './' makes every asset path relative, so the built site works at any
// address (e.g. https://<user>.github.io/<repo>/) without configuration.
// Pages: the landing page (index.html), the ocean, SHALLOWS (ocean.html), and
// the ocean's sprite gallery, a debug page (gallery.html).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: { input: { main: 'index.html', ocean: 'ocean.html', gallery: 'gallery.html' } },
  },
});
