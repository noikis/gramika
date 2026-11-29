export { CHANGE_EXPLANATION_CORE_PROMPT } from './change-core'
export {
  STRICT_CHANGE_EXPLANATION_INSTRUCTIONS,
  STRICT_CHANGE_EXPLANATION_PROMPT,
  STRICT_CHANGE_EXPLANATION_PROMPT_VERSION,
} from './strict'
export {
  REWRITE_CHANGE_EXPLANATION_INSTRUCTIONS,
  REWRITE_CHANGE_EXPLANATION_PROMPT,
  REWRITE_CHANGE_EXPLANATION_PROMPT_VERSION,
} from './rewrite'
export { EXPRESSION_EXPLANATION_PROMPT, EXPRESSION_EXPLANATION_PROMPT_VERSION } from './expression'

import type { CorrectionLanguage, CorrectionMode } from '@gramota/contracts'
import { englishExplanationPrompts } from './en'
import { EXPRESSION_EXPLANATION_PROMPT, EXPRESSION_EXPLANATION_PROMPT_VERSION } from './expression'
import {
  REWRITE_CHANGE_EXPLANATION_PROMPT,
  REWRITE_CHANGE_EXPLANATION_PROMPT_VERSION,
} from './rewrite'
import {
  STRICT_CHANGE_EXPLANATION_PROMPT,
  STRICT_CHANGE_EXPLANATION_PROMPT_VERSION,
} from './strict'

export const explanationPrompts = {
  ru: {
    strict: {
      version: STRICT_CHANGE_EXPLANATION_PROMPT_VERSION,
      text: STRICT_CHANGE_EXPLANATION_PROMPT,
    },
    'gentle-rewrite': {
      version: REWRITE_CHANGE_EXPLANATION_PROMPT_VERSION,
      text: REWRITE_CHANGE_EXPLANATION_PROMPT,
    },
    expression: {
      version: EXPRESSION_EXPLANATION_PROMPT_VERSION,
      text: EXPRESSION_EXPLANATION_PROMPT,
    },
  },
  en: englishExplanationPrompts,
} satisfies Record<
  CorrectionLanguage,
  Record<CorrectionMode | 'expression', { version: string; text: string }>
>
