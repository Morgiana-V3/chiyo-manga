/** 统一独立 Less 和组件样式的解析方式，检查选择器、声明顺序与布局约束。 */
export default {
  plugins: ['./scripts/check/style-order.mjs'],
  extends: ['stylelint-config-standard'],
  overrides: [
    { files: ['**/*.less'], customSyntax: 'postcss-less' },
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html',
      rules: { 'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['deep'] }] },
    },
  ],
  rules: {
    'import-notation': 'string',
    'declaration-property-value-disallowed-list': {
      '/^margin(?:-|$)/': ['/(^|\\s)-(?:\\d|\\.\\d)/'],
    },
    'selector-disallowed-list': ['/(^|[>+~]|[^,(\\s]\\s+)\\.is-[\\w-]+/'],
    'selector-class-pattern': '^[a-z][a-z0-9]*(?:--?[a-z0-9]+)*$',
    'max-nesting-depth': 4,
    'declaration-no-important': true,
    'selector-max-type': 0,
    'chiyo/declaration-order': true,
  },
}
