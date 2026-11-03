import { defineConfig } from 'vite';

export default defineConfig({
  // relative asset paths, so the built site works from any sub-path (e.g. GitHub Pages /model-booster/)
  base: './',
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8787' },
    watch: { ignored: ['**/brews/**', '**/public/pills/**'] },
  },
});
