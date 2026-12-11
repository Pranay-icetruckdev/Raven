import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['.expo/**', 'android/**', 'ios/**', 'dist/**', 'node_modules/**']
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ]
    }
  }
);
