import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'docs/', 'coverage/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Utiliser textContent (données distantes).' },
      ],
    },
  },
  {
    // collector/ : scripts Node (exécutés par GitHub Actions)
    files: ['collector/**/*.mjs'],
    languageOptions: { globals: { fetch: 'readonly', process: 'readonly', console: 'readonly' } },
  },
  {
    // core/ : pas de réseau ni de DOM
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'fetch',
        'WebSocket',
        'localStorage',
        'indexedDB',
      ],
    },
  },
);
