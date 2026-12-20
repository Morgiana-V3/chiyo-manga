/** 按正稿、备选与跨页关系推导书稿页码，供总览、预览和导出使用。 */
import type { Page, Project } from '@/shared/schema/project'

/**
 * 判断页面是否为正稿，未明确标记的旧工程页面按已采用处理。
 * @example isAdoptedPage(page)
 */
export const isAdoptedPage = (page: Page): boolean => {
  return page.adopted !== false
}

/**
 * 按工程顺序列出加入书稿的正式页面。
 * @example adoptedPages(project)
 */
export const adoptedPages = (project: Project): Page[] => {
  return project.pages.filter(isAdoptedPage)
}

/**
 * 列出与目标页面属于同一页位的构图版本。
 * @example pageVariants(project, page)
 */
export const pageVariants = (project: Project, page: Page): Page[] => {
  return page.variantGroupId
    ? project.pages.filter((p) => p.variantGroupId === page.variantGroupId)
    : [page]
}

/**
 * 按正稿顺序计算各页占用的起止页码，跨页占两个页码。
 * @example publicationPages(project)
 */
export const publicationPages = (project: Project) => {
  let next = 1
  return adoptedPages(project).map((page) => {
    const start = next
    next += page.spread ? 2 : 1
    return { page, start, end: next - 1 }
  })
}

/**
 * 将正稿、关联备选和独立草稿整理成书稿侧栏条目。
 * @example manuscriptPageRows(project)
 */
export const manuscriptPageRows = (project: Project) => {
  const groups = publicationPages(project).flatMap(({ page, start, end }) => [
    { page, number: start, end },
    ...pageVariants(project, page)
      .filter((p) => p.id !== page.id)
      .map((page) => ({ page, number: start, end })),
  ])
  return [
    ...groups,
    ...project.pages
      .filter((p) => !p.variantGroupId && !isAdoptedPage(p))
      .map((page) => ({ page, number: 0, end: 0 })),
  ]
}

/**
 * 判断页面是否没有图层、脚本、批注、校样或已确认底稿。
 * @example isBlankPage(page)
 */
export const isBlankPage = (page: Page): boolean => {
  return (
    !page.annotations?.length &&
    !page.layers.length &&
    !page.story &&
    !page.storyLinks?.length &&
    !page.proofs?.length &&
    !page.approvedDraft
  )
}
