/** 按版面阅读顺序检查样式声明，保持同一属性的兼容写法和嵌套选择器的先后关系。 */

import stylelint from 'stylelint'

const ruleName = 'chiyo/declaration-order'
const groups = [
  'content',
  'position z-index inset inset-block inset-inline inset-inline-start inset-inline-end top right bottom left isolation',
  'display flex-flow flex-direction flex-wrap align-items justify-content gap row-gap column-gap grid-template grid-template-areas grid-template-columns grid-template-rows flex flex-grow flex-shrink flex-basis align-self order',
  'grid-area grid-column grid-row grid-auto-flow grid-auto-columns grid-auto-rows place-items place-content place-self align-content justify-items justify-self vertical-align container-type contain contain-intrinsic-size content-visibility',
  'box-sizing width min-width max-width height min-height max-height aspect-ratio object-fit object-position min-inline-size field-sizing x y rx',
  'padding padding-top padding-right padding-bottom padding-left padding-block padding-inline padding-inline-start padding-inline-end',
  'margin margin-top margin-right margin-bottom margin-left margin-block margin-inline margin-inline-start margin-inline-end',
  'overflow overflow-x overflow-y overflow-anchor overscroll-behavior overscroll-behavior-x overscroll-behavior-y scroll-margin scroll-margin-top scroll-padding scroll-padding-top scroll-padding-inline scrollbar-gutter scrollbar-width',
  'border border-width border-style border-color border-top border-top-color border-right border-right-color border-bottom border-bottom-color border-left border-left-color border-block border-inline border-inline-start border-inline-end border-radius border-collapse',
  'background background-color background-image background-position background-repeat background-size background-clip box-shadow',
  'outline outline-color outline-offset appearance color-scheme accent-color caret-color visibility list-style clip-path mask mask-image mask-composite mix-blend-mode fill fill-opacity stroke stroke-width stroke-opacity stroke-linecap stroke-dasharray stroke-dashoffset stop-color vector-effect',
  'font font-family font-size font-weight color line-height letter-spacing text-align text-decoration text-shadow white-space text-overflow font-style font-variant-numeric text-rendering text-underline-offset line-break overflow-wrap word-break -webkit-text-fill-color -webkit-line-clamp -webkit-box-orient',
  'opacity transform translate scale transform-origin filter backdrop-filter rotate',
  'cursor pointer-events user-select touch-action resize scroll-behavior -webkit-user-drag -webkit-app-region',
  'transition transition-property transition-duration transition-delay transition-timing-function animation animation-name animation-duration animation-delay animation-iteration-count animation-fill-mode will-change',
]

const order = new Map(
  groups
    .join(' ')
    .split(' ')
    .map((prop, index) => [prop, index]),
)

const rank = (declaration) => {
  const { prop } = declaration
  if (prop.startsWith('--')) return -1
  return order.get(prop) ?? order.get(prop.replace(/^-(webkit|moz|ms)-/, ''))
}

const messages = stylelint.utils.ruleMessages(ruleName, {
  misplaced: (prop, before) => '请将 ' + prop + ' 移到 ' + before + ' 前。',
  unknown: (prop) => '请在 scripts/check/style-order.mjs 中为 ' + prop + ' 指定对应的属性组。',
})

// 同名属性保持源码顺序。遇到注释、混入或嵌套块就单独排序，防止移动声明改变层叠。
const checkGroup = (declarations, result) => {
  for (const declaration of declarations) {
    if (rank(declaration) === undefined) {
      stylelint.utils.report({
        ruleName,
        result,
        node: declaration,
        message: messages.unknown(declaration.prop),
      })
      return
    }
  }

  const ordered = [...declarations].sort((left, right) => rank(left) - rank(right))
  const index = ordered.findIndex((node, i) => node !== declarations[i])
  if (index === -1) return

  const before = declarations[index]
  const misplaced = ordered[index]
  const fix = () => {
    const parent = before.parent
    const start = parent.index(declarations[0])
    const gaps = declarations.map((decl) => decl.raws.before)
    ordered.forEach((decl, i) => {
      decl.raws.before = gaps[i]
      parent.nodes[start + i] = decl
    })
    parent.markDirty()
  }

  stylelint.utils.report({
    ruleName,
    result,
    node: misplaced,
    message: messages.misplaced(misplaced.prop, before.prop),
    fix,
  })
}

const checkOrder = (enabled) => (root, result) => {
  if (!stylelint.utils.validateOptions(result, ruleName, { actual: enabled, possible: [true] }))
    return

  root.walk((container) => {
    if (!container.nodes) return

    let declarations = []
    for (const node of container.nodes) {
      if (node.type === 'decl') {
        declarations.push(node)
      } else if (declarations.length) {
        checkGroup(declarations, result)
        declarations = []
      }
    }
    if (declarations.length) {
      checkGroup(declarations, result)
    }
  })
}

checkOrder.ruleName = ruleName
checkOrder.messages = messages
checkOrder.meta = { fixable: true }

export default stylelint.createPlugin(ruleName, checkOrder)
