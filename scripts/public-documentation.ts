/** 识别对外动作、服务入口和显式类型字段，防止调用说明随重构丢失。 */
import ts from 'typescript'

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((item) => item.kind === kind)

const localExports = (source: ts.SourceFile) => {
  const names = new Set<string>()
  for (const node of source.statements) {
    if (
      !ts.isExportDeclaration(node) ||
      node.moduleSpecifier ||
      !node.exportClause ||
      !ts.isNamedExports(node.exportClause)
    ) {
      continue
    }
    for (const item of node.exportClause.elements) {
      names.add((item.propertyName ?? item.name).text)
    }
  }
  return names
}

const initializerOf = (node: ts.VariableDeclaration) => {
  let value = node.initializer
  while (
    value &&
    (ts.isAsExpression(value) ||
      ts.isSatisfiesExpression(value) ||
      ts.isParenthesizedExpression(value))
  ) {
    value = value.expression
  }
  return value
}

const bindingOf = (node: ts.ObjectLiteralElementLike) => {
  if (ts.isShorthandPropertyAssignment(node)) return node.name.text
  if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.initializer))
    return node.initializer.text
}

const isAction = (value?: ts.Node) =>
  !!value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))

// 由 Zod 推导出的类型在 TypeScript 源码里没有字段声明。仅追踪对外类型引用的本地结构，
// 避免把读取第三方文件时使用的内部格式也视为应用的公共契约。
const checkInferredFields = (
  program: ts.SourceFile,
  isExported: (node: ts.Node, name: string) => boolean,
  onField: (node: ts.Node, name: string) => void,
) => {
  const values = new Map<string, ts.Expression>()
  const seen = new Set<ts.Node>()
  const shapes = new Set<ts.Node>()
  const roots = new Set<string>()
  const collect = (type: ts.Node) => {
    if (ts.isTypeReferenceNode(type) && /^z\.(infer|input|output)$/.test(type.typeName.getText())) {
      const target = type.typeArguments?.[0]
      if (target && ts.isTypeQueryNode(target) && ts.isIdentifier(target.exprName)) {
        roots.add(target.exprName.text)
      }
    }
    ts.forEachChild(type, collect)
  }
  for (const node of program.statements) {
    if (ts.isTypeAliasDeclaration(node) && isExported(node, node.name.text)) {
      collect(node.type)
    }
    if (ts.isVariableStatement(node)) {
      for (const entry of node.declarationList.declarations) {
        if (ts.isIdentifier(entry.name) && entry.initializer) {
          values.set(entry.name.text, entry.initializer)
        }
      }
    }
  }
  const visit = (node: ts.Node, owner: string, role: 'value' | 'shape' = 'value') => {
    const visited = role === 'shape' ? shapes : seen
    if (visited.has(node) || ts.isFunctionLike(node)) return
    visited.add(node)
    if (ts.isIdentifier(node)) {
      const value = values.get(node.text)
      if (value) {
        visit(value, node.text, role)
      }
      return
    }
    if (ts.isPropertyAccessExpression(node)) {
      visit(node.expression, owner)
      return
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const takesShape = ['object', 'strictObject', 'extend', 'safeExtend'].includes(method)
      visit(node.expression.expression, owner)
      for (const [i, arg] of node.arguments.entries()) {
        visit(arg, owner, takesShape && i === 0 ? 'shape' : 'value')
      }
      return
    }
    if (ts.isObjectLiteralExpression(node)) {
      const tag = node.properties.find(
        (prop) =>
          ts.isPropertyAssignment(prop) && isTaggedField(prop.name.getText(), prop.initializer),
      )
      const discriminant =
        tag && ts.isPropertyAssignment(tag) && ts.isCallExpression(tag.initializer)
          ? tag.initializer.arguments[0]
          : undefined
      const context =
        discriminant && ts.isStringLiteralLike(discriminant)
          ? owner + '[' + discriminant.text + ']'
          : owner
      for (const prop of node.properties) {
        if (ts.isSpreadAssignment(prop)) {
          visit(prop.expression, context, role)
          continue
        }
        if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) {
          continue
        }
        const value = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name
        const name = context + '.' + prop.name.getText()
        // 固定字面量用于标记联合类型的分支。对外工具也可以用 describe 提供中文字段说明。
        if (
          role === 'shape' &&
          !isTaggedField(prop.name.getText(), value) &&
          !hasDescription(value)
        ) {
          onField(prop, name)
        }
        visit(value, name)
      }
      return
    }
    ts.forEachChild(node, (child) => visit(child, owner))
  }
  for (const key of roots) {
    const root = values.get(key)
    if (root) {
      visit(root, key)
    }
  }
}

const isTaggedField = (name: string, value: ts.Expression) =>
  ['type', 'kind', 'action'].includes(name) &&
  ts.isCallExpression(value) &&
  value.expression.getText() === 'z.literal'

