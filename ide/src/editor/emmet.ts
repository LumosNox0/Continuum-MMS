import { FbmslVariant } from '@languages/core/types';

export type EmmetCategory = 'Boilerplate' | 'Blocks' | 'Output' | 'DSP & SDF';

export interface EmmetCatalogEntry {
  abbr: string;
  aliases?: string[];
  title: string;
  category: EmmetCategory;
  variants: FbmslVariant[];
  description: string;
  syntaxExample: string;
}

export interface EmmetExpansion {
  abbr: string;
  label: string;
  text: string;
  selStart: number;
  selEnd: number;
}

/**
 * Canonical catalog of FBMSL Emmet abbreviations.
 * Shared between CodeEditor autocomplete/Tab expansion and the Reference view.
 */
export const EMMET_CATALOG: EmmetCatalogEntry[] = [
  // Boilerplates
  {
    abbr: '!',
    aliases: ['fbmsl'],
    title: 'Visual Starter',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Full runnable RGB visual field program with an interactive frequency parameter.',
    syntaxExample: '! or vis:hsv:512x512',
  },
  {
    abbr: 'vis',
    aliases: ['v'],
    title: 'Visual Field',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Visual field boilerplate supporting optional :colorspace and :WxH modifiers.',
    syntaxExample: 'vis:hsv:512x512 or vis:hsl:512x512',
  },
  {
    abbr: 'vis:hsl',
    aliases: ['hsl:vis'],
    title: 'HSL Visual Field',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Visual field boilerplate in HSL (H, S, L) space tuned for rich chromatic lightness.',
    syntaxExample: 'vis:hsl or vis:hsl:512x512',
  },
  {
    abbr: 'aud',
    aliases: ['audio', 'a'],
    title: 'Audio Synthesizer',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Mono 44.1 kHz audio synth boilerplate with pitch/envelope parameters.',
    syntaxExample: 'aud or aud:48000',
  },
  {
    abbr: 'av',
    title: 'Audiovisual Program',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Synchronized GPU visual field + audio synthesis output program.',
    syntaxExample: 'av or av:hsv:512x512',
  },
  {
    abbr: 'curve',
    aliases: ['crv'],
    title: 'Parametric Curve',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Parametric curve program outputting vec2(x, y) with SVG export config.',
    syntaxExample: 'curve',
  },
  {
    abbr: 'curve:stroke',
    aliases: ['stroke'],
    title: 'Multi-Stroke Curve',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Colored multi-stroke parametric curve using stroke(x, y, id, r, g, b, w).',
    syntaxExample: 'curve:stroke',
  },
  {
    abbr: 'sdf',
    title: '3D SDF Raymarcher',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Sphere-traced 3D SDF sculpture starter with smooth-min blending & Phong lighting.',
    syntaxExample: 'sdf',
  },
  {
    abbr: 'mp',
    aliases: ['bloom'],
    title: 'Multi-Pass Buffer Pipeline',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Two-pass trail + blur composite pipeline using buffer blocks & sample_buf.',
    syntaxExample: 'mp',
  },
  {
    abbr: 'fb',
    aliases: ['feedback'],
    title: 'Feedback Loop',
    category: 'Boilerplate',
    variants: ['msls', 'mslc'],
    description: 'Ping-pong temporal trail starter sampling prev_frame(x, y).',
    syntaxExample: 'fb',
  },

  // Blocks & Constructs
  {
    abbr: 'buf',
    title: 'Buffer Pass Block',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Multi-pass render buffer block. Accepts optional :name modifier.',
    syntaxExample: 'buf:trail',
  },
  {
    abbr: 'fn',
    title: 'Function Definition',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Reusable mathematical helper function. Accepts :name(args).',
    syntaxExample: 'fn:wave(x,t)',
  },
  {
    abbr: 'param',
    aliases: ['p'],
    title: 'Interactive Parameter',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Declares a slider parameter. Accepts :name=val[min..max:step].',
    syntaxExample: 'param:freq=6.0[1..20:0.5]',
  },
  {
    abbr: 'let',
    title: 'Local Variable',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Declares a local intermediate binding. Accepts optional :name.',
    syntaxExample: 'let:wave',
  },
  {
    abbr: 'pal',
    title: 'Color Palette',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Declares a 4-stop hex color gradient palette. Accepts optional :name.',
    syntaxExample: 'pal:sunset',
  },
  {
    abbr: 'for',
    title: 'Bounded Loop',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Inserts a GPU-safe bounded loop (for / repeat).',
    syntaxExample: 'for or for:8',
  },
  {
    abbr: 'if',
    aliases: ['ite'],
    title: 'Ternary Condition',
    category: 'Blocks',
    variants: ['msls', 'mslc'],
    description: 'Inserts a conditional ternary expression (cond ? a : b).',
    syntaxExample: 'if',
  },

  // Output Shorthands
  {
    abbr: 'out:rgb',
    title: 'RGB Channel Outputs',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits R, G, and B channel assignment statements.',
    syntaxExample: 'out:rgb',
  },
  {
    abbr: 'out:hsv',
    title: 'HSV Channel Outputs',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits H, S, and V channel assignment statements.',
    syntaxExample: 'out:hsv',
  },
  {
    abbr: 'out:hsl',
    title: 'HSL Channel Outputs',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits H, S, and L channel assignment statements.',
    syntaxExample: 'out:hsl',
  },
  {
    abbr: 'hsl',
    title: 'hsl() Color Output',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits an hsl(h, s, l) color constructor output expression.',
    syntaxExample: 'hsl',
  },
  {
    abbr: 'out:vec2',
    title: 'Curve vec2 Output',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits a parametric vec2(x, y) output statement.',
    syntaxExample: 'out:vec2',
  },
  {
    abbr: 'out:polar',
    title: 'Curve Polar Output',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits a polar(radius, angle) curve output statement.',
    syntaxExample: 'out:polar',
  },
  {
    abbr: 'out:stroke',
    title: 'Colored Stroke Output',
    category: 'Output',
    variants: ['msls', 'mslc'],
    description: 'Emits stroke(x, y, id, r, g, b, width) for multi-stroke SVG curves.',
    syntaxExample: 'out:stroke',
  },

  // DSP & SDF Shorthands
  {
    abbr: 'fm',
    title: 'FM Osc + AR Envelope',
    category: 'DSP & SDF',
    variants: ['msls', 'mslc'],
    description: 'Inserts an FM oscillator shaped by an attack-release envelope.',
    syntaxExample: 'fm',
  },
  {
    abbr: 'euclid',
    title: 'Euclidean Rhythm Gate',
    category: 'DSP & SDF',
    variants: ['msls', 'mslc'],
    description: 'Inserts a Euclidean trigger gate (hits across steps).',
    syntaxExample: 'euclid',
  },
  {
    abbr: 'smin',
    title: 'Smooth SDF Union',
    category: 'DSP & SDF',
    variants: ['msls', 'mslc'],
    description: 'Smooth polynomial minimum blending two signed distance fields.',
    syntaxExample: 'smin',
  },
  {
    abbr: 'rot',
    title: '2D Rotation Pair',
    category: 'DSP & SDF',
    variants: ['msls', 'mslc'],
    description: 'Computes rotated coordinates (rx, ry) using angle ang.',
    syntaxExample: 'rot',
  },
];

