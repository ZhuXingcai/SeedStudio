import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  loadContactSheetImagePayloads,
  SeedStudioOrchestrator,
  type FlatOrNestedBrandKitInput,
  type PlanBatchInput,
  type SeedStudioOrchestratorOptions,
} from '@seedstudio/orchestrator';
import {
  LOCALE_IDS,
  RATIO_IDS,
  SAFE_ZONE_IDS,
  SERIES_ROLES,
  UNSAFE_OBJECT_KEYS,
} from '@seedstudio/template-dsl';
import { z } from 'zod';
import {
  buildAuditRulesResourceText,
  buildDslSchemaResourceText,
  buildV44SchemaResourceText,
  GUIDE_SECTION_MAP,
  GUIDE_SECTIONS,
  GUIDE_TOPIC_IDS,
  GUIDE_TOPICS_SUMMARY,
  type GuideTopicId,
} from './guides.js';

export interface CreateSeedStudioMcpServerOptions {
  readonly orchestrator?: SeedStudioOrchestrator | undefined;
  readonly orchestratorOptions?: SeedStudioOrchestratorOptions | undefined;
}

export interface SeedStudioMcpRuntime {
  readonly server: McpServer;
  readonly orchestrator: SeedStudioOrchestrator;
  readonly ownsOrchestrator: boolean;
  close(): Promise<void>;
}

const RatioSchema = z.enum(RATIO_IDS).meta({ id: 'RatioId' });
const LocaleSchema = z.enum(LOCALE_IDS).meta({ id: 'LocaleId' });
const SafeZoneSchema = z.enum(SAFE_ZONE_IDS).meta({ id: 'SafeZoneId' });
const SeriesRoleSchema = z.enum(SERIES_ROLES).meta({ id: 'SeriesRole' });

function safeRecord<V extends z.core.SomeType>(valueSchema: V, fieldLabel: string) {
  return z.preprocess((val, ctx) => {
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      for (const key of Object.keys(val as Record<string, unknown>)) {
        if (UNSAFE_OBJECT_KEYS.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: `Forbidden ${fieldLabel} key "${key}"`,
          });
        }
      }
    }
    return val;
  }, z.record(z.string(), valueSchema));
}

const BrandKitInputSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1),
    primaryColor: z.string().optional(),
    secondaryColor: z.string().optional(),
    accentColor: z.string().optional(),
    backgroundColor: z.string().optional(),
    surfaceColor: z.string().optional(),
    textColor: z.string().optional(),
    mutedColor: z.string().optional(),
    fontFamily: z.string().optional(),
    headingFont: z.string().optional(),
    bodyFont: z.string().optional(),
    palette: safeRecord(z.string(), 'palette').optional(),
    typography: z
      .object({
        headingFont: z.string().optional(),
        bodyFont: z.string().optional(),
      })
      .optional(),
    logoAssetId: z.string().trim().min(1).optional(),
    defaultLocale: LocaleSchema.optional(),
    defaultCurrency: z.string().optional(),
    forbiddenWords: z.array(z.string()).optional(),
    defaultDisclaimers: z.array(z.string()).optional(),
    disclaimer: z.string().optional(),
  })
  .meta({ id: 'BrandKitInput' });

const PlanItemSchema = z
  .object({
    id: z.string().trim().min(1),
    templateId: z.string().trim().min(1),
    templateHtmlPath: z.string().optional(),
    ratios: z.array(RatioSchema).min(1),
    locale: LocaleSchema.optional(),
    additionalLocales: z.array(LocaleSchema).optional(),
    expectedCurrency: z.string().nullable().optional(),
    safeZone: SafeZoneSchema.optional(),
    cutoutOverlay: z.boolean().optional(),
    factorTags: safeRecord(z.string(), 'factorTags').optional(),
    brandKit: BrandKitInputSchema.optional(),
    subjectImage: z.string().optional(),
    sceneImage: z.string().optional(),
    slots: safeRecord(z.string(), 'slots').optional(),
    role: z.string().optional(),
  })
  .meta({ id: 'PlanBatchItem' });

function jsonResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  };
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: 'text' as const, text: message }],
    isError: true as const,
  };
}

function resolveGuideTopic(raw?: string): GuideTopicId | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (GUIDE_SECTION_MAP.has(normalized as GuideTopicId)) {
    return normalized as GuideTopicId;
  }
  if (normalized === 'v44-model') return 'actions';
  if (normalized === 'matrix-series') return 'matrix';
  if (normalized === 'audit-rules') return 'audit';
  if (normalized === 'cutout-assets') return 'matrix';
  if (normalized === 'export-review') return 'naming';
  return null;
}

/** Create the context-budgeted SeedStudio McpServer with 15 handle-based tools and MCP resources. */
export function createSeedStudioMcpServer(
  options: CreateSeedStudioMcpServerOptions = {},
): SeedStudioMcpRuntime {
  const ownsOrchestrator = options.orchestrator === undefined;
  const orchestrator =
    options.orchestrator ?? SeedStudioOrchestrator.create(options.orchestratorOptions);

  const server = new McpServer({
    name: 'seedstudio-mcp',
    version: '0.1.0',
  });

  server.registerTool(
    'get_guide',
    {
      description: `Read focused SeedStudio authoring, audit, and pipeline guides on demand. Topics: ${GUIDE_TOPICS_SUMMARY}. Call without topic to list summaries.`,
      inputSchema: {
        topic: z.string().optional().describe(`Guide topic id (${GUIDE_TOPICS_SUMMARY})`),
        section: z.string().optional().describe('Alias for topic'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const requested = args.topic ?? args.section;
      if (!requested) {
        return jsonResult({
          topics: GUIDE_SECTIONS.map((s) => ({ id: s.id, title: s.title, summary: s.summary })),
        });
      }
      const topicId = resolveGuideTopic(requested);
      if (!topicId) {
        return errorResult(
          new Error(`Unknown guide topic "${requested}". Available: ${GUIDE_TOPIC_IDS.join(', ')}`),
        );
      }
      const section = GUIDE_SECTION_MAP.get(topicId);
      if (!section) {
        return errorResult(new Error(`Missing guide topic "${topicId}"`));
      }
      return jsonResult({
        topic: section.id,
        title: section.title,
        text: section.text,
      });
    },
  );

  server.registerTool(
    'upsert_brand_kit',
    {
      description:
        'Create or update a BrandKit (palette, typography, forbiddenWords, defaultDisclaimers) and return a compact brandId handle.',
      inputSchema: BrandKitInputSchema.shape,
    },
    async (args) => {
      try {
        const res = orchestrator.upsertBrandKit(args as unknown as FlatOrNestedBrandKitInput);
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'register_subject',
    {
      description:
        'Register a product/subject image with optional local key-free @imgly cutout extraction, returning subjectId and cutoutPaths handles.',
      inputSchema: {
        id: z.string().trim().min(1).optional(),
        name: z.string().trim().min(1),
        imagePath: z.string(),
        cutout: z.boolean().optional(),
        model: z.enum(['small', 'medium']).optional(),
        brandId: z.string().trim().min(1).optional(),
        sku: z.string().optional(),
        locale: LocaleSchema.optional(),
        claims: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.registerSubject({
          ...(args.id !== undefined ? { id: args.id } : {}),
          name: args.name,
          imagePath: args.imagePath,
          ...(args.cutout !== undefined ? { cutout: args.cutout } : {}),
          ...(args.model !== undefined ? { model: args.model } : {}),
          ...(args.brandId !== undefined ? { brandId: args.brandId } : {}),
          ...(args.sku !== undefined ? { sku: args.sku } : {}),
          ...(args.locale !== undefined ? { locale: args.locale } : {}),
          ...(args.claims !== undefined ? { claims: args.claims } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'list_templates',
    {
      description:
        'List SeedStudio starter frameworks (10 matrix + 6 series) and registered custom templates as compact summary cards (<=15k chars).',
      inputSchema: {
        mode: z.enum(['matrix', 'series', 'both']).optional(),
        category: z.string().optional(),
        ratio: RatioSchema.optional(),
        q: z.string().optional(),
        includeArchived: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const res = orchestrator.listTemplates({
          ...(args.mode !== undefined ? { mode: args.mode } : {}),
          ...(args.category !== undefined ? { category: args.category } : {}),
          ...(args.ratio !== undefined ? { ratio: args.ratio } : {}),
          ...(args.q !== undefined ? { q: args.q } : {}),
          ...(args.includeArchived !== undefined ? { includeArchived: args.includeArchived } : {}),
        });
        const maxSerializedChars = 14_500;
        let payload: {
          templates: typeof res.templates;
          total: number;
          truncated?: boolean;
          returned?: number;
        } = res;
        if (JSON.stringify(jsonResult(payload)).length > maxSerializedChars) {
          let lo = 0;
          let hi = res.templates.length;
          let best: typeof payload = {
            templates: [],
            total: res.total,
            returned: 0,
            truncated: true,
          };
          while (lo <= hi) {
            const mid = Math.floor((lo + hi) / 2);
            const candidate = {
              templates: res.templates.slice(0, mid),
              total: res.total,
              returned: mid,
              truncated: true,
            };
            if (JSON.stringify(jsonResult(candidate)).length <= maxSerializedChars) {
              best = candidate;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          payload = best;
        }
        return jsonResult(payload);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'register_template_from_html',
    {
      description:
        'Import responsive data-slot HTML across 1:1/4:5/9:16/16:9 ratios into a TemplateBlueprint. Call get_guide("slot-html") for slot/ratio rules.',
      inputSchema: {
        id: z.string().optional(),
        name: z.string().optional(),
        html: z.string().optional(),
        htmlPath: z.string().optional(),
        ratios: z.array(RatioSchema).optional(),
        mode: z.enum(['matrix', 'series', 'both']).optional(),
        category: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.registerTemplateFromHtml({
          ...(args.id !== undefined ? { id: args.id } : {}),
          ...(args.name !== undefined ? { name: args.name } : {}),
          ...(args.html !== undefined ? { html: args.html } : {}),
          ...(args.htmlPath !== undefined ? { htmlPath: args.htmlPath } : {}),
          ...(args.ratios !== undefined ? { ratios: args.ratios } : {}),
          ...(args.mode !== undefined ? { mode: args.mode } : {}),
          ...(args.category !== undefined ? { category: args.category } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'manage_template',
    {
      description: 'Archive, unarchive, or delete a custom TemplateBlueprint by templateId.',
      inputSchema: {
        templateId: z.string().trim().min(1),
        action: z.enum(['archive', 'unarchive', 'delete']),
      },
    },
    async (args) => {
      try {
        return jsonResult(orchestrator.manageTemplate(args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'plan_batch',
    {
      description:
        'Plan a matrix (orthogonal sampling + factorTags) or series (locked BrandKit + roles) batch without rendering, returning 3-5 BYO-Agent assetBriefs. See get_guide("matrix") or get_guide("series").',
      inputSchema: {
        mode: z.enum(['matrix', 'series']),
        name: z.string().optional(),
        brandId: z.string().trim().min(1).optional(),
        brandKit: BrandKitInputSchema.optional(),
        subjectId: z.string().trim().min(1).optional(),
        templates: z.array(z.string()).optional(),
        roles: z.array(SeriesRoleSchema).optional(),
        ratios: z.array(RatioSchema).optional(),
        angles: z.array(z.string()).optional(),
        locales: z.array(LocaleSchema).optional(),
        slots: safeRecord(z.string(), 'slots').optional(),
        maxVariants: z.number().int().positive().optional(),
        safeZone: SafeZoneSchema.optional(),
        cutoutOverlay: z.boolean().optional(),
        requireSceneAssets: z.boolean().optional(),
        items: z.array(PlanItemSchema).optional(),
      },
    },
    async (args) => {
      try {
        const res = orchestrator.planBatch(args as unknown as PlanBatchInput);
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'attach_assets',
    {
      description:
        'Validate and attach generated scene/asset image file paths to a planned batch, returning assetIds and aspect-ratio warnings.',
      inputSchema: {
        batchId: z.string().trim().min(1),
        assets: z.array(z.string()).min(1),
        targetSlot: z
          .string()
          .trim()
          .min(1)
          .refine((k) => !UNSAFE_OBJECT_KEYS.has(k), 'Forbidden targetSlot')
          .optional(),
        briefId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.attachAssets({
          batchId: args.batchId,
          assets: args.assets,
          ...(args.targetSlot !== undefined ? { targetSlot: args.targetSlot } : {}),
          ...(args.briefId !== undefined ? { briefId: args.briefId } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'submit_batch',
    {
      description:
        'Run the persistent SQLite batch queue in Chromium (2-4 BrowserContexts), compiling, auto-fixing, auditing, and rendering PNGs. Supports retryFailedOnly.',
      inputSchema: {
        batchId: z.string().min(1),
        retryFailedOnly: z.boolean().optional(),
        concurrency: z.number().int().min(1).max(4).optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.submitBatch({
          batchId: args.batchId,
          ...(args.retryFailedOnly !== undefined ? { retryFailedOnly: args.retryFailedOnly } : {}),
          ...(args.concurrency !== undefined ? { concurrency: args.concurrency } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'get_batch_status',
    {
      description:
        'Fetch batch lifecycle status, progress counts, and compact variant handles (status, factorTags, outputPath, audit counts).',
      inputSchema: {
        batchId: z.string().min(1),
        status: z.enum(['queued', 'running', 'ready', 'failed', 'kept', 'rejected']).optional(),
        ratio: RatioSchema.optional(),
        locale: LocaleSchema.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const res = orchestrator.getBatchStatus({
          batchId: args.batchId,
          ...(args.status !== undefined ? { status: args.status } : {}),
          ...(args.ratio !== undefined ? { ratio: args.ratio } : {}),
          ...(args.locale !== undefined ? { locale: args.locale } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'mutate_variants',
    {
      description:
        'Rewrite slot copy/brandColor on selected variants or apply FreeformAction[] to a single variant, then re-render and re-audit. See get_guide("actions").',
      inputSchema: {
        batchId: z.string().min(1),
        variantIds: z.array(z.string().trim().min(1)).min(1).optional(),
        slotPatch: safeRecord(z.string(), 'slotPatch').optional(),
        brandColor: z.string().optional(),
        actions: z.array(safeRecord(z.unknown(), 'actions')).optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.mutateVariants({
          batchId: args.batchId,
          ...(args.variantIds !== undefined ? { variantIds: args.variantIds } : {}),
          ...(args.slotPatch !== undefined ? { slotPatch: args.slotPatch } : {}),
          ...(args.brandColor !== undefined ? { brandColor: args.brandColor } : {}),
          ...(args.actions !== undefined ? { actions: args.actions } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'audit_batch',
    {
      description:
        'Return aggregated 28-rule P0/P1/P2 audit summary, silentDropCount, fontsFallback, and <=2 numbered Contact Sheet images. See get_guide("audit").',
      inputSchema: {
        batchId: z.string().min(1),
        format: z.enum(['png', 'jpeg']).optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.auditBatch({
          batchId: args.batchId,
          ...(args.format !== undefined ? { format: args.format } : {}),
        });
        const sheetImages = await loadContactSheetImagePayloads(res.contactSheets);
        return {
          content: [
            { type: 'text' as const, text: JSON.stringify(res) },
            ...sheetImages.map((img) => ({
              type: 'image' as const,
              data: img.data,
              mimeType: img.mimeType,
            })),
          ],
        };
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'open_review_board',
    {
      description:
        'Start or reuse the local Batch Review HTTP Dashboard for a batch and return its review board URL.',
      inputSchema: {
        batchId: z.string().trim().min(1),
        port: z.number().int().nonnegative().max(65535).optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.openReviewBoard({
          batchId: args.batchId,
          ...(args.port !== undefined ? { port: args.port } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'export_batch',
    {
      description:
        'Export kept (or passing ready) variants into an attribution-named ZIP with manifest.csv and manifest.json. See get_guide("naming").',
      inputSchema: {
        batchId: z.string().min(1),
        outDir: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await orchestrator.exportBatch({
          batchId: args.batchId,
          ...(args.outDir !== undefined ? { outDir: args.outDir } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'iterate_winner',
    {
      description:
        'Lock winning attribution factors from a variantId and plan a child batch (parentBatchId) exploring adjacent angles/ratios. See get_guide("naming").',
      inputSchema: {
        variantId: z.string().min(1),
        lockFactors: z.array(z.string()).optional(),
        templates: z.array(z.string()).optional(),
        ratios: z.array(RatioSchema).optional(),
        locales: z.array(LocaleSchema).optional(),
        angles: z.array(z.string()).optional(),
        maxVariants: z.number().int().positive().optional(),
      },
    },
    async (args) => {
      try {
        const res = orchestrator.iterateWinner({
          variantId: args.variantId,
          ...(args.lockFactors !== undefined ? { lockFactors: args.lockFactors } : {}),
          ...(args.templates !== undefined ? { templates: args.templates } : {}),
          ...(args.ratios !== undefined ? { ratios: args.ratios } : {}),
          ...(args.locales !== undefined ? { locales: args.locales } : {}),
          ...(args.angles !== undefined ? { angles: args.angles } : {}),
          ...(args.maxVariants !== undefined ? { maxVariants: args.maxVariants } : {}),
        });
        return jsonResult(res);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerResource(
    'v44-schema',
    'seedstudio://schema/v44',
    {
      title: 'SeedStudio FreeformDocument v44 Schema',
      description: 'Document version 44 and all 11 supported scene node types',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: buildV44SchemaResourceText() }],
    }),
  );

  server.registerResource(
    'dsl-schema',
    'seedstudio://schema/dsl',
    {
      title: 'SeedStudio Template DSL Schema',
      description: 'BrandKit, Subject, TemplateBlueprint, Batch, Variant, and HTML slot hooks',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: buildDslSchemaResourceText() }],
    }),
  );

  server.registerResource(
    'audit-rules',
    'seedstudio://audit/rules',
    {
      title: 'SeedStudio 28 Creative Audit Rules',
      description: 'Complete list of 22 layout + 6 marketing audit rules with P0/P1/P2 tiers',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: buildAuditRulesResourceText() }],
    }),
  );

  server.registerResource(
    'guides',
    new ResourceTemplate('seedstudio://guide/{topic}', {
      list: async () => ({
        resources: GUIDE_SECTIONS.map((section) => ({
          uri: `seedstudio://guide/${section.id}`,
          name: `guide-${section.id}`,
          title: section.title,
          description: section.summary,
          mimeType: 'text/markdown',
        })),
      }),
    }),
    {
      title: 'SeedStudio Guide Topic',
      description: 'On-demand SeedStudio documentation topic',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const rawTopic = Array.isArray(variables.topic) ? variables.topic[0] : variables.topic;
      const topicId = resolveGuideTopic(rawTopic);
      const section = topicId ? GUIDE_SECTION_MAP.get(topicId) : undefined;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: section
              ? section.text
              : `Unknown guide topic "${String(rawTopic)}". Available: ${GUIDE_TOPIC_IDS.join(', ')}`,
          },
        ],
      };
    },
  );

  return {
    server,
    orchestrator,
    ownsOrchestrator,
    async close(): Promise<void> {
      await server.close().catch(() => undefined);
      if (ownsOrchestrator) {
        await orchestrator.close();
      }
    },
  };
}
