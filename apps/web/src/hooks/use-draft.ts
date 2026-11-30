import { useRef, useState } from 'react'
import { useClipboardPaste } from './use-clipboard-paste'

export function useDraft(initialText = '') {
  const [text, setText] = useState(initialText)
  const [draftRevision, setDraftRevision] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const { paste, pending, invalidate } = useClipboardPaste(inputRef, edit)

  function edit(value: string) {
    invalidate()
    setDraftRevision((current) => current + 1)
    setText(value)
  }

  return { text, revision: draftRevision, edit, paste, pending, inputRef }
}
