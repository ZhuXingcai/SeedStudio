/**
 * Deterministic offline PNG fixture generator for SeedStudio Golden Eval & E2E suites.
 * Uses packages/canvas-engine's playwright-core + local Chrome/Chromium (zero extra deps)
 * to render 21 high-resolution PNG assets (8 subjects, 8 scenes, 5 reference images).
 */

import console from 'node:console';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(FIXTURES_DIR, '..');
const ENGINE_PKG = path.join(REPO_ROOT, 'packages', 'canvas-engine', 'package.json');

const require = createRequire(ENGINE_PKG);
/** @type {{ chromium: import('playwright-core').BrowserType }} */
const { chromium } = require('playwright-core');

/**
 * Wraps body markup in a self-contained offline HTML5 document sized to exact pixels.
 * @param {number} width
 * @param {number} height
 * @param {string} extraCss
 * @param {string} bodyHtml
 * @returns {string}
 */
function wrapDocument(width, height, extraCss, bodyHtml) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  font-family: system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
${extraCss}
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

/**
 * Builds a studio subject packaging PNG HTML (1080x1080) with distinct backdrop,
 * soft contact shadow, 3D SVG product silhouette, crisp brand title, and 12-16px fine print.
 * @param {{ bgCss: string; svg: string }} spec
 * @returns {string}
 */
function buildSubjectHtml(spec) {
  return wrapDocument(
    1080,
    1080,
    `body { display: flex; align-items: center; justify-content: center; background: ${spec.bgCss}; }`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">${spec.svg}</svg>`,
  );
}

/**
 * Generates the 8 high-resolution 1080x1080 packaging subject specs.
 * @returns {Array<{ relPath: string; width: number; height: number; html: string }>}
 */
