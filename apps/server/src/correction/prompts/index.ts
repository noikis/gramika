import type { CorrectionLanguage, CorrectionMode } from '@gramota/contracts'
import { REWRITE_PROMPT_VERSION, STRICT_PROMPT_VERSION } from '../constants'
import { EN_REWRITE_PROMPT } from './en/rewrite'
import { EN_STRICT_PROMPT } from './en/strict'
import { REWRITE_PROMPT } from './ru/rewrite'
import { STRICT_PROMPT } from './ru/strict'

export const correctionPrompts = {
  ru: {
    strict: { version: STRICT_PROMPT_VERSION, text: STRICT_PROMPT },
    'gentle-rewrite': { version: REWRITE_PROMPT_VERSION, text: REWRITE_PROMPT },
  },
  en: {
    strict: { version: 'en-strict-v1', text: EN_STRICT_PROMPT },
    'gentle-rewrite': { version: 'en-rewrite-v1', text: EN_REWRITE_PROMPT },
  },
} satisfies Record<CorrectionLanguage, Record<CorrectionMode, { version: string; text: string }>>
