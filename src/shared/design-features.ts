import type { Asset, DesignProof, Layer, Page, ReferenceView } from './model'
import { artworkLayers } from './layers'
import { outsidePanel } from './panel-geometry'
export type FeatureTarget = { reference: Asset; view: ReferenceView; panel?: Layer; key: string }
export function featureKey(viewId: string, panelId?: string | null) {
  return viewId + '/' + (panelId ?? 'page')
}
export function visiblePrintLayers(page: Page) {
  const final = artworkLayers(page.layers, 'final')
  const byId = new Map(final.map((l) => [l.id, l]))
  return final.filter((l) => {
    let node: Layer | undefined = l
    while (node) {
      if (!node.visible || node.opacity === 0) return false
      node = node.folderId ? byId.get(node.folderId) : undefined
    }
    return true
  })
}
export function designBindings(layer: Layer) {
  return [
    ...layer.referenceIds,
    ...(layer.regions ?? []).flatMap((r) => r.referenceIds),
    layer.assetId,
    layer.sceneCamera?.assetId,
    layer.screenPhoto?.assetId,
  ]
}
export function featureTargets(
  page: Page,
  assets: Asset[],
  visible = visiblePrintLayers(page),
): FeatureTarget[] {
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
      if (!reference) continue
      for (const view of reference.referenceViews ?? []) {
        if (!view.requirement) continue
        const key = featureKey(view.id, panel?.id)
        entries.set(reference.id + key, { reference, view, panel, key })
      }
    }
  }
  return [...entries.values()]
}
export function sameFeature(a: ReferenceView, b: ReferenceView) {
  return (
    a.id === b.id &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height &&
    a.requirement === b.requirement
  )
}
export function proofTarget(
  proof: Pick<DesignProof, 'feature' | 'referenceId'>,
  targets: FeatureTarget[],
) {
  const f = proof.feature
  return f
    ? targets.find(
        (t) => t.reference.id === proof.referenceId && t.key === featureKey(f.view.id, f.panelId),
      )
    : undefined
}
export function featureIssue(
  proof: Pick<DesignProof, 'feature' | 'referenceId' | 'pageFocus' | 'referenceFocus' | 'verdict'>,
  targets: FeatureTarget[],
  page: Page,
): string {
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
