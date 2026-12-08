import { expect, it, vi } from 'vitest';
import { HtmlRenderer, compileArbitraryTailwind, viewportHeightForFrame } from '../../../src/canvas/agent/html_pipeline/render_html.js';

it('allows slow iframe loads up to eight seconds and still bounds stalled loads', async () => {
  vi.useFakeTimers();
  const doc = { body: { getBoundingClientRect() {} } };
  const iframe = { style: {}, setAttribute() {}, contentDocument: doc };
  const renderer = new HtmlRenderer({ document: { createElement: () => iframe, body: { append() {} } } });
  try {
    const loading = renderer.render('<p>Hello</p>', { width: 480, height: 320 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(iframe.onload).toBeTypeOf('function');
    iframe.onload();
    expect(await loading).toBe(doc);
    const stalled = renderer.render('', { width: 480, height: 320 });
    const rejection = expect(stalled).rejects.toThrow('HTML layout timed out');
    await vi.advanceTimersByTimeAsync(8000);
    await rejection;
    expect(iframe.onload).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('uses realistic browser fold height for scrollable web pages so 100vh / min-h-screen never creates 2400px heroes', () => {
  expect(viewportHeightForFrame({ width: 1440, height: 2400 })).toBe(900);
  expect(viewportHeightForFrame({ width: 390, height: 1600 })).toBe(844);
  expect(viewportHeightForFrame({ width: 1440, height: 960 })).toBe(960);
  expect(viewportHeightForFrame({ width: 1080, height: 1350 })).toBe(1350);
  expect(viewportHeightForFrame({ width: 1920, height: 1080 })).toBe(1080);
});

it('compiles fractional widths and responsive utilities while ignoring interactive hover/focus states', () => {
  const css = compileArbitraryTailwind(
    '<div class="hidden md:flex w-1/12 w-8/12 w-1/6 md:grid-cols-2 md:text-8xl lg:mt-0 hover:bg-[#1C1A17] focus:border-[#00B4D8]"></div>'
  );
  expect(css).toContain('@media (min-width:768px){.md\\:flex{display:flex}}');
  expect(css).toContain('width:8.333333%');
  expect(css).toContain('width:66.666667%');
  expect(css).toContain('width:16.666667%');
  expect(css).toContain('@media (min-width:768px){.md\\:grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}}');
  expect(css).toContain('@media (min-width:768px){.md\\:text-8xl{font-size:6rem;line-height:1}}');
  expect(css).toContain('@media (min-width:1024px){.lg\\:mt-0{margin-top:0rem}}');
  expect(css).not.toContain('#1C1A17');
  expect(css).not.toContain('#00B4D8');
});

it('compiles CJK-safe modern font stacks for font-serif, font-display, font-sans, and font-mono', () => {
  const css = compileArbitraryTailwind('<div class="font-serif font-display font-sans font-mono"></div>');
  expect(css).toContain('.font-serif{font-family:"Playfair Display","Noto Serif SC"');
  expect(css).toContain('.font-display{font-family:"Archivo Black","Source Han Sans CN"');
  expect(css).toContain('.font-sans{font-family:"Inter","Source Han Sans CN"');
  expect(css).toContain('.font-mono{font-family:"JetBrains Mono","IBM Plex Mono","Source Han Sans CN"');
});

it('statically compiles inline tailwind.config theme colors, fonts (with CJK fallback), shadows, borderRadius, border sides, and gray palette without JS execution', () => {
  const html = `
    <script>
      tailwind.config = {
        theme: {
          extend: {
            colors: {
              'pop-orange': '#E84D1E',
              'pop-yellow': '#F5C842',
              'pop-black': '#1A1A1A',
              brand: { DEFAULT: '#102030', 500: '#3366FF' }
            },
            fontFamily: {
              'headline': ['Archivo', 'sans-serif'],
              'label': ['Space Mono', 'monospace']
            },
            boxShadow: { 'pop': '6px 6px 0px 0px #1A1A1A' },
            borderRadius: { 'pop': '9999px' }
          }
        }
      }
    </script>
    <div class="bg-pop-orange text-pop-yellow border-b-4 border-pop-black bg-pop-black/80 bg-brand text-brand-500 font-headline font-label shadow-pop rounded-pop -mt-8 text-gray-500"></div>
  `;
  const css = compileArbitraryTailwind(html);
  expect(css).toContain('.bg-pop-orange{background-color:#E84D1E}');
  expect(css).toContain('.text-pop-yellow{color:#F5C842}');
  expect(css).toContain('.border-b-4{border-bottom-width:4px;border-bottom-style:solid}');
  expect(css).toContain('.border-pop-black{border-color:#1A1A1A}');
  expect(css).toContain('.bg-pop-black\\/80{background-color:rgba(26,26,26,0.8)}');
  expect(css).toContain('.bg-brand{background-color:#102030}');
  expect(css).toContain('.text-brand-500{color:#3366FF}');
  expect(css).toContain('.font-headline{font-family:"Archivo","Source Han Sans CN"');
  expect(css).toContain('.font-label{font-family:"Space Mono","Source Han Sans CN"');
  expect(css).toContain('.shadow-pop{box-shadow:6px 6px 0px 0px #1A1A1A}');
  expect(css).toContain('.rounded-pop{border-radius:9999px}');
  expect(css).toContain('.-mt-8{margin-top:-2rem}');
  expect(css).toContain('.text-gray-500{color:#6b7280}');
});

it('applies color-mix opacity when custom tailwind.config color tokens use CSS variables with /opacity modifiers', () => {
  const html = `
    <script>
      tailwind.config = {
        theme: { extend: { colors: { 'primary': 'var(--ds-colors-primary)', 'surface': 'var(--ds-colors-surface)' } } }
      }
    </script>
    <div class="bg-primary/10 border-primary/20 bg-surface/50"></div>
  `;
  const css = compileArbitraryTailwind(html);
  expect(css).toContain('.bg-primary\\/10{background-color:color-mix(in srgb, var(--ds-colors-primary) 10%, transparent)}');
  expect(css).toContain('.border-primary\\/20{border-color:color-mix(in srgb, var(--ds-colors-primary) 20%, transparent)}');
  expect(css).toContain('.bg-surface\\/50{background-color:color-mix(in srgb, var(--ds-colors-surface) 50%, transparent)}');
});

it('compiles z-index, rotate, and transform-origin utilities for layered Swiss posters', () => {
  const html = '<div class="z-0 z-10 z-20 -z-10 z-[99] rotate-90 -rotate-45 origin-top-right"></div>';
  const css = compileArbitraryTailwind(html);
  expect(css).toContain('.z-0{z-index:0}');
  expect(css).toContain('.z-10{z-index:10}');
  expect(css).toContain('.z-20{z-index:20}');
  expect(css).toContain('.-z-10{z-index:-10}');
  expect(css).toContain('.z-\\[99\\]{z-index:99}');
  expect(css).toContain('.rotate-90{transform:rotate(90deg)}');
  expect(css).toContain('.-rotate-45{transform:rotate(-45deg)}');
  expect(css).toContain('.origin-top-right{transform-origin:top right}');

  // Single quotes inside double-quoted class="" (e.g. font-['Instrument_Serif']) must not truncate following arbitrary tokens
  const quotedFontHtml = `<h1 class="font-['Instrument_Serif'] text-[140px] leading-[0.8] tracking-[-0.04em]">冰川脉冲</h1>`;
  const quotedCss = compileArbitraryTailwind(quotedFontHtml);
  expect(quotedCss).toContain('font-size:140px');
  expect(quotedCss).toContain('line-height:0.8');
  expect(quotedCss).toContain('letter-spacing:-0.04em');
});