const SUPPORTED_CS = new Set(['RGB', 'RGBA', 'HSV', 'HSL', 'YUV', 'CMYK', 'HEX', 'GRAY']);

const CS_CHANNELS: Record<string, [string, string, string]> = {
  RGB: ['R', 'G', 'B'],
  RGBA: ['R', 'G', 'B'],
  HSV: ['H', 'S', 'V'],
  HSL: ['H', 'S', 'L'],
  YUV: ['Y', 'U', 'V'],
  CMYK: ['C', 'M', 'Y'],
  HEX: ['R', 'G', 'B'],
  GRAY: ['R', 'G', 'B'],
};

function sanitizeIdent(raw: string, fallback: string): string {
  const clean = raw.trim().replace(/[^A-Za-z0-9_]/g, '');
  if (!clean) return fallback;
  return /^[0-9]/.test(clean) ? `_${clean}` : clean;
}

function applyIndent(template: string, baseIndent: string): string {
  if (!baseIndent) return template;
  return template.replace(/\n/g, `\n${baseIndent}`);
}

/**
 * Resolves the first `${1:placeholder}` or `$0` tabstop and strips remaining markers.
 */
function resolveTabstop(raw: string): { text: string; selStart: number; selEnd: number } {
  let firstRange: { start: number; end: number } | null = null;
  let zeroPos: number | null = null;
  let out = '';
  let i = 0;

  while (i < raw.length) {
    if (raw[i] === '$' && i + 1 < raw.length) {
      // ${N:default}
      if (raw[i + 1] === '{') {
        const closeIdx = raw.indexOf('}', i + 2);
        if (closeIdx !== -1) {
          const inner = raw.slice(i + 2, closeIdx);
          const m = inner.match(/^(\d+):([\s\S]*)$/);
          if (m) {
            const idx = Number(m[1]);
            const def = m[2];
            const start = out.length;
            out += def;
            const end = out.length;
            if (idx === 1 && !firstRange) firstRange = { start, end };
            if (idx === 0 && zeroPos === null) zeroPos = start;
            i = closeIdx + 1;
            continue;
          }
        }
      }
      // $0 cursor marker
      if (raw[i + 1] === '0' && (i + 2 >= raw.length || !/[0-9]/.test(raw[i + 2]))) {
        if (zeroPos === null) zeroPos = out.length;
        i += 2;
        continue;
      }
    }
    out += raw[i];
    i++;
  }

  if (firstRange) return { text: out, selStart: firstRange.start, selEnd: firstRange.end };
  if (zeroPos !== null) return { text: out, selStart: zeroPos, selEnd: zeroPos };
  return { text: out, selStart: out.length, selEnd: out.length };
}

