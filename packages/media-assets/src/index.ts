export {
  compositeSubjectWithShadow,
  type CompositeSubjectParams,
  type CompositeSubjectResult,
  type ShadowOptions,
  type SubjectPlacement,
} from './composite';
export {
  computeAlphaBounds,
  removeBackgroundLocal,
  resolveImglyPublicPath,
  trimCutoutTransparentPadding,
  type RemoveBackgroundOptions,
  type RemoveBackgroundResult,
} from './cutout';
export {
  analyzeSubjectLighting,
  type ColorTemperatureBand,
  type LightingDirection,
  type SubjectLightingProfile,
} from './lighting';
export {
  assertValidImageAsset,
  computeSha256,
  inspectImage,
  validateImageAsset,
} from './metadata';
export {
  AssetProviderRegistry,
  createAssetProviderRegistry,
  createStubAssetProvider,
  type StubAssetProviderOptions,
} from './providers';

export {
  createConfiguredAssetProvider,
  createGeminiImageProvider,
  createOpenAIImageProvider,
  type ConfiguredAssetProviderOptions,
  type FetchLike,
  type GeminiImageProviderOptions,
  type OpenAIImageProviderOptions,
} from './httpImageProviders';
export {
  AssetRefRegistry,
  createAssetRefRegistry,
  type RegisterAssetFromFileInput,
  type RegistryListFilter,
} from './registry';
export {
  ASPECT_RATIO_DIMENSIONS,
  ASPECT_RATIO_IDS,
  ASPECT_RATIO_VALUES,
  ASSET_KINDS,
  AlphaBoundsSchema,
  AssetBriefSchema,
  AssetKindSchema,
  AssetRefSchema,
  AspectRatioIdSchema,
  MediaAssetError,
  type AlphaBounds,
  type AspectRatioId,
  type AssetBrief,
  type AssetKind,
  type AssetProvider,
  type AssetRef,
  type GeneratedAsset,
  type ImageMetadata,
  type ImageValidationConstraints,
  type ImageValidationResult,
} from './types';
