import { FbmslMediaKind, FbmslVariant } from '@languages/core/types';

export interface WorkspaceProgram {
  id: string;
  name: string;
  filename: string;
  variant: FbmslVariant;
  domain: FbmslMediaKind;
  code: string;
  isPreset?: boolean;
  /** Optional parent folder ID inside the user workspace tree (null/undefined = root). */
  parentId?: string | null;
  updatedAt: number;
}

export const PRESET_PROGRAMS: WorkspaceProgram[] = [
  // =========================================================================
  // VISUAL FIELDS (.msls and .mslc)
  // =========================================================================
  {
    id: 'preset-msls-harmonic',
    name: 'Harmonic Field',
    filename: 'harmonic-field.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// FBMSL Standard (.msls) — Modular init / process / render blocks
program HarmonicField "Harmonic Interference Field"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 256x256;
    duration: 4.0;
    frame_offset: 0;
    time_offset: 0;
  }

  plugins {
    use math.trig as trig;
  }

  define {
    param freq = 7.5 in [2.0, 20.0] step 0.25;
    param twist = 1.0 in [0.0, 3.0] step 0.05;
  }
}

process {
  functions {
    // Hoisted block function: callable before its declaration
    fn radial(px, py) = hypot(px, py);
    fn ring(dist, ang, time) = sin(dist * freq - time * 2.2 + sin(ang * 4.0) * twist);
  }

  execute {
    let d = radial(x, y);
    let a = atan2(y, x);
    let w = ring(d, a, t) * 0.5 + 0.5;

    /* Ordered expression composition:
       seed expression establishes value, each prefixed line transforms sequentially */
    R(x, y, t) = { x, y, t;
      pow(w, 1.25);
      + 0.08;
      * (0.85 + 0.15 * cos(x * 3.0 + t))
    };
    G(x, y, t) = clamp(0.18 + 0.72 * sin(w * PI * 0.9), 0.0, 1.0);
    B(x, y, t) = clamp(0.32 + 0.64 * (1.0 - w * 0.65), 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  gamma: 1.0;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-yuv-custom',
    name: 'YUV Custom Channels',
    filename: 'yuv-custom.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Demonstrates explicit YUV colour space with custom channel names
program YuvCustom "YUV Luma & Chroma Field"

init {
  identity {
    colorspace: YUV;
    fps: 60;
    resolution: 256x256;
    duration: 4.0;
  }

  define {
    luma = Y;
    chroma_u = U;
    chroma_v = V;
    param scale = 3.2 in [1.0, 8.0] step 0.1;
    param drift = 0.25 in [0.0, 1.0] step 0.02;
  }
}

process {
  execute {
    let n = fbm(x * scale + t * drift, y * scale - t * drift * 0.6, 4);
    luma(x, y, t) = clamp(n * 0.92 + 0.06, 0.0, 1.0);
    chroma_u(x, y, t) = sin(x * 2.5 + t * 0.7) * 0.28;
    chroma_v(x, y, t) = cos(y * 2.5 - t * 0.5) * 0.28;
  }
}

render {
  mode: visual;
  format: canvas;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-implicit-rgb',
    name: 'Implicit RGB Defaults',
    filename: 'implicit-rgb.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Minimal explicit init with RGB colour space and required video duration
program ImplicitRgbDefaults "Minimal RGB Field"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 256x256;
    duration: 4.0;
  }
}

process {
  execute {
    R(x, y, t) = 0.5 + 0.5 * sin(x * 5.0 + t * 1.4);
    G(x, y, t) = 0.5 + 0.5 * cos(y * 5.0 - t * 1.2);
    B(x, y, t) = 0.5 + 0.5 * sin((x + y) * 3.5 + t);
  }
}`,
  },
  {
    id: 'preset-mslc-hsv-moire',
    name: 'HSV Phase Moire',
    filename: 'hsv-moire.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Compact MSLC (.mslc) — strict paragraph order: @init -> @process -> @render
#HsvMoire "HSV Phase Moire"
cs=HSV fps=60 res=256x256 dur=4.0
@density=15.0[4.0..30.0:0.5]
@shift=0.34[0.0..1.4:0.02]

@process
wave(dx,dy)=sin(hypot(x+dx,y+dy)*density-t*1.8)
m=(wave(-shift,0)+wave(shift,0))/2.0
H(x,y,t)=fract(0.56+m*0.18+t*0.03)
S(x,y,t)=0.62+0.28*abs(m)
V(x,y,t)={x,y,t; m*0.5+0.5; ^1.4; +0.12}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-checker',
    name: 'Calibration Checkerboard',
    filename: 'calibration-checker.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// High-contrast spatial transform calibration checkerboard
program CalibrationChecker "Calibration Checkerboard"

init {
  identity {
    colorspace: RGB;
    fps: 30;
    resolution: 512x512;
    duration: 4.0;
  }

  define {
    param cells = 8.0 in [2.0, 24.0] step 1.0;
    param speed = 0.0 in [0.0, 2.0] step 0.1;
  }
}

process {
  execute {
    let cx = floor((u + t * speed * 0.25) * cells);
    let cy = floor((v + t * speed * 0.25) * cells);
    let on = mod(cx + cy, 2.0);
    let lum = mix(0.09, 0.91, on);
    R(x, y, t) = lum;
    G(x, y, t) = lum;
    B(x, y, t) = lum;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-zone-plate',
    name: 'Radial Zone Plate',
    filename: 'radial-zone-plate.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#RadialZonePlate "Radial Zone Plate"
cs=GRAY fps=30 res=512x512 dur=4.0
@chirp=56.0[8.0..120.0:1.0]

@process
r2=x*x+y*y
L(x,y,t)=0.5+0.5*cos(r2*chirp-t*1.2)

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-color-bars',
    name: 'Color Bars & Steps',
    filename: 'color-bars.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#ColorBars "Color Bars & Gray Steps"
cs=RGB fps=30 res=512x384

@process
bar=floor(u*7.0)
in_bars=step(v,0.72)
in_gray=step(0.72,v)*step(v,0.84)
in_ramp=step(0.84,v)
gs=floor(u*8.0)/7.0
br=step(bar,0.5)+step(0.5,bar)*step(bar,1.5)+step(3.5,bar)*step(bar,4.5)+step(4.5,bar)*step(bar,5.5)
bg=step(bar,0.5)+step(0.5,bar)*step(bar,1.5)+step(1.5,bar)*step(bar,2.5)+step(2.5,bar)*step(bar,3.5)
bb=step(bar,0.5)+step(1.5,bar)*step(bar,2.5)+step(3.5,bar)*step(bar,4.5)+step(5.5,bar)
R(x,y,t)=br*in_bars+gs*in_gray+u*in_ramp
G(x,y,t)=bg*in_bars+gs*in_gray+(1.0-u)*0.8*in_ramp
B(x,y,t)=bb*in_bars+gs*in_gray+0.47*in_ramp

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-hsv-wheel',
    name: 'Polar HSV Color Wheel',
    filename: 'polar-hsv-wheel.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#PolarHsvWheel "Polar HSV Color Wheel"
cs=HSV fps=24 res=384x384 frames=120
@spin=0.25[0.0..1.5:0.05]

@process
mask=step(r,0.92)
H(x,y,t)=fract(theta/TAU+t*spin)
S(x,y,t)=clamp(r/0.92,0.0,1.0)*mask
V(x,y,t)=mix(0.06,0.95,mask)

@render
out=visual fmt=png clamp=on`,
  },

  // =========================================================================
  // AUDIO SIGNALS (.msls and .mslc)
  // =========================================================================
  {
    id: 'preset-msls-audio',
    name: 'FM Harmonic Bell',
    filename: 'fm-bell.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// FBMSL Audio synthesis program
program FmBell "FM Harmonic Bell"

init {
  identity {
    colorspace: GRAY;
    duration: 2.8;
    sample_rate: 44100;
  }

  define {
    param carrier = 220.0 in [80.0, 880.0] step 1.0;
    param ratio = 2.0 in [0.5, 6.0] step 0.25;
    param index = 3.0 in [0.0, 8.0] step 0.1;
  }
}

process {
  functions {
    fn osc(freq, time, modAmt) = sin(TAU * freq * time + modAmt);
  }

  execute {
    let mod = sin(TAU * carrier * ratio * t) * index * exp(-t * 2.1);
    let e = env(t, 0.008, 0.35, 0.28, 0.85, dur);
    let tone = osc(carrier, t, mod) * 0.78 + osc(carrier * 2.0, t, mod * 0.25) * 0.22;
    output tanh(tone * 1.25) * e * 0.85;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-sine-440',
    name: '440 Hz Sine Tone',
    filename: 'sine-440hz.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#Sine440 "440 Hz Reference Sine Tone"
cs=GRAY dur=2.0 sr=44100
@freq=440.0[110.0..1760.0:1.0]

@process
e=env(t,0.03,0.05,1.0,0.08,dur)
=> sin(TAU*freq*t)*e*0.55

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-msls-log-chirp',
    name: 'Log Frequency Sweep',
    filename: 'log-chirp.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Exponential frequency sweep from f0 to f1
program LogChirp "Log Frequency Sweep"

init {
  identity {
    colorspace: GRAY;
    duration: 2.5;
    sample_rate: 44100;
  }

  define {
    param f0 = 120.0 in [40.0, 600.0] step 10.0;
    param f1 = 2400.0 in [400.0, 6000.0] step 50.0;
  }
}

process {
  execute {
    let k = log(f1 / f0) / dur;
    let phase = TAU * f0 * (exp(k * t) - 1.0) / k;
    let e = env(t, 0.02, 0.05, 1.0, 0.08, dur);
    output sin(phase) * e * 0.5;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-major-triad',
    name: 'C Major Triad Pad',
    filename: 'major-triad.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#MajorTriad "C Major Triad Pad"
cs=GRAY dur=2.5 sr=44100
@root=261.63[130.0..523.0:1.0]

@process
voice(f)=sin(TAU*f*t)+0.25*sin(TAU*f*2.0*t)
e=min(1.0,t/0.12)*exp(-0.55*t)
sig=(voice(root)+voice(root*1.2599)+voice(root*1.4983))/3.75
=> sig*e*0.72

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-msls-shaped-noise',
    name: 'Shaped Noise Burst',
    filename: 'shaped-noise.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Soft-envelope pseudo-random noise burst
program ShapedNoise "Shaped Noise Burst"

init {
  identity {
    colorspace: GRAY;
    duration: 1.5;
    sample_rate: 44100;
  }

  define {
    param gain = 0.55 in [0.1, 1.0] step 0.05;
  }
}

process {
  execute {
    let raw = hash(i * 0.73) * 2.0 - 1.0;
    let e = env(t, 0.04, 0.1, 0.85, 0.18, dur);
    output raw * e * gain;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-harmonic-morph',
    name: 'Square–Saw Morph',
    filename: 'harmonic-morph.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#HarmonicMorph "Square-Saw Harmonic Morph"
cs=GRAY dur=2.0 sr=44100
@freq=220.0[80.0..660.0:1.0]

@process
u=t/dur
e=env(t,0.03,0.05,1.0,0.08,dur)
sq=square(TAU*freq*t)*0.55
sw=saw(TAU*freq*t)*0.55
=> mix(sq,sw,u)*e

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-msls-metronome',
    name: 'Metronome 120 BPM',
    filename: 'metronome-120bpm.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Four-beat rhythmic pulse train with accented downbeat
program Metronome120 "Metronome 120 BPM"

init {
  identity {
    colorspace: GRAY;
    duration: 2.0;
    sample_rate: 44100;
  }

  define {
    param bpm = 120.0 in [60.0, 200.0] step 2.0;
  }
}

process {
  execute {
    let beat_len = 60.0 / bpm;
    let beat_t = mod(t, beat_len);
    let beat_idx = mod(floor(t / beat_len), 4.0);
    let accent = step(beat_idx, 0.5);
    let click_f = mix(880.0, 1320.0, accent);
    output sin(TAU * click_f * beat_t) * exp(-55.0 * beat_t) * 0.7;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },

  // =========================================================================
  // PARAMETRIC CURVES (.msls and .mslc)
  // =========================================================================
  {
    id: 'preset-mslc-curve',
    name: 'Lissajous Curve',
    filename: 'lissajous.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#Lissajous "Lissajous Harmonic"
cs=RGB fps=60 res=256x256 dur=6.0
@kx=3.0[1.0..12.0:1.0]
@ky=4.0[1.0..12.0:1.0]
@phase=1.57[0.0..6.28:0.02]

@process
px=sin(kx*s+phase+t*0.45)*0.86
py=sin(ky*s)*0.86
=> vec2(px,py)

@render
out=curve fmt=png clamp=off`,
  },
  {
    id: 'preset-msls-sine-wave',
    name: 'Sine Wave Plot',
    filename: 'sine-wave.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// Reference sinusoidal wave curve over one full period
program SineWave "Unit Sine Wave"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x384;
    duration: 4.0;
  }

  define {
    param cycles = 1.0 in [0.5, 6.0] step 0.5;
    param amp = 0.8 in [0.1, 1.0] step 0.05;
  }
}

process {
  execute {
    let px = u * 2.0 - 1.0;
    let py = sin(u * TAU * cycles + t * 0.8) * amp;
    output vec2(px, py);
  }
}

render {
  mode: curve;
  format: png;
  clamp: false;
}`,
  },
  {
    id: 'preset-mslc-spiral',
    name: 'Archimedean Spiral',
    filename: 'archimedean-spiral.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#ArchimedeanSpiral "Archimedean Spiral"
cs=RGB fps=60 res=384x384 dur=4.0
@turns=3.0[1.0..8.0:0.5]

@process
rad=u*0.88
ang=u*TAU*turns+t*0.6
=> polar(rad,ang)

@render
out=curve fmt=png clamp=off`,
  },
  {
    id: 'preset-msls-rose',
    name: 'Five-Petal Rose',
    filename: 'rose-curve-k5.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// Polar rhodonea rose curve r = cos(k * theta)
program RoseCurve "Five-Petal Rose Curve"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 384x384;
    duration: 6.0;
  }

  define {
    param petals = 5.0 in [2.0, 12.0] step 1.0;
  }
}

process {
  execute {
    let ang = s;
    let rad = cos(petals * ang) * 0.88;
    output polar(rad, ang + t * 0.3);
  }
}

render {
  mode: curve;
  format: png;
  clamp: false;
}`,
  },
  {
    id: 'preset-mslc-damped',
    name: 'Damped Harmonic',
    filename: 'damped-harmonic.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#DampedHarmonic "Damped Harmonic Oscillator"
cs=RGB fps=60 res=512x384 dur=4.0
@decay=3.0[0.5..6.0:0.25]
@freq=28.0[6.0..60.0:1.0]

@process
px=u*2.0-1.0
py=exp(-decay*u)*cos(freq*u-t*2.0)*0.88
=> vec2(px,py)

@render
out=curve fmt=png clamp=off`,
  },
  {
    id: 'preset-msls-epitrochoid',
    name: 'Epitrochoid Curve',
    filename: 'epitrochoid.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// Normalized parametric rolling-circle epitrochoid curve
program Epitrochoid "Epitrochoid Curve"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 384x384;
    duration: 6.0;
  }

  define {
    param big_r = 5.0 in [2.0, 9.0] step 1.0;
    param small_r = 3.0 in [1.0, 6.0] step 1.0;
    param d = 4.0 in [0.5, 7.0] step 0.25;
  }
}

process {
  execute {
    let ang = u * TAU * 3.0;
    let sum_r = big_r + small_r;
    let inv_norm = 0.9 / (sum_r + d);
    let inner = (sum_r / small_r) * ang + t * 0.4;
    let px = (sum_r * cos(ang) - d * cos(inner)) * inv_norm;
    let py = (sum_r * sin(ang) - d * sin(inner)) * inv_norm;
    output vec2(px, py);
  }
}

render {
  mode: curve;
  format: png;
  clamp: false;
}`,
  },
  {
    id: 'preset-mslc-sinc',
    name: 'Sinc Impulse Curve',
    filename: 'sinc-cardinal.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#SincCardinal "Normalized Sinc Function"
cs=RGB fps=60 res=512x384
@span=6.0[2.0..12.0:0.5]

@process
xx=(u*2.0-1.0)*span
denom=PI*xx
yy=abs(xx)<0.001?1.0:sin(denom)/denom
=> vec2(u*2.0-1.0,yy*0.86-0.05)

@render
out=curve fmt=png clamp=off`,
  },
  {
    id: 'preset-msls-gaussian',
    name: 'Gaussian Bell Curve',
    filename: 'gaussian-bell.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// Standard normal probability density curve
program GaussianBell "Gaussian Bell Curve"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x384;
  }

  define {
    param sigma = 1.0 in [0.3, 2.5] step 0.05;
  }
}

process {
  execute {
    let xx = (u * 2.0 - 1.0) * 4.0;
    let g = exp(-0.5 * pow(xx / sigma, 2.0));
    output vec2(u * 2.0 - 1.0, g * 1.45 - 0.65);
  }
}

render {
  mode: curve;
  format: png;
  clamp: false;
}`,
  },
  // =========================================================================
  // AUDIOVISUAL (.msls and .mslc) — Synchronized Visual Field + Audio Signal
  // =========================================================================
  {
    id: 'preset-msls-av-pulse-reactor',
    name: 'Pulse Reactor (A/V)',
    filename: 'pulse-reactor.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `// Synchronized RGB shockwave field + sub-bass pulse synth
program PulseReactor "Pulse Reactor Audiovisual"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 256x256;
    duration: 2.0;
    sample_rate: 44100;
  }

  define {
    param pulse_hz = 2.0 in [1.0, 4.0] step 0.5;
    param base_hz = 110.0 in [55.0, 220.0] step 5.0;
  }
}

process {
  execute {
    let beat = fract(t * pulse_hz);
    let flash = exp(-beat * 6.0);
    let ring = exp(-abs(r - beat * 1.15) * 18.0) * (1.0 - beat);
    let wave = 0.5 + 0.5 * sin(r * 14.0 - t * TAU * pulse_hz);

    // Visual channels driven by the same beat envelope
    R(x, y, t) = clamp(0.06 + ring * 0.95 + flash * 0.25 * wave, 0.0, 1.0);
    G(x, y, t) = clamp(0.10 + ring * 0.55 + flash * 0.35 * (1.0 - r * 0.5), 0.0, 1.0);
    B(x, y, t) = clamp(0.18 + wave * 0.28 + ring * 0.85, 0.0, 1.0);

    // Audio output locked to the same beat phase & decay
    let pitch = base_hz * (1.0 + 1.8 * exp(-beat * 18.0));
    let sub = sin(TAU * pitch * beat / pulse_hz);
    let overtone = 0.35 * sin(TAU * base_hz * 2.0 * t) * flash;
    output tanh((sub * flash * 0.9 + overtone) * 1.3) * 0.72;
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-av-harmonic-bell',
    name: 'Harmonic Bell (A/V)',
    filename: 'hsv-harmonic-bell.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#HarmonicBell "HSV Interference & FM Bell"
cs=HSV fps=60 res=256x256 dur=2.5 sr=44100
@carrier=261.63[130.0..523.25:1.0]
@ratio=2.76[1.0..5.0:0.02]

@process
amp=exp(-t*1.65)
swirl=sin(r*11.0-theta*3.0-t*4.0)*0.5+0.5
H=fract(0.56+swirl*0.18+t*0.04)
S=clamp(0.45+0.5*(1.0-amp),0.0,1.0)
V=clamp((0.22+0.78*swirl)*(0.35+0.65*amp)*(1.0-smoothstep(0.95,1.45,r)),0.0,1.0)
mod=sin(TAU*carrier*ratio*t)*3.2*exp(-t*3.8)
=> tanh(sin(TAU*carrier*t+mod)*1.2)*amp*0.65

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-av-beat-grid',
    name: 'Beat Grid Synth (A/V)',
    filename: 'beat-grid-synth.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `// 120 BPM accented geometric grid synced to kick & click pulse
program BeatGridSynth "Beat Grid Audiovisual"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 320x240;
    duration: 2.0;
    sample_rate: 44100;
  }

  define {
    param bpm = 120.0 in [80.0, 160.0] step 4.0;
    param density = 4.0 in [2.0, 8.0] step 1.0;
  }
}

process {
  execute {
    let bps = bpm / 60.0;
    let tb = t * bps;
    let step_idx = floor(tb);
    let phase = fract(tb);
    let accent = mod(step_idx, 4.0) == 0.0 ? 1.0 : 0.65;
    let env_hit = exp(-phase * 10.0) * accent;

    let half_d = density * 0.5;
    let gx = abs(fract(x * half_d + 0.5) - 0.5);
    let gy = abs(fract(y * half_d + 0.5) - 0.5);
    let cell = 1.0 - smoothstep(0.06, 0.14 + env_hit * 0.16, min(gx, gy));
    let bar = 1.0 - smoothstep(0.08, 0.16, abs(u - fract(tb * 0.25)));

    R(x, y, t) = clamp(0.04 + cell * (0.25 + 0.75 * env_hit) + bar * 0.2, 0.0, 1.0);
    G(x, y, t) = clamp(0.08 + cell * (0.55 * env_hit) + bar * 0.48, 0.0, 1.0);
    B(x, y, t) = clamp(0.14 + cell * 0.65 + bar * 0.85, 0.0, 1.0);

    let kick = sin(TAU * (52.0 + 95.0 * exp(-phase * 26.0)) * phase / bps) * exp(-phase * 9.0);
    let tick = (hash(floor(t * 2400.0)) * 2.0 - 1.0) * exp(-phase * 38.0) * 0.28;
    output clamp((kick * 0.85 + tick) * accent, -1.0, 1.0);
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-av-chirp-zone',
    name: 'Chirp Zone Plate (A/V)',
    filename: 'chirp-zone-plate.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#ChirpZonePlate "Expanding Zone Plate & Log Sweep"
cs=YUV fps=60 res=256x256 dur=2.4 sr=44100
@f0=180.0[80.0..440.0:10.0]
@octaves=2.0[0.5..3.5:0.25]

@process
u_t=t/dur
k=2.0+6.0*u_t
zone=0.5+0.5*cos(r*r*TAU*k-t*8.0)
Y=clamp(0.12+zone*0.84,0.0,1.0)
U=sin(x*2.4+t*2.0)*0.24
V=cos(y*2.4-t*2.0)*0.24
phase=TAU*f0*dur/(octaves*log(2.0))*(pow(2.0,octaves*u_t)-1.0)
e=env(t,0.04,0.1,0.85,0.12,dur)
=> sin(phase)*e*0.62

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-mandelbrot-static',
    name: 'Mandelbrot (Static Loop)',
    filename: 'mandelbrot-static.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Static visual (no t parameter) demonstrating for loops and if/else
program MandelbrotStatic "Mandelbrot Set (Static)"

init {
  identity {
    colorspace: HSV;
    resolution: 512x384;
  }

  define {
    param max_iter = 64 in [12, 120] step 4;
    param zoom = 0.85 in [0.5, 4.0] step 0.05;
    param cx = -0.55 in [-1.5, 0.5] step 0.02;
    param cy = 0.0 in [-0.8, 0.8] step 0.02;
  }
}

process {
  execute {
    let inv_zoom = 1.0 / zoom;
    let inv_max_iter = 1.0 / max_iter;
    let cr = x * inv_zoom + cx;
    let ci = y * inv_zoom + cy;
    let zr = 0.0;
    let zi = 0.0;
    let zr2 = 0.0;
    let zi2 = 0.0;
    let escaped = 0.0;
    let iters = 0.0;

    for k = 0 to max_iter {
      if escaped == 0.0 {
        let nr = zr2 - zi2 + cr;
        let ni = 2.0 * zr * zi + ci;
        zr = nr;
        zi = ni;
        zr2 = zr * zr;
        zi2 = zi * zi;
        if zr2 + zi2 > 4.0 {
          escaped = 1.0;
          iters = k;
        }
      }
    }

    if escaped == 1.0 then {
      let s = iters * inv_max_iter;
      H(x, y) = fract(0.58 + s * 2.2);
      S(x, y) = 0.78;
      V(x, y) = clamp(0.25 + sqrt(s) * 0.85, 0.0, 1.0);
    } else {
      H(x, y) = 0.0;
      S(x, y) = 0.0;
      V(x, y) = 0.04;
    }
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-bands-if',
    name: 'Branch & Repeat Bands',
    filename: 'harmonic-bands-if.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#BranchRepeat "Static If/Else & Repeat"
cs=RGB res=256x256
@octaves=5[1..10:1]

@process
acc=0.0
freq=2.0
amp=0.55
repeat(octaves){acc=acc+amp*sin(x*freq+cos(y*freq)*1.2);freq=freq*1.85;amp=amp*0.52}
if acc>0.25 then {R=0.95;G=0.52;B=0.22} else if acc>-0.25 then {R=0.18;G=0.62;B=0.92} else {R=0.08;G=0.12;B=0.26}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-audio-organ-loop',
    name: 'Additive Organ (Loop/If)',
    filename: 'additive-organ.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Audio synthesis using a for loop for harmonics and if/else for chord changes
program AdditiveOrgan "Additive Harmonic Organ"

init {
  identity {
    colorspace: GRAY;
    duration: 2.4;
    sample_rate: 44100;
  }

  define {
    param base_hz = 220.0 in [110.0, 440.0] step 5.0;
    param harmonics = 6 in [1, 16] step 1;
  }
}

process {
  execute {
    let root = base_hz;
    if t >= dur * 0.66 then {
      root = base_hz * 1.4983;
    } else if t >= dur * 0.33 then {
      root = base_hz * 1.2599;
    }

    let seg_dur = dur / 3.0;
    let omega_t = TAU * root * t;
    let acc = 0.0;
    let norm = 0.0;
    for h = 1 to harmonics {
      let amp = 1.0 / h;
      acc = acc + sin(omega_t * h) * amp;
      norm = norm + amp;
    }

    let step_t = mod(t, seg_dur);
    let e = env(step_t, 0.015, 0.12, 0.68, 0.18, seg_dur);
    output (acc / norm) * e * 0.72;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-curve-fourier',
    name: 'Fourier Square (Loop/If)',
    filename: 'fourier-wave.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#FourierWave "Fourier Series Square Wave"
cs=RGB fps=60 res=512x384 dur=4.0
@terms=6[1..20:1]

@process
ang=u*TAU+t*0.5
four_pi=4.0/PI
acc=0.0
repeat(terms){
  n=2.0*__loop+1.0
  acc=acc+(four_pi/n)*sin(n*ang)
}
px=u*2.0-1.0
py=clamp(acc*0.65,-0.92,0.92)
if u<0.5 then => vec2(px,py) else => vec2(px,-py)

@render
out=curve fmt=png clamp=off`,
  },
  {
    id: 'preset-msls-av-sequencer',
    name: 'Step Sequencer (A/V Loop)',
    filename: 'sequencer-av.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `// 4-step audiovisual sequencer using if/else if/else and for loops
program SequencerAV "Step Sequencer Audiovisual"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 320x240;
    duration: 2.0;
    sample_rate: 44100;
  }

  define {
    param tempo = 120.0 in [80.0, 180.0] step 4.0;
    param rings = 4 in [2, 8] step 1;
  }
}

process {
  execute {
    let bps = tempo / 60.0;
    let tb = t * bps;
    let step_idx = mod(floor(tb), 4.0);
    let phase = fract(tb);
    let decay = exp(-phase * 7.0);

    let pitch = 220.0;
    let cr = 0.2;
    let cg = 0.6;
    let cb = 0.95;

    if step_idx == 0.0 then {
      pitch = 220.0;
      cr = 0.95;
      cg = 0.35;
      cb = 0.42;
    } else if step_idx == 1.0 then {
      pitch = 261.63;
      cr = 0.96;
      cg = 0.72;
      cb = 0.22;
    } else if step_idx == 2.0 then {
      pitch = 329.63;
      cr = 0.25;
      cg = 0.88;
      cb = 0.56;
    } else {
      pitch = 392.0;
      cr = 0.36;
      cg = 0.64;
      cb = 0.98;
    }

    let glow = 0.0;
    let ring_scale = (0.45 + phase * 0.65) / rings;
    for k = 1 to rings {
      let radius = k * ring_scale;
      glow = glow + exp(-abs(r - radius) * 24.0) / k;
    }
    let mix_g = glow * 0.75 + decay * 0.25;

    output rgb(
      clamp(0.05 + cr * mix_g, 0.0, 1.0),
      clamp(0.07 + cg * mix_g, 0.0, 1.0),
      clamp(0.11 + cb * mix_g, 0.0, 1.0)
    );

    let omega_t = TAU * pitch * t;
    let tone = 0.0;
    for h = 1 to 4 {
      tone = tone + sin(omega_t * h) / h;
    }
    output clamp(tone * 0.36 * decay, -1.0, 1.0);
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-art-rose-window',
    name: 'Cathedral Rose Window',
    filename: 'cathedral-stained-glass.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Static Gothic Rose Window — adaptive n-fold symmetry (odd or even n), leaded glass & FBM grain
#CathedralRose "Cathedral Rose Window"
cs=RGB res=640x480
@n=12[3..24:1]
@lead=0.011[0.005..0.025:0.001]
@light=1.42[0.8..1.9:0.04]

@process
folds=max(3.0,floor(n+0.5))
sector=TAU/folds
half_sec=sector*0.5
chord_s=sin(half_sec)
tp=theta+PI
a_fold=abs(mod(tp,sector)-half_sec)
;; Cartesian coordinates inside the symmetric wedge
wx=r*cos(a_fold)
wy=r*sin(a_fold)
r2=r*r
;; Concentric Gothic tracery distance fields
core_ring=abs(r-0.19)
mid_ring=abs(r-0.52)
outer_ring=abs(r-0.86)
spoke_d=abs(wy)
;; Adaptive pointed lancet arch scaled to sector chord width (works cleanly for odd & even n)
arch_cx=0.52
arch_cy=clamp(0.56*chord_s,0.055,0.28)
arch_rad=clamp(arch_cy*1.58,0.09,0.44)
d_arch1=abs(hypot(wx-arch_cx,wy-arch_cy)-arch_rad)
d_arch2=abs(hypot(wx-arch_cx,wy+arch_cy)-arch_rad)
lancet_rib=min(d_arch1,d_arch2)*step(0.19,r)*step(r,0.86)
;; Outer quatrefoil rosette medallions scaled proportionally to sector width
med_r=clamp(0.60*chord_s,0.048,0.145)
sub_r=clamp(0.46*chord_s,0.036,0.115)
med_cx=0.70*cos(half_sec)
med_cy=0.70*chord_s
med_d=hypot(wx-0.70,wy)
med_ring=abs(med_d-med_r)
sub_d=hypot(wx-med_cx,wy-med_cy)
sub_med=abs(sub_d-sub_r)
;; Inner trefoil ribs scaled to inner sector span
tref_r=clamp(0.42*chord_s,0.035,0.125)
tref_d=abs(hypot(wx-0.35,wy)-tref_r)
;; Combine all dark leaded iron cames
came_d=min(core_ring,min(mid_ring,min(outer_ring,spoke_d*step(0.18,r))))
came_d=min(came_d,min(med_ring,min(sub_med,tref_d)))
if r>0.19 && r<0.86 then {
  came_d=min(came_d,lancet_rib)
}
eff_lead=lead*clamp(0.65+0.45*(12.0/folds),0.55,1.25)
lead_mask=1.0-smoothstep(eff_lead*0.55,eff_lead*1.15,came_d)
inv_lead=1.0-lead_mask
bevel=0.42+0.58*smoothstep(eff_lead*0.5,eff_lead*2.0,came_d)
;; Handmade blown-glass texture + backlit caustic glow
glass_tex=fbm(x*9.5+1.7,y*9.5-2.3,4)
fine_grain=noise(x*28.0,y*28.0)
pane_id=floor(tp/sector)+floor(r*6.0)*3.0+step(sub_r,sub_med)*7.0
shard=hash(pane_id*1.37)
;; Jewel-toned cathedral palette (ruby, sapphire, emerald, amber gold, amethyst)
gr=0.14
gg=0.22
gb=0.48
if r<0.19 then {
  gr=1.0
  gg=0.76
  gb=0.22
} else if med_d<med_r then {
  gr=0.95
  gg=0.18
  gb=0.26
} else if sub_d<sub_r then {
  gr=0.98
  gg=0.78
  gb=0.20
} else if r<0.52 then {
  if shard<0.33 then {
    gr=0.14
    gg=0.46
    gb=0.98
  } else if shard<0.66 then {
    gr=0.92
    gg=0.18
    gb=0.34
  } else {
    gr=0.12
    gg=0.78
    gb=0.58
  }
} else if r<0.86 then {
  if shard<0.28 then {
    gr=0.98
    gg=0.66
    gb=0.14
  } else if shard<0.58 then {
    gr=0.16
    gg=0.52
    gb=0.98
  } else if shard<0.82 then {
    gr=0.68
    gg=0.22
    gb=0.88
  } else {
    gr=0.16
    gg=0.82
    gb=0.58
  }
} else {
  ;; Carved gothic limestone surround outside the rose window
  stone=0.06+0.07*fbm(x*14.0,y*14.0,4)
  masonry=0.84+0.16*smoothstep(0.0,0.03,abs(mod(r*4.0,1.0)-0.5))
  sm=stone*masonry
  gr=sm*0.95
  gg=sm*0.92
  gb=sm*1.06
}
;; Backlit luminance + specular glass rim + leaded iron override
halo=exp(-r2*0.42)*light
glass_lum=(0.76+0.52*glass_tex+0.10*fine_grain)*bevel*halo
if r<0.875 then {
  lit_m=glass_lum*inv_lead
  rr=gr*lit_m+0.025*lead_mask
  rg=gg*lit_m+0.028*lead_mask
  rb=gb*lit_m+0.038*lead_mask
  ;; Warm sunlit center flare
  flare=exp(-r2*18.0)*0.34
  R=clamp(rr+flare,0.0,1.0)
  G=clamp(rg+flare*0.78,0.0,1.0)
  B=clamp(rb+flare*0.35,0.0,1.0)
} else {
  rim_glow=exp(-max(0.0,r-0.86)*16.0)*0.22
  R=clamp(gr+rim_glow*0.9,0.0,1.0)
  G=clamp(gg+rim_glow*0.65,0.0,1.0)
  B=clamp(gb+rim_glow*0.45,0.0,1.0)
}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-art-domain-nebula',
    name: 'Domain-Warped Nebula',
    filename: 'domain-warp-nebula.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Animated triple domain-warped FBM oil-painting nebula with layered starfield
#DomainWarpNebula "Domain-Warped Cosmic Nebula"
cs=RGB fps=60 res=640x360 dur=6.0
@warp=2.8[0.8..4.5:0.1]
@drift=0.09[0.0..0.4:0.01]
@stars=0.9[0.0..1.5:0.05]

@process
px=x*1.55
py=y*1.55
ts=t*drift
;; Stage 1 vector warp field q(p, t)
qx=fbm(px+ts*1.1,py-ts*0.7,5)
qy=fbm(px+5.2-ts*0.8,py+1.3+ts*0.9,5)
;; Stage 2 nested warp field r(p + warp*q)
pxw=px+warp*qx
pyw=py+warp*qy
rx=fbm(pxw+1.7+ts*0.6,pyw+9.2-ts*0.5,5)
ry=fbm(pxw+8.3-ts*0.4,pyw+2.8+ts*0.7,5)
;; Stage 3 final density & ridge structure
f=fbm(px+warp*rx,py+warp*ry,6)
qmag=clamp(hypot(qx-0.5,qy-0.5)*2.4,0.0,1.0)
rmag=clamp(rx*1.15,0.0,1.0)
rmag2=rmag*rmag
ridge_b=1.0-abs(f*2.0-1.0)
ridge=ridge_b*ridge_b*ridge_b
;; Oil-paint cosmic palette: obsidian indigo -> cerulean -> molten amber -> ivory
b1=clamp(pow(f,1.8)*2.4,0.0,1.0)
b2=clamp(pow(qmag,1.4)*1.05,0.0,1.0)*0.68
b3=clamp(ridge*0.72+rmag2*rmag2*0.55,0.0,1.0)*0.62
cr=mix(mix(mix(0.025,0.06,b1),0.94,b2),0.99,b3)
cg=mix(mix(mix(0.032,0.34,b1),0.46,b2),0.89,b3)
cb=mix(mix(mix(0.075,0.52,b1),0.14,b2),0.72,b3)
;; Soft dust-lane shadows + cinematic edge vignette
dust=smoothstep(0.32,0.72,f)
vig=clamp(1.0-r*r*0.32,0.22,1.0)
dust_rg=(0.16+1.05*dust)*vig
cr=cr*dust_rg
cg=cg*dust_rg
cb=cb*(0.22+1.02*dust)*vig
;; Multi-layer procedural starfield glints
sglow=0.0
repeat(3){
  sc=10.0+__loop*7.5
  gx=x*sc+__loop*13.7
  gy=y*sc-__loop*9.3
  ix=floor(gx)
  iy=floor(gy)
  h1=hash(ix+__loop*31.0,iy-__loop*17.0)
  if h1>0.68 then {
    fx=fract(gx)-0.5
    fy=fract(gy)-0.5
    h2=hash(ix*1.7+3.1,iy*2.3+7.9)
    dx=fx-(h1-0.5)*0.65
    dy=fy-(h2-0.5)*0.65
    tw=0.65+0.35*sin(t*(1.4+h1*2.2)+h2*TAU)
    sglow=sglow+exp(-(dx*dx+dy*dy)*220.0)*tw*(0.55+0.45*h2)
  }
}
;; Filmic curve & final colour output
sg=sglow*stars
rr=cr+sg*0.95
rg=cg+sg*0.90
rb=cb+sg
R=clamp(pow(max(rr,0.0),0.92),0.0,1.0)
G=clamp(pow(max(rg,0.0),0.92),0.0,1.0)
B=clamp(pow(max(rb,0.0),0.92),0.0,1.0)

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-art-kifs-relic',
    name: 'KIFS Golden Filigree',
    filename: 'kifs-relic.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Kaleidoscopic IFS fractal filigree — antique gold, lapis lazuli & obsidian inlay
#KifsRelic "KIFS Golden Filigree"
cs=RGB fps=60 res=560x560 frames=360
@folds=8[5..11:1]
@twist=0.72[0.2..1.4:0.02]
@scale=1.52[1.28..1.72:0.02]
@spin=0.06[0.0..0.3:0.01]

@process
;; Rotate entire frame gently
a0=t*spin
ca0=cos(a0)
sa0=sin(a0)
px=(x*ca0-y*sa0)*1.32
py=(x*sa0+y*ca0)*1.32
min_ring=9.0
min_axis=9.0
min_pt=9.0
trap_id=0.0
inv_folds=1.0/max(folds-1.0,1.0)
t_osc=t*0.35
;; Kaleidoscopic Iterated Function System folding loop
repeat(folds){
  px=abs(px)
  py=abs(py)
  if px<py then {
    tmp=px
    px=py
    py=tmp
  }
  ang=twist+__loop*0.11+0.05*sin(t_osc+__loop*0.7)
  c=cos(ang)
  s=sin(ang)
  nx=px*c-py*s
  ny=px*s+py*c
  px=nx*scale-0.68
  py=ny*scale-0.24
  d_ring=abs(hypot(px,py)-0.46)
  d_axis=min(abs(px),abs(py))
  d_pt=hypot(px-0.22,py-0.18)
  if d_ring<min_ring then {
    min_ring=d_ring
    trap_id=__loop*inv_folds
  }
  min_axis=min(min_axis,d_axis)
  min_pt=min(min_pt,d_pt)
}
;; Material masks from fractal orbit traps
gold_wire=exp(-min_ring*24.0)
hairline=exp(-min_axis*38.0)*0.75
jewel=exp(-min_pt*11.0)
bevel=smoothstep(0.015,0.16,min_ring)
etch=fbm(x*16.0,y*16.0,3)
;; Layered materials: obsidian recess -> lapis enamel -> brushed gold -> pearl jewel
if gold_wire>0.46 then {
  ;; Brushed antique gold filigree ridges
  sheen=0.84+0.36*sin(atan2(py,px)*2.0+r*6.0-t*0.6)+0.16*etch
  R=clamp(1.00*sheen,0.0,1.0)
  G=clamp(0.80*sheen,0.0,1.0)
  B=clamp(0.32*sheen,0.0,1.0)
} else if trap_id>0.26 then {
  ;; Deep lapis lazuli inlay with subtle gold fleck
  fleck=step(0.76,noise(x*42.0,y*42.0))*0.48
  shade=(0.55+0.65*bevel)*(0.82+0.35*etch)
  R=clamp(0.08*shade+jewel*0.88+fleck*0.85,0.0,1.0)
  G=clamp(0.28*shade+jewel*0.84+fleck*0.68,0.0,1.0)
  B=clamp(0.82*shade+jewel*0.98+fleck*0.22,0.0,1.0)
} else {
  ;; Engraved charcoal obsidian with delicate hairline gilt
  base=(0.05+0.12*bevel)*(0.75+0.4*etch)
  R=clamp(base*0.95+hairline*0.82+jewel*0.72,0.0,1.0)
  G=clamp(base*0.98+hairline*0.64+jewel*0.58,0.0,1.0)
  B=clamp(base*1.25+hairline*0.26+jewel*0.38,0.0,1.0)
}
;; Outer frame vignette for gallery framing
vig=clamp(1.0-max(0.0,r-0.68)*0.65,0.35,1.0)
R=clamp(R*vig+gold_wire*0.22,0.0,1.0)
G=clamp(G*vig+gold_wire*0.16,0.0,1.0)
B=clamp(B*vig+gold_wire*0.05,0.0,1.0)

@render
out=visual fmt=png clamp=on`,
  },
];