function buildVisualBoilerplate(
  variant: FbmslVariant,
  csInput?: string,
  resInput?: string
): { template: string; label: string } {
  const cs = csInput && SUPPORTED_CS.has(csInput.toUpperCase()) ? csInput.toUpperCase() : 'RGB';
  const res = resInput && /^\d+x\d+$/i.test(resInput) ? resInput.toLowerCase() : '512x512';
  const [c1, c2, c3] = CS_CHANNELS[cs] ?? ['R', 'G', 'B'];

  const bodyLines =
    cs === 'HSL'
      ? [
          `${c1}(x, y, t) = fract(0.56 + w * 0.28 + t * 0.04);`,
          `${c2}(x, y, t) = 0.80;`,
          `${c3}(x, y, t) = 0.16 + 0.56 * w;`,
        ]
      : cs === 'HSV'
      ? [
          `${c1}(x, y, t) = fract(0.55 + w * 0.25 + t * 0.04);`,
          `${c2}(x, y, t) = 0.78;`,
          `${c3}(x, y, t) = 0.15 + 0.85 * w;`,
        ]
      : cs === 'GRAY'
      ? [`${c1}(x, y, t) = w;`, `${c2}(x, y, t) = w;`, `${c3}(x, y, t) = w;`]
      : [
          `${c1}(x, y, t) = 0.12 + 0.82 * w;`,
          `${c2}(x, y, t) = 0.2 + 0.65 * (0.5 + 0.5 * cos(r * freq + t));`,
          `${c3}(x, y, t) = 0.35 + 0.58 * (1.0 - w);`,
        ];

  if (variant === 'mslc') {
    const mslcBody = bodyLines.map((l) => l.replace(/;$/, '').replace(/\s*=\s*/g, '='));
    return {
      label: `Visual ${cs} ${res}`,
      template: `@init
#\${1:Sketch} "\${2:New Visual}"
cs=${cs} fps=60 res=${res} dur=4.0
@freq=8.0[1.0..24.0:0.5]

@process
w=sin(r*freq-t*2.0)*0.5+0.5
${mslcBody.join('\n')}

@render
out=visual fmt=png clamp=on`,
    };
  }

  return {
    label: `Visual ${cs} ${res}`,
    template: `program \${1:Sketch} "\${2:New Visual}"

init {
  identity {
    colorspace: ${cs};
    fps: 60;
    resolution: ${res};
    duration: 4.0;
  }

  define {
    param freq = 8.0 in [1.0, 24.0] step 0.5;
  }
}

process {
  execute {
    let w = sin(r * freq - t * 2.0) * 0.5 + 0.5;
    ${bodyLines.join('\n    ')}
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  };
}

function buildAudioBoilerplate(variant: FbmslVariant, srInput?: string): { template: string; label: string } {
  const sr = srInput && /^\d+$/.test(srInput) && Number(srInput) >= 8000 ? srInput : '44100';
  if (variant === 'mslc') {
    return {
      label: `Audio ${sr} Hz`,
      template: `@init
#\${1:SynthPatch} "\${2:Audio Patch}"
cs=GRAY sr=${sr} dur=4.0
@freq=220.0[55.0..880.0:1.0]
@decay=3.5[0.5..12.0:0.25]

@process
env=env_ar(fract(t*2.0)/2.0,0.008,1.0/decay)
sig=fm_osc(t,freq,freq*2.0,1.4*env)
A(t)=soft_clip(sig*env*0.9,1.8)

@render
out=audio fmt=wav clamp=on`,
    };
  }
  return {
    label: `Audio ${sr} Hz`,
    template: `program \${1:SynthPatch} "\${2:Audio Patch}"

init {
  identity {
    colorspace: GRAY;
    sample_rate: ${sr};
    duration: 4.0;
  }

  define {
    param freq = 220.0 in [55.0, 880.0] step 1.0;
    param decay = 3.5 in [0.5, 12.0] step 0.25;
  }
}

process {
  execute {
    let env = env_ar(fract(t * 2.0) / 2.0, 0.008, 1.0 / decay);
    let sig = fm_osc(t, freq, freq * 2.0, 1.4 * env);
    output soft_clip(sig * env * 0.9, 1.8);
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  };
}

function buildAvBoilerplate(
  variant: FbmslVariant,
  csInput?: string,
  resInput?: string
): { template: string; label: string } {
  const cs = csInput && SUPPORTED_CS.has(csInput.toUpperCase()) ? csInput.toUpperCase() : 'HSV';
  const res = resInput && /^\d+x\d+$/i.test(resInput) ? resInput.toLowerCase() : '480x480';
  if (variant === 'mslc') {
    return {
      label: `Audiovisual ${cs} ${res}`,
      template: `@init
#\${1:AvSketch} "\${2:Audiovisual Sketch}"
cs=${cs} fps=60 res=${res} dur=4.0 sr=44100
@bpm=120.0[60.0..180.0:2.0]

@process
beat=fract(t*bpm/60.0)
pulse=exp(-beat*6.0)
ring=exp(-abs(r-(0.32+pulse*0.18))*16.0)
${
  cs === 'HSL'
    ? `H=fract(0.56+r*0.25+t*0.04)
S=0.80
L=clamp(0.08+ring*0.58+exp(-r*r*7.0)*0.28,0.0,1.0)`
    : cs === 'HSV'
    ? `H=fract(0.56+r*0.25+t*0.04)
S=0.76
V=clamp(ring*1.1+exp(-r*r*7.0)*0.4,0.0,1.0)`
    : `R=clamp(ring*0.95+pulse*0.15,0.0,1.0)
G=clamp(ring*0.58+0.12,0.0,1.0)
B=clamp(ring*0.98+0.18,0.0,1.0)`
}
tone=sin(TAU*110.0*t+pulse*1.8*sin(TAU*220.0*t))*pulse*0.65
=> tanh(tone*1.2)*0.82

@render
out=av fmt=png clamp=on`,
    };
  }
  return {
    label: `Audiovisual ${cs} ${res}`,
    template: `program \${1:AvSketch} "\${2:Audiovisual Sketch}"

init {
  identity {
    colorspace: ${cs};
    fps: 60;
    resolution: ${res};
    duration: 4.0;
    sample_rate: 44100;
  }

  define {
    param bpm = 120.0 in [60.0, 180.0] step 2.0;
  }
}

process {
  execute {
    let beat = fract(t * bpm / 60.0);
    let pulse = exp(-beat * 6.0);
    let ring = exp(-abs(r - (0.32 + pulse * 0.18)) * 16.0);
    ${
      cs === 'HSL'
        ? `H = fract(0.56 + r * 0.25 + t * 0.04);
    S = 0.80;
    L = clamp(0.08 + ring * 0.58 + exp(-r * r * 7.0) * 0.28, 0.0, 1.0);`
        : cs === 'HSV'
        ? `H = fract(0.56 + r * 0.25 + t * 0.04);
    S = 0.76;
    V = clamp(ring * 1.1 + exp(-r * r * 7.0) * 0.4, 0.0, 1.0);`
        : `R = clamp(ring * 0.95 + pulse * 0.15, 0.0, 1.0);
    G = clamp(ring * 0.58 + 0.12, 0.0, 1.0);
    B = clamp(ring * 0.98 + 0.18, 0.0, 1.0);`
    }
    let tone = sin(TAU * 110.0 * t + pulse * 1.8 * sin(TAU * 220.0 * t)) * pulse * 0.65;
    output tanh(tone * 1.2) * 0.82;
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  };
}

function buildCurveBoilerplate(variant: FbmslVariant, multiStroke: boolean): { template: string; label: string } {
  if (multiStroke) {
    if (variant === 'mslc') {
      return {
        label: 'Multi-Stroke Curve',
        template: `@init
#\${1:StrokeCurve} "\${2:Multi-Stroke Curve}"
cs=RGB fps=60 res=560x560 dur=6.0
@petals=5.0[2.0..10.0:1.0]

@process
uNorm=s/TAU
sid=floor(uNorm*2.0)
a=fract(uNorm*2.0)*TAU
rad=sid<0.5 ? 0.52+0.24*cos(petals*a) : 0.36+0.18*sin((petals+1.0)*a)
px=rad*cos(a+t*0.35)
py=rad*sin(a+t*0.35)
cr=sid<0.5 ? 0.22 : 0.98
cg=sid<0.5 ? 0.86 : 0.42
cb=sid<0.5 ? 1.0 : 0.65
=> stroke(px,py,sid,cr,cg,cb,2.0)

@render
out=curve fmt=svg clamp=off`,
      };
    }
    return {
      label: 'Multi-Stroke Curve',
      template: `program \${1:StrokeCurve} "\${2:Multi-Stroke Curve}"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 560x560;
    duration: 6.0;
  }

  define {
    param petals = 5.0 in [2.0, 10.0] step 1.0;
  }
}

process {
  execute {
    let uNorm = s / TAU;
    let sid = floor(uNorm * 2.0);
    let a = fract(uNorm * 2.0) * TAU;
    let rad = sid < 0.5 ? 0.52 + 0.24 * cos(petals * a) : 0.36 + 0.18 * sin((petals + 1.0) * a);
    let px = rad * cos(a + t * 0.35);
    let py = rad * sin(a + t * 0.35);
    let cr = sid < 0.5 ? 0.22 : 0.98;
    let cg = sid < 0.5 ? 0.86 : 0.42;
    let cb = sid < 0.5 ? 1.0 : 0.65;
    output stroke(px, py, sid, cr, cg, cb, 2.0);
  }
}

render {
  mode: curve;
  format: svg;
  clamp: false;
}`,
    };
  }

  if (variant === 'mslc') {
    return {
      label: 'Parametric Curve',
      template: `@init
#\${1:CurveSketch} "\${2:Parametric Curve}"
cs=RGB fps=60 res=560x560 dur=6.0
@lobes=3.0[1.0..9.0:1.0]

@process
px=sin(lobes*s+t*0.5)*0.78
py=sin((lobes+1.0)*s)*0.78
=> vec2(px,py)

@render
out=curve fmt=svg clamp=off`,
    };
  }
  return {
    label: 'Parametric Curve',
    template: `program \${1:CurveSketch} "\${2:Parametric Curve}"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 560x560;
    duration: 6.0;
  }

  define {
    param lobes = 3.0 in [1.0, 9.0] step 1.0;
  }
}

