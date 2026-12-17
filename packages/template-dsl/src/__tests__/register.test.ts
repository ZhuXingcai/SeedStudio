import { describe, expect, test } from 'vitest';
import {
  BrandTypographySchema,
  extractDeclaredSlotRatioRules,
  normalizeRatioRuleAttributes,
} from '../index.js';
import { extractDeclaredHtmlSlots, resolveDeclaredSlotDefinition } from '../register.js';

describe('register declared HTML slot fallback', () => {
  test('preserves kind=image for img tags even when role is badge and src is empty', () => {
    const html = `<!doctype html>
<html>
<body>
  <img data-slot="ratio_only_1_1_img" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
  <div data-slot="text_badge" data-slot-extras='{"role":"badge","required":true}'>NEW</div>
</body>
</html>`;

    const declared = extractDeclaredHtmlSlots(html);
    expect(declared).toHaveLength(2);

    const imgDeclared = declared.find((s) => s.id === 'ratio_only_1_1_img');
    expect(imgDeclared).toBeDefined();
    expect(imgDeclared?.isImg).toBe(true);
    const imgSlot = resolveDeclaredSlotDefinition(imgDeclared!);
    expect(imgSlot).toEqual({
      id: 'ratio_only_1_1_img',
      kind: 'image',
      role: 'badge',
      required: true,
      extras: { role: 'badge', required: true },
      supportedRatios: ['1:1'],
    });

    const textBadgeDeclared = declared.find((s) => s.id === 'text_badge');
    expect(textBadgeDeclared).toBeDefined();
    expect(textBadgeDeclared?.isImg).toBe(false);
    const textBadgeSlot = resolveDeclaredSlotDefinition(textBadgeDeclared!);
    expect(textBadgeSlot.kind).toBe('badge');
    expect(textBadgeSlot.role).toBe('badge');
    expect(textBadgeSlot.required).toBe(true);
  });

  test('resolves non-img elements with image/img/logo in id to kind=text and strips unsafe prototype keys', () => {
    const html = `<!doctype html>
<html>
<body>
  <div data-slot="image_caption" data-slot-extras='{"role":"body","required":true,"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad"}'>Product shot above</div>
  <div data-slot="img_note">Side note</div>
  <div data-slot="hidden_img_note" data-ratio-rule="only:9:16" data-slot-extras='{"role":"body","required":true}'>Hidden note</div>
  <div data-slot="logo_text">Brand Name</div>
  <div data-slot="multi_ratio_slot" data-ratio-rule="only:9:16">Fallback text</div>
  <img data-slot="multi_ratio_slot" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
</body>
</html>`;

    const declared = extractDeclaredHtmlSlots(html);
    expect(declared).toHaveLength(5);

    const captionDeclared = declared.find((s) => s.id === 'image_caption');
    expect(captionDeclared?.isImg).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(captionDeclared?.extras ?? {}, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(captionDeclared?.extras ?? {}, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(captionDeclared?.extras ?? {}, 'prototype')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const captionSlot = resolveDeclaredSlotDefinition(captionDeclared!);
    expect(captionSlot).toEqual({
      id: 'image_caption',
      kind: 'text',
      role: 'body',
      required: true,
      extras: { role: 'body', required: true },
    });

    const imgNoteSlot = resolveDeclaredSlotDefinition(declared.find((s) => s.id === 'img_note')!);
    expect(imgNoteSlot).toEqual({
      id: 'img_note',
      kind: 'text',
      role: 'body',
      required: false,
      extras: { role: 'body' },
    });

    const hiddenNoteSlot = resolveDeclaredSlotDefinition(
      declared.find((s) => s.id === 'hidden_img_note')!,
    );
    expect(hiddenNoteSlot).toEqual({
      id: 'hidden_img_note',
      kind: 'text',
      role: 'body',
      required: true,
      extras: { role: 'body', required: true },
      supportedRatios: ['9:16'],
    });

    const logoTextSlot = resolveDeclaredSlotDefinition(declared.find((s) => s.id === 'logo_text')!);
    expect(logoTextSlot.kind).toBe('text');
    expect(logoTextSlot.role).toBe('logo');

    const multiRatioDeclared = declared.find((s) => s.id === 'multi_ratio_slot');
    expect(multiRatioDeclared?.isImg).toBe(true);
    const multiRatioSlot = resolveDeclaredSlotDefinition(multiRatioDeclared!);
    expect(multiRatioSlot.kind).toBe('image');
    expect(multiRatioSlot.role).toBe('badge');
    expect(multiRatioSlot.required).toBe(true);
    expect(multiRatioSlot.supportedRatios).toEqual(['1:1', '9:16']);
  });

  test('normalizes ratio rules, ignores comments/style/script and > in quoted attrs, skips unsafe slot IDs, and validates BrandTypographySchema', () => {
    const normalized = normalizeRatioRuleAttributes(
      `<div data-ratio-rule="ONLY:1:1|4:5">A</div><div data-ratio-rule='EXCLUDE:9:16 16:9'>B</div>`,
    );
    expect(normalized).toContain('data-ratio-rule="only:1:1,4:5"');
    expect(normalized).toContain('data-ratio-rule="exclude:9:16,16:9"');

    const html = `<!doctype html><html><head><style>.x{content:"data-slot=\\"fake\\""}</style></head><body>
      <!-- <div data-slot="commented" data-ratio-rule="only:1:1">Ignored</div> -->
      <div title="a > b" data-slot="gt_slot" data-ratio-rule="only:1:1,9:16">Valid</div>
      <div data-slot="toString">Safe slot</div>
      <div data-slot="__proto__">Unsafe 1</div>
      <div data-slot="constructor">Unsafe 2</div>
      <div data-slot="prototype">Unsafe 3</div>
    </body></html>`;

    const rulesMap = extractDeclaredSlotRatioRules(html);
    expect(rulesMap.has('commented')).toBe(false);
    expect(rulesMap.get('gt_slot')).toEqual(['only:1:1,9:16']);

    const declared = extractDeclaredHtmlSlots(html);
    expect(declared.map((d) => d.id)).toEqual(['gt_slot', 'toString']);

    expect(
      BrandTypographySchema.safeParse({
        headingFont: 'EvilFont</style><div data-slot="injected">HACKED</div><style>',
        bodyFont: 'Noto Sans SC',
      }).success,
    ).toBe(false);
    expect(
      BrandTypographySchema.safeParse({
        headingFont: 'Archivo Black; color: red',
        bodyFont: 'Noto Sans SC',
      }).success,
    ).toBe(false);
    expect(
      BrandTypographySchema.safeParse({
        headingFont: "'Archivo Black', 'Noto Sans SC', sans-serif",
        bodyFont: 'Noto Sans SC, system-ui, sans-serif',
      }).success,
    ).toBe(true);
  });

  test('ignores <!-- inside <style>, avoids quoted attr shadowing in readHtmlAttr, and rejects CSS comments/unbalanced quotes in fonts', () => {
    const styleCommentHtml = `<!doctype html><html><head><style>/* <!-- */</style></head><body>
      <div data-slot="real_after_style" data-ratio-rule="only:1:1">Hello</div>
      <!-- trailing comment -->
    </body></html>`;
    expect(extractDeclaredHtmlSlots(styleCommentHtml).map((s) => s.id)).toEqual([
      'real_after_style',
    ]);
    expect(extractDeclaredSlotRatioRules(styleCommentHtml).get('real_after_style')).toEqual([
      'only:1:1',
    ]);

    const quotedShadowHtml = `<!doctype html><html><body>
      <div title='see data-slot="fake"' data-slot="real_slot">Real</div>
      <div title='note data-ratio-rule="only:1:1"' data-slot="rule_target" data-ratio-rule="only:9:16">Rule</div>
    </body></html>`;
    const shadowSlots = extractDeclaredHtmlSlots(quotedShadowHtml);
    expect(shadowSlots.map((s) => s.id)).toEqual(['real_slot', 'rule_target']);
    expect(shadowSlots.find((s) => s.id === 'rule_target')?.ratioRules).toEqual(['only:9:16']);
    expect(extractDeclaredSlotRatioRules(quotedShadowHtml).get('rule_target')).toEqual([
      'only:9:16',
    ]);

    for (const badFont of [
      'Inter /* unclosed',
      'Inter */ body { color: red }',
      'Inter \\002f',
      "'Inter",
      '"Inter',
      '\'Inter", sans-serif',
    ]) {
      expect(
        BrandTypographySchema.safeParse({
          headingFont: badFont,
          bodyFont: 'Noto Sans SC',
        }).success,
        `Expected BrandTypographySchema to reject "${badFont}"`,
      ).toBe(false);
    }
  });
});
