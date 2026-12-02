import { defineConfig } from 'eslint/config';
import globals from 'globals';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

const typed = (project) => ({
  languageOptions: {
    ecmaVersion: 2023,
    parserOptions: {
      project: [project],
      tsconfigRootDir: import.meta.dirname,
    },
  },
});

// Shared code runs unchanged on the client, the server and the authoring page,
// and the server replays solves with it: no clock, no randomness, no I/O (AC-13).
const nondeterminism = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Shared code takes time as an argument; do not call Date.now().',
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Shared code takes time as an argument; do not call new Date() with no argument.',
  },
  {
    selector: "MemberExpression[object.name='Math'][property.name='random']",
    message: 'Shared code must be deterministic; do not use Math.random.',
  },
  {
    selector: "MemberExpression[object.name='performance']",
    message: 'Shared code must be deterministic; do not read the performance clock.',
  },
  {
    selector: "CallExpression[callee.name='fetch']",
    message: 'Shared code does no I/O; do not call fetch.',
  },
  {
    selector: "MemberExpression[object.name='localStorage']",
    message: 'Shared code does no I/O; do not use localStorage.',
  },
  {
    selector:
      "MemberExpression[object.name='globalThis'][property.name=/^(performance|fetch|localStorage)$/]",
    message: 'Shared code must be deterministic and do no I/O.',
  },
];

const noDev = { group: ['**/dev/**'], message: 'src/dev is dev-only; it must never ship.' };
const noPuzzleLibrary = {
  group: ['**/shared/puzzles', '**/shared/puzzles/**'],
  message:
    'The puzzle library holds our solutions; only src/client/api/mock may import it (AC-18).',
};

export default defineConfig([
  { ignores: ['**/node_modules/**', '**/dist/**', '**/build/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['src/server/**/*.{ts,tsx}'],
    ...typed('./tools/tsconfig.server.json'),
    languageOptions: {
      ...typed('./tools/tsconfig.server.json').languageOptions,
      globals: globals.node,
    },
    rules: { 'no-restricted-imports': ['error', { patterns: [noDev] }] },
  },
  {
    // Only the entry point and the platform adapters may touch the Devvit server SDK.
    files: ['src/server/**/*.{ts,tsx}'],
    ignores: ['src/server/index.ts', 'src/server/platform/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@devvit/web/server',
              message: 'Import the Devvit server SDK only in index.ts or platform/.',
            },
          ],
          patterns: [noDev],
        },
      ],
    },
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    ...typed('./tools/tsconfig.shared.json'),
    languageOptions: {
      ...typed('./tools/tsconfig.shared.json').languageOptions,
      globals: globals.browser,
    },
    rules: {
      'no-restricted-syntax': ['error', ...nondeterminism],
      'no-restricted-imports': ['error', { patterns: [noDev] }],
    },
  },
  {
    files: ['src/client/**/*.{ts,tsx}'],
    ...typed('./tools/tsconfig.client.json'),
    languageOptions: {
      ...typed('./tools/tsconfig.client.json').languageOptions,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': ['error', { patterns: [noDev, noPuzzleLibrary] }],
    },
  },
  {
    // Dev-only authoring code; the dev server and its tests run in Node.
    files: ['src/dev/**/*.{ts,tsx}'],
    ...typed('./tools/tsconfig.dev.json'),
    languageOptions: {
      ...typed('./tools/tsconfig.dev.json').languageOptions,
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    // Root-level tests in src/ (the build guard) run in Node.
    files: ['src/*.ts'],
    ...typed('./tools/tsconfig.node.json'),
    languageOptions: {
      ...typed('./tools/tsconfig.node.json').languageOptions,
      globals: globals.node,
    },
  },
  {
    // The mock adapter is the one client module allowed to use real puzzles.
    files: ['src/client/api/mock/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [noDev] }] },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
]);