process {
  execute {
    let px = sin(lobes * s + t * 0.5) * 0.78;
    let py = sin((lobes + 1.0) * s) * 0.78;
    output vec2(px, py);
  }
}

render {
  mode: curve;
  format: svg;
  clamp: false;
}`,
  };
}

function buildSdfBoilerplate(variant: FbmslVariant): { template: string; label: string } {
  if (variant === 'mslc') {
    return {
      label: '3D SDF Raymarcher',
      template: `@init
#\${1:SdfSketch} "\${2:3D SDF Sketch}"
cs=RGB fps=60 res=480x480 dur=6.0
@spin=0.7[0.1..2.0:0.05]
@blend=0.25[0.05..0.5:0.01]

@process
map_sdf(px,py,pz)=smin(sd_torus(rot2x(px,pz,t*spin),py,rot2y(px,pz,t*spin),0.56,0.18),sd_sphere(px-sin(t)*0.4,py,pz,0.28),blend)
rlen=sqrt(x*x+y*y+2.56)
dx=x/rlen
dy=y/rlen
dz=-1.6/rlen
oz=2.4
t0=0.0
t1=t0+max(0.0,map_sdf(dx*t0,dy*t0,oz+dz*t0))
t2=t1+max(0.0,map_sdf(dx*t1,dy*t1,oz+dz*t1))
t3=t2+max(0.0,map_sdf(dx*t2,dy*t2,oz+dz*t2))
t4=t3+max(0.0,map_sdf(dx*t3,dy*t3,oz+dz*t3))
t5=t4+max(0.0,map_sdf(dx*t4,dy*t4,oz+dz*t4))
t6=t5+max(0.0,map_sdf(dx*t5,dy*t5,oz+dz*t5))
t7=t6+max(0.0,map_sdf(dx*t6,dy*t6,oz+dz*t6))
t8=t7+max(0.0,map_sdf(dx*t7,dy*t7,oz+dz*t7))
th=min(t8,6.0)
hx=dx*th
hy=dy*th
hz=oz+dz*th
hd=map_sdf(hx,hy,hz)
hit=hd<0.05 ? 1.0 : 0.0
e=0.01
gnx=map_sdf(hx+e,hy,hz)-map_sdf(hx-e,hy,hz)
gny=map_sdf(hx,hy+e,hz)-map_sdf(hx,hy-e,hz)
gnz=map_sdf(hx,hy,hz+e)-map_sdf(hx,hy,hz-e)
gn=max(sqrt(gnx*gnx+gny*gny+gnz*gnz),0.0001)
diff=max(0.0,(gnx*0.58+gny*0.62+gnz*0.53)/gn)
R=hit>0.5 ? 0.12+diff*0.88 : 0.04+0.04*(1.0-r)
G=hit>0.5 ? 0.22+diff*0.68 : 0.06+0.06*(1.0-r)
B=hit>0.5 ? 0.42+diff*0.55 : 0.12+0.10*(1.0-r)

