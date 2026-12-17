import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  FREEFORM_DOCUMENT_VERSION,
  FREEFORM_NODE_TYPES,
  LAYOUT_ISSUE_KINDS,
  type FreeformSceneNode,
  type SlotBindingMap,
} from '../packages/canvas-engine/dist/index.js';
import {
  browserMaxContexts,
  checkDocument,
  closeSharedBrowser,
  importHtml,
  renderPreviews,
  type RatioId,
} from '../packages/canvas-engine/dist/render-node/index.js';
import { listFixtureTemplates, readTemplateHtml } from './helpers/fixturesLoader.js';
import { getRepoRoot } from './helpers/liveGate.js';

const RATIO_DIMENSIONS: Readonly<Record<RatioId, { readonly width: number; readonly height: number }>> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

const P0_LAYOUT_ISSUE_KINDS = new Set<string>([
  'text-overflow',
  'text-overlap',
  'covered-text',
  'off-page',
  'image-failed',
  'data-clipped',
]);

const SAFE_ZONE_BOUNDS: Readonly<Record<'4:5' | '9:16', {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}>> = {
  '4:5': { top: 80, right: 40, bottom: 150, left: 40 },
  '9:16': { top: 210, right: 140, bottom: 380, left: 40 },
};

const SAFE_AREA_ROLES = new Set([
  'headline',
  'subheadline',
  'body',
  'cta',
  'price',
  'badge',
  'disclaimer',
  'logo',
  'comparison',
  'spec',
]);

interface PositionedLeaf {
  readonly node: Exclude<FreeformSceneNode, { readonly type: 'group' }>;
  readonly absX: number;
  readonly absY: number;
}

function collectVisibleLeaves(
  nodes: readonly FreeformSceneNode[],
  offsetX = 0,
  offsetY = 0,
  out: PositionedLeaf[] = [],
): PositionedLeaf[] {
  for (const node of nodes) {
    if (node.hidden) continue;
    const absX = offsetX + node.x;
    const absY = offsetY + node.y;
    if (node.type === 'group') {
      collectVisibleLeaves(node.children, absX, absY, out);
    } else {
      out.push({ node, absX, absY });
    }
  }
  return out;
}

function findSafeZoneViolations(
  slides: readonly { readonly width: number; readonly height: number; readonly nodes: readonly FreeformSceneNode[] }[],
  slotBindings: SlotBindingMap,
  ratio: '4:5' | '9:16',
): string[] {
  const insets = SAFE_ZONE_BOUNDS[ratio];
  const roleByNodeId = new Map<string, string | undefined>();
  for (const binding of Object.values(slotBindings)) {
    for (const nodeId of binding.nodeIds) {
      roleByNodeId.set(nodeId, binding.extras?.role);
    }
  }
  const violations: string[] = [];
  for (let idx = 0; idx < slides.length; idx++) {
    const slide = slides[idx];
    if (!slide) continue;
    const minX = insets.left;
    const minY = insets.top;
    const maxX = slide.width - insets.right;
    const maxY = slide.height - insets.bottom;
    const slideArea = slide.width * slide.height;
    for (const { node, absX, absY } of collectVisibleLeaves(slide.nodes)) {
      const role = roleByNodeId.get(node.id);
      if (role === 'decoration') continue;
      if (node.width * node.height > 0.65 * slideArea && absX <= 2 && absY <= 2) continue;
      const isMonitoredType = node.type === 'text' || node.type === 'qrcode' || node.type === 'table';
      const isMonitoredRole = role !== undefined && SAFE_AREA_ROLES.has(role);
      if (!isMonitoredType && !isMonitoredRole) continue;
      if (node.type === 'text' && node.text.trim().length === 0) continue;
      if (
        absX < minX - 2 ||
        absY < minY - 2 ||
        absX + node.width > maxX + 2 ||
        absY + node.height > maxY + 2
      ) {
        violations.push(`slide[${idx}] ${node.name} (${Math.round(absX)},${Math.round(absY)},${Math.round(node.width)}x${Math.round(node.height)})`);
      }
    }
  }
  return violations;
}

const PREVIEW_TEMPLATES = new Set([
  'fixtures/templates/matrix/us-vs-them.html',
  'fixtures/templates/series/clean-hero.html',
  'fixtures/templates/general/saas-banner.html',
  'fixtures/templates/refs/ref-01.html',
]);

const REPO_ROOT = getRepoRoot();
const ALL_TEMPLATE_PATHS = listFixtureTemplates().map((absPath) =>
  path.relative(REPO_ROOT, absPath).replace(/\\/g, '/'),
);

