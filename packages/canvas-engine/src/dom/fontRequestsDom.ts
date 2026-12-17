import {
  buildFreeformFontCSS as buildCoreFreeformFontCSS,
  collectFreeformFontRequests,
  type FontCSSBuilder,
  type FreeformFontRequest,
} from '../core/fontRequests'
import { buildFontEmbedCSS } from './fontEmbed'

export { collectFreeformFontRequests, type FontCSSBuilder, type FreeformFontRequest }

export async function buildFreeformFontCSS(
  requests: FreeformFontRequest[],
  builder: FontCSSBuilder = buildFontEmbedCSS,
): Promise<string> {
  return buildCoreFreeformFontCSS(requests, builder)
}
