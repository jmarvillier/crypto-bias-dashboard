import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node', // tests UI : ajouter `// @vitest-environment jsdom` en tête de fichier
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts', 'tests/golden/**/*.test.ts'],
    passWithNoTests: true,
    coverage: { include: ['src/core/**'], reporter: ['text', 'lcov'] },
  },
});
