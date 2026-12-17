import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createTempWorkDir,
  expectNumberField,
  expectRecord,
  expectStringField,
  resolveRepoPath,
  writeTempJson,
} from '../helpers/assertHelpers.js';
import {
  cliBatchAttach,
  cliBatchAudit,
  cliBatchPlan,
  cliBatchRun,
  cliTemplateRegister,
  runCli,
} from '../helpers/cliDriver.js';
import {
  getRepoRoot,
  isLiveSurfaceEnabled,
  resolveMcpEntryPath,
} from '../helpers/liveGate.js';
import { McpStdioClient } from '../helpers/mcpDriver.js';

const CLI_LIVE = isLiveSurfaceEnabled('cli');
const MCP_LIVE = isLiveSurfaceEnabled('mcp');

describe('Tier 5 — White-Box Adversarial Hardening E2E', () => {
  describe.skipIf(!CLI_LIVE)('CLI & Reflow Adversarial Hardening', () => {
    it('Tier 5 CLI rejects empty "" flags, prototype --slot keys, whitespace --variants, and null --config', async () => {
      const work = createTempWorkDir('seed-t5-cli-');
      try {
        const env = { SEEDSTUDIO_DATA_DIR: work.dir };

        const badBrand = await runCli(
          ['batch', 'plan', '--mode', 'matrix', '--brand', '', '--subject', '', '--json'],
          { env },
        );
        expect(badBrand.exitCode).toBe(1);
        expect(badBrand.stderr).toContain('--brand cannot be empty');

        const protoSlot = await runCli(
          ['batch', 'mutate', '--batch', 'b-1', '--slot', '__proto__=pwned', '--json'],
          { env },
        );
        expect(protoSlot.exitCode).toBe(1);
        expect(protoSlot.stderr).toContain('Forbidden slot key');

        const blankVariants = await runCli(
          ['batch', 'mutate', '--batch', 'b-1', '--variants', ' , ', '--json'],
          { env },
        );
        expect(blankVariants.exitCode).toBe(1);
        expect(blankVariants.stderr).toContain('--variants cannot be empty');

        const nullCfg = path.join(work.dir, 'null-cfg.json');
        writeFileSync(nullCfg, 'null', 'utf8');
        const badCfg = await runCli(['batch', 'plan', '--config', nullCfg, '--json'], { env });
        expect(badCfg.exitCode).toBe(1);
        expect(badCfg.stderr).toContain('JSON object');

        for (const emptyCsvArgs of [
          ['batch', 'plan', '--mode', 'matrix', '--ratios', '', '--json'],
          ['batch', 'plan', '--mode', 'matrix', '--locales', '', '--json'],
          ['batch', 'plan', '--mode', 'matrix', '--templates', '', '--json'],
        ]) {
          const emptyCsvRes = await runCli(emptyCsvArgs, { env });
          expect(emptyCsvRes.exitCode).toBe(1);
        }
      } finally {
        work.cleanup();
      }
    });

    it('Tier 5 clean-hero.html passes 1:1, 4:5, 9:16 & 16:9 reflow without hero-ratio-violation on both trimmed kettle cutout and portrait botanical scene', async () => {
      const work = createTempWorkDir('seed-t5-cleanhero-');
      try {
        const env = { SEEDSTUDIO_DATA_DIR: work.dir };
        const reg = await cliTemplateRegister(
          {
            htmlPath: resolveRepoPath('fixtures/templates/series/clean-hero.html'),
            ratios: ['1:1', '4:5', '9:16', '16:9'],
            extraArgs: ['--id', 't5-clean-hero-reflow'],
          },
          { env },
        );
        expect(reg.exitCode).toBe(0);

        const subj = await runCli(
          [
            'subject',
            'register',
            '--name',
            'T5 Kettle',
            '--image',
            resolveRepoPath('fixtures/images/subjects/ceramic-kettle-1080.png'),
            '--json',
          ],
          { env },
        );
        expect(subj.exitCode).toBe(0);
        const subjBody = expectRecord(subj.json, 'subject register');
        const subjectId = expectStringField(subjBody, 'subjectId', 'subject register');

        const kettleCfg = writeTempJson(work.dir, 'kettle-clean-hero-plan.json', {
          mode: 'series',
          subjectId,
          items: [
            {
              id: 'kettle-fixture-all-ratios',
              templateId: 't5-clean-hero-reflow',
              ratios: ['1:1', '4:5', '9:16', '16:9'],
              slots: {
                brand_name: 'KETTLE 08 STUDIO',
                headline: 'Precision Gooseneck Pour',
                subheadline: '900mL matte ceramic-coated steel',
              },
            },
            {
              id: 'kettle-builtin-1x1-16x9',
              templateId: 'clean-hero',
              ratios: ['1:1', '16:9'],
              slots: { headline: 'Clean Kettle Hero' },
            },
          ],
        });

        const kettlePlan = await cliBatchPlan({ mode: 'series', configPath: kettleCfg }, { env });
        expect(kettlePlan.exitCode).toBe(0);
        const kettleBatchId = expectStringField(
          expectRecord(kettlePlan.json, 'kettle plan'),
          'batchId',
          'kettle plan',
        );
        const kettleRun = await cliBatchRun(
          { batchId: kettleBatchId },
          { env, timeoutMs: 120_000 },
        );
        expect(kettleRun.exitCode).toBe(0);
        const kettleAudit = await cliBatchAudit({ batchId: kettleBatchId }, { env });
        expect(kettleAudit.exitCode).toBe(0);
        expect(
          expectNumberField(
            expectRecord(kettleAudit.json, 'kettle audit'),
            'p0Count',
            'kettle audit',
          ),
        ).toBe(0);

        const botanicalCfg = writeTempJson(work.dir, 'botanical-clean-hero-plan.json', {
          mode: 'series',
          items: [
            {
              id: 'botanical-916-169',
              templateId: 't5-clean-hero-reflow',
              ratios: ['9:16', '16:9'],
              sceneImage: resolveRepoPath('fixtures/images/scenes/botanical-mist-1080x1350.png'),
              slots: {
                brand_name: 'KETTLE 08',
                headline: 'Precision Pour',
                subheadline: '900mL matte steel',
              },
            },
          ],
        });

        const plan = await cliBatchPlan({ mode: 'series', configPath: botanicalCfg }, { env });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');

        const attach = await cliBatchAttach(
          {
            batchId,
            assets: [resolveRepoPath('fixtures/images/scenes/botanical-mist-1080x1350.png')],
          },
          { env },
        );
        expect(attach.exitCode).toBe(0);

        const reflowRun = await cliBatchRun({ batchId }, { env, timeoutMs: 120_000 });
        expect(reflowRun.exitCode).toBe(0);
        const reflowAudit = await cliBatchAudit({ batchId }, { env });
        expect(reflowAudit.exitCode).toBe(0);
        expect(
          expectNumberField(
            expectRecord(reflowAudit.json, 'reflow audit'),
            'p0Count',
            'reflow audit',
          ),
        ).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 180_000);
  });

  describe.skipIf(!MCP_LIVE)('MCP CLI Strict Flags & HTTP 413 Hardening', () => {
    const mcp = new McpStdioClient();

    afterAll(async () => {
      await mcp.close();
    });

    it('Tier 5 MCP rejects valueless --port/unknown flags, enforces 413 body cap, and blocks traversal/port>65535', async () => {
      const work = createTempWorkDir('seed-t5-mcp-');
      try {
        const entry = resolveMcpEntryPath();
        const valuelessPort = spawnSync(process.execPath, [entry, '--http', '--port'], {
          cwd: getRepoRoot(),
          encoding: 'utf8',
          timeout: 10_000,
        });
        expect(valuelessPort.status).not.toBe(0);

        const unknownFlag = spawnSync(
          process.execPath,
          [entry, '--http', '--port', '0', '--typo-flag'],
          {
            cwd: getRepoRoot(),
            encoding: 'utf8',
            timeout: 10_000,
          },
        );
        expect(unknownFlag.status).not.toBe(0);

        const httpProc = spawn(process.execPath, [entry, '--http', '--port', '0'], {
          cwd: getRepoRoot(),
          env: { ...process.env, SEEDSTUDIO_DATA_DIR: work.dir },
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        try {
          const listenUrl = await new Promise<string>((resolve, reject) => {
            const timeout = AbortSignal.timeout(15_000);
            let stderrBuf = '';
            const onAbort = () => reject(new Error(`MCP HTTP startup timed out: ${stderrBuf}`));
            timeout.addEventListener('abort', onAbort, { once: true });
            httpProc.stderr.setEncoding('utf8');
            httpProc.stderr.on('data', (chunk: string) => {
              stderrBuf += chunk;
              const match = /listening at (http:\/\/[^\s]+)/.exec(stderrBuf);
              if (match?.[1]) {
                timeout.removeEventListener('abort', onAbort);
                resolve(match[1]);
              }
            });
            httpProc.once('exit', (code) => {
              timeout.removeEventListener('abort', onAbort);
              reject(new Error(`MCP HTTP exited early (${code ?? 'null'}): ${stderrBuf}`));
            });
          });

          const tooLargeRes = await fetch(listenUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              pad: 'x'.repeat(2 * 1024 * 1024 + 4096),
            }),
          });
          expect(tooLargeRes.status).toBe(413);
        } finally {
          httpProc.kill('SIGTERM');
          await new Promise<void>((resolve) => {
            if (httpProc.exitCode !== null) {
              resolve();
              return;
            }
            httpProc.once('exit', () => resolve());
          });
        }

        await mcp.connect({ env: { SEEDSTUDIO_DATA_DIR: work.dir } });
        const badPortRes = await mcp.callTool('open_review_board', {
          batchId: 'b-1',
          port: 70000,
        });
        expect(badPortRes.isError).toBe(true);

        const badTemplateId = await mcp.callTool('register_template_from_html', {
          id: '../../evil',
          html: '<html><body><div data-slot="headline">Hi</div></body></html>',
        });
        expect(badTemplateId.isError).toBe(true);

        const emptyMutate = await mcp.callTool('mutate_variants', {
          batchId: 'b-1',
          variantIds: [],
          brandColor: '#059669',
        });
        expect(emptyMutate.isError).toBe(true);
      } finally {
        await mcp.close();
        work.cleanup();
      }
    }, 60_000);
  });
});
