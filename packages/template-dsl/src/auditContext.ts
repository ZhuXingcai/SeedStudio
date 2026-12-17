import {
  walkScene,
  type FreeformDocument,
  type SlotBindingMap,
  type TemplateAuditContext,
  type TemplateDecorationMark,
} from '@seedstudio/canvas-engine';
import { getOwn } from './safeRecord.js';
import type { BrandKit } from './schemas/brand.js';
import type { TemplateBlueprint } from './schemas/template.js';

function isExplicitPlaceholder(text: string): boolean {
  const trimmed = text.trim();
  return /^\[[^\]]+\]$/.test(trimmed) || /^\{\{[^}]+\}\}$/.test(trimmed);
}

/**
 * Derive canvas-engine TemplateAuditContext from a TemplateBlueprint, optional
 * SlotBindingMap, BrandKit, compiled document, and caller-provided slot values.
 */
export function buildTemplateAuditContext(
  blueprint: TemplateBlueprint,
  slotBindings?: SlotBindingMap,
  brandKit?: BrandKit,
  documentV44?: FreeformDocument,
  providedSlots?: Readonly<Record<string, string>>,
): TemplateAuditContext {
  const knownSamples = new Map<string, Set<string>>();

  const omittedRequiredSlotTargets = new Map<string, Set<string>>();
  for (const slot of blueprint.slots) {
    const binding = getOwn(slotBindings, slot.id);
    const targetNames = new Set<string>([slot.id]);
    if (binding?.originalName) {
      targetNames.add(binding.originalName);
    }

    for (const marker of slot.placeholderMarkers ?? []) {
      const key = marker.trim();
      if (key.length === 0) continue;
      const existing = knownSamples.get(key) ?? new Set<string>();
      for (const name of targetNames) existing.add(name);
      knownSamples.set(key, existing);
    }

    const callerProvided = getOwn(providedSlots, slot.id);
    if (slot.sampleText !== undefined) {
      const sampleKey = slot.sampleText.trim();
      const wasReplaced =
        callerProvided !== undefined &&
        callerProvided.trim().length > 0 &&
        callerProvided.trim() !== sampleKey;
      if (sampleKey.length > 0 && (!wasReplaced || isExplicitPlaceholder(sampleKey))) {
        if (callerProvided === undefined || isExplicitPlaceholder(sampleKey)) {
          const existing = knownSamples.get(sampleKey) ?? new Set<string>();
          for (const name of targetNames) existing.add(name);
          knownSamples.set(sampleKey, existing);
        }
      }
    }

    if (
      providedSlots !== undefined &&
      callerProvided === undefined &&
      slot.required &&
      slot.defaultValue === undefined &&
      (slot.kind === 'text' || slot.kind === 'badge')
    ) {
      omittedRequiredSlotTargets.set(slot.id, targetNames);
    }
  }

  if (documentV44 && omittedRequiredSlotTargets.size > 0) {
    const nodeIdToSlot = new Map<string, string>();
    if (slotBindings) {
      for (const slotId of omittedRequiredSlotTargets.keys()) {
        const entry = getOwn(slotBindings, slotId);
        if (!entry) continue;
        for (const nodeId of entry.nodeIds) {
          nodeIdToSlot.set(nodeId, slotId);
        }
      }
    }

    for (const slide of documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type !== 'text') return;
        const matchedSlotId =
          nodeIdToSlot.get(node.id) ??
          (omittedRequiredSlotTargets.has(node.name) ? node.name : undefined);
        if (!matchedSlotId) return;
        const targetNames = omittedRequiredSlotTargets.get(matchedSlotId);
        const trimmedText = node.text.trim();
        if (!targetNames || trimmedText.length === 0) return;
        const existing = knownSamples.get(trimmedText) ?? new Set<string>();
        for (const name of targetNames) existing.add(name);
        knownSamples.set(trimmedText, existing);
      });
    }
  }

  const decorations: Array<string | TemplateDecorationMark> = [...blueprint.decorationNames];
  const decorationSlotIds = new Set<string>();
  for (const slot of blueprint.slots) {
    if (slot.role === 'decoration') {
      decorationSlotIds.add(slot.id);
    }
  }
  if (slotBindings) {
    for (const [slotId, entry] of Object.entries(slotBindings)) {
      if (entry.extras?.role === 'decoration') {
        decorationSlotIds.add(slotId);
      }
    }
  }

  if (documentV44 && decorationSlotIds.size > 0) {
    const decorationNodeIds = new Set<string>();
    if (slotBindings) {
      for (const slotId of decorationSlotIds) {
        const entry = getOwn(slotBindings, slotId);
        if (!entry) continue;
        for (const nodeId of entry.nodeIds) {
          decorationNodeIds.add(nodeId);
        }
      }
    }

    for (const slide of documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (
          node.type === 'text' &&
          (decorationNodeIds.has(node.id) || decorationSlotIds.has(node.name))
        ) {
          decorations.push({
            name: node.name,
            text: node.text,
            fontSize: node.fontSize,
            width: node.width,
            height: node.height,
          });
        }
      });
    }
  }

  const approvedColourPairs: Array<[string, string]> = [
    ...blueprint.approvedColourPairs,
    ...(brandKit?.approvedColourPairs ?? []),
  ];

  return {
    templateNodeNames: blueprint.templateNodeNames,
    knownSamples,
    templateDecorations: decorations,
    approvedColourPairs,
  };
}
