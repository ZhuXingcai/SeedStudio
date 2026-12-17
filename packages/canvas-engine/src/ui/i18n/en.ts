// English UI strings, keyed by the Chinese source text.
import type { Translation } from './types'
import { app } from './app'
import { data } from './data'
import { editor } from './editor'

export const en: Readonly<Record<string, Translation>> = {
  ...data,
  ...editor,
  ...app,
}