@render
out=visual fmt=png clamp=on`,
    };
  }
  return {
    label: '3D SDF Raymarcher',
    template: `program \${1:SdfSketch} "\${2:3D SDF Sketch}"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 480x480;
    duration: 6.0;
  }

  define {
    param spin = 0.7 in [0.1, 2.0] step 0.05;
    param blend = 0.25 in [0.05, 0.5] step 0.01;
  }
}

process {
  execute {
    fn map_sdf(px, py, pz) = smin(
      sd_torus(rot2x(px, pz, t * spin), py, rot2y(px, pz, t * spin), 0.56, 0.18),
      sd_sphere(px - sin(t) * 0.4, py, pz, 0.28),
      blend
    );

    let rlen = sqrt(x * x + y * y + 2.56);
    let dx = x / rlen;
    let dy = y / rlen;
    let dz = -1.6 / rlen;
    let oz = 2.4;

    let t0 = 0.0;
    let t1 = t0 + max(0.0, map_sdf(dx * t0, dy * t0, oz + dz * t0));
    let t2 = t1 + max(0.0, map_sdf(dx * t1, dy * t1, oz + dz * t1));
    let t3 = t2 + max(0.0, map_sdf(dx * t2, dy * t2, oz + dz * t2));
    let t4 = t3 + max(0.0, map_sdf(dx * t3, dy * t3, oz + dz * t3));
    let t5 = t4 + max(0.0, map_sdf(dx * t4, dy * t4, oz + dz * t4));
    let t6 = t5 + max(0.0, map_sdf(dx * t5, dy * t5, oz + dz * t5));
    let t7 = t6 + max(0.0, map_sdf(dx * t6, dy * t6, oz + dz * t6));
    let t8 = t7 + max(0.0, map_sdf(dx * t7, dy * t7, oz + dz * t7));
    let th = min(t8, 6.0);

    let hx = dx * th;
    let hy = dy * th;
    let hz = oz + dz * th;
    let hd = map_sdf(hx, hy, hz);
    let hit = hd < 0.05 ? 1.0 : 0.0;

    let e = 0.01;
    let gnx = map_sdf(hx + e, hy, hz) - map_sdf(hx - e, hy, hz);
    let gny = map_sdf(hx, hy + e, hz) - map_sdf(hx, hy - e, hz);
    let gnz = map_sdf(hx, hy, hz + e) - map_sdf(hx, hy, hz - e);
    let gn = max(sqrt(gnx * gnx + gny * gny + gnz * gnz), 0.0001);
    let diff = max(0.0, (gnx * 0.58 + gny * 0.62 + gnz * 0.53) / gn);

    R = hit > 0.5 ? 0.12 + diff * 0.88 : 0.04 + 0.04 * (1.0 - r);
    G = hit > 0.5 ? 0.22 + diff * 0.68 : 0.06 + 0.06 * (1.0 - r);
    B = hit > 0.5 ? 0.42 + diff * 0.55 : 0.12 + 0.10 * (1.0 - r);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  };
}

