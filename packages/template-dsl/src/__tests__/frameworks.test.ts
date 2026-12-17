import { describe, expect, test } from 'vitest';
import {
  BUILTIN_FRAMEWORKS,
  RATIO_IDS,
  STARTER_TEMPLATE_IDS,
  TemplateBlueprintSchema,
  getBuiltinFramework,
  listBuiltinFrameworks,
  toTemplateSummaryCard,
} from '../index.js';

describe('23 built-in starter frameworks', () => {
  test('ships 17 matrix/ecommerce/DTC and 6 series validated TemplateBlueprints', () => {
    expect(STARTER_TEMPLATE_IDS).toHaveLength(23);
    expect(BUILTIN_FRAMEWORKS).toHaveLength(23);

    const matrix = listBuiltinFrameworks({ mode: 'matrix' });
    const series = listBuiltinFrameworks({ mode: 'series' });
    expect(matrix).toHaveLength(17);
    expect(series).toHaveLength(6);

    for (const id of STARTER_TEMPLATE_IDS) {
      const fw = getBuiltinFramework(id);
      expect(fw).toBeDefined();
      if (!fw) continue;
      TemplateBlueprintSchema.parse(fw);
      expect(fw.supportedRatios).toEqual([...RATIO_IDS]);
      expect(fw.html).not.toMatch(/<span[^>]*data-slot/i);
      expect(fw.html).not.toMatch(/<table\b/i);
    }
  });

  test('clean-hero enforces >= 85% hero coverage metadata and strictHeroRatio', () => {
    const cleanHero = getBuiltinFramework('clean-hero');
    expect(cleanHero).toBeDefined();
    expect(cleanHero?.strictHeroRatio).toBe(true);
    const heroSlot = cleanHero?.slots.find((s) => s.id === 'hero_image');
    expect(heroSlot?.extras?.minCoverageRatio).toBe(0.85);
  });

  test('all 23 template summaries fit well under the 15,000 char MCP budget', () => {
    const summaries = BUILTIN_FRAMEWORKS.map(toTemplateSummaryCard);
    const serialized = JSON.stringify(summaries);
    expect(serialized.length).toBeLessThan(14_000);
  });
});
