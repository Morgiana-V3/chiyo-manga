/** 识别画稿中需要对照的角色或物件设计，判断既有检查结论是否仍适用。 */
import type { Asset, DesignProof, Layer, Page, ReferenceView } from '@/shared/schema/project'
import { visiblePrintLayers } from '@/shared/layer/layers'
import { outsidePanel } from '@/shared/panel/panel-geometry'

export { visiblePrintLayers } from '@/shared/layer/layers'
type FeatureTarget = { reference: Asset; view: ReferenceView; panel?: Layer; key: string }

/**
 * 用参考取景和可选画格标识生成特征核对键。
 * @example featureKey(viewId, panelId)
 */
export const featureKey = (viewId: string, panelId?: string | null) => {
  return viewId + '/' + (panelId ?? 'page')
}
const designBindings = (layer: Layer) => {
  return [
    ...layer.referenceIds,
    ...(layer.regions ?? []).flatMap((r) => r.referenceIds),
    layer.assetId,
    layer.sceneCamera?.assetId,
    layer.screenPhoto?.assetId,
  ]
}

/**
 * 收集当前页可见内容所对应的必核特征。
 * @example featureTargets(page, assets, visible)
 */
export const featureTargets = (
  page: Page,
  assets: Asset[],
  visible = visiblePrintLayers(page),
): FeatureTarget[] => {
  const designs = new Map(
    assets
      .filter((a) => a.kind !== 'artwork' && a.referenceViews?.some((v) => v.requirement))
      .map((a) => [a.id, a]),
  )
  const panels = new Map(page.layers.filter((l) => l.kind === 'panel').map((l) => [l.id, l]))
  const entries = new Map<string, FeatureTarget>()
  for (const l of visible) {
    const panel = l.kind === 'panel' ? l : panels.get(l.parentId ?? '')
    for (const id of designBindings(l)) {
      const reference = id ? designs.get(id) : undefined
      if (!reference) {
        continue
      }
      for (const view of reference.referenceViews ?? []) {
        if (!view.requirement) {
          continue
        }
        const key = featureKey(view.id, panel?.id)
        entries.set(reference.id + key, { reference, view, panel, key })
      }
    }
  }
  return [...entries.values()]
}
const sameFeature = (a: ReferenceView, b: ReferenceView) => {
  return (
    a.id === b.id &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height &&
    a.requirement === b.requirement
  )
}
const proofTarget = (
  proof: Pick<DesignProof, 'feature' | 'referenceId'>,
  targets: FeatureTarget[],
) => {
  const f = proof.feature
  return f
    ? targets.find(
        (t) => t.reference.id === proof.referenceId && t.key === featureKey(f.view.id, f.panelId),
      )
    : undefined
}

/**
 * 检查特征核对结论是否完整，无问题时返回空字符串。
 * @example featureIssue(proof, targets, page)
 */
export const featureIssue = (
  proof: Pick<DesignProof, 'feature' | 'referenceId' | 'pageFocus' | 'referenceFocus' | 'verdict'>,
  targets: FeatureTarget[],
  page: Page,
): string => {
  const f = proof.feature
  if (!f) return proof.verdict === 'hidden' ? '请指定画格和必核特征' : ''
  const target = proofTarget(proof, targets)
  if (!target) return '画格引用或必核特征已移除'
  if (!sameFeature(f.view, target.view)) return '设计要求或参考取景已变'
  const panel = target.panel
  if (
    panel &&
    outsidePanel(panel, [proof.pageFocus[0] * page.width, proof.pageFocus[1] * page.height])
  )
    return '成页核对点须位于所选画格内'
  const x = proof.referenceFocus[0] * target.reference.width
  const y = proof.referenceFocus[1] * target.reference.height
  const v = target.view
  if (x < v.left || x > v.left + v.width || y < v.top || y > v.top + v.height)
    return '设计稿核对点须位于必核取景内'
  return ''
}