const hasDescription = (value: ts.Expression): boolean => {
  if (!ts.isCallExpression(value) || !ts.isPropertyAccessExpression(value.expression)) return false
  if (value.expression.name.text === 'describe') {
    const description = value.arguments[0]
    return (
      !!description &&
      ts.isStringLiteralLike(description) &&
      /\p{Script=Han}/u.test(description.text)
    )
  }
  return hasDescription(value.expression.expression)
}

/**
 * 查找当前模块中缺少中文说明、缺少调用示例或只有文件头的对外声明。
 * @example inspectPublicDocumentation('shared/drawing.ts', source)
 */
const inspectPublicDocumentation = (file: string, source: string) => {
  const program = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const violations: string[] = []
  const names = localExports(program)
  const actions = new Map<string, ts.Node>()
  const inspected = new Set<ts.Node>()
  const isExported = (node: ts.Node, name: string) =>
    names.has(name) || hasModifier(node, ts.SyntaxKind.ExportKeyword)
  const check = (node: ts.Node, name: string, kind: '动作' | '字段') => {
    if (inspected.has(node)) return
    inspected.add(node)
    // 首行的文件说明不能替代直接写在动作上的使用约定。
    const doc = ts
      .getJSDocCommentsAndTags(node)
      .find((item) => ts.isJSDoc(item) && item.getStart() > 0)
    const description = doc && ts.isJSDoc(doc) ? ts.getTextOfJSDocComment(doc.comment) : ''
    const prefix = file + '，' + name
    if (!description || !/\p{Script=Han}/u.test(description)) {
      violations.push(prefix + ' 缺少中文' + kind + '说明')
    }
    if (kind === '字段') return
    const example = ts
      .getJSDocTags(node)
      .some(
        (tag) => tag.tagName.text === 'example' && ts.getTextOfJSDocComment(tag.comment)?.trim(),
      )
    if (!example) {
      violations.push(prefix + ' 缺少 @example 调用示例')
    }
  }
  const checkMember = (node: ts.Node, owner: string) => {
    if (
      hasModifier(node, ts.SyntaxKind.PrivateKeyword) ||
      hasModifier(node, ts.SyntaxKind.ProtectedKeyword)
    )
      return
    if (ts.isConstructorDeclaration(node)) {
      check(node, owner, '动作')
      return
    }
    if (ts.isMethodSignature(node) || ts.isMethodDeclaration(node)) {
      if (!ts.isPrivateIdentifier(node.name)) {
        check(node, owner + '.' + node.name.getText(), '动作')
      }
      return
    }
    if (
      ts.isPropertySignature(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isGetAccessorDeclaration(node)
    ) {
      if (ts.isPrivateIdentifier(node.name)) return
      const name = owner + '.' + node.name.getText()
      const method = ts.isPropertyDeclaration(node) && isAction(node.initializer)
      check(node, name, method ? '动作' : '字段')
      if (node.type) {
        checkMember(node.type, name)
      }
      return
    }
    if (
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isTypeLiteralNode(node) ||
      ts.isUnionTypeNode(node) ||
      ts.isIntersectionTypeNode(node) ||
      ts.isArrayTypeNode(node) ||
      ts.isParenthesizedTypeNode(node)
    ) {
      ts.forEachChild(node, (child) => checkMember(child, owner))
    }
  }
  // 先建立本文件函数表，再解析底部导出对象中的缩写与别名。
  for (const node of program.statements) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      actions.set(node.name.text, node)
    }
    if (!ts.isVariableStatement(node)) {
      continue
    }
    for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && isAction(initializerOf(declaration))) {
        actions.set(declaration.name.text, node)
      }
    }
  }
  for (const [name, node] of actions) {
    if (isExported(node, name)) {
      check(node, name, '动作')
    }
  }
  for (const node of program.statements) {
    if (
      (ts.isTypeAliasDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node)) &&
      node.name &&
      isExported(node, node.name.text)
    ) {
      checkMember(node, node.name.text)
    }
    if (!ts.isVariableStatement(node)) {
      continue
    }
    for (const declaration of node.declarationList.declarations) {
      const name = declaration.name.getText()
      const value = initializerOf(declaration)
      if (!isExported(node, name) || !value || !ts.isObjectLiteralExpression(value)) {
        continue
      }
      let hasActions = false
      for (const prop of value.properties) {
        const binding = bindingOf(prop)
        const target = binding ? actions.get(binding) : undefined
        if (target) {
          check(target, name + '.' + prop.name?.getText(), '动作')
          hasActions = true
        } else if (
          ts.isMethodDeclaration(prop) ||
          (ts.isPropertyAssignment(prop) && isAction(prop.initializer))
        ) {
          check(prop, name + '.' + prop.name.getText(), '动作')
          hasActions = true
        }
      }
      if (hasActions || name.endsWith('Service')) {
        check(node, name, '动作')
      }
    }
  }
  checkInferredFields(program, isExported, (field, name) => check(field, name, '字段'))
  return violations
}

export { inspectPublicDocumentation }
