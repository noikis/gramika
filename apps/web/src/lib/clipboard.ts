export async function writeClipboardText(text: string) {
  type ClipboardMessageKey = 'clipboardWriteUnavailable' | 'clipboardWriteFailed' | 'copied'
  try {
    if (!window.isSecureContext || !navigator.clipboard?.writeText) {
      return { success: false, messageKey: 'clipboardWriteUnavailable' as ClipboardMessageKey }
    }
    await navigator.clipboard.writeText(text)
    return { success: true, messageKey: 'copied' as ClipboardMessageKey }
  } catch {
    return { success: false, messageKey: 'clipboardWriteFailed' as ClipboardMessageKey }
  }
}
type ClipboardReadResult =
  | { success: true; text: string }
  | {
      success: false
      messageKey: 'clipboardUnavailable' | 'clipboardDenied' | 'clipboardReadFailed'
    }

export async function readClipboardText(): Promise<ClipboardReadResult> {
  try {
    if (!window.isSecureContext || !navigator.clipboard?.readText) {
      return { success: false, messageKey: 'clipboardUnavailable' }
    }
    return { success: true, text: await navigator.clipboard.readText() }
  } catch (error) {
    return {
      success: false,
      messageKey:
        error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)
          ? 'clipboardDenied'
          : 'clipboardReadFailed',
    }
  }
}
