import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLocale } from '../i18n/use-locale'
import { readClipboardText } from '../lib/clipboard'
import { notify } from '../lib/notifications'

export function useClipboardPaste(
  input: RefObject<HTMLTextAreaElement | null>,
  onPaste: (text: string) => void,
) {
  const { message } = useLocale()
  const [pending, setPending] = useState(false)
  const reading = useRef(false)
  const revision = useRef(0)
  const mounted = useRef(false)
  const invalidate = useCallback(() => {
    revision.current += 1
  }, [])

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      invalidate()
    }
  }, [invalidate])

  async function paste() {
    if (reading.current) return
    const startedAt = revision.current
    reading.current = true
    setPending(true)
    try {
      const clipboard = await readClipboardText()
      if (!mounted.current) return
      if (!clipboard.success) {
        notify(message(clipboard.messageKey))
      } else if (startedAt !== revision.current) {
        notify(message('textChanged'))
      } else if (!clipboard.text) {
        notify(message('clipboardEmpty'))
      } else {
        onPaste(clipboard.text)
        notify(message('pasted'), true)
        input.current?.focus()
      }
    } finally {
      reading.current = false
      if (mounted.current) setPending(false)
    }
  }

  return { paste, pending, invalidate }
}
