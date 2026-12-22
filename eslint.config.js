// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import security from 'eslint-plugin-security';
import * as regexp from 'eslint-plugin-regexp';
import noUnsanitized from 'eslint-plugin-no-unsanitized';

/**
 * Domain packages hold financial logic. They may not read the wall clock, use randomness or
 * floating-point parsing: money and dates are injected (docs/17 sections 4 and 5).
 */
const domainGlobs = [
  'packages/calc/src/**/*.ts',
  'packages/workflows/src/**/*.ts',
  'packages/validation/src/**/*.ts',
  'packages/xlsx/src/**/*.ts',
  'packages/docx/src/**/*.ts',
  'packages/pptx/src/**/*.ts',
  'packages/pdf/src/**/*.ts',
  'packages/ai/src/**/*.ts',
  'packages/report-engine/src/**/*.ts',
  'packages/statements/src/**/*.ts',
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/node_modules/**',
      '.bundle/**',
      '.synthetic/**',
      '.pglite/**',
      '.claude/worktrees/**',
      'apps/worker-py/**',
      'apps/web/dist/**',
      'apps/web/dist-types/**',
      'apps/web/dist-preview/**',
      'apps/web/dist-private/**',
      'apps/web/.e2e/**',
      'apps/web/playwright-report/**',
      'apps/web/test-results/**',
      'apps/site/media/**',
      'apps/site/.wrangler/**',
      'apps/site/dist-artifact/**',
      'apps/engine/dist-browser/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            '*.config.ts',
            'packages/*/*.config.ts',
            'apps/*/*.config.ts',
            'tools/*/*.config.ts',
            'infra/*.config.ts',
            'ops/*/*.config.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: domainGlobs,
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Domain code never reads the wall clock. Inject a Clock (docs/17 section 4).',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Domain code never reads the wall clock. Inject a Clock (docs/17 section 4).',
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message: 'Domain code is deterministic. No randomness (docs/08 section 1).',
        },
        {
          selector: "CallExpression[callee.name='parseFloat']",
          message: 'Money and rates are Decimals, never floats (docs/17 section 4).',
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs['recommended-latest'].rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/*.spec.ts'],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.config.ts'],
    ...tseslint.configs.disableTypeChecked,
  },
  /*
   * Static analysis for security (decision 0016): pattern rules that run in `pnpm lint`, on a
   * private repository as on a public one. Curated from the plugins' own sets: the two rules of
   * eslint-plugin-security that flag every computed property and every file path are left out
   * (hundreds of findings, none a defect), and its star-height check gives way to the exact
   * backtracking analysis of eslint-plugin-regexp.
   */
  {
    plugins: { security, regexp, 'no-unsanitized': noUnsanitized },
    rules: {
      'security/detect-bidi-characters': 'error',
      'security/detect-buffer-noassert': 'error',
      'security/detect-child-process': 'error',
      'security/detect-disable-mustache-escape': 'error',
      'security/detect-eval-with-expression': 'error',
      'security/detect-new-buffer': 'error',
      'security/detect-no-csrf-before-method-override': 'error',
      'security/detect-non-literal-regexp': 'error',
      'security/detect-non-literal-require': 'error',
      'security/detect-possible-timing-attacks': 'error',
      'security/detect-pseudoRandomBytes': 'error',
      'regexp/no-super-linear-backtracking': 'error',
      'regexp/no-super-linear-move': 'error',
      'no-unsanitized/method': 'error',
      'no-unsanitized/property': 'error',
    },
  },
  {
    // Tests, browser journeys and build scripts read this repository's own pages and fixtures,
    // never outside input: a slow pattern or a pattern built from a name is no risk there.
    files: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.spec.ts',
      '**/e2e/**',
      '**/scripts/**',
      '**/src/test/**',
      '**/test-fixtures.ts',
    ],
    rules: {
      'security/detect-non-literal-regexp': 'off',
      'security/detect-possible-timing-attacks': 'off',
      'regexp/no-super-linear-backtracking': 'off',
      'regexp/no-super-linear-move': 'off',
    },
  },
  prettier,
);