function buildMultiPassBoilerplate(variant: FbmslVariant): { template: string; label: string } {
  if (variant === 'mslc') {
    return {
      label: 'Multi-Pass Pipeline',
      template: `@init
#\${1:MultiPass} "\${2:Multi-Pass Bloom}"
cs=RGB fps=60 res=512x512 dur=6.0
@decay=0.92[0.75..0.98:0.01]
@bloom=0.8[0.0..2.0:0.05]

@process
buffer trail {
  prev=sample_buf(trail,x*0.992,y*0.992)
  dot=exp(-hypot(x-cos(t*1.6)*0.5,y-sin(t*2.4)*0.45)*24.0)
  R=clamp(prev.r*decay+dot*0.28,0.0,1.0)
  G=clamp(prev.g*decay+dot*0.86,0.0,1.0)
  B=clamp(prev.b*decay+dot*1.0,0.0,1.0)
}
buffer blur {
  o=0.02
  p0=sample_buf(trail,x,y)
  px=sample_buf(trail,x+o,y)
  nx=sample_buf(trail,x-o,y)
  py=sample_buf(trail,x,y+o)
  ny=sample_buf(trail,x,y-o)
  R=(p0.r*2.0+px.r+nx.r+py.r+ny.r)*0.1667
  G=(p0.g*2.0+px.g+nx.g+py.g+ny.g)*0.1667
  B=(p0.b*2.0+px.b+nx.b+py.b+ny.b)*0.1667
}
sharp=sample_buf(trail,x,y)
halo=sample_buf(blur,x,y)
R=clamp(sharp.r+halo.r*bloom,0.0,1.0)
G=clamp(sharp.g+halo.g*bloom,0.0,1.0)
B=clamp(sharp.b+halo.b*bloom,0.0,1.0)

@render
out=visual fmt=png clamp=on`,
    };
  }
  return {
    label: 'Multi-Pass Pipeline',
    template: `program \${1:MultiPass} "\${2:Multi-Pass Bloom}"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x512;
    duration: 6.0;
  }

  define {
    param decay = 0.92 in [0.75, 0.98] step 0.01;
    param bloom = 0.8 in [0.0, 2.0] step 0.05;
  }
}

process {
  buffer trail {
    let prev = sample_buf(trail, x * 0.992, y * 0.992);
    let dot = exp(-hypot(x - cos(t * 1.6) * 0.5, y - sin(t * 2.4) * 0.45) * 24.0);
    R = clamp(prev.r * decay + dot * 0.28, 0.0, 1.0);
    G = clamp(prev.g * decay + dot * 0.86, 0.0, 1.0);
    B = clamp(prev.b * decay + dot * 1.0, 0.0, 1.0);
  }

  buffer blur {
    let o = 0.02;
    let p0 = sample_buf(trail, x, y);
    let px = sample_buf(trail, x + o, y);
    let nx = sample_buf(trail, x - o, y);
    let py = sample_buf(trail, x, y + o);
    let ny = sample_buf(trail, x, y - o);
    R = (p0.r * 2.0 + px.r + nx.r + py.r + ny.r) * 0.1667;
    G = (p0.g * 2.0 + px.g + nx.g + py.g + ny.g) * 0.1667;
    B = (p0.b * 2.0 + px.b + nx.b + py.b + ny.b) * 0.1667;
  }

  execute {
    let sharp = sample_buf(trail, x, y);
    let halo = sample_buf(blur, x, y);
    R = clamp(sharp.r + halo.r * bloom, 0.0, 1.0);
    G = clamp(sharp.g + halo.g * bloom, 0.0, 1.0);
    B = clamp(sharp.b + halo.b * bloom, 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  };
}

function buildFeedbackBoilerplate(variant: FbmslVariant): { template: string; label: string } {
  if (variant === 'mslc') {
    return {
      label: 'Feedback Loop',
      template: `@init
#\${1:FeedbackSketch} "\${2:Feedback Trails}"
cs=RGB fps=60 res=512x512 dur=6.0
@decay=0.93[0.75..0.99:0.005]

@process
prevCol=prev_frame(x*0.99,y*0.99)
nib=exp(-hypot(x-cos(t*1.8)*0.48,y-sin(t*2.7)*0.42)*24.0)
R=clamp(prevCol.r*decay+nib*0.92,0.0,1.0)
G=clamp(prevCol.g*decay+nib*0.48,0.0,1.0)
B=clamp(prevCol.b*decay+nib*0.98,0.0,1.0)

@render
out=visual fmt=png clamp=on`,
    };
  }
  return {
    label: 'Feedback Loop',
    template: `program \${1:FeedbackSketch} "\${2:Feedback Trails}"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x512;
    duration: 6.0;
  }

  define {
    param decay = 0.93 in [0.75, 0.99] step 0.005;
  }
}

