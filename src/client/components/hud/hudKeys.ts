// Single-key shortcuts must not fire while the viewer types into a field.
export const typing = (): boolean => {
  const active = document.activeElement as HTMLElement | null
  return !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)
}
