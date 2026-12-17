import {
  CREATIVE_AUDIT_CUSTOM_RULE_IDS,
  CREATIVE_AUDIT_RULE_IDS,
  type AuditSeverity,
  type CreativeAuditRuleId,
  type SlotRole,
} from '@seedstudio/template-dsl';

export { CREATIVE_AUDIT_CUSTOM_RULE_IDS, CREATIVE_AUDIT_RULE_IDS };
export const SEEDSTUDIO_AUDIT_KINDS = CREATIVE_AUDIT_RULE_IDS;

export type { AuditSeverity, CreativeAuditRuleId };

export const RULE_SEVERITY_MAP: Record<CreativeAuditRuleId, AuditSeverity> = {
  'text-overflow': 'P0',
  'text-overlap': 'P0',
  'covered-text': 'P0',
  'off-page': 'P0',
  'sample-text': 'P0',
  'empty-text': 'P0',
  'image-failed': 'P0',
  'data-clipped': 'P0',
  'safe-area-violation': 'P0',
  'currency-locale-mismatch': 'P0',
  'forbidden-word': 'P0',
  'missing-slot-image': 'P0',

  'low-contrast': 'P1',
  'path-overflow': 'P1',
  'tiny-qrcode': 'P1',
  'low-contrast-qrcode': 'P1',
  'progress-label-overflow': 'P1',
  'edge-margin': 'P1',
  'tiny-text': 'P1',
  'empty-band': 'P1',
  'empty-frame': 'P1',
  'missing-disclaimer': 'P1',
  'hero-ratio-violation': 'P1',
  'ad-policy-risk': 'P1',

  misalignment: 'P2',
  'empty-path': 'P2',
  'too-many-fonts': 'P2',
  'too-many-colors': 'P2',
  'weak-heading': 'P2',
};

export interface SeverityClassificationContext {
  readonly slotRole?: SlotRole | undefined;
  readonly required?: boolean | undefined;
  readonly strictHeroRatio?: boolean | undefined;
}

/** Determine final severity tier for a rule ID with optional slot/template escalation. */
export function classifyRuleSeverity(
  ruleId: CreativeAuditRuleId,
  context: SeverityClassificationContext = {},
): AuditSeverity {
  const base = RULE_SEVERITY_MAP[ruleId];
  if (
    (ruleId === 'empty-frame' || ruleId === 'low-contrast') &&
    (context.required === true || context.slotRole === 'cta' || context.slotRole === 'price')
  ) {
    return 'P0';
  }
  if (ruleId === 'hero-ratio-violation' && context.strictHeroRatio === true) {
    return 'P0';
  }
  return base;
}
