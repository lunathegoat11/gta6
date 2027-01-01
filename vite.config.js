import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths, so the build runs from any folder or host
  build: {
    chunkSizeWarningLimit: 5500, // Rapier's physics engine is most of the download
    rollupOptions: { input: { main: 'index.html', crossroads: 'crossroads.html' } },
  },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] }, // .claude/skills ships test files of its own
});
