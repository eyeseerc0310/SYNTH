import { defineConfig } from 'vite';

// base './' makes every asset path relative, so the built site works at any
// address (e.g. https://<user>.github.io/<repo>/) without configuration.
// Pages: the landing page (index.html), a trial front page with a room in it (room.html), the ocean, SHALLOWS (ocean.html), the
// forest, UNDERGROWTH (undergrowth.html), the desk studio, HOMEBASE
// (homebase.html), and two debug pages: the ocean's
// sprite gallery (gallery.html) and the forest's (forest-gallery.html).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: { input: { main: 'index.html', room: 'room.html', ocean: 'ocean.html', undergrowth: 'undergrowth.html', homebase: 'homebase.html', gallery: 'gallery.html', forestGallery: 'forest-gallery.html' } },
  },
});
