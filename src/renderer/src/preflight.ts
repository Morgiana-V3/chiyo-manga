import { storyCoverage, storyLinkIssue, type StoryAnchor } from '../../shared/story-links'
import { resolveAnchor } from '../../shared/tail-anchor'
import type { Asset, Layer, Page } from '../../shared/model'
import {
  visiblePrintLayers,
  designBindings,
  featureTargets,
  featureIssue,
  proofTarget,
} from '../../shared/design-features'
import { outsidePanel } from '../../shared/panel-geometry'
import { printHash, renderPrintPage, featureShotHash } from './print-page'

import { readingShots } from '../../shared/continuity'
import type { Project, SampleView } from '../../shared/model'

export function continuityAudit(project: Project) {
  const shots = new Map(readingShots(project).map((s) => [s.panel.id, s]))
  const hashes = new Map<string, Promise<string>>()
  function hash(id: string, view: SampleView) {
    const shot = shots.get(id)!
    const key = id + view
    let cached = hashes.get(key)
    if (!cached) {
      cached = renderPrintPage(shot.page, shot.panel, view).then(printHash)
      hashes.set(key, cached)
    }
    return cached
  }
  return async (layer: Layer): Promise<Finding | undefined> => {
    const review = layer.continuityReview
    if (!review || !shots.has(layer.id)) return
    const src = shots.get(review.sourceId)
    const valid =
      src &&
      src.page.id === review.sourcePageId &&
      (await hash(review.sourceId, review.view)) === review.sourceHash &&
      (await hash(layer.id, review.view)) === review.targetHash
    return {
      group: valid ? 'match' : 'action',
      title: valid ? '接戏画面与记录一致' : '跨格接戏需复核',
      detail: layer.name + ' · ' + (src ? review.note : '原参考格已移除或隐藏'),
      layerId: layer.id,
      continuity: true,
    }
  }
}

export type Finding = {
  story?: boolean
  storyId?: string
  continuity?: boolean
  featureId?: string
  group: 'action' | 'unreviewed' | 'match' | 'hidden'
  title: string
  detail: string
  layerId?: string
  proofId?: string
  referenceId?: string
}
function inspectText(
  root: SVGSVGElement,
  node: Element,
  page: Page,
  layer: Layer,
  findings: Finding[],
) {
  const report = (title: string) =>
    findings.push({ group: 'action', title, detail: layer.name, layerId: layer.id })
  if (node.querySelector('[data-text-overflow="true"]')) report('气泡文字容纳不下')
  if (![layer.text, ...(layer.lobes ?? []).map((l) => l.text)].some((t) => t.trim())) {
    report('对白内容为空')
    return
  }
  const inverse = root.getScreenCTM()!.inverse()
  const panel = page.layers.find((p) => p.id === layer.parentId && p.kind === 'panel')
  let paperEdge = false
  let panelEdge = false
  const lines = node.querySelectorAll<SVGGraphicsElement>('tspan, text:not(:has(tspan))')
  for (const line of lines) {
    if (!line.textContent?.trim()) continue
    const box = line.getBBox()
    const matrix = inverse.multiply(line.getScreenCTM()!)
    const halo = layer.soundCurve?.outline ?? 0
    for (const x of [box.x - halo, box.x + box.width + halo])
      for (const y of [box.y - halo, box.y + box.height + halo]) {
        const point = new DOMPoint(x, y).matrixTransform(matrix)
        if (
          point.x < -0.5 ||
          point.y < -0.5 ||
          point.x > page.width + 0.5 ||
          point.y > page.height + 0.5
        )
          paperEdge = true
        if (panel && outsidePanel(panel, [point.x, point.y])) panelEdge = true
      }
  }
  if (paperEdge) report('文字范围越过纸边')
  if (panelEdge) report('文字范围越过格线')
}

