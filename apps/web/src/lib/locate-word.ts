export function locateWord(text: string, position: number) {
  for (const match of text.matchAll(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu)) {
    const start = match.index
    const end = start + match[0].length
    if (position >= start && position <= end) return { text: match[0], start, end }
  }
  return null
}
