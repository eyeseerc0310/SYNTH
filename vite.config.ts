import { defineConfig } from 'vite';

// base './' makes every asset path relative, so the built site works at any
// address (e.g. https://<user>.github.io/<repo>/) without configuration.
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
});
