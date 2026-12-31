/** 机佬片库的版块清单：顶栏旋钮与横向翻页共用同一份顺序，新栏目直接往后追加。 */
export interface LibrarySection {
  id: string
  label: string
}

export const LIBRARY_SECTIONS: LibrarySection[] = [
  { id: 'library', label: '机佬片库' },
  { id: 'expo', label: '机佬影展' },
  { id: 'actors', label: '机佬演员' }
]

export const DEFAULT_LIBRARY_SECTION: string = LIBRARY_SECTIONS[0].id

/** URL 里的 sec 只认清单内的 id，其余一律回落到第一个版块。 */
export function resolveLibrarySection(id: string | null | undefined): string {
  return id && LIBRARY_SECTIONS.some(section => section.id === id) ? id : DEFAULT_LIBRARY_SECTION
}

export function librarySectionOrder(id: string): number {
  const index = LIBRARY_SECTIONS.findIndex(section => section.id === id)
  return index < 0 ? 0 : index
}
