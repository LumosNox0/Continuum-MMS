import React, { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import { MATH_CONSTANTS, STDLIB_DOCS } from '@languages/core/stdlib';
import { defaultColorSpaceRegistry } from '@languages/core/colorSpaces';
import { FbmslVariant } from '@languages/core/types';
import { EMMET_CATALOG, EmmetCategory, expandEmmetAbbreviation } from '../editor/emmet';
import { MONO_FONT_OPTIONS } from '../platform/preferences';

const CopyCodeBlock: React.FC<{ title?: string; accent?: string; code: string }> = ({
  title,
  accent = 'text-[var(--text-secondary)]',
  code,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-editor)] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <span className={`text-[11px] font-medium ${accent}`}>{title ?? 'Example'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-[var(--status-success)]" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 font-mono-code text-[11px] leading-relaxed text-[var(--text-secondary)] overflow-x-auto">
        {code}
      </pre>
    </div>
  );
};

const SECTIONS = [
  { id: 'msls-vs-mslc', label: '01 MSLS vs MSLC' },
  { id: 'syntax', label: '02 Syntax' },
  { id: 'expr-rules', label: '03 Multiplication & Precedence' },
  { id: 'render-config', label: '04 Config & Colour' },
  { id: 'post-processing', label: '05 Post-Processing & ASCII' },
  { id: 'advanced-io', label: '06 Piecewise, Buffers & Live I/O' },
  { id: 'tips', label: '07 Tips & Recipes' },
  { id: 'diagnostics', label: '08 Diagnostics' },
  { id: 'stdlib', label: '09 Stdlib' },
  { id: 'emmet', label: '10 Emmet' },
  { id: 'extended-features', label: '11 Extended' },
  { id: 'ligatures', label: '12 Ligatures' },
];

const LIGATURE_OPERATORS = [
  { seq: '=>', role: 'MSLC output statement', example: '=> rgb(r, g, b)' },
  { seq: '|>', role: 'Pipe operator (MSLS & MSLC)', example: 'in |> blur(2) |> dither(4)' },
  { seq: '==  !=', role: 'Equality & inequality', example: 'if k % 2 != 0 then ...' },
  { seq: '<=  >=', role: 'Relational comparisons', example: 'u >= 0.25 && u <= 0.75' },
  { seq: '&&  ||', role: 'Short-circuit logical operators', example: 'abs(x) > 0.01 && r > 0.05' },
  { seq: '**', role: 'Exponentiation (power alias of ^)', example: 'r ** 2.0' },
  { seq: '..', role: 'Parameter & dictionary ranges', example: '@freq=6.0[1.0..20.0:0.25]' },
  { seq: '//  /*  */  ;;', role: 'Line & block comment delimiters', example: ';; MSLC note' },
];

const LIGATURE_SAMPLE_SNIPPET = `@init
;; Ligatures only change display — source stays plain ASCII
@speed=1.5[0.2..4.0:0.1]

@process
ok = (abs(x) > 0.01 && r <= 0.85) || y >= 0.25
val = ok && (floor(t) != 0 || x == 0) ? r ** 2.0 : 0.0
=> val |> sin |> abs`;

const TIPS_RECIPES = [
  {
    title: 'Seamless Looping Animation',
    note: 'Multiply time by TAU so phase wraps cleanly across a whole number of cycles.',
    code: `// Loops seamlessly every 1.0 second (increase cycles for faster motion)
let phase = t * TAU * 1.0;
let pulse = 0.5 + 0.5 * sin(r * 12.0 - phase);`,
  },
  {
    title: 'Organic Domain Warping (FBM)',
    note: 'Feed one FBM call into the coordinates of a second FBM call for fluid marbling.',
    code: `let warp_x = fbm(x * 2.5 + t * 0.2, y * 2.5, 4);
let warp_y = fbm(x * 2.5, y * 2.5 - t * 0.2, 4);
let n = fbm(x * 3.0 + warp_x * 1.4, y * 3.0 + warp_y * 1.4, 5);`,
  },
  {
    title: 'Soft Anti-Aliased Masks',
    note: 'Prefer smoothstep() over hard step() thresholds to eliminate jagged edges.',
    code: `// Soft disc mask with feathered edge from r=0.68 to r=0.72
let disc = 1.0 - smoothstep(0.68, 0.72, r);
R(x, y, t) = mix(0.05, 0.92, disc);`,
  },
  {
    title: 'Clean FM Audio Synthesis',
    note: 'Decay modulation index faster than amplitude envelope for natural percussive timbre.',
    code: `let mod = sin(TAU * carrier * ratio * t) * index * exp(-t * 3.2);
let e = env(t, 0.006, 0.3, 0.2, 0.6, dur);
output tanh(sin(TAU * carrier * t + mod) * 1.2) * e * 0.8;`,
  },
  {
    title: 'Polar Parametric Curve Trick',
    note: 'Use polar(radius, angle) with s in [0, TAU] for closed roses, loops, and spirals.',
    code: `// Five-petal rotating rose in MSLC
@process
rad=cos(5.0*s)*0.86
=> polar(rad,s+t*0.35)`,
  },
  {
    title: 'Exact-Length Video / Frame Export',
    note: 'Declare frames instead of duration when frame-accurate loops matter (never both!).',
    code: `init {
  identity {
    colorspace: HSV;
    fps: 24;
    resolution: 384x384;
    frames: 120; // exactly 5.0 s at 24 fps
  }
}`,
  },
  {
    title: 'If / Then / Else & Bounded Loops (with break / continue)',
    note: 'Omit t for static visuals. Loops are capped at 256 iterations on both CPU and GPU and support break / continue.',
    code: `let acc = 0.0;
for k = 1 to 12 step 1 {
  if k % 2 == 0 then continue;
  if acc > 1.2 then break;
  acc = acc + sin(r * k * 4.0) / k;
}
output rgb(acc * 0.6, acc * 0.4, 0.25 + r * 0.3);`,
  },
  {
    title: 'Named Color Palettes & Local Arrays',
    note: 'Declare reusable palettes in init / @init and sample them with palette(name, t). Arrays hold 1–32 floats with safe clamped indexing.',
    code: `init {
  palette sunset {
    0.0: "#120c28";
    0.5: "#e64966";
    1.0: "#ffe4a1";
  }
}
// Inside process.execute:
let weights = [0.25, 0.5, 0.85, 1.0];
let idx = floor(u * weights.length);
let pos = vec2(x, y);
output palette(sunset, fract(pos.len * weights[idx] + t * 0.2));`,
  },
  {
    title: 'Short-Circuit Guards & Vector Feedback Trails',
    note: 'Frame history (prev_frame / prev_frame_uv) is built in for trails and echoes. Combine with short-circuit && / || and ternary expressions for safe math.',
    code: `let safeRatio = (abs(x) > 0.01 && r > 0.05) ? (y / x) : 0.0;
let prev = prev_frame_uv(u, v);
let fade = 0.92 * prev.r;
let dot = smoothstep(0.08, 0.02, hypot(x - cos(t) * 0.5, y - sin(t) * 0.5));
output rgb(max(dot, fade), fade * 0.8, 0.08 + abs(safeRatio) * 0.05);`,
  },
];