export async function inspectPage(
  page: Page,
  assets: Asset[],
  continuity: ReturnType<typeof continuityAudit>,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const visible = visiblePrintLayers(page)
  const designs = new Map(assets.filter((a) => a.kind !== 'artwork').map((a) => [a.id, a]))
  const references = new Set<string>()
  const drawnPanels = new Set(
    visible
      .filter(
        (l) => (l.kind === 'image' && l.assetId) || l.kind === 'stroke' || l.kind === 'effect',
      )
      .map((l) => l.parentId),
  )
  if (page.approvedDraft && !visible.some((l) => l.kind === 'panel' && l.draftFrame))
    findings.push({ group: 'action', title: '已确认底稿尚未划格', detail: page.name })
  for (const layer of visible) {
    if (layer.kind === 'panel' && layer.draftFrame && page.approvedDraft) {
      const image = visible.find((l) => l.id === layer.draftFrame!.imageId)
      const source = assets.find((a) => a.id === image?.assetId)
      if (!source || source.id === page.approvedDraft.assetId)
        findings.push({
          group: 'unreviewed',
          title: '本格仍使用底稿取景',
          detail: layer.name,
          layerId: layer.id,
        })
      const w = source?.id === page.approvedDraft.assetId ? layer.draftFrame.width : source?.width
      const h = source?.id === page.approvedDraft.assetId ? layer.draftFrame.height : source?.height
      if (w && h && (w < Math.ceil(layer.width) || h < Math.ceil(layer.height)))
        findings.push({
          group: 'action',
          title: '画稿原始像素不足',
          detail: layer.name + ' · ' + w + ' × ' + h + ' px',
          layerId: layer.id,
        })
    }
    for (const [index, tail] of (layer.tails ?? []).entries())
      if (tail.anchor) {
        const { issue } = resolveAnchor(page, assets, layer, tail.anchor)
        if (issue)
          findings.push({
            group: 'action',
            title: '说话人落点待复核',
            detail: layer.name + ' · 尾巴 ' + (index + 1) + ' · ' + issue,
            layerId: layer.id,
          })
      }
    if (layer.kind === 'panel' && !layer.sceneCamera && !drawnPanels.has(layer.id))
      findings.push({
        group: 'unreviewed',
        title: '格内未绑定画稿、笔画或效果',
        detail: layer.name,
        layerId: layer.id,
      })
    for (const id of designBindings(layer)) if (id && designs.has(id)) references.add(id)
  }
  const proofs = page.proofs ?? []
  const targets = featureTargets(page, assets, visible)
  const recorded = new Set(
    proofs.flatMap((p) => {
      const t = proofTarget(p, targets)
      return t ? [t.reference.id + t.key] : []
    }),
  )
  for (const t of targets)
    if (!recorded.has(t.reference.id + t.key))
      findings.push({
        group: 'unreviewed',
        title: '必核特征尚未核对',
        detail: [
          t.panel?.name ?? '页上自由图层',
          t.reference.name,
          t.view.name,
          t.view.requirement,
        ].join(' · '),
        layerId: t.panel?.id,
        referenceId: t.reference.id,
        featureId: t.view.id,
      })
  for (const id of references)
    if (
      !designs.get(id)?.referenceViews?.some((v) => v.requirement) &&
      !proofs.some((p) => p.referenceId === id)
    )
      findings.push({
        group: 'unreviewed',
        title: '设计稿尚无本页核对记录',
        detail: designs.get(id)!.name,
        referenceId: id,
      })
  try {
    for (const layer of visible)
      if (layer.continuityReview) {
        const row = await continuity(layer)
        if (row) findings.push(row)
      }
    const url = await renderPrintPage(page, undefined, 'final', (root) => {
      const nodes = new Map(
        Array.from(root.querySelectorAll('[data-layer]'), (n) => [n.getAttribute('data-layer'), n]),
      )
      for (const l of visible)
        if (l.kind === 'balloon' || l.kind === 'text') {
          const node = nodes.get(l.id)
          if (node) inspectText(root, node, page, l, findings)
        }
    })
    if (page.storyLinks?.length) {
      const accepted: StoryAnchor[] = []
      const hashes = new Map<string, string>()
      for (const link of page.storyLinks) {
        let hash = hashes.get(link.targetId)
        const panel =
          link.mode === 'visual'
            ? visible.find((l) => l.id === link.targetId && l.kind === 'panel')
            : undefined
        if (panel && !hash) {
          hash = await featureShotHash(page, panel)
          hashes.set(panel.id, hash)
        }
        const issue = storyLinkIssue(page, link, hash)
        if (issue)
          findings.push({
            group: 'action',
            title: issue,
            detail: link.anchor.text,
            story: true,
            storyId: link.id,
          })
        else accepted.push(link.anchor)
      }
      const coverage = storyCoverage(page.story ?? '', accepted)
      if (coverage.covered < coverage.total)
        findings.push({
          group: 'unreviewed',
          title: '原文尚有未对应内容',
          detail: `有效对应 ${coverage.covered} / ${coverage.total} 字`,
          story: true,
        })
    }
    if (proofs.length) {
      const hash = await printHash(url)
      const shotHashes = new Map<string, string>()
      for (const proof of proofs) {
        const issue = featureIssue(proof, targets, page)
        const target = proofTarget(proof, targets)
        let imageChanged = proof.pageHash !== hash
        if (proof.feature?.shotHash && target?.panel) {
          let current = shotHashes.get(target.panel.id)
          if (!current) {
            current = await featureShotHash(page, target.panel)
            shotHashes.set(target.panel.id, current)
          }
          imageChanged = proof.feature.shotHash !== current
        }
        const changed =
          imageChanged || designs.get(proof.referenceId)?.sha256 !== proof.referenceHash
        const title =
          issue ||
          (changed
            ? '画面已变，需复核'
            : { match: '该处符合', revise: '该处待修', hidden: '本格不可见' }[proof.verdict])
        findings.push({
          group:
            changed || issue
              ? 'action'
              : ({ match: 'match', hidden: 'hidden', revise: 'action' } as const)[proof.verdict],
          title,
          detail: proof.feature
            ? [target?.panel?.name ?? '页上或原画格', proof.feature.view.name, proof.note].join(
                ' · ',
              )
            : proof.note,
          featureId: proof.feature?.view.id,
          layerId: target?.panel?.id,
          proofId: proof.id,
          referenceId: proof.referenceId,
        })
      }
    }
  } catch (e) {
    findings.push({
      group: 'action',
      title: '成页检查未完成',
      detail: e instanceof Error ? e.message : String(e),
    })
  }
  return findings
}
