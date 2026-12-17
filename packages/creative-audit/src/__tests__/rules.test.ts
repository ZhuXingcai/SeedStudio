import { describe, expect, test } from 'vitest';
import { LAYOUT_ISSUE_KINDS } from '@seedstudio/canvas-engine';
import {
  CREATIVE_AUDIT_CUSTOM_RULE_IDS,
  CREATIVE_AUDIT_RULE_IDS,
  RULE_SEVERITY_MAP,
  SEEDSTUDIO_AUDIT_KINDS,
  classifyRuleSeverity,
} from '../rules.js';

describe('creative-audit rules SSoT & severity tiers', () => {
  test('unifies 22 canvas-engine LayoutIssueKinds and 7 custom marketing rules', () => {
    expect(CREATIVE_AUDIT_CUSTOM_RULE_IDS).toEqual([
      'safe-area-violation',
      'currency-locale-mismatch',
      'forbidden-word',
      'missing-disclaimer',
      'hero-ratio-violation',
      'missing-slot-image',
      'ad-policy-risk',
    ]);
    expect(CREATIVE_AUDIT_RULE_IDS).toEqual([
      ...LAYOUT_ISSUE_KINDS,
      ...CREATIVE_AUDIT_CUSTOM_RULE_IDS,
    ]);
    expect(SEEDSTUDIO_AUDIT_KINDS).toEqual(CREATIVE_AUDIT_RULE_IDS);

    for (const ruleId of CREATIVE_AUDIT_RULE_IDS) {
      expect(['P0', 'P1', 'P2']).toContain(RULE_SEVERITY_MAP[ruleId]);
    }
  });

  test('escalates required/CTA low-contrast and clean-hero coverage violations to P0', () => {
    expect(classifyRuleSeverity('low-contrast')).toBe('P1');
    expect(classifyRuleSeverity('low-contrast', { slotRole: 'cta' })).toBe('P0');
    expect(classifyRuleSeverity('empty-frame', { required: true })).toBe('P0');
    expect(classifyRuleSeverity('hero-ratio-violation')).toBe('P1');
    expect(classifyRuleSeverity('hero-ratio-violation', { strictHeroRatio: true })).toBe('P0');
  });
});
