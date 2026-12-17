export type Lang = 'zh' | 'en'
export type TranslationParams = Record<string, string | number>
export type Translation = string | ((params: TranslationParams) => string)
