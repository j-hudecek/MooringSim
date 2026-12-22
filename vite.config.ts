import { defineConfig } from 'vitest/config';

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the project site under /MooringSim/ (also used by
  // `vite preview` of that build); the dev server stays at /.
  base: command === 'build' || isPreview ? '/MooringSim/' : '/',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
