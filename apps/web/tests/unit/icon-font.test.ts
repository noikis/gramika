// @vitest-environment node
import { readFile } from 'node:fs/promises'
import fontverter from 'fontverter'
import * as hb from 'harfbuzzjs'
import { expect, it } from 'vitest'
import { materialNames } from '../../src/components/ui/icon-names'

it('contains every icon the app names; run `npm run icons` if this fails', async () => {
  const data = await fontverter.convert(await readFile('src/assets/icons.woff2'), 'sfnt')
  const font = new hb.Font(new hb.Face(new hb.Blob(data)))

  for (const name of Object.values(materialNames)) {
    const buffer = new hb.Buffer()
    buffer.addText(name)
    buffer.guessSegmentProperties()
    hb.shape(font, buffer)
    const glyphs = buffer.getGlyphInfos()
    expect(glyphs, name).toHaveLength(1)
    expect(glyphs[0].codepoint, name).not.toBe(0)
    expect(font.glyphToPath(glyphs[0].codepoint), name).not.toBe('')
  }
})
