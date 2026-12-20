/** 组织常用教程、精选技法和研读顺序，按关键词与分类筛选资料。 */
import { findGuides } from './comic-guides'
import { findTechniques } from './storyboard-techniques'

// 阅读快捷列表只引用原目录的主题和固定编号，避免维护两份目录，也不能据此过滤工程已有的引用。
export const commonGuides = '连读常查'
export const commonTechniques = '精选技法'
export const guideStages: Record<string, readonly string[]> = {
  [commonGuides]: [
    'guide-witness',
    'guide-axis',
    'guide-direction',
    'guide-prop',
    'guide-handoff',
    'guide-release',
    'guide-order',
    'guide-speaker',
    'guide-space',
    'guide-join',
  ],
  按情节选: [
    'guide-cause',
    'guide-reaction',
    'guide-route',
    'guide-shift',
    'guide-focus',
    'guide-block',
    'guide-gaze',
    'guide-contact',
    'guide-exchange',
    'guide-quiet',
  ],
  画面与成稿: [
    'guide-scale',
    'guide-ground',
    'guide-depth',
    'guide-voice',
    'guide-ink',
    'guide-breath',
    'guide-fit',
    'guide-tone',
    'guide-edge',
    'guide-contrast',
    'guide-surface',
  ],
}
export const featuredTechniques: readonly string[] = [
  'establish-space',
  'distance-change',
  'action-outcome',
  'identity-clue',
  'turn-back',
  'character-knowledge',
  'script-choice',
  'script-misread',
  'script-contrast',
  'script-depth',
  'eyeline-match',
  'over-shoulder',
  'action-match',
  'screen-direction',
  'motion-phases',
  'anticipation-reaction',
  'inset-detail',
  'four-beat',
  'emphasis',
  'page-turn-hook',
  'balloon-flow',
  'silent-beat',
  'one-point-perspective',
  'dialogue-angles',
  'wide-panel-placement',
  'dialogue-pauses',
]

const inOrder = <T extends { id: string }>(items: T[], ids: readonly string[]) => {
  const results = new Map(items.map((item) => [item.id, item]))
  return ids.flatMap((id) => results.get(id) ?? [])
}

/**
 * 按关键词和资料分组浏览分镜指引。
 * @example browseGuides(query, group)
 */
export const browseGuides = (query: string, group: string) => {
  const stage = Object.hasOwn(guideStages, group) ? guideStages[group] : undefined
  return stage ? inOrder(findGuides(query), stage) : findGuides(query, group)
}

/**
 * 按关键词和资料分组浏览分镜技法。
 * @example browseTechniques(query, group)
 */
export const browseTechniques = (query: string, group: string) => {
  return group === commonTechniques
    ? inOrder(findTechniques(query), featuredTechniques)
    : findTechniques(query, group)
}

// 从初始列表搜索时覆盖整个分区。手动选定分类后保留筛选条件，两个分区各自记录。
/**
 * 解析资料库的当前分组，搜索时允许跨组查看。
 * @example libraryGroup(filter, query, initial)
 */
export const libraryGroup = (filter: string | undefined, query: string, initial: string) => {
  return filter ?? (query.trim() ? '' : initial)
}
export const guideStudies: Record<string, readonly string[]> = {
  'guide-cause': ['script-choice', 'anticipation-reaction'],
  'guide-reaction': ['anticipation-reaction', 'script-misread'],
  'guide-route': ['inset-detail', 'script-choice'],
  'guide-shift': ['time-ellipsis', 'sound-bridge'],
  'guide-focus': ['dialogue-angles', 'dialogue-pauses'],
  'guide-axis': ['axis-change', 'over-shoulder'],
  'guide-scale': ['one-point-perspective'],
  'guide-ground': ['one-point-perspective'],
  'guide-depth': ['deep-staging', 'script-depth'],
  'guide-direction': ['turn-back', 'screen-direction'],
  'guide-contact': ['action-outcome', 'motion-phases'],
  'guide-prop': ['identity-clue'],
  'guide-order': ['balloon-flow', 'three-way-dialogue'],
  'guide-speaker': ['offscreen-voice', 'three-way-dialogue'],
  'guide-space': ['balloon-tangency'],
  'guide-voice': ['burst-balloon', 'whisper-balloon'],
  'guide-breath': ['dialogue-pauses'],
  'guide-quiet': ['script-contrast', 'silent-beat'],
  'guide-edge': ['double-spread', 'edge-bleed'],
  'guide-contrast': ['white-keyline'],
  'guide-handoff': ['identity-clue', 'script-depth'],
  'guide-exchange': ['three-person-handoff', 'action-match'],
  'guide-release': ['motion-phases', 'action-outcome'],
  'guide-gaze': ['eyeline-match', 'turn-back'],
  'guide-block': ['establish-space', 'ensemble-reestablish'],
  'guide-witness': ['character-knowledge', 'script-contrast'],
  'guide-join': ['joined-balloons', 'balloon-connectors'],
  'guide-tone': ['whisper-balloon', 'burst-balloon'],
  'guide-surface': ['inset-detail', 'script-misread'],
}