afterAll(async () => {
  await closeSharedBrowser();
});

describe('Opaque-box @seedstudio/canvas-engine dist barrel smoke', () => {
  it('exposes canonical v44 document version, 11 node types, 22 layout issue kinds, and pool cap 2..4', () => {
    expect(FREEFORM_DOCUMENT_VERSION).toBe(44);
    expect(FREEFORM_NODE_TYPES).toHaveLength(11);
    expect(LAYOUT_ISSUE_KINDS).toHaveLength(22);
    const maxContexts = browserMaxContexts();
    expect(maxContexts).toBeGreaterThanOrEqual(2);
    expect(maxContexts).toBeLessThanOrEqual(4);
    expect(ALL_TEMPLATE_PATHS).toHaveLength(14);
  });

  for (const relPath of ALL_TEMPLATE_PATHS) {
    it(`importHtml and checkDocument(fix: true) pass with 0 P0/empty-band/notes/safe-area for ${relPath} across 1:1, 4:5, and 9:16`, async () => {
      const ratios: readonly RatioId[] = ['1:1', '4:5', '9:16'];
      const html = readTemplateHtml(relPath);
      for (const ratio of ratios) {
        const dims = RATIO_DIMENSIONS[ratio];
        const imported = await importHtml(html, {
          width: dims.width,
          height: dims.height,
          ratio,
        });
        expect(imported.ok, imported.ok ? undefined : imported.error).toBe(true);
        if (!imported.ok) continue;

        expect(imported.notes).toEqual([]);
        expect(imported.document.documentVersion).toBe(44);
        expect(imported.document.slides.length).toBeGreaterThanOrEqual(1);
        expect(Object.keys(imported.slotBindings).length).toBeGreaterThan(0);

        const firstSlide = imported.document.slides[0];
        expect(firstSlide?.width).toBe(dims.width);
        expect(firstSlide?.height).toBe(dims.height);

        const checked = await checkDocument(imported.document, { fix: true });
        expect(checked.ok).toBe(true);
        if (!checked.ok) continue;

        const p0Issues = checked.issues.filter((issue) => P0_LAYOUT_ISSUE_KINDS.has(issue.kind));
        expect(p0Issues).toEqual([]);
        const emptyBandIssues = checked.issues.filter((issue) => issue.kind === 'empty-band');
        expect(emptyBandIssues).toEqual([]);

        const finalDoc = checked.document ?? imported.document;
        if (ratio === '4:5' || ratio === '9:16') {
          expect(findSafeZoneViolations(finalDoc.slides, imported.slotBindings, ratio)).toEqual([]);
        }

        if (PREVIEW_TEMPLATES.has(relPath) && ratio !== '4:5') {
          const previews = await renderPreviews(finalDoc);
          expect(previews.length).toBeGreaterThanOrEqual(1);
          expect(previews[0]?.dataUrl).toMatch(/^data:image\/(png|jpeg);base64,/);
        }
      }
    }, 60_000);
  }

  it('importHtml handles data-ratio-rule exclusions, malformed slot-extras notes, and empty HTML errors', async () => {
    const emptyResult = await importHtml('   ');
    expect(emptyResult.ok).toBe(false);

    const usVsThemHtml = readTemplateHtml('fixtures/templates/matrix/us-vs-them.html');
    const ratio16x9 = await importHtml(usVsThemHtml, {
      width: 1920,
      height: 1080,
      ratio: '16:9',
    });
    expect(ratio16x9.ok).toBe(true);
    if (ratio16x9.ok) {
      expect(ratio16x9.slotBindings.price).toBeUndefined();
      expect(ratio16x9.slotBindings.cta).toBeDefined();
    }

    const malformedExtrasHtml = `<!doctype html><html><body style="width:1080px;height:1080px;background:#fff;font-family:sans-serif">
      <div data-slot="headline" data-slot-extras="{bad json" style="font-size:36px;color:#111">Malformed Extras</div>
      <div data-slot="   " style="font-size:20px;color:#333">Blank Slot</div>
    </body></html>`;
    const malformed = await importHtml(malformedExtrasHtml, { width: 1080, height: 1080, ratio: '1:1' });
    expect(malformed.ok).toBe(true);
    if (malformed.ok) {
      expect(malformed.notes.length).toBeGreaterThanOrEqual(2);
      expect(malformed.slotBindings.headline).toBeDefined();
    }
  }, 60_000);
});
