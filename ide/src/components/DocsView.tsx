import React, { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import { MATH_CONSTANTS, STDLIB_DOCS } from '@languages/core/stdlib';
import { defaultColorSpaceRegistry } from '@languages/core/colorSpaces';
import { FbmslVariant } from '@languages/core/types';
import { EMMET_CATALOG, EmmetCategory, expandEmmetAbbreviation } from '../editor/emmet';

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
          {copied ? <Check className="w-3 h-3 text-[#34d399]" /> : <Copy className="w-3 h-3" />}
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
  { id: 'tips', label: '05 Tips & Recipes' },
  { id: 'diagnostics', label: '06 Diagnostics' },
  { id: 'stdlib', label: '07 Stdlib' },
  { id: 'emmet', label: '08 Emmet' },
];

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
    title: 'Future Roadmap Ideas',
    note: 'Planned directions for future FBMSL versions: persistent frame feedback buffers (ping-pong history), user structs, audio biquad filters, and MIDI/OSC uniform bindings.',
    code: `// Short-circuit && / || and ternary expressions are available now:
let safeRatio = (abs(x) > 0.01 && r > 0.05) ? (y / x) : 0.0;
let normLen = len2(norm2x(x, y), norm2y(x, y));`,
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
    cause: 'MSLC paragraphs appear out of the required @init -> @process -> @render order.',
    fix: 'Reorder paragraphs strictly: @init first, @process second, @render last.',
  },
  {
    code: 'MSLC_DUPLICATE_PARAGRAPH',
    cause: 'More than one @init, @process, or @render paragraph in an .mslc file.',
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
    fix: 'Use init { ... }, process { ... }, and render { ... } blocks in .msls.',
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
    cause: 'Identifier is not a built-in coordinate, channel, parameter, variable, or sample binding.',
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
    code: 'FBMSL_ARRAY_SIZE / FBMSL_UNKNOWN_MEMBER',
    cause: 'Array literal has 0 or >32 elements, or member access uses an unsupported property name.',
    fix: 'Keep arrays between 1 and 32 elements and use .x/.y/.z/.w/.r/.g/.b/.a/.len/.length.',
  },
  {
    code: 'FBMSL_UNKNOWN_PALETTE / FBMSL_EMPTY_PALETTE',
    cause: 'palette(name, t) references an undeclared palette or a palette with no color stops.',
    fix: 'Declare the palette inside init / @init with at least one stop (e.g. 0.0: "#120c28").',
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

  const categories = ['All', 'Trigonometry', 'Algebra', 'Vector', 'Shaping', 'Synthesis', 'Noise', 'Palette', 'Output'];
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
    <div className="h-full overflow-auto bg-[var(--bg-canvas)] p-6 md:p-10">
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
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">init {'{...}'} · process {'{...}'} · render {'{...}'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">@init → @process → @render (fixed order)</td>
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
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Output statement</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">output expr;</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">=&gt; expr</td>
                </tr>
                <tr>
                  <td className="py-2 px-4 font-sans text-[var(--text-secondary)]">Render stage</td>
                  <td className="py-2 px-4 text-[var(--syntax-keyword)]">render {'{ mode: visual; format: png; clamp: true; }'}</td>
                  <td className="py-2 px-4 text-[var(--syntax-directive)]">out=visual fmt=png clamp=on</td>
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

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-3 text-xs text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">When to choose which:</strong> Use <strong>MSLS</strong> for
            structured, multi-function programs with clear sections, reusable hoisted helpers, and readability.
            Use <strong>MSLC</strong> for terse sketches, live experiments, and strict top-to-bottom linear scripts
            where paragraph order (<code className="font-mono-code text-[var(--text-secondary)]">@init → @process → @render</code>) is enforced.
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
                    <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">All</td>
                    <td className="py-2 px-3 font-mono-code text-[var(--syntax-keyword)]">t, time, frame</td>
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
                  rgb(r, g, b) · rgba(r, g, b, a) · hsl(h, s, l) · hsv(h, s, v) · yuv(y, u, v) · cmyk(c, m, y, k) · hex(v) · gray(v) · vec2(x, y) · vec3(x, y, z) · polar(r, ang) · palette(name, t)
                </div>
                <div className="text-[var(--text-secondary)]">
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
                    <td className="py-1.5 px-3 text-[#fda4af]">2x</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">2 * x</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[#fda4af]">xy / xyt</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">x * y / x * y * t</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[#fda4af]">(x + y)t</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">(x + y) * t</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[#fda4af]">2(x + 1)</td>
                    <td className="py-1.5 px-3 text-[var(--syntax-builtin)]">2 * (x + 1)</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 text-[#fda4af]">(x + 1)(y + 1)</td>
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

        {/* 05. Tips, Tricks & Recipes */}
        <section id="tips" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">05. Tips, Tricks & Common Patterns</h2>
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

        {/* 06. Diagnostics & Quick Fixes */}
        <section id="diagnostics" className="space-y-4 scroll-mt-6">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">06. Common Diagnostics & Quick Fixes</h2>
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
                    <td className="py-2 px-4 font-mono-code text-[11px] text-[#fda4af] whitespace-nowrap">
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

        {/* 07. Mathematical Standard Library */}
        <section id="stdlib" className="space-y-4 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">07. Mathematical Standard Library</h2>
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

        {/* 08. Emmet Abbreviations & Boilerplate Generator */}
        <section id="emmet" className="space-y-4 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                08. Emmet Abbreviations & Boilerplate Expansion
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
      </div>
    </div>
  );
};
