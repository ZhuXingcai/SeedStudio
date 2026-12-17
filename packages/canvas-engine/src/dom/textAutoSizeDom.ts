export * from '../core/textAutoSize'

export function textContentExtent(textbox: HTMLElement, vertical: boolean): number {
  const aligned = textbox.style.justifyContent
  if (aligned) textbox.style.justifyContent = 'flex-start'
  const extent = vertical ? textbox.scrollWidth : textbox.scrollHeight
  if (aligned) textbox.style.justifyContent = aligned
  return extent
}