const DIAGNOSTICS_REF = [
  {
    code: 'FBMSL_IMPLICIT_MULTIPLICATION',
    cause: 'Adjacent terms without an explicit multiplication operator (e.g. 2x, xy, xyt, (x + y)t).',
    fix: 'Insert explicit * between factors: 2 * x, x * y, (x + y) * t.',
  },
  {
    code: 'FBMSL_OUTPUT_LENGTH_CONFLICT',
    cause: 'Both duration/dur and frames/frame_count are declared in the same program.',
    fix: 'Keep only one length specifier so total output length is unambiguous.',
  },
  {
    code: 'MSLC_PARAGRAPH_ORDER',
    cause: 'MSLC paragraphs appear out of the required @init -> @dictionary -> @process -> @post -> @render order.',
    fix: 'Reorder paragraphs strictly: @init, optional @dictionary, @process, optional @post, then @render.',
  },
  {
    code: 'MSLC_DUPLICATE_PARAGRAPH',
    cause: 'More than one @init, @process, @post, or @render paragraph in an .mslc file.',
    fix: 'Merge entries into a single paragraph per stage.',
  },
  {
    code: 'MSLC_MSLS_BLOCK_SYNTAX',
    cause: 'MSLS block syntax such as identity { ... } or functions { ... } used inside .mslc.',
    fix: 'Use compact MSLC paragraph directives or switch to an .msls file.',
  },
  {
    code: 'MSLS_MSLC_SYNTAX',
    cause: 'Compact @ or # directive used at top level inside an .msls file.',
    fix: 'Use init { ... }, process { ... }, post { ... }, and render { ... } blocks in .msls.',
  },
  {
    code: 'FBMSL_INLINE_FN_ORDER',
    cause: 'An inline function is called before the line where it is declared.',
    fix: 'Move the inline declaration above its first use, or place it in MSLS process { functions { ... } }.',
  },
  {
    code: 'FBMSL_FN_RECURSION',
    cause: 'A user function calls itself directly or indirectly.',
    fix: 'Unroll the calculation into finite sequential let steps or composition lines.',
  },
  {
    code: 'FBMSL_UNDEFINED_SYMBOL',
    cause: 'Identifier is not a built-in coordinate, channel, parameter, uniform, variable, or sample binding.',
    fix: 'Check spelling, declare with let/define, or verify explicit * multiplication.',
  },
  {
    code: 'MSLS_CHANNEL_COUNT / MSLC_CHANNEL_COUNT',
    cause: 'Custom channel alias list does not match the active colour space arity (e.g. 3 for RGB, 4 for RGBA).',
    fix: 'Supply exactly one variable name per component of the selected colour space.',
  },
  {
    code: 'FBMSL_UNKNOWN_COLORSPACE',
    cause: 'Unregistered colour space identifier.',
    fix: 'Use RGB, RGBA, HSV, HSL, YUV, CMYK, HEX, or GRAY (or register a custom space in ColorSpaceRegistry).',
  },
  {
    code: 'FBMSL_BREAK_OUTSIDE_LOOP / FBMSL_CONTINUE_OUTSIDE_LOOP',
    cause: 'break or continue used outside a for, loop, or repeat block.',
    fix: 'Move the control statement inside a bounded loop body.',
  },
  {
    code: 'FBMSL_ARRAY_SIZE / FBMSL_ARRAY_RAGGED',
    cause: 'Array literal is empty, exceeds element limits, or has uneven nested row lengths.',
    fix: 'Keep arrays within 1–32 elements per literal and ensure every row in a 2D array has the same column count.',
  },
  {
    code: 'FBMSL_UNKNOWN_MEMBER',
    cause: 'Member access uses an unsupported property name.',
    fix: 'Use .x/.y/.z/.w/.r/.g/.b/.a/.len/.length.',
  },
  {
    code: 'FBMSL_UNKNOWN_PALETTE / FBMSL_EMPTY_PALETTE',
    cause: 'palette(name, t) references an undeclared palette or a palette with no color stops.',
    fix: 'Declare the palette inside init / @init with at least one stop (e.g. 0.0: "#120c28").',
  },
  {
    code: 'FBMSL_UNKNOWN_BUFFER / FBMSL_DUPLICATE_BUFFER',
    cause: 'sample_buf / sample_buf_uv references an undeclared buffer, or two buffer blocks share a name.',
    fix: 'Declare each buffer pass once in process / @process before sampling it.',
  },
  {
    code: 'FBMSL_UNKNOWN_POST_CHANNEL',
    cause: 'A post stage channels / ch filter lists a channel absent from the active colour space.',
    fix: 'Use active component names for the declared colour space (e.g. R,G,B or H,S,V).',
  },
  {
    code: 'FBMSL_PW_CLOSE / FBMSL_PW_LBRACE / FBMSL_PW_UNCLOSED',
    cause: 'Malformed piecewise / pw / when selector parentheses or branch braces.',
    fix: 'Match (...) and { ... } around branch conditions, e.g. piecewise(t) { < 2.0 : a; else : b; }.',
  },
  {
    code: 'MSLS_BAD_RESOLUTION / MSLS_UNKNOWN_INIT_DIRECTIVE / MSLS_UNKNOWN_RENDER_MODE',
    cause: 'Invalid WxH resolution, unrecognized init directive, or unknown render mode.',
    fix: 'Use positive WxH dimensions (e.g. 1920x1080) and mode: visual | audio | av | curve.',
  },
  {
    code: 'FBMSL_PACK_NOT_INSTALLED / FBMSL_INVALID_EXTENSION',
    cause: 'Program references an uninstalled optional pack or opens an unsupported file extension.',
    fix: 'Install the required pack or save with a .msls / .mslc extension.',
  },
  {
    code: 'CONVERT_FN_HOISTING / CONVERT_COMMENTS_LOSSY',
    cause: 'Emitted during explicit .msls <-> .mslc conversion.',
    fix: 'Review the generated copy—hoisted functions become ordered inline definitions and comment anchors may shift.',
  },
];

