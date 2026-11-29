export type { TranslationActionState as TranslationController } from '../translation/TranslationAction'

export function selectedTextWithin(element: HTMLElement | null) {
  if (typeof window === 'undefined') return null
  const selection = window.getSelection()
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return null
  const value = selection.toString()
  return value.trim() ? value : null
}
