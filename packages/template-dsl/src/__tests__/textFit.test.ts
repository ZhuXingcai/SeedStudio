import { describe, expect, test } from 'vitest';
import { displayWords, emWidth, fitText, glyphEm, tokenizeForLocale } from '../textFit.js';

describe('multilingual textFit across all 7 locales', () => {
  test('expands glyphEm for accented uppercase, narrow Latin, wide Latin, NNBSP, and CJK', () => {
    expect(glyphEm('Ä')).toBe(0.66);
    expect(glyphEm('É')).toBe(0.66);
    expect(glyphEm('i')).toBe(0.34);
    expect(glyphEm('I')).toBe(0.34);
    expect(glyphEm('M')).toBe(0.88);
    expect(glyphEm('W')).toBe(0.88);
    expect(glyphEm('\u202f')).toBe(0.18);
    expect(glyphEm('中')).toBe(1.0);
    expect(glyphEm('한')).toBe(1.0);
    expect(emWidth('MMMM')).toBeGreaterThan(emWidth('iiii'));
  });

  test('preserves Korean eojeol words without splitting between Hangul syllables', () => {
    const tokens = tokenizeForLocale('오늘부터 시작하는 프리미엄 모닝 루틴', 'ko');
    expect(tokens).toEqual([
      '오늘부터',
      ' ',
      '시작하는',
      ' ',
      '프리미엄',
      ' ',
      '모닝',
      ' ',
      '루틴',
    ]);

    const fitted = fitText({
      text: '오늘부터 시작하는 프리미엄 루틴',
      width: 300,
      height: 160,
      fontSize: 32,
      locale: 'ko',
    });
    expect(fitted.dropped).toEqual([]);
    expect(fitted.lines.join(' ')).not.toContain('오\n늘');
  });

  test('binds French NBSP/NNBSP punctuation and opening guillemets', () => {
    const tokens = tokenizeForLocale('Offre\u00a0spéciale : «\u202fVite !\u202f»', 'fr');
    expect(tokens.some((tok) => tok.includes('«'))).toBe(true);

    const fitted = fitText({
      text: 'Découvrez la nouvelle formule ! Prix unique : 49 € ?',
      width: 320,
      height: 200,
      fontSize: 28,
      locale: 'fr',
    });
    expect(fitted.dropped).toEqual([]);
    for (const line of fitted.lines) {
      expect(/^[!?:;»›]/.test(line.trim())).toBe(false);
    }
  });

  test('splits German and English compound hyphens, slashes, and soft hyphens cleanly', () => {
    const deTokens = tokenizeForLocale('24-Stunden-Lieferung / Express\u00adservice', 'de');
    expect(deTokens).toContain('24-');
    expect(deTokens).toContain('Stunden-');
    expect(deTokens).toContain('Lieferung');

    const fitted = fitText({
      text: '24-Stunden-Lieferung ohne Versandkosten',
      width: 240,
      height: 180,
      fontSize: 28,
      locale: 'de',
    });
    expect(fitted.dropped).toEqual([]);
    expect(fitted.lines.length).toBeGreaterThanOrEqual(2);
    expect(fitted.lines.join('')).toContain('24-');
  });

  test('handles Spanish inverted punctuation Kinsoku rules', () => {
    const fitted = fitText({
      text: '¿Listo para transformar tu rutina diaria hoy mismo!',
      width: 280,
      height: 200,
      fontSize: 28,
      locale: 'es',
    });
    expect(fitted.dropped).toEqual([]);
    for (let idx = 0; idx < fitted.lines.length - 1; idx += 1) {
      const line = fitted.lines[idx] ?? '';
      expect(/[¿¡]$/.test(line)).toBe(false);
    }
  });

  test('scopes 2-char Han pairing strictly to zh and preserves ja Intl.Segmenter words', () => {
    const zhWords = displayWords('开发者每月新品发布', 'zh');
    expect(zhWords).toContain('开发者');

    const jaWords = displayWords('毎日のコーヒー体験を劇的に変える', 'ja');
    expect(jaWords.length).toBeGreaterThan(1);
    expect(jaWords.some((w) => w.includes('の'))).toBe(true);

    const jaFit = fitText({
      text: '毎日のコーヒー体験を、もっと手軽に。',
      width: 280,
      height: 200,
      fontSize: 30,
      locale: 'ja',
      balanceHeading: true,
    });
    expect(jaFit.dropped).toEqual([]);
    for (const line of jaFit.lines) {
      expect(/^[、。]/.test(line)).toBe(false);
    }
  });

  test('never silently truncates content on shrink vs explicit truncate reporting', () => {
    const longCopy =
      'Ultra-detailed product benefit description covering battery endurance, waterproof sealing, acoustic clarity, and lightweight ergonomics.';
    const shrinkResult = fitText({
      text: longCopy,
      width: 220,
      height: 100,
      fontSize: 28,
      locale: 'en',
      minScale: 0.72,
      overflow: 'shrink',
    });
    expect(shrinkResult.dropped).toEqual([]);
    expect(shrinkResult.overflowChars).toBeGreaterThan(0);
    expect(shrinkResult.lines.join(' ').replace(/\s+/g, '')).toBe(
      longCopy.replace(/\s+/g, ''),
    );

    const truncateResult = fitText({
      text: longCopy,
      width: 220,
      height: 100,
      fontSize: 28,
      locale: 'en',
      minScale: 0.72,
      overflow: 'truncate',
    });
    expect(truncateResult.dropped.length).toBeGreaterThan(0);
    expect(truncateResult.overflowChars).toBeGreaterThan(0);
  });

  test('prevents orphan punctuation, NBSP/NNBSP splits, and € in char-by-char fallback', () => {
    const frSamples = [
      '«\u202fOffre spéciale\u00a0: 49\u00a0€\u202f!\u202f»',
      'Découvrez notre formule\u00a0; prix unique\u202f: 49\u00a0€\u202f? ‹\u202fOui\u202f›',
      'Prix : 49 € ! « Profitez-en ; vite ? »',
      'Supercalifragilisticexpialidocious\u202f!\u00a049\u00a0€',
    ];
    for (const sample of frSamples) {
      const fitted = fitText({
        text: sample,
        width: 90,
        height: 400,
        fontSize: 24,
        minScale: 1,
        locale: 'fr',
      });
      for (let i = 0; i < fitted.lines.length; i += 1) {
        const line = fitted.lines[i] ?? '';
        if (i > 0) {
          expect(/^[ \u00a0\u202f]*[»›€!?:;,.]/.test(line)).toBe(false);
          expect(/^[\u00a0\u202f]/.test(line)).toBe(false);
        }
        if (i < fitted.lines.length - 1) {
          expect(/[«‹\u00a0\u202f][ ]*$/.test(line)).toBe(false);
        }
      }
    }

    const esFit = fitText({
      text: '¿Por qué elegirnos? ¡Oferta!',
      width: 110,
      height: 300,
      fontSize: 24,
      minScale: 1,
      locale: 'es',
    });
    for (let i = 0; i < esFit.lines.length; i += 1) {
      const line = esFit.lines[i] ?? '';
      if (i > 0) expect(/^[!?]/.test(line)).toBe(false);
      if (i < esFit.lines.length - 1) expect(/[¿¡]$/.test(line)).toBe(false);
    }
  });

  test('accounts for German soft-hyphen width budget and preserves trailing hyphen in balanceHeading', () => {
    const budget = fitText({
      text: 'Donau\u00addampfschiff',
      width: 79,
      height: 120,
      fontSize: 20,
      minScale: 1,
      locale: 'de',
    });
    for (const line of budget.lines) {
      expect(line).not.toBe('Donau-');
      expect(emWidth(line) * 20 * 1.06).toBeLessThanOrEqual(63.5);
    }

    const balanced = fitText({
      text: 'Donaudampf\u00adschifffahrts\u00adgesellschaft',
      width: 220,
      height: 220,
      fontSize: 28,
      locale: 'de',
      balanceHeading: true,
    });
    expect(balanced.lines.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < balanced.lines.length - 1; i += 1) {
      expect((balanced.lines[i] ?? '').endsWith('-')).toBe(true);
    }
    expect((balanced.lines[balanced.lines.length - 1] ?? '').endsWith('-')).toBe(false);
  });

  test('does not double-count overflowChars when horizontal and vertical overflow co-occur under truncate', () => {
    const res = fitText({
      text: 'WWWWWW',
      width: 18,
      height: 36,
      fontSize: 10,
      minScale: 1,
      minFontSize: 10,
      locale: 'en',
      overflow: 'truncate',
    });
    expect(res.dropped.length).toBeGreaterThan(0);
    expect(res.overflowChars).toBeLessThanOrEqual(6);
    expect(res.overflowChars).toBe(6);
  });

  test('guards NaN and non-positive numeric inputs in fitText without producing NaN fittedFontSize', () => {
    const res = fitText({
      text: 'Hello World',
      width: 400,
      height: 100,
      fontSize: 36,
      locale: 'en',
      minScale: Number.NaN,
      maxLines: 0,
    });
    expect(Number.isFinite(res.fittedFontSize)).toBe(true);
    expect(res.fittedFontSize).toBe(36);
    expect(res.lines).toEqual(['Hello World']);
    expect(res.overflowChars).toBe(0);
    expect(res.dropped).toEqual([]);

    const badDims = fitText({
      text: 'Short Copy',
      width: Number.NaN,
      height: -20,
      fontSize: Number.NaN,
      lineHeight: 0,
      minFontSize: -5,
      locale: 'en',
    });
    expect(Number.isFinite(badDims.fittedFontSize)).toBe(true);
    expect(badDims.fittedFontSize).toBeGreaterThanOrEqual(10);
  });

  test('reports positive overflowChars when ultra-narrow French char-fallback line exceeds along', () => {
    const width = 70;
    const fontSize = 24;
    const along = width - 16;
    const samples = [
      '«\u202fOffre spéciale\u00a0:\u00a049\u00a0€\u202f!\u202f»',
      'Découvrez notre formule\u00a0; prix unique\u00a0:\u00a049\u00a0€\u202f? ‹\u202fOui\u202f›',
      'Prix : 49 € ! « Profitez-en ; vite ? »',
    ];
    for (const text of samples) {
      const res = fitText({
        text,
        width,
        height: 500,
        fontSize,
        minScale: 1,
        locale: 'fr',
      });
      const maxLinePx = Math.max(...res.lines.map((line) => emWidth(line) * fontSize * 1.06));
      if (maxLinePx > along) {
        expect(res.overflowChars).toBeGreaterThan(0);
      }
    }
  });
});