export const DocsView: React.FC<{ samplesAvailable?: boolean }> = ({ samplesAvailable = true }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [emmetQuery, setEmmetQuery] = useState('');
  const [emmetCategory, setEmmetCategory] = useState<'All' | EmmetCategory>('All');
  const [emmetVariant, setEmmetVariant] = useState<FbmslVariant>('msls');
  const [selectedEmmetAbbr, setSelectedEmmetAbbr] = useState<string>('vis');
  const [ligaturePreviewOn, setLigaturePreviewOn] = useState<boolean>(true);
  const ligatureFonts = useMemo(() => MONO_FONT_OPTIONS.filter((f) => f.id !== 'theme'), []);
  const [ligatureFontId, setLigatureFontId] = useState<string>(ligatureFonts[0]?.id ?? 'jetbrains-mono');
  const selectedLigatureFont =
    ligatureFonts.find((f) => f.id === ligatureFontId) ?? ligatureFonts[0];

  const categories = ['All', 'Trigonometry', 'Algebra', 'Vector', 'Shaping', 'SDF', 'Synthesis', 'Noise', 'Palette', 'Post', 'Output'];
  const emmetCategories: Array<'All' | EmmetCategory> = ['All', 'Boilerplate', 'Blocks', 'Output', 'DSP & SDF'];
  const colorSpaces = defaultColorSpaceRegistry.list();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STDLIB_DOCS.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.signature.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  const filteredEmmet = useMemo(() => {
    const q = emmetQuery.trim().toLowerCase();
    return EMMET_CATALOG.filter((item) => {
      if (emmetCategory !== 'All' && item.category !== emmetCategory) return false;
      if (!q) return true;
      return (
        item.abbr.toLowerCase().includes(q) ||
        (item.aliases ?? []).some((a) => a.toLowerCase().includes(q)) ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.syntaxExample.toLowerCase().includes(q)
      );
    });
  }, [emmetQuery, emmetCategory]);

  const previewExpansion = useMemo(
    () =>
      expandEmmetAbbreviation(selectedEmmetAbbr, emmetVariant) ??
      expandEmmetAbbreviation('vis', emmetVariant),
    [selectedEmmetAbbr, emmetVariant]
  );

  return (
    <div className="h-full overflow-auto continuum-scroll-gutter bg-[var(--bg-canvas)] p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-12">
        {!samplesAvailable && (
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
            Optional <strong>Sample Media Library</strong> is not installed in this app folder. Re-run Setup and enable <em>Sample Media Library</em> to install built-in curves, images, sounds, and videos.
          </div>
        )}
        {/* Header + quick jump nav */}
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
              FBMSL Language Reference
            </h1>
            <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-3xl leading-relaxed">
              Function-Based Media Synthesis Language (FBMSL) shares one mathematical semantic foundation
              across two first-class variants: modular block-based <strong className="text-[var(--syntax-keyword)]">MSLS (.msls)</strong>{' '}
              and strict paragraph-ordered <strong className="text-[var(--syntax-directive)]">MSLC (.mslc)</strong>.
            </p>
          </div>
          <nav className="flex flex-wrap gap-1.5 border-y border-[var(--border-subtle)] py-2.5">
            {SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="px-2.5 py-1 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                {s.label}
              </a>
            ))}
          </nav>
        </div>

        {/* 01. MSLS vs MSLC */}
        <section id="msls-vs-mslc" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">01. MSLS vs. MSLC — Structural Differences</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            MSLS and MSLC share identical math semantics, explicit multiplication rules, colour spaces, and runtime
            execution—but they are intentionally different authoring languages. Opening <code className="font-mono-code text-[var(--text-secondary)]">.msls</code>{' '}
            always uses the MSLS parser; opening <code className="font-mono-code text-[var(--text-secondary)]">.mslc</code> always uses the MSLC parser.
            Use <strong>Convert</strong> in the editor bar to explicitly create a copy in the other variant with fidelity notices.
          </p>

          <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Feature</th>
                  <th className="py-2.5 px-4 font-medium">MSLS (.msls) — Standard</th>
                  <th className="py-2.5 px-4 font-medium">MSLC (.mslc) — Compact</th>
                </tr>
              </thead>
              <tbody className="font-mono-code divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Top-level layout</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">init {'{...}'} · process {'{...}'} · post {'{...}'} · render {'{...}'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">@init → @dictionary → @process → @post → @render (fixed order)</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Program name</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">program Name &quot;Title&quot;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">#Name &quot;Title&quot;</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Identity & timing</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">identity {'{ colorspace: HSV; fps: 60; resolution: 256x256; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">cs=HSV fps=60 res=256x256</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Length (exclusive)</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">duration: 2.5;  <em>or</em>  frames: 150;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">dur=2.5  <em>or</em>  frames=150</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Offsets</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">frame_offset / time_offset / x_offset / y_offset</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">off=frame,time,x,y</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Custom channels</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">define {'{ luma = Y; chroma_u = U; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">map=luma,chroma_u,chroma_v</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Palettes</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">palette p {'{ 0.0: "#120c28"; 1.0: "#ffe4a1"; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">palette p=(0.0:&quot;#120c28&quot;, 1.0:&quot;#ffe4a1&quot;)</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Interactive params</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">param freq = 6 in [1, 20] step 0.2;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">@freq=6[1..20:0.2]</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Plugins & samples</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">plugins {'{ use a as b; }'} · samples {'{ s = &quot;sample:...&quot;; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">use a as b · load s=&quot;sample:...&quot;</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Function scope</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">functions {'{ fn f(x) = ...; }'} (hoisted) + inline</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">f(x)=... (strictly ordered inline)</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Dictionary objects</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">dictionary {'{ object sun { active: 0..10; pos: [0,0,0]; } }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">@dictionary · object sun{'{active:0..10; pos:[0,0,0]}'}</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Layers &amp; masks</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">layer fg blend: add opacity: 0.9 mask: m {'{...}'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">layer fg blend=add opacity=0.9 mask=m{'{...}'}</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Buffers &amp; masks</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">buffer trail {'{...}'} · mask m = expr;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">buffer trail{'{...}'} · mask m=expr</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Post-processing</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">post {'{ layer fg { stage s { out = ...; } } }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">@post · stage s layer=fg blend {'{ out=... }'}</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Output statement</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">output expr;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">=&gt; expr</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Render stage</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">render {'{ mode: visual; format: png; disp: fft; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">out=visual fmt=png clamp=on · disp: fft</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Hex colour literals</td>
                  <td className="py-2 px-4 text-[var(--text-secondary)]">0xRRGGBB (with hex(0xff8000))</td>
                  <td className="py-2 px-4 text-[var(--text-secondary)]">0xRRGGBB (with hex(0xff8000))</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Comments</td>
                  <td className="py-2 px-4 text-[var(--text-secondary)]">// line · /* block */</td>
                  <td className="py-2 px-4 text-[var(--text-secondary)]">// line · ;; line · /* block */</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <CopyCodeBlock
              title="Equivalent Program — MSLS (.msls)"
              accent="text-[var(--syntax-keyword)]"
              code={`program PulseWave "Radial Pulse"

init {
  identity {
    colorspace: HSV;
    fps: 30;
    resolution: 256x256;
    frames: 60;
  }
  define {
    param freq = 8.0 in [2.0, 20.0] step 0.5;
  }
}

process {
  functions {
    fn wave(d, time) = sin(d * freq - time * TAU);
  }
  execute {
    let w = wave(r, t) * 0.5 + 0.5;
    H(x, y, t) = fract(0.55 + w * 0.18);
    S(x, y, t) = 0.72;
    V(x, y, t) = 0.15 + 0.8 * w;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`}
            />
            <CopyCodeBlock
              title="Equivalent Program — MSLC (.mslc)"
              accent="text-[var(--syntax-directive)]"
              code={`@init
;; Exact same mathematical synthesis in compact form
#PulseWave "Radial Pulse"
cs=HSV fps=30 res=256x256 frames=60
@freq=8.0[2.0..20.0:0.5]

@process
wave(d,time)=sin(d*freq-time*TAU)
w=wave(r,t)*0.5+0.5
H(x,y,t)=fract(0.55+w*0.18)
S(x,y,t)=0.72
V(x,y,t)=0.15+0.8*w

@render
out=visual fmt=png clamp=on`}
            />
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-3 text-xs text-[var(--text-secondary)] space-y-2">
            <div>
              <strong className="text-[var(--text-primary)]">When to choose which:</strong> Use <strong>MSLS</strong> for
              structured, multi-function programs with clear sections, reusable hoisted helpers, and readability.
              Use <strong>MSLC</strong> for terse sketches, live experiments, and strict top-to-bottom linear scripts
              where paragraph order (<code className="font-mono-code text-[var(--text-secondary)]">@init → @process → @post → @render</code>) is enforced.
            </div>
            <div>
              <strong className="text-[var(--text-primary)]">Optional <code className="font-mono-code">fast_math</code> render flag:</strong>{' '}
              Add <code className="font-mono-code text-[var(--syntax-keyword)]">fast_math: true;</code> inside MSLS{' '}
              <code className="font-mono-code">render {'{ ... }'}</code> (or <code className="font-mono-code text-[var(--syntax-directive)]">fast_math=on</code>{' '}
              in MSLC <code className="font-mono-code">@render</code>) to emit raw hardware <code className="font-mono-code">/</code>,{' '}
              <code className="font-mono-code">mod</code>, <code className="font-mono-code">pow</code>, <code className="font-mono-code">sqrt</code>,{' '}
              <code className="font-mono-code">log</code>, and <code className="font-mono-code">exp</code> without safety guards when you know your inputs are valid.
              By default, the compiler automatically hoists pure functions, drops guards proven safe by range analysis, emits native integer{' '}
              <code className="font-mono-code">for</code> loops, uses native booleans, removes constant in-bounds array clamps, and fuses consecutive pointwise{' '}
              <code className="font-mono-code">post</code> stages into a single GPU pass.
            </div>
          </div>
        </section>

        {/* 02. Syntax Guide & Built-in Variables */}
        <section id="syntax" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">02. Built-In Variables, Constants & Syntax Essentials</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Domain</th>
                    <th className="py-2 px-3 font-medium">Variables</th>
                    <th className="py-2 px-3 font-medium">Range / Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Visual</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">x, y</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Isotropic centered coords: shorter axis in [-1, 1], longer expands (+ offsets)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Visual</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">u, v</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Normalized coords in [0, 1]</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Visual</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">r, theta</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Polar hypot(x, y) &amp; atan2(y, x)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Audio</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">t, i, sr, dur</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Time (s), sample index, sample rate, duration</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Audiovisual</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">x, y, r, t, i, sr, dur</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Channels drive GPU visuals; <code className="font-mono-code text-[var(--text-secondary)]">output</code> / <code className="font-mono-code text-[var(--text-secondary)]">=&gt;</code> drives synced audio</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Curve</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">u, s</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">u ∈ [0, 1], s ∈ [0, 2π]</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Audio-Reactive</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">rms, bass, mid, high</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Live amplitude &amp; frequency band envelopes in [0, 1]</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Image Input</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">has_img</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">1.0 when an input image is loaded for <code className="font-mono-code">sample_img(u, v)</code>, else 0.0</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">Post Stage</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">in, orig, sig</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Previous stage buffer (<code className="font-mono-code">in</code>), pre-post buffer (<code className="font-mono-code">orig</code>), and audio signal (<code className="font-mono-code">sig</code>)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">All</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--text-secondary)]"><span className="text-[var(--syntax-keyword)]">t, time, frame</span></td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">Elapsed seconds (+ time_offset) &amp; frame index</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="space-y-4">
              <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="py-2 px-3 font-medium">Constant</th>
                      <th className="py-2 px-3 font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono-code divide-y divide-[var(--border-subtle)]">
                    {Object.entries(MATH_CONSTANTS).map(([name, value]) => (
                      <tr key={name}>
                        <td className="py-1.5 px-3 text-[var(--syntax-type)]">{name}</td>
                        <td className="py-1.5 px-3 text-[var(--text-secondary)] tabular-nums">{value.toFixed(10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-editor)] p-3 text-xs space-y-1.5">
                <div className="font-medium text-[var(--text-primary)]">Output Constructors</div>
                <div className="font-mono-code text-[11px] text-[var(--syntax-builtin)] leading-relaxed">
                  rgb(r, g, b) · rgba(r, g, b, a) · hsl(h, s, l) · hsv(h, s, v) · yuv(y, u, v) · cmyk(c, m, y, k) · hex(0xff8000) · gray(v) · vec2(x, y) · vec3(x, y, z) · polar(r, ang) · palette(name, t) · audio_view(u, v, style?)
                </div>
                <div className="text-[var(--text-secondary)]">
                  Numeric literals also accept packed hex integers (<code className="font-mono-code text-[var(--text-secondary)]">0xRRGGBB</code>).
                  In visual mode assign channels directly (<code className="font-mono-code text-[var(--text-secondary)]">R = ...</code>) or use <code className="font-mono-code text-[var(--text-secondary)]">output</code> / <code className="font-mono-code text-[var(--text-secondary)]">=&gt;</code>.
                  For synchronized audiovisual files, set <code className="font-mono-code text-[var(--text-secondary)]">mode: av;</code> (MSLS) or <code className="font-mono-code text-[var(--text-secondary)]">out=av</code> (MSLC), assign visual channels, and emit the audio signal via <code className="font-mono-code text-[var(--text-secondary)]">output</code> / <code className="font-mono-code text-[var(--text-secondary)]">=&gt;</code>.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 03. Explicit Multiplication, Precedence & Ordered Composition */}
        <section id="expr-rules" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">03. Explicit Multiplication, Precedence & Ordered Composition</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            Multiplication must <strong>always</strong> use the explicit <code className="font-mono-code text-[var(--text-secondary)]">*</code> operator
            in both MSLS and MSLC. Adjacent tokens are never inferred as multiplication.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Rejected</th>
                    <th className="py-2 px-3 font-medium">Write Instead</th>
                  </tr>
                </thead>
                <tbody className="font-mono-code divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-1.5 px-3 text-[var(--status-danger)]">2x</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">2 * x</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[var(--status-danger)]">xy / xyt</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">x * y / x * y * t</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[var(--status-danger)]">(x + y)t</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">(x + y) * t</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[var(--status-danger)]">2(x + 1)</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">2 * (x + 1)</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[var(--status-danger)]">(x + 1)(y + 1)</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">(x + 1) * (y + 1)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Precedence (high → low)</th>
                    <th className="py-2 px-3 font-medium">Operators</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <td className="py-1.5 px-3">Power (right-assoc)</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-directive)]">^  **</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3">Unary</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)]">-  +  !</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3">Multiplicative</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)]">*  /  %</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3">Additive</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)]">+  -</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3">Comparison</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)]">&lt;  &lt;=  &gt;  &gt;=  ==  !=</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3">Logical / Ternary</td>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)]">&amp;&amp;  ||  cond ? a : b</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <CopyCodeBlock
            title="Ordered Expression Composition (strict sequential accumulator — never reordered)"
            code={`R(x, y, t) = { x, y, t;
  x ^ 2 - sin(y);     // seed value
  + x * y * t;        // acc = acc + (x * y * t)
  * (x + y) / (t + 1) // acc = acc * ((x + y) / (t + 1))
};`}
          />
        </section>

        {/* 04. Source-Code Rendering Configuration & Colour Spaces */}
        <section id="render-config" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">04. Source-Code Rendering Configuration & Colour Spaces</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            Dimensions (<code className="font-mono-code text-[var(--text-secondary)]">resolution</code> / <code className="font-mono-code text-[var(--text-secondary)]">res</code>),
            sampling rate (<code className="font-mono-code text-[var(--text-secondary)]">fps</code>), offsets (<code className="font-mono-code text-[var(--text-secondary)]">x_offset</code>,{' '}
            <code className="font-mono-code text-[var(--text-secondary)]">y_offset</code>, <code className="font-mono-code text-[var(--text-secondary)]">time_offset</code>,{' '}
            <code className="font-mono-code text-[var(--text-secondary)]">frame_offset</code>), and output length (<code className="font-mono-code text-[var(--text-secondary)]">duration</code>{' '}
            <em>or</em> <code className="font-mono-code text-[var(--text-secondary)]">frames</code>, never both) live strictly in source code.
            Fullscreen presentation scales output to fill the viewport while preserving aspect ratio and never alters rendered dimensions.
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Omitting the <code className="font-mono-code text-[var(--text-secondary)]">init</code> block defaults to{' '}
            <code className="font-mono-code text-[var(--syntax-type)]">RGB</code> with channels{' '}
            <code className="font-mono-code text-[var(--syntax-keyword)]">R, G, B</code>. Selecting another colour space binds its canonical names unless you override them.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 border-t border-[var(--border-subtle)] pt-4 text-xs">
            {colorSpaces.map((cs) => (
              <div key={cs.id} className="space-y-0.5">
                <div className="font-mono-code text-[var(--syntax-type)] font-medium">{cs.id}</div>
                <div className="text-[var(--text-secondary)]">{cs.label}</div>
                <div className="font-mono-code text-[11px] text-[var(--syntax-keyword)]">
                  Default: {cs.defaultChannels.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 05. Post-Processing, Kernels, Masks, ASCII & Audio DSP */}
        <section id="post-processing" className="space-y-6 scroll-mt-6">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              05. Post-Processing, Kernels, Masks, ASCII &amp; Audio DSP
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
              The optional <code className="font-mono-code text-[var(--syntax-keyword)]">post {'{ ... }'}</code> (MSLS) or{' '}
              <code className="font-mono-code text-[var(--syntax-directive)]">@post</code> (MSLC) stage runs after{' '}
              <code className="font-mono-code">process</code> on the rendered visual buffer, the synthesized audio buffer, or both in A/V programs.
              Stages execute sequentially: <code className="font-mono-code text-[var(--syntax-keyword)]">in</code> reads the previous stage&apos;s visual output,{' '}
              <code className="font-mono-code text-[var(--syntax-keyword)]">orig</code> reads the untouched pre-post render, and{' '}
              <code className="font-mono-code text-[var(--syntax-keyword)]">sig</code> reads the current audio buffer.
              Shared <code className="font-mono-code">mask</code> declarations work inside both <code className="font-mono-code">process</code> and <code className="font-mono-code">post</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <CopyCodeBlock
              title="Post Syntax — MSLS (.msls)"
              accent="text-[var(--syntax-keyword)]"
              code={`post {
  kernel edge_k = k_laplacian();
  mask lum = luma(in);
  // inverted cutout mask
  mask glyph = ascii_mask("dense", lum, 0.04, 1.0);

  stage sharpen_edges mask edge_mag(orig) channels R,G,B blend {
    let e = convolve_luma(orig, edge_k, "mirror");
    out = clamp(in + rgb(e, e, e) * 0.25, 0.0, 1.0);
  }

  stage ascii_cutout isolate {
    out = mix(in * 1.25, rgb(0.03, 0.04, 0.07), glyph);
  }

  stage warm_audio blend {
    out = limiter(lowpass(sig, 4200), 0.85);
  }
}`}
            />
            <CopyCodeBlock
              title="Post Syntax — MSLC (.mslc)"
              accent="text-[var(--syntax-directive)]"
              code={`@post
kernel soft_k=k_gauss(3,1.2)
mask lum=luma(in)
mask glyph_n=ascii_mask("blocks",lum,cell_px,0.0)
mask glyph_i=ascii_mask("blocks",lum,cell_px,1.0)
stage glow ch=R,G,B blend {
  b=convolve(in,soft_k,"clamp")
  out=in+b*0.35
}
stage ascii_split blend {
  g=u>0.5 ? glyph_i : glyph_n
  out=mix(rgb(0.04,0.06,0.09),in*1.4,g)
}
stage echo blend {
  out=delay_echo(sig,0.18,0.38,0.25)
}`}
            />
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-3 font-medium">Stage Modifier / Binding</th>
                  <th className="py-2 px-3 font-medium">Syntax</th>
                  <th className="py-2 px-3 font-medium">Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Named mask</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">mask m = expr</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Defines a reusable scalar mask (also valid in <code className="font-mono-code">process</code> to export into <code className="font-mono-code">post</code>).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Named kernel</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">kernel k = expr</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Stores a constant 1D or 2D convolution kernel (from literals or <code className="font-mono-code">k_*</code> generators).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Stage mask</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">stage s mask expr {'{...}'}</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Attaches a mask expression controlling where the stage applies.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Blend vs Isolate</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">blend · isolate</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]"><code className="font-mono-code">blend</code> mixes stage output with <code className="font-mono-code">in</code> using the mask; <code className="font-mono-code">isolate</code> multiplies/gates output by the mask directly.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Channel filter</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">channels R,G · ch=R,G</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Restricts stage writes to selected active colour-space components.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Edge modes</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-directive)]">&quot;clamp&quot; · &quot;wrap&quot; · &quot;mirror&quot; · &quot;zero&quot;</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Boundary sampling policy passed as the optional 3rd argument to <code className="font-mono-code">convolve*</code>.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
                Kernel Generators
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_box(size)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Normalized <code className="font-mono-code">size×size</code> box blur kernel.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_gauss(radius, sigma?)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Normalized 1D separable Gaussian kernel.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_gauss2d(radius, sigma?)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Normalized 2D Gaussian kernel.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_motion(length, angle)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Directional motion-blur kernel (radians).</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_sobel_x() · k_sobel_y()</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">3×3 horizontal and vertical gradient kernels.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_laplacian()</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">3×3 isotropic edge-detection kernel.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_sharpen(amount?)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">3×3 unsharp-style sharpening kernel (default 1.0).</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">k_emboss()</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">3×3 directional relief/emboss kernel.</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
                Array &amp; Kernel Math Helpers
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">norm(arr)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Normalizes array by sum (or abs-sum if zero-sum).</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">sum(arr) · mean(arr)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Total sum and arithmetic mean of all elements.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">min_val(arr) · max_val(arr)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Minimum and maximum element values.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">dot(a, b)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Dot product of two equal-shape arrays.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">transpose(mat)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Swaps rows and columns of a 1D/2D array.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">outer(a, b)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Outer product turning two 1D arrays into a 2D kernel.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">flatten(arr)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Flattens a 2D array into a 1D row-major array.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">rows(a) · cols(a) · len(a)</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Shape dimensions and total element count.</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">+, -, *, /, %, ^</td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">Element-wise array↔array (same shape) or array↔scalar arithmetic.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <div className="px-3 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
              Visual Post-Processing Operations
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">convolve(src, kernel, edge?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Convolves RGBA buffer with a 1D (auto-separable) or 2D kernel.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">convolve_x / convolve_y(src, k1d, edge?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Single-axis horizontal or vertical 1D convolution pass.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">convolve_luma(src, kernel, edge?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Returns scalar luminance after convolution (ideal for edge masks).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">blur(src, radius, sigma?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Separable Gaussian blur (radius 1..12, GPU texture-backed).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">motion_blur(src, length, angle)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Directional motion blur along <code className="font-mono-code">angle</code> radians (length up to 21).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">dilate / erode(src, radius?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Morphological max dilation and min erosion (separable H+V, radius 1..8).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">median(src, radius?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Edge-preserving median denoise (3×3 for radius=1, 5×5 for radius=2).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">bilateral(src, radius?, sigmaSpace?, sigmaColor?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Edge-preserving bilateral smoothing filter.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">chroma_ab(src, amount?, angle?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Directional RGB chromatic aberration scaled by <code className="font-mono-code">min(W, H)</code>.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">dither / blue_dither(src, levels?, strength?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Ordered 4×4 Bayer or high-frequency interleaved-gradient blue-noise dithering.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">grad_map / lut(src, c0, c1, c2?, c3?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">2–4 stop smooth luminance colour-grading lookup table.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">luma(src | r, g, b) · edge_mag(src)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Rec.709 perceived luminance and Sobel gradient edge magnitude.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">ascii_mask(ramp, value, size?, invert?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Procedural 5×7 glyph coverage mask at current pixel (default size=8, invert=0).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">ascii_mask_at(ramp, value, size, u, v, invert?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Coordinate-sampled procedural ASCII glyph coverage mask at arbitrary UV.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-editor)] p-4 space-y-3 text-xs">
            <div className="font-medium text-[var(--text-primary)]">
              Procedural ASCII Masks, Ramps &amp; Cell-Rate Sizing
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[var(--text-secondary)]">
              <div className="space-y-1.5">
                <div>
                  <strong className="text-[var(--text-primary)]">Built-in ramps</strong> (or pass any custom string):
                </div>
                <div className="font-mono-code text-[11px] space-y-0.5 text-[var(--syntax-builtin)]">
                  <div>&quot;dense&quot;   → &quot; .&apos;:;!+i*#%@&quot;</div>
                  <div>&quot;blocks&quot;  → &quot; ░▒▓█&quot;</div>
                  <div>&quot;minimal&quot; → &quot; .:-=+*#%@&quot;</div>
                  <div>&quot;edges&quot;   → &quot; -/|\\+&quot;</div>
                  <div>&quot;dots&quot;    → &quot; .·•●&quot;</div>
                </div>
              </div>
              <div className="space-y-1.5 leading-relaxed">
                <div>
                  <strong className="text-[var(--text-primary)]">Resolution-independent sizing:</strong>{' '}
                  <code className="font-mono-code">size</code> in <code className="font-mono-code">(0, 1)</code> scales as a fraction of{' '}
                  <code className="font-mono-code">min(width, height)</code> (e.g. <code className="font-mono-code">0.039</code> ≈ 42 px at 1080p);{' '}
                  <code className="font-mono-code">size &gt;= 1</code> specifies literal pixels clamped to <code className="font-mono-code">[2..256]</code>.
                </div>
                <div>
                  <strong className="text-[var(--text-primary)]">Invert cutout masking:</strong> pass <code className="font-mono-code">1.0</code> as the{' '}
                  <code className="font-mono-code">invert</code> argument to carve dark glyphs out of bright colour fields (or blend between normal and inverted masks).
                </div>
                <div>
                  <strong className="text-[var(--text-primary)]">Cell-snap optimization:</strong> quantize <code className="font-mono-code">x, y</code> to cell centres in{' '}
                  <code className="font-mono-code">process</code> or pass <code className="font-mono-code">asciiCellSize</code> to CPU <code className="font-mono-code">renderFieldBuffer</code> to evaluate once per cell.
                </div>
              </div>
            </div>
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <div className="px-3 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
              Audio Post-Processing DSP Chain (operates on <code className="font-mono-code">sig</code>)
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">convolve_audio(sig, kernel)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">1D FIR audio convolution filter using any 1D kernel array.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">lowpass(sig, cutoffHz)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">One-pole low-pass filter (default 2200 Hz).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">highpass(sig, cutoffHz)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">One-pole high-pass filter (default 120 Hz).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">bandpass(sig, centerHz, q?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Resonant band-pass filter (default 900 Hz, Q=1.4).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">delay_echo(sig, delaySec, feedback, mix?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Feedback echo line (defaults: 0.22 s, 0.42, 0.35).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">saturate(sig, drive?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Normalized <code className="font-mono-code">tanh</code> harmonic saturation (default drive=1.6).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">limiter(sig, ceiling?)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Soft-knee peak limiter (default ceiling=0.92).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 06. Piecewise Expressions, Multi-Pass Buffers & Live I/O */}
        <section id="advanced-io" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            06. Piecewise Expressions, Multi-Pass Buffers &amp; Live I/O
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            Compose multi-scene timelines with <code className="font-mono-code text-[var(--syntax-keyword)]">piecewise</code> /{' '}
            <code className="font-mono-code text-[var(--syntax-keyword)]">pw</code> / <code className="font-mono-code text-[var(--syntax-keyword)]">when</code>,
            build multi-pass GPU pipelines with <code className="font-mono-code text-[var(--syntax-keyword)]">buffer</code> and{' '}
            <code className="font-mono-code text-[var(--syntax-keyword)]">prev_frame</code>, and drive visuals with live pointer, keyboard, image, or audio-analysis uniforms.
            Vocal-tract / speech synthesis helpers (<code className="font-mono-code">fof</code>, <code className="font-mono-code">formant_bank</code>,{' '}
            <code className="font-mono-code">band_noise</code>) are indexed under <strong>Synthesis</strong> in the Stdlib table below.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <CopyCodeBlock
              title="Piecewise Cuts & Crossfades"
              code={`// Jump cuts with optional smooth/fade transition width
let scene = piecewise(t, smooth = 0.25) {
  < 2.0 : sin(r * 10.0 - t * 4.0);
  < 4.0 : fbm(x * 3.0, y * 3.0 + t * 0.5, 4);
  else  : cos(theta * 6.0 + r * 8.0);
};
// Predicate form with 'when' (and '_' or 'default' fallback)
let mask = when {
  t < 2.0 && r < 0.5 : 1.0;
  _ : 0.2;
};`}
            />
            <CopyCodeBlock
              title="Multi-Pass Buffer, Feedback & Audio Scope"
              code={`process {
  buffer base {
    let glow = exp(-hypot(x - sin(t * 0.7) * 0.4, y - cos(t * 0.5) * 0.3) * 6.0);
    output rgb(glow, glow * 0.5 + bass * 0.4, 0.2 + high * 0.5);
  }
  execute {
    let cur = sample_buf(base, x, y);
    let trail = prev_frame_uv(u, v);
    let scope = audio_view(u, v, 2); // 0=wave, 1=STFT, 2=split
    let img = has_img > 0.5 ? sample_img(u, v) : cur;
    output mix(max(img, trail * 0.9), scope, 0.25);
  }
}`}
            />
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-3 font-medium">Subsystem</th>
                  <th className="py-2 px-3 font-medium">Built-Ins / Uniforms</th>
                  <th className="py-2 px-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Multi-pass buffers</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">buffer name {'{...}'} · sample_buf(name, x, y) · sample_buf_uv(name, u, v)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Renders an offscreen GPU pass readable by subsequent passes and <code className="font-mono-code">execute</code>.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Frame feedback</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">prev_frame(x, y) · prev_frame_uv(u, v)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Samples the previous rendered frame for persistent trails and reaction-diffusion.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Audio-reactive</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">rms, bass, mid, high</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Synced per-frame loudness and spectral band levels in [0, 1].</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">A/V scope &amp; FFT</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">audio_view(u, v, style?) · audio_wave[_dry](u) · audio_fft[_dry](u) · audio_env_max/min(u) · audio_dry_max/min(u) · audio_stft(u, v)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Renders wet/dry waveforms, log-frequency spectra, and STFT spectrograms inside A/V shaders (<code className="font-mono-code">style</code>: 0=wave, 1=STFT, 2=split).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Image texture</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">sample_img(u, v) · has_img</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Samples an uploaded input image texture with <code className="font-mono-code">.r/.g/.b/.a</code> channels.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 07. Tips, Tricks & Recipes */}
        <section id="tips" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">07. Tips, Tricks &amp; Common Patterns</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TIPS_RECIPES.map((tip) => (
              <div key={tip.title} className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-primary)]">{tip.title}</div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">{tip.note}</p>
                <CopyCodeBlock title="Snippet" code={tip.code} />
              </div>
            ))}
          </div>
        </section>

        {/* 08. Diagnostics & Quick Fixes */}
        <section id="diagnostics" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">08. Common Diagnostics &amp; Quick Fixes</h2>
          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-4 font-medium">Diagnostic Code</th>
                  <th className="py-2 px-4 font-medium">Cause</th>
                  <th className="py-2 px-4 font-medium">Fix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {DIAGNOSTICS_REF.map((d) => (
                  <tr key={d.code} className="hover:bg-[var(--bg-panel)]/70">
                    <td className="py-2 px-4 font-mono-code text-[11px] text-[var(--status-danger)] whitespace-nowrap">
                      {d.code}
                    </td>
                    <td className="py-2 px-4 text-[var(--text-secondary)]">{d.cause}</td>
                    <td className="py-2 px-4 text-[var(--text-secondary)]">{d.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 09. Mathematical Standard Library */}
        <section id="stdlib" className="space-y-4 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">09. Mathematical Standard Library</h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter functions..."
                className="h-8 pl-8 pr-3 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-[var(--accent-primary)]/20 text-[var(--syntax-keyword)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-4 font-medium">Signature</th>
                  <th className="py-2 px-4 font-medium">Category</th>
                  <th className="py-2 px-4 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((fn) => (
                  <tr key={fn.name} className="hover:bg-[var(--bg-panel)]/70">
                    <td className="py-2 px-4 font-mono-code text-[var(--syntax-keyword)] whitespace-nowrap">
                      {fn.signature}
                    </td>
                    <td className="py-2 px-4 text-[var(--text-muted)] whitespace-nowrap">{fn.category}</td>
                    <td className="py-2 px-4 text-[var(--text-secondary)]">{fn.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 10. Emmet Abbreviations & Boilerplate Generator */}
        <section id="emmet" className="space-y-4 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                10. Emmet Abbreviations &amp; Boilerplate Expansion
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-3xl">
                Type any abbreviation in the editor and press <kbd className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] font-mono-code text-[10px]">Tab</kbd> (or accept the <code className="font-mono-code text-[var(--syntax-directive)]">emmet</code> entry in autocomplete) to expand full runnable boilerplates or shorthand blocks matching the active <code className="font-mono-code">.msls</code> / <code className="font-mono-code">.mslc</code> variant.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
                {(['msls', 'mslc'] as FbmslVariant[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setEmmetVariant(v)}
                    className={`px-2 py-1 rounded text-[11px] font-mono-code uppercase cursor-pointer transition-colors ${
                      emmetVariant === v
                        ? 'bg-[var(--accent-primary)]/20 text-[var(--syntax-keyword)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    .{v}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={emmetQuery}
                  onChange={(e) => setEmmetQuery(e.target.value)}
                  placeholder="Filter abbreviations..."
                  className="h-8 pl-8 pr-3 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {emmetCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setEmmetCategory(cat)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  emmetCategory === cat
                    ? 'bg-[var(--accent-primary)]/20 text-[var(--syntax-directive)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
            <div className="lg:col-span-3 border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Abbr</th>
                    <th className="py-2 px-3 font-medium">Category</th>
                    <th className="py-2 px-3 font-medium">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredEmmet.map((entry) => {
                    const active = selectedEmmetAbbr === entry.abbr;
                    return (
                      <tr
                        key={entry.abbr}
                        onClick={() => setSelectedEmmetAbbr(entry.abbr)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-[var(--accent-primary)]/10' : 'hover:bg-[var(--bg-panel)]/70'
                        }`}
                      >
                        <td className="py-2 px-3 whitespace-nowrap">
                          <code className="font-mono-code text-[var(--syntax-directive)] font-medium">
                            {entry.abbr}
                          </code>
                          {entry.aliases && entry.aliases.length > 0 && (
                            <span className="ml-1.5 text-[10px] font-mono-code text-[var(--text-muted)]">
                              ({entry.aliases.join(', ')})
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-muted)] whitespace-nowrap text-[11px]">
                          {entry.category}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-secondary)]">
                          <div className="font-medium text-[var(--text-primary)]">{entry.title}</div>
                          <div className="text-[11px]">{entry.description}</div>
                          <div className="mt-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
                            e.g. {entry.syntaxExample}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-2 lg:sticky lg:top-6 space-y-2">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Expanded Preview —{' '}
                <code className="font-mono-code text-[var(--syntax-directive)]">{selectedEmmetAbbr}</code>{' '}
                ({emmetVariant.toUpperCase()})
              </div>
              <div className="max-h-[62vh] overflow-y-auto rounded-lg">
                <CopyCodeBlock
                  title={previewExpansion?.label ?? 'Expansion'}
                  accent={
                    emmetVariant === 'msls'
                      ? 'text-[var(--syntax-keyword)]'
                      : 'text-[var(--syntax-directive)]'
                  }
                  code={previewExpansion?.text ?? ''}
                />
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Click any row on the left to preview its expanded code. Modifiers work dynamically — try{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">vis:hsv:512x512</code>,{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">buf:glow</code>,{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">fn:wave(x,t)</code>, or{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">param:speed=1.5[0..5:0.1]</code>.
              </p>
            </div>
          </div>
        </section>

        {/* 11. Extended Language Features */}
        <section id="extended-features" className="space-y-6 scroll-mt-6">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              11. Extended Language Features
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
              Optional syntax, domain primitives, and static analysis tools designed to keep simple sketches terse
              while unlocking expressive shader, simulation, optical, and audiovisual workflows.
            </p>
          </div>

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-3 font-medium">Feature</th>
                  <th className="py-2 px-3 font-medium">Syntax / Built-ins</th>
                  <th className="py-2 px-3 font-medium">Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Pipe operator</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">in |&gt; blur(2) |&gt; dither(4)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Chains the left expression as the first argument of the right call (also works with bare functions like <code className="font-mono-code">x |&gt; sin</code> and across lines).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Swizzling</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">.rg · .bgr · .xyx · .yx · .rgba · .len</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">1–4 component selection and rearrangement on any vector or colour value across CPU, post, and GLSL.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Named args (optional)</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">ascii_mask(&quot;dense&quot;, lum, size = 0.04, invert = 1)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Optional <code className="font-mono-code">name = expr</code> arguments with built-in defaults; positional calls remain unchanged.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Log / Exp params</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-directive)]">log · log(10|music|2|e) · exp · exp(e|10|2)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]"><code className="font-mono-code">log</code> maps equal slider travel to equal ratios (<code className="font-mono-code">min·(max/min)^s</code>); <code className="font-mono-code">exp</code> curves sensitivity across any range including zero or negative.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Differentiable fields</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">deriv(f, var) · ddx · ddy · grad · div · curl · lap</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Symbolic differentiation with central finite-difference fallback for noise and samplers.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Simulation state</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">state pos = vec2(0, 0); · next pos = ...;</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Named persistent fields declared in <code className="font-mono-code">init/@init</code> and updated every frame via <code className="font-mono-code">next</code> in <code className="font-mono-code">process/@process</code>.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Audio IS geometry</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">sonify(src, row?) · sonify_col · wavetable · curve_audio</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Turns frame scanlines into audio waveforms or maps 2D curves into stereo phase/amplitude pairs.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Micro-score patterns</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-directive)]">pat &quot;x . o x | [x x] . o .&quot; · pat_gate · pat_note · pat_vel</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Deterministic tracker mini-language with rests (<code className="font-mono-code">. ~ -</code>), bars (<code className="font-mono-code">|</code>), nested groups (<code className="font-mono-code">[...]</code>), and notes (<code className="font-mono-code">c3, f#4, bb2</code> → Hz).</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Physical optics</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">spectrum(nm) · thin_film · fresnel · caustics · dispersion · refract_post · bokeh · halftone_cmyk</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Spectral wavelength colouring, interference, Schlick Fresnel, caustics, RGB dispersion, refraction, bokeh blades, and CMYK halftone screening.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Temporal history</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">history(k, x?, y?) · history_uv · optical_flow · flow_warp</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Multi-frame ring buffer (<code className="font-mono-code">k = 1..16</code> on CPU; ping-pong <code className="font-mono-code">u_prevFrame</code> on GPU) and motion-warping helpers.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Macro-glyphs</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-keyword)]">glyph &apos;@&apos; {'{ ... }'} · ascii_mask(&quot;audio_wave&quot;, ...)</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Author custom procedural SDF/bitmap glyphs inside <code className="font-mono-code">init/@init</code> or drive masks with the live rendered audio waveform ramp.</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">Determinism verifier</td>
                  <td className="py-1.5 px-3 font-mono-code text-[var(--syntax-builtin)]">Inspector → Verifier tab</td>
                  <td className="py-1.5 px-3 text-[var(--text-secondary)]">Reports loop seamlessness, ALU/texture cost tier, NaN/domain risks, and optimization suggestions (separable kernels, cell-rate ASCII).</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <CopyCodeBlock
              title="Pipes, Swizzles, Autodiff &amp; Named Args (MSLS)"
              accent="text-[var(--syntax-keyword)]"
              code={`init {
  define {
    param cutoff = 440 in [40, 12000] step 1 log(music);
    param drive = 0.25 in [0, 1] step 0.01 exp(e);
  }
}
process {
  execute {
    let field = sin(r * 10.0 - t * TAU);
    let n = grad(field);
    let col = spectrum(450.0 + n.x * 160.0);
    output col.bgr;
  }
}
post {
  stage look blend {
    out = in |> dispersion(0.004) |> bokeh(2, 6);
  }
  stage glyphs blend {
    let m = ascii_mask("dense", luma(in), size = 0.04, invert = 1);
    out = mix(in, in.rgbb, m);
  }
}`}
            />
            <CopyCodeBlock
              title="Micro-Score, State &amp; Custom Macro-Glyph (MSLC)"
              accent="text-[var(--syntax-directive)]"
              code={`@init
cs=RGB fps=30 res=640x360 dur=4.0
state pos=vec2(0.0,0.0)
glyph '@' { abs(x)+abs(y)<0.72 ? 1 : 0 }
@freq=220[55..880:1] log(octave)

@process
next pos=vec2(cos(t*TAU)*0.35,sin(t*TAU)*0.35)
pulse=pat("x . o x | [x x] . o .",t,120,8.0)
note=pat_note("c3 e3 g3 b3",t,120)
d=hypot(x-pos.x,y-pos.y)
R=smoothstep(0.32,0.05,d)*(0.4+0.6*pulse)
G=thin_film(320.0+d*240.0,clamp(1.0-r*0.5,0.1,1.0),1.45).g
B=pulse*0.8+0.15
=> sin(TAU*note*t)*pulse*0.25

@render
out=av clamp=on`}
            />
          </div>
        </section>

        {/* 12. Programming Font Ligatures */}
        <section id="ligatures" className="space-y-4 scroll-mt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                12. Programming Font Ligatures
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-3xl">
                Ligatures combine multi-character ASCII operators into single typographic glyphs in the editor via OpenType{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">liga</code> and{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">calt</code> features. They are{' '}
                <strong className="text-[var(--text-primary)]">strictly visual</strong>: your source files, cursor positions,
                compiler AST, and exports always remain plain ASCII.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={ligaturePreviewOn}
                onClick={() => setLigaturePreviewOn((v) => !v)}
                className={`px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  ligaturePreviewOn
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Preview: {ligaturePreviewOn ? 'Ligatures On' : 'Ligatures Off'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-3 text-xs text-[var(--text-secondary)] leading-relaxed">
            <strong className="text-[var(--text-primary)]">Where to toggle:</strong> Open{' '}
            <strong className="text-[var(--text-primary)]">Settings → Fonts &amp; Editor → Lig</strong>, or press{' '}
            <kbd className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-code text-[10px]">
              Ctrl/Cmd+K
            </kbd>{' '}
            and run <strong className="text-[var(--text-primary)]">Enable / Disable Font Ligatures</strong>.
            Changes apply immediately across the code editor and settings preview.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
            <div className="lg:col-span-3 border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Sequence</th>
                    <th className="py-2 px-3 font-medium">FBMSL Role</th>
                    <th className="py-2 px-3 font-medium">Example</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {LIGATURE_OPERATORS.map((op) => (
                    <tr key={op.seq} className="hover:bg-[var(--bg-panel)]/70">
                      <td
                        className="py-2 px-3 font-mono-code text-[13px] text-[var(--syntax-directive)] whitespace-nowrap"
                        style={{
                          fontFamily: selectedLigatureFont?.stack,
                          fontVariantLigatures: ligaturePreviewOn ? 'normal' : 'none',
                          fontFeatureSettings: ligaturePreviewOn
                            ? (selectedLigatureFont?.ligatureFeatures ?? '"liga" 1, "calt" 1')
                            : '"liga" 0, "calt" 0',
                          fontVariationSettings: selectedLigatureFont?.variationSettings ?? 'normal',
                        }}
                      >
                        {op.seq}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{op.role}</td>
                      <td
                        className="py-2 px-3 font-mono-code text-[11px] text-[var(--syntax-keyword)] whitespace-nowrap"
                        style={{
                          fontFamily: selectedLigatureFont?.stack,
                          fontVariantLigatures: ligaturePreviewOn ? 'normal' : 'none',
                          fontFeatureSettings: ligaturePreviewOn
                            ? (selectedLigatureFont?.ligatureFeatures ?? '"liga" 1, "calt" 1')
                            : '"liga" 0, "calt" 0',
                          fontVariationSettings: selectedLigatureFont?.variationSettings ?? 'normal',
                        }}
                      >
                        {op.example}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-2 space-y-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Preview monospace font">
                {ligatureFonts.map((f) => {
                  const active = f.id === selectedLigatureFont?.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLigatureFontId(f.id)}
                      className={`px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-editor)] overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {selectedLigatureFont?.label ?? 'JetBrains Mono'} ·{' '}
                    {ligaturePreviewOn ? 'liga/calt on' : 'raw ASCII'}
                  </span>
                </div>
                <pre
                  className="p-3.5 text-[11.5px] leading-relaxed text-[var(--text-primary)] overflow-x-auto"
                  style={{
                    fontFamily: selectedLigatureFont?.stack,
                    fontVariantLigatures: ligaturePreviewOn ? 'normal' : 'none',
                    fontFeatureSettings: ligaturePreviewOn
                      ? (selectedLigatureFont?.ligatureFeatures ?? '"liga" 1, "calt" 1')
                      : '"liga" 0, "calt" 0',
                    fontVariationSettings: selectedLigatureFont?.variationSettings ?? 'normal',
                  }}
                >
                  {LIGATURE_SAMPLE_SNIPPET}
                </pre>
              </div>

              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                The {ligatureFonts.length} editor fonts include full programming-ligature faces (such as
                JetBrains Mono, Fira Code, Cascadia Code, Victor Mono, and Monaspace’s{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">ss01–ss09</code> sets) alongside more
                novel options whose operator coverage (especially for{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">|&gt;</code> and{' '}
                <code className="font-mono-code text-[var(--text-secondary)]">;;</code>) varies by typeface.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
