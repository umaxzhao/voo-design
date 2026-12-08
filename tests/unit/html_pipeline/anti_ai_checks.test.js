import { expect, it } from 'vitest';
import { runAntiAiChecks } from '../../../src/canvas/agent/html_pipeline/anti_ai_checks.js';
import { expandLucideIcons } from '../../../src/canvas/agent/html_pipeline/lucide.js';
import { scoreDocument } from '../../../scripts/design-bench/score.mjs';
import { formatReport } from '../../../scripts/design-bench/report.mjs';
it.each(['<h2>Welcome ✨</h2>', '<i data-lucide="sparkles"></i>', '<svg><path fill="red"/><path fill="blue"/></svg>', '<div><div class="bg-blue-100"><i data-lucide="home"></i></div><h2>Home</h2></div>'])('hard fails decoration: %s', html => {
  expect(runAntiAiChecks({ html }).hardFail).toBe(true);
});
it('penalizes verbose headings, paragraphs and filler subtitles', () => {
  const result = runAntiAiChecks({ html: '<h2>One two three four five six</h2><p>Everything you need at a glance</p><p>' + 'word '.repeat(21) + '</p>' });
  expect(result.hardFail).toBe(false);
  expect(result.verbosityPenalty).toBe(3);
});
it('flags middle-dot separator chains, external CSP-blocked image URLs, and cliché LLM persona or hype copy as soft penalties', () => {
  const result = runAntiAiChecks({ html: '<p>Brand · UI · Web · SVG</p><p>Quote by Elara Voss</p><p>We did not design a car.</p><img src="https://picsum.photos/800/600" alt="Hero" />' });
  expect(result.hardFail).toBe(false);
  expect(result.verbosityPenalty).toBe(4);
  expect(result.issues.map(i => i.problem)).toEqual([
    'Middle-dot separator chain reads as AI template copy',
    'AI cliché persona or formulaic hype copy',
    'AI cliché persona or formulaic hype copy',
    'External image URL blocked by offline CSP',
  ]);
});
it('accepts functional monochrome icons before and after expansion', () => {
  const html = '<button class="text-slate-600"><i data-lucide="search"></i>Search</button>';
  for (const source of [html, expandLucideIcons(html)]) expect(runAntiAiChecks({ html: source })).toMatchObject({ hardFail: false, verbosityPenalty: 0 });
});
it('flags external http(s) image URLs blocked by offline CSP', () => {
  const result = runAntiAiChecks({ html: '<div style="background-image: url(\'https://picsum.photos/1920/1080\')"></div><img src="https://picsum.photos/600/800" alt="Bar">' });
  expect(result.hardFail).toBe(false);
  expect(result.issues.filter(i => i.problem.includes('External image URL'))).toHaveLength(2);
});
it('carries decorative failures through scoring and reporting', async () => {
  const score = await scoreDocument({}, { lint: null, html: '<p>✨</p>' });
  expect(score.failed).toBe(true);
  expect(formatReport({ tasks: [] }, { tasks: [{ id: 'test', ...score }] })).toContain('anti-AI failed');
});

it('allows large viewBox/class-sized bespoke SVG artwork, charts, and non-icon-tile colored controls beside headings', () => {
  const posterAndDashboardHtml = [
    '<section><svg class="w-full h-full" viewBox="0 0 800 500"><circle cx="200" cy="200" r="140" fill="#E1251B"/><rect x="300" y="100" width="220" height="220" fill="#0A0A0A"/></svg></section>',
    '<header><h2>TERROIR</h2><button class="bg-amber-600"><i data-lucide="shopping-bag"></i></button></header>',
    '<section><h2>Tracks</h2><div style="background:#1A1A1A"><div><i data-lucide="play"></i> Track 01</div></div></section>',
    '<div><div style="background:#E1251B"><svg viewBox="0 0 200 200"><circle fill="#FFF"/><rect fill="#111"/></svg></div><h2>Brand Mark</h2></div>',
  ].join('');
  expect(runAntiAiChecks({ html: posterAndDashboardHtml })).toMatchObject({ hardFail: false });
});

it('preserves supplied checks but gives HTML precedence and normalizes missing checks', async () => {
  const antiAi = { hardFail: true, issues: ['decoration'], verbosityPenalty: 0 };
  expect((await scoreDocument({}, { lint: null, antiAi })).antiAi).toBe(antiAi);
  expect(await scoreDocument({}, { lint: null, antiAi, html: '<button>Create</button>' })).toMatchObject({ failed: false, antiAi: { hardFail: false } });
  for (const value of [undefined, null]) {
    expect(await scoreDocument({}, { lint: null, antiAi: value })).toMatchObject({ failed: false, antiAi: { hardFail: false, skipped: true, issues: [], verbosityPenalty: 0 } });
  }
});
