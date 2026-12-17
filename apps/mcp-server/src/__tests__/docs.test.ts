import { existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { CREATIVE_AUDIT_RULE_IDS } from '@seedstudio/creative-audit';
import { FREEFORM_DOCUMENT_VERSION, FREEFORM_NODE_TYPES } from '@seedstudio/template-dsl';
import { GUIDE_TOPIC_IDS } from '../guides.js';
import { createSeedStudioMcpServer } from '../server.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

async function openInMemoryPair(dataDir: string) {
  const runtime = createSeedStudioMcpServer({
    orchestratorOptions: { dataDir },
  });
  const client = new Client({ name: 'seedstudio-drift-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    runtime.server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    orchestrator: runtime.orchestrator,
    async close() {
      await client.close().catch(() => undefined);
      await runtime.close();
    },
  };
}

describe('apps/mcp-server contract & documentation drift tests', () => {
  it('exposes exact 15 tools within strict catalog and per-tool description budgets', async () => {
    const dir = makeTempDir('seed-mcp-drift-1-');
    const pair = await openInMemoryPair(dir);
    try {
      const listing = await pair.client.listTools();
      expect(listing.tools).toHaveLength(15);

      const expectedNames = [
        'get_guide',
        'upsert_brand_kit',
        'register_subject',
        'list_templates',
        'register_template_from_html',
        'manage_template',
        'plan_batch',
        'attach_assets',
        'submit_batch',
        'get_batch_status',
        'mutate_variants',
        'audit_batch',
        'open_review_board',
        'export_batch',
        'iterate_winner',
      ];
      expect(listing.tools.map((t) => t.name)).toEqual(expect.arrayContaining(expectedNames));

      for (const tool of listing.tools) {
        const desc = tool.description ?? '';
        expect(desc.length).toBeGreaterThan(10);
        expect(desc.length).toBeLessThanOrEqual(500);
        expect(desc).not.toContain('${');
      }

      const serializedCatalog = JSON.stringify(listing);
      expect(serializedCatalog.length).toBeLessThan(28_000);
      expect(serializedCatalog).not.toContain('${');
    } finally {
      await pair.close();
    }
  });

  it('keeps list_templates compact (<=15k chars) and verifies zero raw Base64 or v44 dumps', async () => {
    const dir = makeTempDir('seed-mcp-drift-2-');
    const pair = await openInMemoryPair(dir);
    try {
      const listed = await pair.client.callTool({ name: 'list_templates', arguments: {} });
      expect(listed.isError).not.toBe(true);
      const serialized = JSON.stringify(listed);
      expect(serialized.length).toBeLessThanOrEqual(15_000);
      expect(serialized).not.toMatch(/data:image\//i);
      expect(serialized).not.toMatch(/"documentV44"\s*:/);
      expect(serialized).not.toMatch(/"slides"\s*:/);

      const text = (listed.content as Array<{ type: string; text?: string }>)
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
      const parsed = JSON.parse(text) as { templates: Array<Record<string, unknown>> };
      expect(parsed.templates.length).toBeGreaterThanOrEqual(16);
      const first = parsed.templates[0];
      expect(first).toBeDefined();
      expect(first?.html).toBeUndefined();
      expect(Array.isArray(first?.slotIds)).toBe(true);

      const largeRepoDir = makeTempDir('seed-mcp-drift-2b-');
      const seededOrch = await import('@seedstudio/orchestrator');
      const orch = seededOrch.SeedStudioOrchestrator.create({ dataDir: largeRepoDir });
      try {
        for (let i = 0; i < 40; i += 1) {
          orch.repository.upsertTemplate({
            id: `custom-bulk-${i}`,
            name: `Custom Bulk Template ${i}`,
            sourceKind: 'custom',
            mode: 'matrix',
            category: 'custom',
            tags: ['modern', 'clean'],
            htmlSource: '<div><h1 data-slot="headline">Title</h1></div>',
            supportedRatios: ['1:1', '4:5', '9:16', '16:9'],
            slotSchema: {
              description: `Custom template description number ${i} for list_templates budget test`,
              styles: ['modern', 'clean'],
              slots: [{ id: 'headline', kind: 'text', role: 'headline', required: true }],
              safeZoneDefault: 'none',
              strictHeroRatio: false,
              approvedColourPairs: [],
              decorationNames: [],
              templateNodeNames: [],
              version: 1,
            },
          });
        }
      } finally {
        await orch.close();
      }

      const largePair = await openInMemoryPair(largeRepoDir);
      try {
        const largeListed = await largePair.client.callTool({ name: 'list_templates', arguments: {} });
        expect(largeListed.isError).not.toBe(true);
        expect(JSON.stringify(largeListed).length).toBeLessThanOrEqual(15_000);
        const largeText = (largeListed.content as Array<{ type: string; text?: string }>)
          .filter((c) => c.type === 'text')
          .map((c) => c.text ?? '')
          .join('');
        const largeParsed = JSON.parse(largeText) as {
          templates: Array<Record<string, unknown>>;
          truncated?: boolean;
          total: number;
        };
        expect(largeParsed.truncated).toBe(true);
        expect(largeParsed.total).toBeGreaterThanOrEqual(56);
        expect(largeParsed.templates.length).toBeGreaterThanOrEqual(16);
      } finally {
        await largePair.close();
      }
    } finally {
      await pair.close();
    }
  });

  it('enforces guide topic coverage, pointer integrity, v44/11-node-type/28-rule exhaustiveness, and zero placeholders', async () => {
    const dir = makeTempDir('seed-mcp-drift-3-');
    const pair = await openInMemoryPair(dir);
    try {
      const listing = await pair.client.listTools();
      const getGuideTool = listing.tools.find((t) => t.name === 'get_guide');
      expect(getGuideTool).toBeDefined();
      for (const topic of GUIDE_TOPIC_IDS) {
        expect(getGuideTool?.description).toContain(topic);
      }

      for (const tool of listing.tools) {
        const desc = tool.description ?? '';
        for (const match of desc.matchAll(/get_guide\("([a-z-]+)"\)/g)) {
          const targetTopic = match[1];
          expect(GUIDE_TOPIC_IDS as readonly string[]).toContain(targetTopic);
        }
      }

      for (const topic of GUIDE_TOPIC_IDS) {
        const res = await pair.client.callTool({ name: 'get_guide', arguments: { topic } });
        expect(res.isError).not.toBe(true);
        const rawText = (res.content as Array<{ type: string; text?: string }>)[0]?.text ?? '';
        expect(rawText).not.toContain('${');
        const parsed = JSON.parse(rawText) as { topic: string; text: string };
        expect(parsed.topic).toBe(topic);
        expect(parsed.text.length).toBeGreaterThan(20);
      }

      const resources = await pair.client.listResources();
      expect(resources.resources.length).toBeGreaterThanOrEqual(3);

      const v44Res = await pair.client.readResource({ uri: 'seedstudio://schema/v44' });
      const v44Text = v44Res.contents.map((c) => ('text' in c ? c.text : '')).join('\n');
      expect(v44Text).toContain(`v${FREEFORM_DOCUMENT_VERSION}`);
      expect(v44Text).not.toContain('${');
      expect(FREEFORM_DOCUMENT_VERSION).toBe(44);
      expect(FREEFORM_NODE_TYPES).toHaveLength(11);
      const documentedNodeTypes = v44Text
        .split('\n')
        .map((line) => /^- ([a-z]+):/.exec(line.trim())?.[1])
        .filter((x): x is string => Boolean(x));
      expect(documentedNodeTypes).toHaveLength(FREEFORM_NODE_TYPES.length);
      expect(new Set(documentedNodeTypes)).toEqual(new Set(FREEFORM_NODE_TYPES));

      const dslRes = await pair.client.readResource({ uri: 'seedstudio://schema/dsl' });
      const dslText = dslRes.contents.map((c) => ('text' in c ? c.text : '')).join('\n');
      expect(dslText).toContain('BrandKit');
      expect(dslText).toContain('data-slot');
      expect(dslText).not.toContain('${');

      const slotGuideRes = await pair.client.readResource({ uri: 'seedstudio://guide/slot-html' });
      const slotGuideText = slotGuideRes.contents.map((c) => ('text' in c ? c.text : '')).join('\n');
      expect(slotGuideText).toContain('data-slot');
      expect(slotGuideText).toContain('data-ratio-rule');
      expect(slotGuideText).not.toContain('${');

      const auditRes = await pair.client.readResource({ uri: 'seedstudio://audit/rules' });
      const auditText = auditRes.contents.map((c) => ('text' in c ? c.text : '')).join('\n');
      expect(auditText).not.toContain('${');
      expect(CREATIVE_AUDIT_RULE_IDS).toHaveLength(29);
      const documentedRuleIds = auditText
        .split('\n')
        .map((line) => /^- ([a-z-]+) \((?:P0|P1|P2)\):/.exec(line.trim())?.[1])
        .filter((x): x is string => Boolean(x));
      expect(documentedRuleIds).toHaveLength(CREATIVE_AUDIT_RULE_IDS.length);
      expect(new Set(documentedRuleIds)).toEqual(new Set(CREATIVE_AUDIT_RULE_IDS));

      const emptyBrandPlan = await pair.client.callTool({
        name: 'plan_batch',
        arguments: { mode: 'matrix', brandId: '', subjectId: '' },
      });
      expect(emptyBrandPlan.isError).toBe(true);
      const emptyPlanText = (emptyBrandPlan.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(emptyPlanText).not.toContain('Failed to create batch');

      const emptyBrandSubj = await pair.client.callTool({
        name: 'register_subject',
        arguments: {
          name: 'EmptyBrandCheck',
          imagePath: path.join(dir, 'missing.png'),
          brandId: '',
        },
      });
      expect(emptyBrandSubj.isError).toBe(true);
      const emptySubjText = (emptyBrandSubj.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(emptySubjText).not.toContain('Failed to upsert subject');

      const badPortBoard = await pair.client.callTool({
        name: 'open_review_board',
        arguments: { batchId: 'b-1', port: 99999 },
      });
      expect(badPortBoard.isError).toBe(true);

      const blankManageTpl = await pair.client.callTool({
        name: 'manage_template',
        arguments: { templateId: '   ', action: 'archive' },
      });
      expect(blankManageTpl.isError).toBe(true);

      const blankAttach = await pair.client.callTool({
        name: 'attach_assets',
        arguments: { batchId: '   ', assets: ['x.png'] },
      });
      expect(blankAttach.isError).toBe(true);
    } finally {
      await pair.close();
    }
  });

  it('rejects prototype-pollution keys in MCP Zod record inputs and invalid targetSlot without mutating state', async () => {
    const dir = makeTempDir('seed-mcp-drift-4-');
    const pair = await openInMemoryPair(dir);
    try {
      const listing = await pair.client.listTools();
      expect(JSON.stringify(listing).length).toBeLessThan(28_000);

      const planned = pair.orchestrator.planBatch({
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
      });
      const initialVariant = pair.orchestrator.repository.listVariants(planned.batchId)[0];
      expect(initialVariant?.version).toBe(1);
      expect(initialVariant?.status).toBe('queued');

      for (const unsafeKey of ['__proto__', 'constructor', 'prototype']) {
        const mutateRes = await pair.client.callTool({
          name: 'mutate_variants',
          arguments: JSON.parse(
            `{"batchId":${JSON.stringify(planned.batchId)},"slotPatch":{${JSON.stringify(unsafeKey)}:"pwned"}}`,
          ) as Record<string, unknown>,
        });
        expect(mutateRes.isError).toBe(true);
        const mutateText = (mutateRes.content as Array<{ text?: string }>)[0]?.text ?? '';
        expect(mutateText).toContain('Forbidden slotPatch key');

        const afterVariant = pair.orchestrator.repository.listVariants(planned.batchId)[0];
        expect(afterVariant?.version).toBe(1);
        expect(afterVariant?.status).toBe('queued');
      }

      const planRes = await pair.client.callTool({
        name: 'plan_batch',
        arguments: JSON.parse('{"mode":"matrix","slots":{"__proto__":"pwned"}}') as Record<
          string,
          unknown
        >,
      });
      expect(planRes.isError).toBe(true);
      const planText = (planRes.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(planText).toContain('Forbidden slots key');

      const brandRes = await pair.client.callTool({
        name: 'upsert_brand_kit',
        arguments: JSON.parse('{"name":"B","palette":{"__proto__":"#000000"}}') as Record<
          string,
          unknown
        >,
      });
      expect(brandRes.isError).toBe(true);
      const brandText = (brandRes.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(brandText).toContain('Forbidden palette key');

      for (const badTargetSlot of ['', '   ', '__proto__']) {
        const attachRes = await pair.client.callTool({
          name: 'attach_assets',
          arguments: {
            batchId: planned.batchId,
            assets: ['x.png'],
            targetSlot: badTargetSlot,
          },
        });
        expect(attachRes.isError).toBe(true);
      }
    } finally {
      await pair.close();
    }
  });
});