function subjectSpecs() {
  return [
    {
      relPath: 'images/subjects/serum-bottle-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 40%, #f1f5f9 0%, #cbd5e1 100%)',
        svg: `
          <defs>
            <linearGradient id="amberGlass" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#451a03"/>
              <stop offset="22%" stop-color="#92400e"/>
              <stop offset="48%" stop-color="#d97706"/>
              <stop offset="76%" stop-color="#78350f"/>
              <stop offset="100%" stop-color="#290f02"/>
            </linearGradient>
            <linearGradient id="goldCap" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#78350f"/>
              <stop offset="35%" stop-color="#fcd34d"/>
              <stop offset="65%" stop-color="#d97706"/>
              <stop offset="100%" stop-color="#451a03"/>
            </linearGradient>
            <radialGradient id="shadowGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#0f172a" stop-opacity="0.34"/>
              <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <ellipse cx="540" cy="888" rx="185" ry="30" fill="url(#shadowGrad)"/>
          <rect x="492" y="185" width="96" height="82" rx="48" fill="#1e293b"/>
          <rect x="462" y="255" width="156" height="58" rx="10" fill="url(#goldCap)"/>
          <rect x="478" y="313" width="124" height="38" rx="6" fill="#78350f"/>
          <path d="M394 395 Q394 345 478 345 L602 345 Q686 345 686 395 L686 848 Q686 882 652 882 L428 882 Q394 882 394 848 Z" fill="url(#amberGlass)"/>
          <rect x="414" y="425" width="252" height="398" rx="8" fill="#fffbeb" stroke="#e2e8f0" stroke-width="2"/>
          <rect x="438" y="446" width="204" height="6" fill="#b45309"/>
          <text x="540" y="502" text-anchor="middle" font-size="34" font-weight="800" letter-spacing="2" fill="#1e293b">LUMINA</text>
          <text x="540" y="544" text-anchor="middle" font-size="20" font-weight="700" letter-spacing="1.5" fill="#b45309">C+ 20% SERUM</text>
          <line x1="454" y1="568" x2="626" y2="568" stroke="#cbd5e1" stroke-width="2"/>
          <text x="540" y="602" text-anchor="middle" font-size="12.5" font-weight="600" fill="#334155">L-ASCORBIC ACID + FERULIC</text>
          <text x="540" y="628" text-anchor="middle" font-size="10.5" fill="#475569">BRIGHTENING · FIRMNESS · BARRIER</text>
          <rect x="474" y="654" width="132" height="32" rx="16" fill="#0f172a"/>
          <text x="540" y="675" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">DERM TESTED</text>
          <text x="540" y="724" text-anchor="middle" font-size="14" font-weight="700" fill="#0f172a">30 mL / 1.0 FL OZ</text>
          <text x="540" y="748" text-anchor="middle" font-size="10.5" fill="#475569">BATCH LMN-2026 · MADE IN LAB</text>
          <g fill="#0f172a">
            <rect x="476" y="768" width="4" height="28"/><rect x="484" y="768" width="2" height="28"/>
            <rect x="490" y="768" width="6" height="28"/><rect x="500" y="768" width="3" height="28"/>
            <rect x="508" y="768" width="5" height="28"/><rect x="518" y="768" width="2" height="28"/>
            <rect x="524" y="768" width="7" height="28"/><rect x="536" y="768" width="3" height="28"/>
            <rect x="544" y="768" width="4" height="28"/><rect x="554" y="768" width="6" height="28"/>
            <rect x="564" y="768" width="2" height="28"/><rect x="572" y="768" width="5" height="28"/>
            <rect x="582" y="768" width="3" height="28"/><rect x="590" y="768" width="6" height="28"/>
          </g>
          <rect x="422" y="388" width="18" height="450" rx="9" fill="#ffffff" fill-opacity="0.18"/>
        `,
      }),
    },
    {
      relPath: 'images/subjects/matcha-tin-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 45%, #faf7f0 0%, #e7dfd1 100%)',
        svg: `
          <defs>
            <linearGradient id="emeraldTin" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#064e3b"/>
              <stop offset="28%" stop-color="#047857"/>
              <stop offset="56%" stop-color="#10b981"/>
              <stop offset="82%" stop-color="#065f46"/>
              <stop offset="100%" stop-color="#022c22"/>
            </linearGradient>
            <linearGradient id="lidMetal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#78716c"/>
              <stop offset="30%" stop-color="#e7e5e4"/>
              <stop offset="70%" stop-color="#a8a29e"/>
              <stop offset="100%" stop-color="#44403c"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="868" rx="220" ry="34" fill="#1c1917" fill-opacity="0.24"/>
          <rect x="326" y="254" width="428" height="76" rx="18" fill="url(#lidMetal)"/>
          <rect x="340" y="324" width="400" height="534" rx="18" fill="url(#emeraldTin)"/>
          <rect x="372" y="380" width="336" height="404" rx="10" fill="#fefce8"/>
          <rect x="388" y="396" width="304" height="372" rx="6" fill="none" stroke="#065f46" stroke-width="3"/>
          <rect x="488" y="422" width="104" height="34" rx="4" fill="#b91c1c"/>
          <text x="540" y="445" text-anchor="middle" font-size="16" font-weight="700" fill="#fef2f2">宇治抹茶</text>
          <text x="540" y="512" text-anchor="middle" font-size="42" font-weight="900" letter-spacing="2" fill="#064e3b">UJI NO.1</text>
          <text x="540" y="552" text-anchor="middle" font-size="16" font-weight="700" letter-spacing="1.5" fill="#047857">CEREMONIAL MATCHA</text>
          <line x1="426" y1="578" x2="654" y2="578" stroke="#a7f3d0" stroke-width="2"/>
          <text x="540" y="616" text-anchor="middle" font-size="12.5" font-weight="600" fill="#1e293b">FIRST HARVEST · STONE GROUND</text>
          <text x="540" y="644" text-anchor="middle" font-size="10.5" fill="#475569">KYOTO PREFECTURE · SHADE GROWN 28 DAYS</text>
          <text x="540" y="704" text-anchor="middle" font-size="20" font-weight="800" fill="#064e3b">NET WT 50g (1.76 OZ)</text>
          <text x="540" y="738" text-anchor="middle" font-size="9.8" fill="#475569">KEEP REFRIGERATED AFTER OPENING · LOT UJ-08</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/earbuds-case-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 42%, #f3f4f6 0%, #d1d5db 100%)',
        svg: `
          <defs>
            <linearGradient id="obsidian" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#374151"/>
              <stop offset="45%" stop-color="#111827"/>
              <stop offset="100%" stop-color="#030712"/>
            </linearGradient>
            <linearGradient id="tealAccent" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#06b6d4"/>
              <stop offset="100%" stop-color="#3b82f6"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="842" rx="260" ry="38" fill="#0f172a" fill-opacity="0.28"/>
          <rect x="290" y="280" width="500" height="536" rx="112" fill="url(#obsidian)"/>
          <rect x="322" y="312" width="436" height="190" rx="84" fill="#1f2937" stroke="#4b5563" stroke-width="2"/>
          <ellipse cx="445" cy="408" rx="64" ry="52" fill="#030712"/>
          <ellipse cx="635" cy="408" rx="64" ry="52" fill="#030712"/>
          <circle cx="445" cy="406" r="36" fill="#374151"/>
          <circle cx="635" cy="406" r="36" fill="#374151"/>
          <circle cx="445" cy="406" r="14" fill="url(#tealAccent)"/>
          <circle cx="635" cy="406" r="14" fill="url(#tealAccent)"/>
          <rect x="492" y="544" width="96" height="8" rx="4" fill="#22d3ee"/>
          <text x="540" y="618" text-anchor="middle" font-size="34" font-weight="800" letter-spacing="4" fill="#f9fafb">AERO PODS</text>
          <text x="540" y="654" text-anchor="middle" font-size="18" font-weight="700" letter-spacing="3" fill="#22d3ee">PRO · 48H HYBRID ANC</text>
          <text x="540" y="704" text-anchor="middle" font-size="14" font-weight="600" fill="#cbd5e1">LDAC HI-RES · IPX5 WATERPROOF · USB-C</text>
          <text x="540" y="732" text-anchor="middle" font-size="12" fill="#94a3b8">MODEL AP-2026 · 5V=1A · FCC ID 2AERO-PRO</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/sunscreen-tube-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 42%, #f0f9ff 0%, #bae6fd 100%)',
        svg: `
          <defs>
            <linearGradient id="coralTube" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#ea580c"/>
              <stop offset="32%" stop-color="#fb923c"/>
              <stop offset="68%" stop-color="#f97316"/>
              <stop offset="100%" stop-color="#c2410c"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="884" rx="165" ry="26" fill="#0f172a" fill-opacity="0.22"/>
          <path d="M360 212 L720 212 L692 760 L388 760 Z" fill="url(#coralTube)"/>
          <rect x="356" y="190" width="368" height="36" rx="4" fill="#fed7aa"/>
          <rect x="456" y="760" width="168" height="106" rx="12" fill="#fff7ed" stroke="#fdba74" stroke-width="2"/>
          <rect x="396" y="274" width="288" height="432" rx="14" fill="#fffbeb"/>
          <circle cx="540" cy="340" r="34" fill="#f97316"/>
          <text x="540" y="420" text-anchor="middle" font-size="34" font-weight="900" letter-spacing="1.5" fill="#9a3412">SOLARIS UV</text>
          <text x="540" y="462" text-anchor="middle" font-size="24" font-weight="800" fill="#ea580c">SPF 50+ PA++++</text>
          <line x1="436" y1="490" x2="644" y2="490" stroke="#fed7aa" stroke-width="2"/>
          <text x="540" y="528" text-anchor="middle" font-size="13" font-weight="700" fill="#1e293b">INVISIBLE DAILY MINERAL FLUID</text>
          <text x="540" y="558" text-anchor="middle" font-size="10" fill="#475569">ZERO WHITE CAST · REEF SAFE · FRAGRANCE FREE</text>
          <rect x="466" y="586" width="148" height="34" rx="17" fill="#ea580c"/>
          <text x="540" y="608" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">50 ml / 1.7 FL OZ</text>
          <text x="540" y="654" text-anchor="middle" font-size="10.5" fill="#64748b">BROAD SPECTRUM UVA / UVB PROTECTION</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/coffee-bag-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 45%, #f5f0e8 0%, #d6ccc2 100%)',
        svg: `
          <defs>
            <linearGradient id="kraftBag" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#926c47"/>
              <stop offset="35%" stop-color="#c9a37b"/>
              <stop offset="72%" stop-color="#b48a60"/>
              <stop offset="100%" stop-color="#7c5836"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="874" rx="236" ry="34" fill="#1c1917" fill-opacity="0.26"/>
          <path d="M320 206 L760 206 L782 830 Q782 858 750 858 L330 858 Q298 858 298 830 Z" fill="url(#kraftBag)"/>
          <rect x="320" y="206" width="440" height="44" fill="#6f4e30"/>
          <rect x="344" y="302" width="392" height="480" rx="14" fill="#0f766e"/>
          <rect x="362" y="322" width="356" height="440" rx="8" fill="#fafaf9"/>
          <text x="540" y="390" text-anchor="middle" font-size="36" font-weight="900" letter-spacing="2" fill="#0f172a">ALTIPLANO</text>
          <text x="540" y="428" text-anchor="middle" font-size="14" font-weight="700" letter-spacing="1.2" fill="#0f766e">SPECIALTY COFFEE ROASTERS</text>
          <line x1="410" y1="454" x2="670" y2="454" stroke="#cbd5e1" stroke-width="2"/>
          <text x="540" y="494" text-anchor="middle" font-size="14.5" font-weight="700" fill="#1e293b">HUILA, COLOMBIA · 1,950 MASL</text>
          <text x="540" y="526" text-anchor="middle" font-size="11" fill="#475569">NOTES: BLOOD ORANGE · CACAO NIB · CARAMEL</text>
          <rect x="444" y="556" width="192" height="40" rx="8" fill="#0f766e"/>
          <text x="540" y="582" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">WHOLE BEAN · 250g</text>
          <text x="540" y="642" text-anchor="middle" font-size="11.5" font-weight="600" fill="#334155">MEDIUM-LIGHT ROAST · WASHED PROCESS</text>
          <text x="540" y="672" text-anchor="middle" font-size="10.5" fill="#64748b">ROASTED WEEKLY · NITROGEN FLUSHED VALVE</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/pet-chews-jar-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 45%, #ecfdf5 0%, #bbf7d0 100%)',
        svg: `
          <defs>
            <linearGradient id="whiteJar" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#cbd5e1"/>
              <stop offset="30%" stop-color="#ffffff"/>
              <stop offset="70%" stop-color="#f8fafc"/>
              <stop offset="100%" stop-color="#94a3b8"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="868" rx="228" ry="34" fill="#064e3b" fill-opacity="0.22"/>
          <rect x="334" y="230" width="412" height="90" rx="18" fill="#d97706"/>
          <rect x="320" y="314" width="440" height="534" rx="28" fill="url(#whiteJar)"/>
          <rect x="342" y="372" width="396" height="412" rx="14" fill="#fffbeb" stroke="#fcd34d" stroke-width="3"/>
          <rect x="342" y="372" width="396" height="84" rx="12" fill="#065f46"/>
          <text x="540" y="424" text-anchor="middle" font-size="38" font-weight="900" letter-spacing="2" fill="#ffffff">PAWVITAL</text>
          <text x="540" y="508" text-anchor="middle" font-size="26" font-weight="800" fill="#b45309">HIP &amp; JOINT SUPPORT</text>
          <text x="540" y="544" text-anchor="middle" font-size="13" font-weight="700" fill="#1e293b">GLUCOSAMINE + MSM + GREEN-LIPPED MUSSEL</text>
          <rect x="424" y="576" width="232" height="44" rx="22" fill="#d97706"/>
          <text x="540" y="604" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">90 SOFT CHEWS</text>
          <text x="540" y="660" text-anchor="middle" font-size="14.5" font-weight="700" fill="#065f46">VET FORMULATED · ALL BREEDS</text>
          <text x="540" y="692" text-anchor="middle" font-size="11" fill="#475569">NO CORN, SOY, OR ARTIFICIAL PRESERVATIVES</text>
          <text x="540" y="720" text-anchor="middle" font-size="11" fill="#64748b">NET WT 270g (9.5 OZ) · NASC QUALITY SEAL</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/collagen-tub-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 45%, #f5f3ff 0%, #ddd6fe 100%)',
        svg: `
          <defs>
            <linearGradient id="roseGold" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#9f1239"/>
              <stop offset="35%" stop-color="#fb7185"/>
              <stop offset="68%" stop-color="#f43f5e"/>
              <stop offset="100%" stop-color="#881337"/>
            </linearGradient>
            <linearGradient id="creamTub" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#e5e7eb"/>
              <stop offset="35%" stop-color="#ffffff"/>
              <stop offset="75%" stop-color="#fdf2f8"/>
              <stop offset="100%" stop-color="#d1d5db"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="856" rx="236" ry="34" fill="#4c1d95" fill-opacity="0.22"/>
          <rect x="318" y="260" width="444" height="82" rx="18" fill="url(#roseGold)"/>
          <rect x="330" y="336" width="420" height="496" rx="26" fill="url(#creamTub)"/>
          <rect x="356" y="388" width="368" height="390" rx="16" fill="#fff1f2" stroke="#fda4af" stroke-width="2"/>
          <text x="540" y="458" text-anchor="middle" font-size="38" font-weight="900" letter-spacing="3" fill="#881337">VELVET</text>
          <text x="540" y="500" text-anchor="middle" font-size="24" font-weight="700" letter-spacing="4" fill="#be123c">COLLAGEN</text>
          <line x1="420" y1="528" x2="660" y2="528" stroke="#fecdd3" stroke-width="2"/>
          <text x="540" y="566" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">10,000mg HYDROLYZED PEPTIDES</text>
          <text x="540" y="596" text-anchor="middle" font-size="14" fill="#475569">HYALURONIC ACID + BIOTIN + VITAMIN C</text>
          <rect x="434" y="628" width="212" height="40" rx="20" fill="#9f1239"/>
          <text x="540" y="654" text-anchor="middle" font-size="15" font-weight="800" fill="#ffffff">300g · 30 SERVINGS</text>
          <text x="540" y="712" text-anchor="middle" font-size="12" fill="#475569">GRASS-FED TYPE I &amp; III · UNFLAVORED</text>
          <text x="540" y="738" text-anchor="middle" font-size="12" fill="#64748b">NON-GMO · GLUTEN FREE · THIRD-PARTY TESTED</text>
        `,
      }),
    },
    {
      relPath: 'images/subjects/ceramic-kettle-1080.png',
      width: 1080,
      height: 1080,
      html: buildSubjectHtml({
        bgCss: 'radial-gradient(circle at 50% 45%, #f5f5f4 0%, #d6d3d1 100%)',
        svg: `
          <defs>
            <linearGradient id="matteBlack" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#1c1917"/>
              <stop offset="32%" stop-color="#44403c"/>
              <stop offset="68%" stop-color="#292524"/>
              <stop offset="100%" stop-color="#0c0a09"/>
            </linearGradient>
          </defs>
          <ellipse cx="540" cy="862" rx="260" ry="34" fill="#0c0a09" fill-opacity="0.28"/>
          <path d="M350 430 Q235 450 246 700 Q254 745 316 745 L350 745" fill="none" stroke="#1c1917" stroke-width="26" stroke-linecap="round"/>
          <path d="M715 720 Q805 680 825 460 Q836 370 875 350" fill="none" stroke="#1c1917" stroke-width="24" stroke-linecap="round"/>
          <ellipse cx="540" cy="304" rx="160" ry="30" fill="#44403c"/>
          <rect x="518" y="254" width="44" height="44" rx="10" fill="#b45309"/>
          <path d="M380 304 L700 304 L735 796 L345 796 Z" fill="url(#matteBlack)"/>
          <rect x="330" y="796" width="420" height="46" rx="10" fill="#0c0a09"/>
          <rect x="430" y="454" width="220" height="196" rx="12" fill="#292524" stroke="#57534e" stroke-width="2"/>
          <text x="540" y="510" text-anchor="middle" font-size="32" font-weight="800" letter-spacing="3" fill="#fafaf9">KETTLE 08</text>
          <text x="540" y="544" text-anchor="middle" font-size="16" font-weight="700" letter-spacing="2" fill="#f59e0b">PID 1°C PRECISION</text>
          <text x="540" y="588" text-anchor="middle" font-size="14" fill="#d6d3d1">900 mL · 1200W FAST HEAT</text>
          <text x="540" y="616" text-anchor="middle" font-size="12" fill="#a8a29e">304 STAINLESS · HOLD MODE 60 MIN</text>
          <text x="540" y="825" text-anchor="middle" font-size="16" font-weight="700" fill="#f59e0b">93°C</text>
        `,
      }),
    },
  ];
}

/**
 * Generates the 8 high-resolution scene backgrounds across 1:1, 4:5, 9:16, and 16:9
 * with quiet safe-area zones for text and packaging compositing.
 * @returns {Array<{ relPath: string; width: number; height: number; html: string }>}
 */
function sceneSpecs() {
  return [
    {
      relPath: 'images/scenes/studio-linen-1080.png',
      width: 1080,
      height: 1080,
      html: wrapDocument(
        1080,
        1080,
        `body { background: linear-gradient(160deg, #faf7f2 0%, #ede4d6 60%, #dfd1bc 100%); position: relative; }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
          <rect x="0" y="760" width="1080" height="320" fill="#d6c5ad"/>
          <ellipse cx="540" cy="760" rx="680" ry="60" fill="#e7dac7"/>
          <polygon points="0,0 420,0 160,1080 0,1080" fill="#ffffff" fill-opacity="0.22"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/marble-vanity-1080x1350.png',
      width: 1080,
      height: 1350,
      html: wrapDocument(
        1080,
        1350,
        `body { background: linear-gradient(180deg, #f8fafc 0%, #e2e8f0 70%, #cbd5e1 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
          <rect x="0" y="960" width="1080" height="390" fill="#f1f5f9"/>
          <line x1="0" y1="960" x2="1080" y2="960" stroke="#cbd5e1" stroke-width="4"/>
          <path d="M0 1060 Q360 1010 720 1120 T1080 1050" fill="none" stroke="#94a3b8" stroke-width="3" stroke-opacity="0.35"/>
          <path d="M120 1240 Q480 1140 940 1290" fill="none" stroke="#94a3b8" stroke-width="2" stroke-opacity="0.3"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/dark-slate-1080x1920.png',
      width: 1080,
      height: 1920,
      html: wrapDocument(
        1080,
        1920,
        `body { background: linear-gradient(180deg, #090d16 0%, #111827 48%, #1e293b 82%, #090d16 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
          <defs>
            <radialGradient id="spotlight" cx="50%" cy="48%" r="44%">
              <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.24"/>
              <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect x="0" y="0" width="1080" height="1920" fill="url(#spotlight)"/>
          <ellipse cx="540" cy="1340" rx="440" ry="70" fill="#020617" fill-opacity="0.65"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/pastel-terrazzo-1080.png',
      width: 1080,
      height: 1080,
      html: wrapDocument(
        1080,
        1080,
        `body { background: linear-gradient(145deg, #fff1f2 0%, #ffe4e6 55%, #fecdd3 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
          <circle cx="150" cy="180" r="24" fill="#fb7185" fill-opacity="0.35"/>
          <polygon points="880,140 930,175 895,215" fill="#f59e0b" fill-opacity="0.35"/>
          <rect x="190" y="880" width="42" height="28" rx="8" fill="#14b8a6" fill-opacity="0.3"/>
          <polygon points="860,840 920,860 890,920" fill="#6366f1" fill-opacity="0.28"/>
          <rect x="0" y="790" width="1080" height="290" fill="#fff5f5" fill-opacity="0.72"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/wood-desk-1920x1080.png',
      width: 1920,
      height: 1080,
      html: wrapDocument(
        1920,
        1080,
        `body { background: linear-gradient(180deg, #f3ede4 0%, #e5dac9 58%, #b08968 58%, #7f5539 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
          <line x1="0" y1="626" x2="1920" y2="626" stroke="#9c6644" stroke-width="4"/>
          <line x1="0" y1="740" x2="1920" y2="740" stroke="#7f5539" stroke-width="2" stroke-opacity="0.35"/>
          <line x1="0" y1="890" x2="1920" y2="890" stroke="#582f0e" stroke-width="2" stroke-opacity="0.25"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/botanical-mist-1080x1350.png',
      width: 1080,
      height: 1350,
      html: wrapDocument(
        1080,
        1350,
        `body { background: linear-gradient(175deg, #ecfdf5 0%, #d1fae5 55%, #a7f3d0 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
          <ellipse cx="140" cy="240" rx="180" ry="70" transform="rotate(-28 140 240)" fill="#059669" fill-opacity="0.16"/>
          <ellipse cx="950" cy="300" rx="190" ry="75" transform="rotate(24 950 300)" fill="#047857" fill-opacity="0.16"/>
          <rect x="0" y="990" width="1080" height="360" fill="#f0fdf4" fill-opacity="0.8"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/neon-grid-1080x1920.png',
      width: 1080,
      height: 1920,
      html: wrapDocument(
        1080,
        1920,
        `body { background: linear-gradient(180deg, #09090b 0%, #18181b 55%, #27272a 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
          <g stroke="#22d3ee" stroke-opacity="0.18" stroke-width="2">
            <line x1="0" y1="1260" x2="1080" y2="1260"/>
            <line x1="0" y1="1380" x2="1080" y2="1380"/>
            <line x1="0" y1="1520" x2="1080" y2="1520"/>
            <line x1="180" y1="1200" x2="60" y2="1680"/>
            <line x1="540" y1="1200" x2="540" y2="1680"/>
            <line x1="900" y1="1200" x2="1020" y2="1680"/>
          </g>
          <circle cx="540" cy="860" r="340" fill="#6366f1" fill-opacity="0.14"/>
        </svg>`,
      ),
    },
    {
      relPath: 'images/scenes/warm-concrete-1080.png',
      width: 1080,
      height: 1080,
      html: wrapDocument(
        1080,
        1080,
        `body { background: linear-gradient(160deg, #f5f5f4 0%, #e7e5e4 55%, #d6d3d1 100%); }`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
          <rect x="0" y="750" width="1080" height="330" fill="#d6d3d1"/>
          <line x1="0" y1="750" x2="1080" y2="750" stroke="#a8a29e" stroke-width="3"/>
          <polygon points="620,0 1080,0 1080,1080 380,1080" fill="#ffffff" fill-opacity="0.16"/>
        </svg>`,
      ),
    },
  ];
}

/**
 * Generates the 5 reference marketing PNG images matching fixtures/templates/refs/ref-01..05.html.
 * @returns {Array<{ relPath: string; width: number; height: number; html: string }>}
 */
function refSpecs() {
  return [
    {
      relPath: 'images/refs/ref-01-skincare-hero-1080.png',
      width: 1080,
      height: 1080,
      html: wrapDocument(
        1080,
        1080,
        `body { background: #fdfbf7; color: #1c1917; padding: 72px; display: flex; flex-direction: column; justify-content: space-between; }`,
        `<div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="padding:10px 22px;background:#fef3c7;border:2px solid #d97706;border-radius:999px;font-size:22px;font-weight:700;color:#92400e;">CLINICAL VITAMIN C</div>
          <div style="font-size:22px;font-weight:700;color:#78716c;">LUMINA LAB</div>
        </div>
        <div style="display:flex;gap:48px;align-items:center;flex:1;padding:36px 0;">
          <div style="flex:1;display:flex;flex-direction:column;gap:24px;">
            <div style="font-size:68px;font-weight:900;line-height:1.08;color:#1c1917;">Brighter Skin in 14 Days</div>
            <div style="font-size:28px;line-height:1.45;color:#57534e;">20% stabilized L-ascorbic acid + ferulic complex for visibly even tone.</div>
            <div style="display:flex;gap:16px;align-items:center;">
              <div style="padding:18px 34px;background:#1c1917;color:#ffffff;border-radius:14px;font-size:26px;font-weight:700;">Shop Serum · $48</div>
            </div>
          </div>
          <div style="width:360px;height:540px;background:#f5efe6;border-radius:28px;display:flex;align-items:center;justify-content:center;border:2px solid #e7e5e4;">
            <svg width="240" height="440" viewBox="0 0 240 440">
              <rect x="92" y="20" width="56" height="54" rx="28" fill="#1e293b"/>
              <rect x="78" y="68" width="84" height="34" rx="8" fill="#d97706"/>
              <rect x="46" y="110" width="148" height="296" rx="24" fill="#92400e"/>
              <rect x="58" y="158" width="124" height="200" rx="8" fill="#fffbeb"/>
              <text x="120" y="240" text-anchor="middle" font-size="18" font-weight="800" fill="#1e293b">LUMINA</text>
              <text x="120" y="272" text-anchor="middle" font-size="10.5" font-weight="700" fill="#b45309">20% C+ SERUM</text>
            </svg>
          </div>
        </div>
        <div style="font-size:18px;color:#78716c;">*Based on 64-subject instrumental corneometer &amp; chromameter study.</div>`,
      ),
    },
    {
      relPath: 'images/refs/ref-02-saas-pricing-1080x1350.png',
      width: 1080,
      height: 1350,
      html: wrapDocument(
        1080,
        1350,
        `body { background: #0f172a; color: #f8fafc; padding: 80px; display: flex; flex-direction: column; justify-content: space-between; }`,
        `<div style="display:flex;flex-direction:column;gap:20px;">
          <div style="display:inline-block;width:fit-content;padding:10px 22px;background:#1e293b;border:2px solid #38bdf8;border-radius:999px;font-size:22px;font-weight:700;color:#38bdf8;">TEAM WORKFLOW PLANS</div>
          <div style="font-size:74px;font-weight:900;line-height:1.08;">Ship 10x More Ad Variants</div>
          <div style="font-size:30px;color:#cbd5e1;line-height:1.4;">Lock brand typography, automate multi-ratio exports, and audit zero-overflow copy.</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;">
          <div style="background:#1e293b;border:2px solid #334155;border-radius:24px;padding:38px;display:flex;flex-direction:column;gap:20px;">
            <div style="font-size:28px;font-weight:700;color:#94a3b8;">Starter Studio</div>
            <div style="font-size:64px;font-weight:900;color:#ffffff;">$49/mo</div>
            <div style="font-size:24px;color:#cbd5e1;line-height:1.6;">• 300 exports / mo<br/>• 4 aspect ratios<br/>• Local cutout engine</div>
          </div>
          <div style="background:#1d4ed8;border:2px solid #60a5fa;border-radius:24px;padding:38px;display:flex;flex-direction:column;gap:20px;">
            <div style="font-size:28px;font-weight:700;color:#bfdbfe;">Growth Matrix</div>
            <div style="font-size:64px;font-weight:900;color:#ffffff;">$149/mo</div>
            <div style="font-size:24px;color:#eff6ff;line-height:1.6;">• Unlimited matrix runs<br/>• 6-language textFit<br/>• Attribution ZIP + CSV</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="padding:22px 44px;background:#38bdf8;color:#0f172a;border-radius:16px;font-size:28px;font-weight:800;">Start 14-Day Free Trial</div>
          <div style="font-size:20px;color:#94a3b8;">Cancel anytime · SOC2 compliant</div>
        </div>`,
      ),
    },
    {
      relPath: 'images/refs/ref-03-fitness-split-1080x1920.png',
      width: 1080,
      height: 1920,
      html: wrapDocument(
        1080,
        1920,
        `body { background: #18181b; color: #fafafa; padding: 170px 130px 280px 80px; display: flex; flex-direction: column; justify-content: space-between; }`,
        `<div style="display:flex;flex-direction:column;gap:24px;">
          <div style="padding:10px 22px;width:fit-content;background:#f97316;color:#ffffff;border-radius:999px;font-size:24px;font-weight:800;">HYDRATION + ELECTROLYTES</div>
          <div style="font-size:84px;font-weight:900;line-height:1.05;">Zero Sugar. Pure Recovery.</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;">
          <div style="background:#27272a;border:2px solid #ef4444;border-radius:20px;padding:34px;display:flex;flex-direction:column;gap:16px;">
            <div style="font-size:28px;font-weight:800;color:#fca5a5;">LEGACY DRINKS</div>
            <div style="font-size:26px;line-height:1.5;color:#d4d4d8;">34g added cane sugar<br/>Artificial dyes<br/>Mid-session crash</div>
          </div>
          <div style="background:#064e3b;border:2px solid #34d399;border-radius:20px;padding:34px;display:flex;flex-direction:column;gap:16px;">
            <div style="font-size:28px;font-weight:800;color:#6ee7b7;">VELVET HYDRATE</div>
            <div style="font-size:26px;line-height:1.5;color:#ecfdf5;">1,000mg sea sodium<br/>0g sugar · 10 cal<br/>Clean citrus finish</div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:20px;">
          <div style="padding:26px 46px;width:fit-content;background:#f97316;color:#ffffff;border-radius:16px;font-size:32px;font-weight:800;">Claim 20% Off Starter Pack</div>
          <div style="font-size:22px;color:#a1a1aa;">30-day money-back guarantee · Ships within 24h</div>
        </div>`,
      ),
    },
    {
      relPath: 'images/refs/ref-04-coffee-editorial-1080.png',
      width: 1080,
      height: 1080,
      html: wrapDocument(
        1080,
        1080,
        `body { background: #faf7f2; color: #1c1917; padding: 72px; display: flex; flex-direction: column; justify-content: space-between; }`,
        `<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #d6d3d1;padding-bottom:24px;">
          <div style="font-size:24px;font-weight:800;letter-spacing:3px;color:#0f766e;">ALTIPLANO ROASTERS</div>
          <div style="font-size:22px;font-weight:700;color:#78716c;">ISSUE 04 · HUILA</div>
        </div>
        <div style="display:flex;gap:42px;align-items:center;">
          <div style="flex:1;display:flex;flex-direction:column;gap:20px;">
            <div style="font-size:66px;font-weight:900;line-height:1.06;color:#1c1917;">High-Altitude Sweetness</div>
            <div style="font-size:27px;line-height:1.48;color:#44403c;">Hand-picked at 1,950 meters and small-batch roasted every Tuesday for vibrant blood orange clarity.</div>
          </div>
          <div style="width:320px;height:420px;background:#0f766e;border-radius:20px;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#ffffff;padding:28px;gap:14px;">
            <div style="font-size:24px;font-weight:700;letter-spacing:2px;">WHOLE BEAN</div>
            <div style="font-size:64px;font-weight:900;">250g</div>
            <div style="font-size:22px;color:#ccfbf1;">SCA SCORE 88.5</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="padding:18px 36px;background:#0f766e;color:#ffffff;border-radius:12px;font-size:26px;font-weight:700;">Subscribe &amp; Save · $19</div>
          <div style="font-size:20px;color:#78716c;">Free carbon-neutral delivery</div>
        </div>`,
      ),
    },
    {
      relPath: 'images/refs/ref-05-tech-spec-banner-1920x1080.png',
      width: 1920,
      height: 1080,
      html: wrapDocument(
        1920,
        1080,
        `body { background: #111827; color: #f9fafb; padding: 96px; display: flex; flex-direction: column; justify-content: space-between; }`,
        `<div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="padding:12px 26px;background:#0891b2;color:#ffffff;border-radius:999px;font-size:26px;font-weight:800;">HYBRID ANC AUDIO</div>
          <div style="font-size:26px;font-weight:700;color:#9ca3af;">AERO PODS PRO</div>
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:56px;align-items:center;">
          <div style="display:flex;flex-direction:column;gap:24px;">
            <div style="font-size:84px;font-weight:900;line-height:1.06;">Silence the Commute.</div>
            <div style="font-size:32px;line-height:1.45;color:#d1d5db;">48-hour battery life, dual-driver acoustic chamber, and -46dB adaptive noise cancellation.</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;">
            <div style="background:#1f2937;border:2px solid #374151;border-radius:20px;padding:32px;">
              <div style="font-size:52px;font-weight:900;color:#22d3ee;">48H</div>
              <div style="font-size:24px;color:#d1d5db;">Total Playback</div>
            </div>
            <div style="background:#1f2937;border:2px solid #374151;border-radius:20px;padding:32px;">
              <div style="font-size:52px;font-weight:900;color:#22d3ee;">-46dB</div>
              <div style="font-size:24px;color:#d1d5db;">Adaptive ANC</div>
            </div>
            <div style="background:#1f2937;border:2px solid #374151;border-radius:20px;padding:32px;">
              <div style="font-size:52px;font-weight:900;color:#22d3ee;">IPX5</div>
              <div style="font-size:24px;color:#d1d5db;">Sweat &amp; Rain</div>
            </div>
            <div style="background:#1f2937;border:2px solid #374151;border-radius:20px;padding:32px;">
              <div style="font-size:52px;font-weight:900;color:#22d3ee;">10 min</div>
              <div style="font-size:24px;color:#d1d5db;">Fast Charge = 5H</div>
            </div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="padding:22px 46px;background:#22d3ee;color:#0f172a;border-radius:16px;font-size:30px;font-weight:800;">Pre-Order Now · $129</div>
          <div style="font-size:22px;color:#9ca3af;">2-year warranty included · Ships worldwide</div>
        </div>`,
      ),
    },
  ];
}

/**
 * Reads width and height from a PNG file's IHDR chunk (bytes 16..23).
 * @param {string} filePath
 * @returns {{ width: number; height: number }}
 */
function readPngDimensions(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`Invalid PNG header: ${filePath}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

/**
 * Launches a single Chrome/Chromium browser using SeedStudio's standard discovery chain.
 * @returns {Promise<import('playwright-core').Browser>}
 */
async function launchGeneratorBrowser() {
  const chromePath = process.env.SEEDSTUDIO_CHROME_PATH?.trim() || process.env.DINGCARD_CHROME_PATH?.trim();
  if (chromePath) {
    try {
      return await chromium.launch({ executablePath: chromePath, headless: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`[generate-fixtures] SEEDSTUDIO_CHROME_PATH failed (${reason}), falling back to channel: chrome`);
    }
  }
  try {
    return await chromium.launch({ channel: 'chrome', headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

async function main() {
  const force = process.argv.includes('--force');
  const specs = [...subjectSpecs(), ...sceneSpecs(), ...refSpecs()];
  const pending = specs.filter((spec) => {
    if (force) return true;
    const target = path.join(FIXTURES_DIR, spec.relPath);
    return !existsSync(target) || statSync(target).size === 0;
  });

  if (pending.length === 0) {
    console.log(`[generate-fixtures] All ${specs.length} PNG fixtures already exist (pass --force to regenerate).`);
    return;
  }

  console.log(`[generate-fixtures] Rendering ${pending.length}/${specs.length} PNG fixtures via Chromium...`);
  const browser = await launchGeneratorBrowser();
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();

    for (const spec of pending) {
      const outPath = path.join(FIXTURES_DIR, spec.relPath);
      mkdirSync(path.dirname(outPath), { recursive: true });
      await page.setViewportSize({ width: spec.width, height: spec.height });
      await page.setContent(spec.html, { waitUntil: 'load' });
      await page.evaluate(() => globalThis.document.fonts.ready);
      await page.screenshot({ path: outPath, type: 'png' });
      const actual = readPngDimensions(outPath);
      if (actual.width !== spec.width || actual.height !== spec.height) {
        throw new Error(`Dimension mismatch for ${spec.relPath}: expected ${spec.width}x${spec.height}, got ${actual.width}x${actual.height}`);
      }
      console.log(`  ✓ ${spec.relPath} (${actual.width}x${actual.height})`);
    }
    await context.close();
  } finally {
    await browser.close();
  }

  console.log(`[generate-fixtures] Done. Verified ${specs.length} PNG assets.`);
}

await main();
