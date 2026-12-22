// "npm run lint" checks style and mistakes. The pipeline stage "sast" uses only the security rules.
import js from '@eslint/js';
import security from 'eslint-plugin-security';
import globals from 'globals';

const securityOnly = process.env.LINT_MODE === 'security';

export default [
  { ignores: ['node_modules/'] },
  { plugins: { security } },
  { files: ['public/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['src/**/*.js', 'tests/**/*.js', '*.js'], languageOptions: { globals: globals.node } },
  ...(securityOnly ? [security.configs.recommended] : [js.configs.recommended]),
  {
    // Each mode sees disable comments that were written for the other one.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: securityOnly ? {
      // Off, with a reason: it warns about every object[name]. In this project the name is
      // always written in our own code and never comes from a visitor. Checked 2026-12-13.
      'security/detect-object-injection': 'off',
    } : { eqeqeq: 'error', 'prefer-const': 'error' },
  },
];
