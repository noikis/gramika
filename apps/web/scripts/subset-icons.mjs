// Rebuilds the icon font with only the icons in icon-names.ts: the full one is 5.4 MB.
// Run `npm run icons -w apps/web` after adding an icon.
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import fontverter from 'fontverter'
import * as hb from 'harfbuzzjs'
import subsetFont from 'subset-font'
import { materialNames } from '../src/components/ui/icon-names.ts'

const source = await readFile(
  createRequire(import.meta.url).resolve('material-symbols/material-symbols-rounded.woff2'),
)
const face = new hb.Face(new hb.Blob(await fontverter.convert(source, 'sfnt')))
const font = new hb.Font(face)
const codepoints = new Map()
for (const unicode of face.collectUnicodes()) codepoints.set(font.nominalGlyph(unicode), unicode)

// An icon is written as a ligature of its name. Keeping the name's letters and the icon's own
// codepoint, without layout closure, drops every other icon those letters could spell.
const text = Object.values(materialNames).map((name) => {
  const buffer = new hb.Buffer()
  buffer.addText(name)
  buffer.guessSegmentProperties()
  hb.shape(font, buffer)
  const glyphs = buffer.getGlyphInfos()
  const unicode = codepoints.get(glyphs[0].codepoint)
  if (glyphs.length !== 1 || !unicode) throw new Error(`Unknown icon: ${name}`)
  return name + String.fromCodePoint(unicode)
})

const subset = await subsetFont(source, text.join(''), {
  targetFormat: 'woff2',
  noLayoutClosure: true,
  // The values index.css sets; no other variation is used.
  variationAxes: { FILL: 0, wght: 400, GRAD: 0, opsz: 20 },
})
await writeFile(new URL('../src/assets/icons.woff2', import.meta.url), subset)
console.log(`${text.length} icons, ${subset.length} bytes`)
