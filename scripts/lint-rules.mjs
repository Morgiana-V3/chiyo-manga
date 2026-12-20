/** 用同一套语法树规则检查主进程、离线阅读器和 Vue 模板，保留单句提前返回。 */

const controlFlow = (context) => {
  const requireBlock = (node) => {
    if (node.type === 'BlockStatement') return
    context.report({
      node,
      message: '分支和循环需要花括号。只有没有 else 的提前 return 可以省略。',
    })
  }
  const checkLoop = (node) => requireBlock(node.body)
  return {
    IfStatement(node) {
      if (node.consequent.type !== 'ReturnStatement' || node.alternate) {
        requireBlock(node.consequent)
      }
      if (node.alternate && node.alternate.type !== 'IfStatement') {
        requireBlock(node.alternate)
      }
    },
    ForStatement: checkLoop,
    ForInStatement: checkLoop,
    ForOfStatement: checkLoop,
    WhileStatement: checkLoop,
    DoWhileStatement: checkLoop,
    ExpressionStatement(node) {
      if (node.expression.type === 'LogicalExpression' && node.expression.operator === '&&') {
        context.report({ node, message: '用 if 明确执行条件，避免在逻辑表达式中隐藏操作。' })
      }
    },
  }
}

const isBooleanLiteral = (node) => node?.type === 'Literal' && typeof node.value === 'boolean'

const isBooleanParameter = (param) => {
  if (param.type === 'TSParameterProperty') return isBooleanParameter(param.parameter)
  const binding = param.type === 'AssignmentPattern' ? param.left : param
  return (
    binding.typeAnnotation?.typeAnnotation?.type === 'TSBooleanKeyword' ||
    (param.type === 'AssignmentPattern' && isBooleanLiteral(param.right))
  )
}

const namedActions = (context) => {
  const checkParameters = (node) => {
    if (node.params.length > 3 || node.params.some(isBooleanParameter)) {
      context.report({ node, message: '超过三个参数或包含布尔参数的动作请改用对象参数。' })
    }
  }
  return {
    FunctionDeclaration(node) {
      const hasOverloads = node.parent.body?.some?.(
        (other) => other.type === 'TSDeclareFunction' && other.id?.name === node.id?.name,
      )
      if (!node.generator && !hasOverloads) {
        context.report({ node, message: '普通函数请用 const 和箭头函数，重载和生成器除外。' })
      }
      checkParameters(node)
    },
    'MethodDefinition > FunctionExpression': checkParameters,
    'Property[method=true] > FunctionExpression': checkParameters,
    VariableDeclarator(node) {
      if (node.id.type !== 'Identifier') return
      const { name } = node.id
      const { init } = node
      if (init?.type === 'ArrowFunctionExpression') {
        checkParameters(init)
        if (/^on[A-Z]/.test(name)) {
          context.report({
            node: node.id,
            message: '组件自己处理的事件用动作名或 handle 开头，on 留给传入的回调。',
          })
        }
      }

      const isFlag =
        isBooleanLiteral(init) ||
        node.id.typeAnnotation?.typeAnnotation?.type === 'TSBooleanKeyword' ||
        (init?.type === 'CallExpression' &&
          ['ref', 'shallowRef'].includes(init.callee.name) &&
          isBooleanLiteral(init.arguments[0]))
      if (isFlag && !/^(is|has|can)[A-Z]/.test(name)) {
        context.report({ node: node.id, message: '布尔值请以 is、has 或 can 开头。' })
      }
    },
  }
}

const inConditional = (node) => {
  let parent = node.parent
  while (parent && parent.type !== 'VExpressionContainer') {
    if (parent.type === 'ConditionalExpression') return true
    parent = parent.parent
  }
  return false
}

const template = (context) => {
  const { parserServices } = context.sourceCode
  if (!parserServices.defineTemplateBodyVisitor) return {}
  return parserServices.defineTemplateBodyVisitor({
    ConditionalExpression(node) {
      if (inConditional(node)) {
        context.report({ node, message: '模板中的嵌套条件请移入有名称的计算属性或函数。' })
      }
    },
    VExpressionContainer(node) {
      const parent = node.parent
      if (!parent.directive || parent.key.name.name !== 'on') return
      const value = node.expression
      const isChain = value?.type === 'VOnExpression' && value.body.length > 1
      const expression = value?.type === 'VOnExpression' ? value.body[0]?.expression : value
      if (
        isChain ||
        expression?.type === 'ConditionalExpression' ||
        (expression?.type === 'LogicalExpression' && expression.operator === '&&') ||
        expression?.type === 'SequenceExpression'
      ) {
        context.report({ node, message: '多个操作或带条件的事件请移到具名处理函数。' })
      }
    },
    'VElement[rawName="img"]'(node) {
      const names = new Set(
        node.startTag.attributes.map((attr) => {
          if (!attr.directive) return attr.key.name
          if (attr.key.name.name === 'bind') return attr.key.argument?.name
        }),
      )
      for (const name of ['alt', 'width', 'height']) {
        if (!names.has(name)) {
          context.report({ node: node.startTag, message: '图片缺少 ' + name + ' 属性。' })
        }
      }
    },
  })
}

const importRank = (source) => {
  if (source.startsWith('.')) return 2
  if (source.startsWith('@/')) return 1
  return 0
}
const importOrder = (context) => ({
  Program(node) {
    let previous = 0
    for (const statement of node.body) {
      if (statement.type !== 'ImportDeclaration') {
        previous = 3
        continue
      }
      const current = importRank(statement.source.value)
      if (current < previous) {
        context.report({
          node: statement,
          message: '按第三方依赖、项目模块、本模块顺序在文件顶部引入。',
        })
      }
      previous = Math.max(previous, current)
    }
  },
})

const rules = {
  'import-order': { meta: { schema: [] }, create: importOrder },
  'control-flow': { meta: { schema: [] }, create: controlFlow },
  'named-actions': { meta: { schema: [] }, create: namedActions },
  template: { meta: { schema: [] }, create: template },
}

export { rules }