process {
  execute {
    let prevCol = prev_frame(x * 0.99, y * 0.99);
    let nib = exp(-hypot(x - cos(t * 1.8) * 0.48, y - sin(t * 2.7) * 0.42) * 24.0);
    R = clamp(prevCol.r * decay + nib * 0.92, 0.0, 1.0);
    G = clamp(prevCol.g * decay + nib * 0.48, 0.0, 1.0);
    B = clamp(prevCol.b * decay + nib * 0.98, 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  };
}

/**
 * Expands an Emmet abbreviation token into FBMSL source code with cursor selection range.
 * Returns null if `raw` does not match a known abbreviation.
 */
export function expandEmmetAbbreviation(
  raw: string,
  variant: FbmslVariant,
  baseIndent = ''
): EmmetExpansion | null {
  const token = raw.trim();
  if (!token) return null;

  let built: { template: string; label: string } | null = null;
  const parts = token.split(':');
  const head = parts[0].toLowerCase();
  const rest = parts.slice(1);

  if (token === '!' || head === 'fbmsl') {
    built = buildVisualBoilerplate(variant, 'RGB', '512x512');
  } else if (head === 'hsl' && rest.length === 1 && rest[0].toLowerCase() === 'vis') {
    built = buildVisualBoilerplate(variant, 'HSL', '512x512');
  } else if (head === 'hsl' && rest.length === 0) {
    built = {
      label: 'hsl() color output',
      template: variant === 'mslc' ? `=> hsl(\${1:fract(r + t * 0.05)}, 0.80, 0.52)` : `output hsl(\${1:fract(r + t * 0.05)}, 0.80, 0.52);`,
    };
  } else if (head === 'vis' || head === 'v') {
    let cs: string | undefined;
    let res: string | undefined;
    for (const part of rest) {
      if (SUPPORTED_CS.has(part.toUpperCase())) cs = part.toUpperCase();
      else if (/^\d+x\d+$/i.test(part)) res = part.toLowerCase();
      else return null;
    }
    built = buildVisualBoilerplate(variant, cs, res);
  } else if (head === 'aud' || head === 'audio' || head === 'a') {
    if (rest.length > 1) return null;
    built = buildAudioBoilerplate(variant, rest[0]);
  } else if (head === 'av') {
    let cs: string | undefined;
    let res: string | undefined;
    for (const part of rest) {
      if (SUPPORTED_CS.has(part.toUpperCase())) cs = part.toUpperCase();
      else if (/^\d+x\d+$/i.test(part)) res = part.toLowerCase();
      else return null;
    }
    built = buildAvBoilerplate(variant, cs, res);
  } else if (head === 'curve' || head === 'crv') {
    if (rest.length === 0) built = buildCurveBoilerplate(variant, false);
    else if (rest.length === 1 && rest[0].toLowerCase() === 'stroke') built = buildCurveBoilerplate(variant, true);
    else return null;
  } else if (token.toLowerCase() === 'stroke') {
    built = buildCurveBoilerplate(variant, true);
  } else if (head === 'sdf' && rest.length === 0) {
    built = buildSdfBoilerplate(variant);
  } else if ((head === 'mp' || head === 'bloom') && rest.length === 0) {
    built = buildMultiPassBoilerplate(variant);
  } else if ((head === 'fb' || head === 'feedback') && rest.length === 0) {
    built = buildFeedbackBoilerplate(variant);
  } else if (head === 'buf') {
    const name = sanitizeIdent(rest.join('_'), 'pass1');
    const inner =
      variant === 'mslc'
        ? `buffer ${name} {\n  prev=sample_buf(${name},x,y)\n  \${1:R=prev.r}\n}`
        : `buffer ${name} {\n  let prev = sample_buf(${name}, x, y);\n  \${1:R = prev.r;}\n}`;
    built = { label: `buffer ${name}`, template: inner };
  } else if (head === 'fn') {
    const spec = rest.join(':');
    const m = spec.match(/^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)$/);
    if (spec && !m) return null;
    const fnName = m ? m[1] : sanitizeIdent(spec, 'helper');
    const args = m ? m[2] : 'x, t';
    built = {
      label: `fn ${fnName}(${args})`,
      template:
        variant === 'mslc'
          ? `${fnName}(${args})=\${1:sin(x - t)}`
          : `fn ${fnName}(${args}) = \${1:sin(x - t)};`,
    };
  } else if (head === 'param' || head === 'p') {
    const spec = rest.join(':');
    // Match name=val[min..max:step] or name=val[min..max] or name=val or name
    const m = spec.match(
      /^([A-Za-z_][A-Za-z0-9_]*)(?:=(-?\d*\.?\d+))?(?:\[(-?\d*\.?\d+)\.\.(-?\d*\.?\d+)(?::(-?\d*\.?\d+))?\])?$/
    );
    const pName = m ? m[1] : '\${1:speed}';
    const defVal = m?.[2] ?? '1.0';
    const minVal = m?.[3] ?? '0.0';
    const maxVal = m?.[4] ?? '4.0';
    const stepVal = m?.[5] ?? '0.1';
    if (spec && !m) return null;
    built = {
      label: `param ${m ? m[1] : 'speed'}`,
      template:
        variant === 'mslc'
          ? `@${pName}=${defVal}[${minVal}..${maxVal}:${stepVal}]`
          : `param ${pName} = ${defVal} in [${minVal}, ${maxVal}] step ${stepVal};`,
    };
  } else if (head === 'let') {
    const name = rest.length > 0 ? sanitizeIdent(rest[0], 'val') : '${1:val}';
    built = {
      label: 'let binding',
      template:
        variant === 'mslc'
          ? `${name}=\${2:sin(r * 6.0 - t)}`
          : `let ${name} = \${2:sin(r * 6.0 - t)};`,
    };
  } else if (head === 'pal') {
    const name = rest.length > 0 ? sanitizeIdent(rest[0], 'grad') : '${1:grad}';
    built = {
      label: `palette ${rest[0] || 'grad'}`,
      template:
        variant === 'mslc'
          ? `palette ${name}=(0.0:"#0b1026", 0.35:"#1b5e91", 0.7:"#2dd4bf", 1.0:"#fef08a")`
          : `palette ${name} {\n  0.0: "#0b1026";\n  0.35: "#1b5e91";\n  0.7: "#2dd4bf";\n  1.0: "#fef08a";\n}`,
    };
  } else if (head === 'for') {
    const count = rest[0] && /^\d+$/.test(rest[0]) ? rest[0] : '4';
    built = {
      label: `loop (${count})`,
      template:
        variant === 'mslc'
          ? `repeat(${count}) {\n  k=__loop\n  \${1:acc=acc+k*0.1}\n}`
          : `for k = 0 to ${Math.max(0, Number(count) - 1)} {\n  \${1:acc = acc + k * 0.1;}\n}`,
    };
  } else if ((head === 'if' || head === 'ite') && rest.length === 0) {
    built = {
      label: 'ternary condition',
      template: `\${1:r < 0.5} ? 1.0 : 0.0`,
    };
  } else if (head === 'out' && rest.length === 1) {
    const sub = rest[0].toLowerCase();
    if (sub === 'rgb') {
      built = {
        label: 'RGB outputs',
        template:
          variant === 'mslc'
            ? `R=\${1:0.2}\nG=0.5\nB=0.9`
            : `R = \${1:0.2};\nG = 0.5;\nB = 0.9;`,
      };
    } else if (sub === 'hsv') {
      built = {
        label: 'HSV outputs',
        template:
          variant === 'mslc'
            ? `H=fract(\${1:0.55}+t*0.05)\nS=0.78\nV=0.92`
            : `H = fract(\${1:0.55} + t * 0.05);\nS = 0.78;\nV = 0.92;`,
      };
    } else if (sub === 'hsl') {
      built = {
        label: 'HSL outputs',
        template:
          variant === 'mslc'
            ? `H=fract(\${1:0.56}+t*0.05)\nS=0.80\nL=0.52`
            : `H = fract(\${1:0.56} + t * 0.05);\nS = 0.80;\nL = 0.52;`,
      };
    } else if (sub === 'vec2') {
      built = {
        label: 'vec2 curve output',
        template: variant === 'mslc' ? `=> vec2(\${1:cos(s)}, sin(s))` : `output vec2(\${1:cos(s)}, sin(s));`,
      };
    } else if (sub === 'polar') {
      built = {
        label: 'polar curve output',
        template: variant === 'mslc' ? `=> polar(\${1:0.7}, s)` : `output polar(\${1:0.7}, s);`,
      };
    } else if (sub === 'stroke') {
      built = {
        label: 'stroke curve output',
        template:
          variant === 'mslc'
            ? `=> stroke(\${1:px}, py, sid, 0.25, 0.85, 1.0, 2.0)`
            : `output stroke(\${1:px}, py, sid, 0.25, 0.85, 1.0, 2.0);`,
      };
    }
  } else if (head === 'fm' && rest.length === 0) {
    built = {
      label: 'FM osc + envelope',
      template:
        variant === 'mslc'
          ? `env=env_ar(fract(t*2.0)/2.0,0.008,0.22)\nsig=fm_osc(t,\${1:220.0},440.0,1.6*env)*env`
          : `let env = env_ar(fract(t * 2.0) / 2.0, 0.008, 0.22);\nlet sig = fm_osc(t, \${1:220.0}, 440.0, 1.6 * env) * env;`,
    };
  } else if (head === 'euclid' && rest.length === 0) {
    built = {
      label: 'Euclidean gate',
      template:
        variant === 'mslc'
          ? `gate=euclid(floor(t*4.0),\${1:5.0},8.0)`
          : `let gate = euclid(floor(t * 4.0), \${1:5.0}, 8.0);`,
    };
  } else if (head === 'smin' && rest.length === 0) {
    built = {
      label: 'Smooth SDF union',
      template: `smin(\${1:d1}, d2, 0.2)`,
    };
  } else if (head === 'rot' && rest.length === 0) {
    built = {
      label: '2D rotation pair',
      template:
        variant === 'mslc'
          ? `rx=rot2x(x,y,\${1:t*0.5})\nry=rot2y(x,y,t*0.5)`
          : `let rx = rot2x(x, y, \${1:t * 0.5});\nlet ry = rot2y(x, y, t * 0.5);`,
    };
  }

  if (!built) return null;

  const indented = applyIndent(built.template, baseIndent);
  const resolved = resolveTabstop(indented);
  return {
    abbr: token,
    label: built.label,
    text: resolved.text,
    selStart: resolved.selStart,
    selEnd: resolved.selEnd,
  };
}

