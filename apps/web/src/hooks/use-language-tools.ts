import { useRef, useState } from 'react'

export function useLanguageTools() {
  const [isOpen, setOpen] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)

  function open() {
    if (
      document.activeElement instanceof HTMLElement &&
      !document.activeElement.closest('[data-language-tools]')
    ) {
      trigger.current = document.activeElement
    }
    setOpen(true)
  }

  function close() {
    if (!isOpen) return
    setOpen(false)
    if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
  }

  return { isOpen, open, close }
}

export type LanguageToolsState = ReturnType<typeof useLanguageTools>
