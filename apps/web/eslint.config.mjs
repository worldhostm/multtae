import base from '@multtae/config/eslint.base.mjs';

export default [
  ...base,
  {
    ignores: ['next-env.d.ts', '.next/**'],
  },
];