/**
 * Character predicate for Emmet tokens preceding the caret.
 * Stops at whitespace, braces, semicolons, quotes, and unmatched operators.
 */
export function isEmmetTokenChar(ch: string): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9_!:\[\]\.=(),+-]/.test(ch);
}

/**
 * Extracts the Emmet-eligible token immediately before `offset`.
 */
export function getEmmetTokenBeforeCaret(
  text: string,
  offset: number
): { token: string; start: number; indent: string } {
  let start = offset;
  while (start > 0 && isEmmetTokenChar(text[start - 1])) start--;
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const leading = text.slice(lineStart, start).match(/^[ \t]*/)?.[0] ?? '';
  return {
    token: text.slice(start, offset),
    start,
    indent: leading,
  };
}

/**
 * Returns ranked Emmet suggestions matching a prefix for the active autocomplete popover.
 */
export function getEmmetSuggestions(
  prefix: string,
  variant: FbmslVariant
): Array<EmmetCatalogEntry & { previewLabel: string }> {
  const p = prefix.trim().toLowerCase();
  const out: Array<EmmetCatalogEntry & { previewLabel: string }> = [];

  for (const entry of EMMET_CATALOG) {
    if (!entry.variants.includes(variant)) continue;
    const keys = [entry.abbr, ...(entry.aliases ?? [])].map((k) => k.toLowerCase());
    if (!p) {
      out.push({ ...entry, previewLabel: entry.title });
      continue;
    }
    const matchesKey = keys.some((k) => k.startsWith(p) || (p.length >= 2 && k.includes(p)));
    const matchesDynamic = Boolean(
      p.includes(':') && entry.abbr.toLowerCase() === p.split(':')[0] && expandEmmetAbbreviation(p, variant)
    );
    if (matchesKey || matchesDynamic) {
      const dynamicExp = matchesDynamic ? expandEmmetAbbreviation(p, variant) : null;
      out.push({
        ...entry,
        abbr: matchesDynamic ? prefix.trim() : entry.abbr,
        previewLabel: dynamicExp ? dynamicExp.label : entry.title,
      });
    }
  }

  out.sort((a, b) => {
    const aExact = a.abbr.toLowerCase() === p ? 0 : 1;
    const bExact = b.abbr.toLowerCase() === p ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    const aStarts = a.abbr.toLowerCase().startsWith(p) ? 0 : 1;
    const bStarts = b.abbr.toLowerCase().startsWith(p) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    return a.abbr.localeCompare(b.abbr);
  });

  return out;
}
