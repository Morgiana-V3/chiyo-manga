/** 为应用、测试和维护脚本配置 TypeScript、Vue 模板及语句检查。 */
import tseslint from 'typescript-eslint'
import vue from 'eslint-plugin-vue'
import prettier from 'eslint-config-prettier'

import * as chiyo from './scripts/check/lint-rules.mjs'

export default tseslint.config(
  { ignores: ['out/**', 'node_modules/**', 'release/**'] },
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],
  prettier,
  {
    files: ['**/*.vue'],
    rules: {
      'vue/block-order': ['error', { order: ['template', 'script', 'style'] }],
      'chiyo/template': 'error',
      'vue/component-name-in-template-casing': ['error', 'PascalCase'],
      'vue/block-lang': ['error', { script: { lang: 'ts' }, style: { lang: 'less' } }],
    },
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['{src,scripts,tests}/**/*.{ts,vue,js,mjs}'],
    plugins: { chiyo },
    rules: {
      'chiyo/control-flow': 'error',
      'chiyo/named-actions': 'error',
      'no-duplicate-imports': 'error',
      'chiyo/import-order': 'error',
      'no-nested-ternary': 'error',
      'one-var': ['error', 'never'],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'vue/multi-word-component-names': [
        'error',
        { ignores: ['App', 'Dropdown', 'Popover', 'Tooltip'] },
      ],
    },
  },
)
