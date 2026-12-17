const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u3000-〿—…“”‘’]/
const UPPER = /[A-Z0-9]/

function glyphEm(char: string): number {
  if (WIDE.test(char)) return 1
  if (char === ' ') return 0.3
  if (UPPER.test(char)) return 0.66
  return 0.56
}

/** How wide `text` sets, in ems of its font size (a CJK character is one). */
export function emWidth(text: string): number {
  return [...text].reduce((sum, char) => sum + glyphEm(char), 0)
}
