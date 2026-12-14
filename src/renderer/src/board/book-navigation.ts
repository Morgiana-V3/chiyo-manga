import { defaultBinding, folioLabel } from '../../../shared/book-spreads'
import { isAdoptedPage, manuscriptPageRows, type Project } from '../../../shared/model'

export function bookNavigation(project: Project, pageId: string) {
  const rows = manuscriptPageRows(project).map(({ page, number, end }) => {
    const official = isAdoptedPage(page)
    const label = number ? folioLabel(number, end) : '独立备选'
    return { page, start: number, end, official, label }
  })
  const current = rows.find((row) => row.page.id === pageId)
  const adopted = rows.filter((row) => row.official)
  const index = adopted.findIndex((row) => row.start === current?.start)
  return {
    rows,
    current,
    previous: index > 0 ? adopted[index - 1] : undefined,
    next: index < 0 ? undefined : adopted[index + 1],
    total: adopted.at(-1)?.end ?? 0,
    rtl: (project.binding ?? defaultBinding).direction === 'rtl',
  }
}
export type NavigationRow = ReturnType<typeof bookNavigation>['rows'][number]
export function matchPage(row: NavigationRow, query: string) {
  const text = query.trim().toLowerCase()
  if (!text) return true
  const number = /^p?(\d+)$/u.exec(text)
  if (number) return row.start > 0 && row.start <= Number(number[1]) && Number(number[1]) <= row.end
  return (row.label + ' ' + row.page.name + (row.official ? '' : ' 备选'))
    .toLowerCase()
    .includes(text)
}
