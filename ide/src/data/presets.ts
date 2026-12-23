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
    id: 'preset-msls-cmyk-print',
    name: 'CMYK Halftone Print',
    filename: 'cmyk-print.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Demonstrates explicit CMYK subtractive colour space with rotated halftone screen angles
program CmykHalftone "CMYK Offset Halftone"

init {
  identity {
    colorspace: CMYK;
    fps: 60;
    resolution: 256x256;
    duration: 4.0;
  }

  define {
    param screen_freq = 28.0 in [8.0, 64.0] step 1.0;
    param ink_gain = 0.85 in [0.2, 1.2] step 0.05;
    param drift = 0.45 in [0.0, 1.5] step 0.05;
  }
}

process {
  functions {
    fn dot_screen(px, py, ang, freq, level) = 1.0 - smoothstep(sqrt(clamp(level, 0.0, 1.0)) * 0.56 - 0.06, sqrt(clamp(level, 0.0, 1.0)) * 0.56 + 0.06, hypot(fract((px * cos(ang) - py * sin(ang)) * freq) - 0.5, fract((px * sin(ang) + py * cos(ang)) * freq) - 0.5));
  }

  execute {
    let phase = t * drift;
    let wave_c = 0.5 + 0.5 * sin(x * 3.1 + phase + fbm(x * 2.2, y * 2.2, 2) * 1.4);
    let wave_m = 0.5 + 0.5 * cos(y * 3.4 - phase * 0.9 + r * 2.0);
    let wave_y = 0.5 + 0.5 * sin((x + y) * 2.8 + phase * 1.2);
    let key_base = smoothstep(0.55, 1.15, r) * 0.65;

    C = dot_screen(x, y, 0.2618, screen_freq, wave_c * ink_gain);
    M = dot_screen(x, y, 1.3090, screen_freq, wave_m * ink_gain);
    Y = dot_screen(x, y, 0.0, screen_freq, wave_y * ink_gain * 0.92);
    K = dot_screen(x, y, 0.7854, screen_freq, key_base);
  }
}

render {
  mode: visual;
  format: canvas;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-hex-mosaic',
    name: 'HEX Palette Mosaic',
    filename: 'hex-mosaic.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Packed 24-bit HEX colour space with 0xRRGGBB literals and array lookup
@init
#HexMosaic "HEX Palette Mosaic"
cs=HEX fps=60 res=256x256 dur=4.0
@tiles=10.0[4.0..24.0:1.0]
@speed=0.8[0.0..2.5:0.05]

@process
swatches=[0x0f172a,0x1d4ed8,0x06b6d4,0xf59e0b,0xf43f5e,0xfef08a]
gx=floor((u*tiles))
gy=floor((v*tiles))
fx=fract(u*tiles)-0.5
fy=fract(v*tiles)-0.5
n=noise(gx*0.35+t*speed*0.4,gy*0.35-t*speed*0.3)
wave=0.5+0.5*sin((gx-gy)*0.45+t*speed*1.6+n*3.0)
idx=floor(clamp(wave*5.99,0.0,5.0))
edge=max(abs(fx),abs(fy))
H=edge>0.44 ? 0x090d16 : swatches[idx]

@render
out=visual fmt=canvas clamp=on`,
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
    name: 'Lissajous Curve (Audio)',
    filename: 'lissajous.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Oscilloscope Lissajous figure paired with its exact dual-tone harmonic audio
#Lissajous "Lissajous Harmonic"
cs=RGB fps=60 res=256x256 dur=6.0 sr=44100
@kx=3.0[1.0..12.0:1.0]
@ky=4.0[1.0..12.0:1.0]
@phase=1.57[0.0..6.28:0.02]

@process
px=sin(kx*s+phase+t*0.45)*0.86
py=sin(ky*s)*0.86
=> vec2(px,py)
;; Synchronized pure harmonic pair (base 110 Hz) matching the Lissajous X:Y ratio
base_f=110.0
tone_x=sin(TAU*base_f*kx*t+phase+t*0.45)
tone_y=sin(TAU*base_f*ky*t)
fade=smoothstep(0.0,0.05,t)*(1.0-smoothstep(dur-0.15,dur,t))
=> (tone_x*0.48+tone_y*0.48)*fade*0.62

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
    name: 'Fourier Square (Audio)',
    filename: 'fourier-wave.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Additive Fourier square-wave plot paired with its exact odd-harmonic synth tone
#FourierWave "Fourier Series Square Wave"
cs=RGB fps=60 res=512x384 dur=4.0 sr=44100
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
;; Exact odd-harmonic additive audio matching the drawn Fourier term count
a_ang=TAU*164.81*t
a_sum=0.0
repeat(terms){
  nh=2.0*__loop+1.0
  a_sum=a_sum+(four_pi/nh)*sin(nh*a_ang)
}
fade=smoothstep(0.0,0.04,t)*(1.0-smoothstep(dur-0.12,dur,t))
=> clamp(a_sum*0.42,-1.0,1.0)*fade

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
  {
    id: 'preset-msls-art-cathedral-fm',
    name: 'Cathedral FM Bell Choir',
    filename: 'cathedral-fm-choir.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Polyphonic D-Dorian FM bell choir with detuned shimmer pad and 3-tap cathedral echo
program CathedralFmChoir "Cathedral FM Bell Choir"

init {
  identity {
    colorspace: GRAY;
    duration: 4.8;
    sample_rate: 44100;
  }

  define {
    param tempo = 100.0 in [70.0, 150.0] step 2.0;
    param brightness = 2.6 in [0.6, 5.0] step 0.1;
    param shimmer = 0.48 in [0.0, 0.9] step 0.02;
  }
}

process {
  functions {
    fn bell_voice(tau, freq, idx_amt) = (sin(TAU * freq * tau + idx_amt * exp(-tau * 4.5) * sin(TAU * freq * 2.756 * tau)) * 0.65 + sin(TAU * freq * 3.0 * tau) * 0.22 * exp(-tau * 7.2) + sin(TAU * freq * 0.5 * tau) * 0.35 * exp(-tau * 2.2)) * (1.0 - exp(-tau * 180.0)) * exp(-tau * 2.3);
  }

  execute {
    let melody = [293.66, 349.23, 392.00, 440.00, 523.25, 440.00, 392.00, 329.63];
    let basses = [146.83, 146.83, 196.00, 196.00, 174.61, 174.61, 130.81, 164.81];
    let bps = tempo / 60.0;
    let step_dur = 1.0 / bps;
    let beat = t * bps;
    let step_idx = floor(mod(beat, 8.0));
    let local_t = mod(t, step_dur);

    // Primary FM bell strike + soft harmonic tail from previous step
    let f_now = melody[step_idx];
    let prev_idx = floor(mod(step_idx + 7.0, 8.0));
    let f_prev = melody[prev_idx];
    let bell = bell_voice(local_t, f_now, brightness) + bell_voice(local_t + step_dur, f_prev, brightness * 0.85) * 0.55;

    // 3-tap cathedral feedback delay shimmer
    let echo = 0.0;
    for tap = 1 to 3 {
      let dt = tap * 0.18;
      let tap_t = max(t - dt, 0.0);
      let gate = t > dt ? 1.0 : 0.0;
      let t_idx = floor(mod(tap_t * bps, 8.0));
      let t_loc = mod(tap_t, step_dur);
      let tap_gain = pow(0.54, tap);
      echo = echo + bell_voice(t_loc, melody[t_idx] * (tap == 2 ? 1.5 : 1.0), brightness * 0.7) * tap_gain * gate;
    }

    // Lush detuned Dorian pad bed + sub anchor
    let root = basses[step_idx];
    let lfo = 0.5 + 0.5 * sin(t * 0.85);
    let pad = (sin(TAU * root * 1.003 * t) + sin(TAU * root * 0.997 * t) + sin(TAU * root * 1.4983 * t) * 0.65 + sin(TAU * root * 2.004 * t) * (0.35 + 0.25 * lfo)) * 0.11;
    let sub = sin(TAU * root * 0.5 * t) * 0.16;

    // Smooth global phrase envelope to prevent loop clicks
    let fade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(dur - 0.25, dur, t));
    let mix_sig = (bell * 0.56 + echo * shimmer + pad + sub) * fade;
    output tanh(mix_sig * 1.35) * 0.86;
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-art-acid-arp',
    name: 'Acid Bassline & Arp',
    filename: 'acid-arp.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; 16-step minor pentatonic TB-303 style resonant bassline, kick & crisp hat groove
#AcidArp "Acid Bassline & Arp"
cs=GRAY dur=4.0 sr=44100
@bpm=128.0[96.0..160.0:2.0]
@resonance=1.8[0.4..3.6:0.1]
@drive=1.9[0.8..3.5:0.1]

@process
notes=[55.0,55.0,110.0,55.0,65.41,55.0,73.42,82.41,55.0,110.0,55.0,82.41,98.0,73.42,65.41,61.74]
accents=[1.0,0.4,0.9,0.3,0.85,0.4,0.75,1.0,0.5,0.95,0.4,0.7,1.0,0.6,0.8,0.5]
gates=[1,0,1,1,1,0,1,1,1,1,0,1,1,1,1,0]
sixteenth=60.0/(bpm*4.0)
pos=t/sixteenth
idx=floor(mod(pos,16.0))
st=mod(t,sixteenth)
freq=notes[idx]
acc=accents[idx]
on=gates[idx]
;; Resonant sweeping filter envelope over band-limited sawtooth harmonics
fenv=exp(-st*(10.0-acc*3.5))
cutoff=1.3+fenv*(4.2+resonance*0.9)*acc
acid=0.0
repeat(5){
  h=__loop+1.0
  peak=exp(-abs(h-cutoff)*1.15)*resonance*0.55
  acid=acid+sin(TAU*freq*h*t)*(1.0/h)*(1.0+peak)*exp(-max(0.0,h-cutoff)*0.65)
}
aenv=(1.0-exp(-st*220.0))*exp(-st*(6.5-acc*2.2))*on
bass=acid*aenv*(0.42+acc*0.24)
;; Punchy 4-on-the-floor kick drum on beats 0, 4, 8, 12
kpos=mod(t,sixteenth*4.0)
kpitch=46.0+155.0*exp(-kpos*30.0)
kick=sin(TAU*(46.0*kpos+(155.0/30.0)*(1.0-exp(-kpos*30.0))))*exp(-kpos*11.5)*0.62
;; Crisp off-beat metallic hi-hat
hpos=mod(t+sixteenth*2.0,sixteenth*4.0)
hat=0.0
if hpos<0.075 then {
  hnoise=hash(floor(t*18000.0),idx)*2.0-1.0
  hat=hnoise*exp(-hpos*58.0)*0.22
}
;; Subtle stereo-like delay bounce on acid lead + analog soft-clip drive
d_t=max(t-sixteenth*3.0,0.0)
d_idx=floor(mod(d_t/sixteenth,16.0))
d_st=mod(d_t,sixteenth)
delay=t>sixteenth*3.0 ? sin(TAU*notes[d_idx]*2.0*d_t)*exp(-d_st*14.0)*0.16*gates[d_idx] : 0.0
fade=smoothstep(0.0,0.02,t)*(1.0-smoothstep(dur-0.08,dur,t))
=> tanh((bass+kick+hat+delay)*drive)*fade*0.85

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-mslc-art-aurora-symphony',
    name: 'Aurora Harmonics (A/V)',
    filename: 'aurora-symphony.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Domain-warped northern lights curtains locked to a Cmaj7 shimmer pad & bell arp
#AuroraSymphony "Aurora Harmonics"
cs=RGB fps=60 res=480x270 dur=4.0 sr=44100
@bpm=96.0[60.0..140.0:2.0]
@curtains=4[2..6:1]
@warp=1.8[0.5..3.2:0.1]
palette aurora=(0.0:"#050918", 0.28:"#083b4a", 0.55:"#10e8a4", 0.78:"#54b9ff", 0.92:"#b967ff", 1.0:"#fff3fd")

@process
chords=[130.81,164.81,196.00,246.94]
bps=bpm/60.0
beat=t*bps
c_idx=floor(mod(beat,4.0))
phase=fract(beat)
pulse=exp(-phase*4.5)
root=chords[c_idx]
;; Domain-warped vertical aurora curtains responding to the chord pulse
wx=x*1.85+fbm(x*1.6+t*0.18,y*1.2-t*0.1,3)*warp
wy=y*0.95+t*0.08
ribbon=0.0
repeat(curtains){
  k=__loop+1.0
  center=sin(wx*(1.15+k*0.32)+t*(0.24+k*0.09)+k*1.7)*0.42+0.12
  band=exp(-abs(y-center)*(6.5+k*1.6))
  rays=0.55+0.45*sin(wx*(7.0+k*3.0)+fbm(wx*2.0,wy*2.0,2)*4.0-t*1.1)
  ribbon=ribbon+band*rays*(0.32+pulse*0.24)*(1.0/(0.7+k*0.32))
}
;; Sky gradient + twinkling stars behind the aurora
sky_t=clamp(0.18-y*0.22+fbm(x*2.0,y*2.0+t*0.03,2)*0.12,0.0,1.0)
sx=floor(u*48.0)
sy=floor(v*28.0)
sh=hash(sx,sy)
star_d=hypot(fract(u*48.0)-0.5,fract(v*28.0)-0.5)
star=sh>0.965 ? exp(-star_d*star_d*120.0)*(0.5+0.5*sin(t*3.5+sh*TAU+pulse*2.0))*(1.0-clamp(ribbon*1.3,0.0,1.0)) : 0.0
pal_u=clamp(ribbon*0.95+sky_t*0.35+(c_idx/4.0)*0.08,0.0,1.0)
col=palette(aurora,pal_u)
horizon=exp(-abs(y+0.85)*5.0)*0.22
R=clamp(col.r+star*0.95+horizon*0.25,0.0,1.0)
G=clamp(col.g+star*0.98+horizon*0.55,0.0,1.0)
B=clamp(col.b+star+horizon*0.75,0.0,1.0)
;; Synchronized lush Cmaj7 shimmer pad & crystalline bell arpeggio
pad=(sin(TAU*root*t)+sin(TAU*root*1.2599*t)*0.7+sin(TAU*root*1.4983*t)*0.65+sin(TAU*root*1.8877*t)*0.45)*0.14
arp_f=root*(c_idx==3 ? 3.0 : 2.0)
bell=(sin(TAU*arp_f*t+1.6*pulse*sin(TAU*arp_f*2.0*t))+sin(TAU*arp_f*1.5*t)*0.3)*pulse*0.34
sub=sin(TAU*root*0.5*t)*(0.18+0.12*pulse)
fade=smoothstep(0.0,0.04,t)*(1.0-smoothstep(dur-0.12,dur,t))
=> tanh((pad+bell+sub)*1.15)*fade*0.85

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-art-solar-orrery',
    name: 'Solar Orrery (A/V)',
    filename: 'solar-orrery.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `// Mechanical celestial clockwork orrery with meridian-locked pentatonic planet chimes
program SolarOrrery "Solar Orrery Audiovisual"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 480x360;
    duration: 4.0;
    sample_rate: 44100;
  }

  define {
    param speed = 1.0 in [0.4, 2.0] step 0.1;
    param harmony = 1.0 in [0.5, 2.0] step 0.1;
    param glow = 1.15 in [0.5, 2.0] step 0.05;
  }
}

process {
  execute {
    let radii = [0.28, 0.46, 0.64, 0.82];
    let speeds = [1.0, 2.0, 3.0, 5.0];
    let pitches = [261.63, 329.63, 392.00, 523.25];
    let colors_hex = [0x38bdf8, 0xfbbf24, 0x34d399, 0xf472b6];

    let tt = t * speed;
    let sun_gran = fbm(x * 8.0 + t * 0.35, y * 8.0 - t * 0.28, 3);
    let sun_core = exp(-r * r * 68.0) * (1.2 + sun_gran * 0.45);
    let corona = exp(-r * 6.5) * (0.45 + 0.15 * sin(theta * 8.0 + t * 1.4)) * glow;

    let cr = 0.025 + sun_core * 1.1 + corona * 0.95;
    let cg = 0.032 + sun_core * 0.82 + corona * 0.52;
    let cb = 0.068 + sun_core * 0.35 + corona * 0.14;

    // Brass orbital rings, meridian crosshair, planets & trailing comet arcs
    let cross = exp(-abs(x) * 180.0) * smoothstep(0.95, 0.16, r) * 0.14;
    cr = cr + cross * 0.85;
    cg = cg + cross * 0.72;
    cb = cb + cross * 0.42;

    let audio_acc = 0.0;
    for k = 0 to 3 {
      let orbit_r = radii[k];
      let w_k = speeds[k];
      let ang = tt * (TAU / dur) * w_k + k * 0.785;
      let px = cos(ang) * orbit_r;
      let py = sin(ang) * orbit_r;
      let ring = exp(-abs(r - orbit_r) * 140.0) * 0.28;
      let d_pl = dist2(x, y, px, py);
      let hit = pow(max(0.0, cos(ang)), 12.0);
      let p_glow = exp(-d_pl * d_pl * (900.0 - hit * 320.0)) * (0.9 + hit * 0.6) * glow;
      let trail_ang = mod(ang - theta + TAU * 4.0, TAU);
      let trail = exp(-abs(r - orbit_r) * 65.0) * exp(-trail_ang * 2.8) * 0.35;

      let pcol = hex(colors_hex[k]);
      cr = cr + ring * 0.62 + (p_glow + trail) * pcol.r;
      cg = cg + ring * 0.54 + (p_glow + trail) * pcol.g;
      cb = cb + ring * 0.34 + (p_glow + trail) * pcol.b;

      // Audio chime locked tightly to planet meridian crossing (cos(ang) -> 1)
      let f_k = pitches[k] * harmony;
      let env_k = pow(0.5 + 0.5 * cos(ang), 10.0);
      audio_acc = audio_acc + (sin(TAU * f_k * t) + sin(TAU * f_k * 2.0 * t) * 0.28 * env_k) * (0.14 + env_k * 0.26);
    }

    // Distant warm cosmic drone synchronized to solar pulse
    let drone = sin(TAU * 65.41 * harmony * t) * (0.16 + 0.06 * sin(t * 2.0)) + sin(TAU * 130.81 * harmony * t) * 0.08;
    let vig = clamp(1.0 - r * r * 0.25, 0.35, 1.0);
    R = clamp(cr * vig, 0.0, 1.0);
    G = clamp(cg * vig, 0.0, 1.0);
    B = clamp(cb * vig, 0.0, 1.0);

    let fade = smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(dur - 0.1, dur, t));
    output tanh((audio_acc + drone) * 0.85) * fade * 0.82;
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-art-harmonograph',
    name: 'Victorian Harmonograph (Audio)',
    filename: 'victorian-harmonograph.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// 4-pendulum damped rotary harmonograph with coupled bowed-brass harmonic audio
program VictorianHarmonograph "Victorian Harmonograph"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 560x560;
    duration: 6.0;
    sample_rate: 44100;
  }

  define {
    param ratio_x = 3.0 in [1.0, 7.0] step 0.25;
    param ratio_y = 2.0 in [1.0, 7.0] step 0.25;
    param damping = 1.45 in [0.1, 3.5] step 0.05;
  }
}

process {
  execute {
    let sweep = u * 18.0 * TAU;
    let env_d = exp(-u * damping);
    let env_r = exp(-u * damping * 0.72);
    let drift = t * 0.42;

    // Two coupled X pendulums + two coupled Y pendulums with gentle detune
    let px = (sin(sweep * ratio_x + drift) * 0.56 + sin(sweep * (ratio_x + 0.015) - drift * 0.65 + 1.1) * 0.44) * env_d;
    let py = (sin(sweep * ratio_y + PI * 0.5 + drift * 0.8) * 0.55 + sin(sweep * (ratio_y + 1.008) + 0.45 - drift * 0.45) * 0.45) * env_r;

    // Subtle rotary table drift
    let ct = cos(sweep * 0.055 + t * 0.15);
    let st = sin(sweep * 0.055 + t * 0.15);
    let rx = (px * ct - py * st) * 0.92;
    let ry = (px * st + py * ct) * 0.92;
    output vec2(rx, ry);

    // Coupled 4-pendulum harmonic resonance audio following the same ratios & damping
    let root = 98.0;
    let a_env = exp(-mod(t, 3.0) * damping * 0.42) * (0.45 + 0.55 * smoothstep(0.0, 0.04, mod(t, 3.0)));
    let a_lfo = 0.5 + 0.5 * sin(t * 0.42);
    let voice_x = sin(TAU * root * ratio_x * t + drift) * 0.5 + sin(TAU * root * (ratio_x + 0.015) * t - drift * 0.65) * 0.4;
    let voice_y = sin(TAU * root * ratio_y * t + PI * 0.5) * 0.5 + sin(TAU * root * (ratio_y + 1.008) * t) * (0.28 + 0.16 * a_lfo);
    let sub = sin(TAU * root * t) * 0.35;
    let fade = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(dur - 0.18, dur, t));
    output tanh((voice_x * 0.34 + voice_y * 0.36 + sub) * a_env * 1.1) * fade * 0.82;
  }
}

render {
  mode: curve;
  format: svg;
  clamp: false;
}`,
  },
  {
    id: 'preset-mslc-art-lorenz-knot',
    name: 'Harmonic Torus Knot (Audio)',
    filename: 'harmonic-torus-knot.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; 3D (p,q) torus knot with epicyclic braiding and locked polyrhythmic FM audio
#HarmonicTorusKnot "Harmonic Torus Knot"
cs=RGB fps=60 res=560x560 dur=6.0 sr=44100
@p_lobe=3.0[2.0..7.0:1.0]
@q_twist=7.0[3.0..13.0:1.0]
@braid=0.14[0.0..0.32:0.01]

@process
ang=u*TAU*2.0
is_outer=u<0.5
a=is_outer ? ang*1.0 : -ang
rad_mod=cos(q_twist*a)*(is_outer ? 0.34 : 0.24)+0.60
br_ang=(q_twist*p_lobe)*a+t*(is_outer ? 1.4 : -1.1)
rr=rad_mod+cos(br_ang)*braid
;; 3D torus knot coordinates
kx=rr*cos(p_lobe*a)
ky=rr*sin(p_lobe*a)
kz=sin(q_twist*a)*(is_outer ? 0.42 : 0.32)+sin(br_ang)*braid
;; Dual-axis smooth 3D rotation over time t
ry_ang=t*0.52
rx_ang=0.45+0.25*sin(t*0.38)
cy=cos(ry_ang)
sy=sin(ry_ang)
cx=cos(rx_ang)
sx=sin(rx_ang)
x1=kx*cy+kz*sy
z1=-kx*sy+kz*cy
y2=ky*cx-z1*sx
z2=ky*sx+z1*cx
persp=2.6/(2.6-z2)
=> vec2(x1*persp*0.76,y2*persp*0.76)
;; Polyrhythmic FM audio driven by the exact (p_lobe, q_twist) knot topology & braid
base_hz=73.42
p_env=0.4+0.6*pow(0.5+0.5*cos(t*p_lobe*TAU/dur*2.0),4.0)
q_env=0.35+0.65*pow(0.5+0.5*sin(t*q_twist*TAU/dur),6.0)
fm_idx=braid*12.0*q_env
carrier=sin(TAU*base_hz*p_lobe*t+fm_idx*sin(TAU*base_hz*q_twist*0.5*t))
sub_drone=sin(TAU*base_hz*t)*0.32+sin(TAU*base_hz*2.0*t)*0.18*p_env
shimmer=sin(TAU*base_hz*q_twist*0.5*t)*0.22*q_env
fade=smoothstep(0.0,0.05,t)*(1.0-smoothstep(dur-0.18,dur,t))
=> tanh((carrier*0.42*p_env+shimmer+sub_drone)*1.2)*fade*0.80

@render
out=curve fmt=svg clamp=off`,
  },

  // =========================================================================
  // INTERACTIVE, FEEDBACK, AUDIO-REACTIVE, IMAGE & FOURIER SHOWCASE SAMPLES
  // =========================================================================
  {
    id: 'preset-msls-feedback-ink',
    name: 'Feedback Ink Echo',
    filename: 'feedback-ink.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Multi-pass GPU feedback trails using prev_frame(x, y)
program FeedbackInk "Feedback Ink Echo"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x512;
    duration: 8.0;
  }

  define {
    param decay = 0.94 in [0.75, 0.99] step 0.005;
    param swirl = 0.035 in [0.0, 0.12] step 0.002;
    param speed = 1.6 in [0.3, 4.0] step 0.05;
  }
}

process {
  execute {
    // Rotate & gently zoom previous frame outward for hypnotic ink trails
    let c = cos(swirl);
    let s = sin(swirl);
    let px = (x * c - y * s) * 0.985;
    let py = (x * s + y * c) * 0.985;
    let prevCol = prev_frame(px, py);

    // Orbiting luminous brush nibs
    let a1 = t * speed;
    let a2 = -t * speed * 1.37 + 2.0;
    let b1x = cos(a1) * 0.48 + cos(a1 * 2.0) * 0.14;
    let b1y = sin(a1) * 0.42 + sin(a1 * 3.0) * 0.16;
    let b2x = cos(a2) * 0.56;
    let b2y = sin(a2 * 2.0) * 0.36;
    let d1 = exp(-hypot(x - b1x, y - b1y) * 26.0);
    let d2 = exp(-hypot(x - b2x, y - b2y) * 24.0);

    R = clamp(prevCol.r * decay + d1 * 0.95 + d2 * 0.18, 0.0, 1.0);
    G = clamp(prevCol.g * (decay - 0.015) + d1 * 0.42 + d2 * 0.78, 0.0, 1.0);
    B = clamp(prevCol.b * (decay + 0.005) + d1 * 0.85 + d2 * 1.0, 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-audio-reactor',
    name: 'Audio Reactor Prism',
    filename: 'audio-reactor.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
;; Live audio-reactive radial prism driven by FFT uniforms: rms, bass, mid, high
#AudioReactor "Audio Reactor Prism"
cs=HSV fps=60 res=480x480 dur=6.0 sr=44100
@pulse_hz=110.0[55.0..220.0:1.0]
@glow=1.35[0.4..2.5:0.05]

@process
;; Visual half responds in real time to live audio energy (or uploaded track / mic!)
warp=0.14+bass*0.38
petals=cos(theta*6.0+t*1.2)*0.12*(0.4+mid*2.2)
ring_r=0.34+bass*0.24+petals
ring=exp(-abs(r-ring_r)*(16.0-min(bass*8.0,8.0)))
spark=pow(max(0.0,cos(theta*12.0-t*4.0)),8.0)*exp(-abs(r-0.62)*14.0)*(0.2+high*3.0)
core=exp(-r*r*(5.5-rms*2.5))*(0.25+rms*1.8)
H=fract(0.56+r*0.28+mid*0.22+t*0.04)
S=clamp(0.72-spark*0.35+bass*0.2,0.0,1.0)
V=clamp((ring*0.95+core*0.85+spark*1.25)*glow,0.0,1.0)
;; Built-in bass kick + arp synth so it pulses immediately on play
beat=mod(t,0.5)
kick_env=exp(-beat*9.0)
kick=sin(TAU*(48.0+110.0*exp(-beat*26.0))*beat)*kick_env*0.65
arp_n=floor(mod(t*4.0,4.0))
arp_mul=arp_n==0 ? 1.0 : (arp_n==1 ? 1.25 : (arp_n==2 ? 1.5 : 1.875))
arp_env=exp(-mod(t,0.25)*10.0)
arp=sin(TAU*pulse_hz*2.0*arp_mul*t)*arp_env*0.24
hat=(hash(floor(t*sr*0.5),1.0)*2.0-1.0)*exp(-mod(t+0.25,0.5)*34.0)*0.16
fade=smoothstep(0.0,0.04,t)*(1.0-smoothstep(dur-0.12,dur,t))
=> tanh((kick+arp+hat)*1.25)*fade*0.85

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-pointer-ripple',
    name: 'Interactive Pointer Vortex',
    filename: 'pointer-ripple.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Interactive shader using pointer uniforms (mx, my, md) + prev_frame trails
// Move your cursor across the canvas, and click-drag to energize the vortex!
program PointerRipple "Interactive Pointer Vortex"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x512;
    duration: 10.0;
  }

  define {
    param trail = 0.92 in [0.65, 0.985] step 0.005;
    param reach = 14.0 in [5.0, 32.0] step 0.5;
  }
}

process {
  execute {
    let dx = x - mx;
    let dy = y - my;
    let dist = hypot(dx, dy);
    let pull = exp(-dist * 3.8) * (0.015 + md * 0.045);
    let sx = x - dx * pull + dy * pull * 0.9;
    let sy = y - dy * pull - dx * pull * 0.9;
    let prevCol = prev_frame(sx, sy);

    let ripple = sin(dist * reach * 2.0 - t * 6.5) * 0.5 + 0.5;
    let brush = exp(-dist * reach) * (0.45 + md * 0.95);
    let ring = exp(-abs(dist - 0.14 - md * 0.08) * 28.0) * (0.35 + ripple * 0.65);

    R = clamp(prevCol.r * trail + brush * 0.28 + ring * (0.55 + md * 0.45), 0.0, 1.0);
    G = clamp(prevCol.g * trail + brush * 0.78 + ring * 0.42, 0.0, 1.0);
    B = clamp(prevCol.b * (trail + 0.01) + brush * 1.0 + ring * 0.92, 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-image-prism',
    name: 'Image Kaleidoscope Prism',
    filename: 'image-prism.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Samples an uploaded image via sample_img(u, v) (use the Image button in the viewport).
// Gracefully renders a vibrant procedural prism when no image is loaded (has_img == 0).
program ImagePrism "Image Kaleidoscope Prism"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 512x512;
    duration: 6.0;
  }

  define {
    param facets = 6.0 in [2.0, 16.0] step 1.0;
    param split = 0.018 in [0.0, 0.08] step 0.002;
    param twist = 0.8 in [0.0, 3.0] step 0.05;
  }
}

process {
  execute {
    let seg = TAU / facets;
    let ang = abs(mod(theta + t * 0.25 + r * twist, seg) - seg * 0.5);
    let ku = clamp(0.5 + 0.5 * r * cos(ang), 0.0, 1.0);
    let kv = clamp(0.5 + 0.5 * r * sin(ang), 0.0, 1.0);

    let sr = sample_img(clamp(ku + split, 0.0, 1.0), kv);
    let sg = sample_img(ku, kv);
    let sb = sample_img(clamp(ku - split, 0.0, 1.0), kv);

    // Procedural prism fallback when no image is uploaded
    let wave = sin(ku * 18.0 - t * 2.0) * 0.5 + 0.5;
    let fb_r = 0.5 + 0.5 * cos(r * 7.0 - t * 1.4 + 0.0 + wave * 0.6);
    let fb_g = 0.5 + 0.5 * cos(r * 7.0 - t * 1.4 + 2.1 + ang * 2.0);
    let fb_b = 0.5 + 0.5 * cos(r * 7.0 - t * 1.4 + 4.2 + wave * 0.8);

    R = has_img > 0.5 ? sr.r : fb_r;
    G = has_img > 0.5 ? sg.g : fb_g;
    B = has_img > 0.5 ? sb.b : fb_b;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-fourier-star',
    name: 'Fourier Star Rose',
    filename: 'fourier-star.msls',
    variant: 'msls',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `// Parametric star-rose curve modulated by harmonic lobes
program FourierStarRose "Fourier Star Rose"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 560x560;
    duration: 6.0;
  }

  define {
    param lobes = 5.0 in [3.0, 11.0] step 1.0;
    param pinch = 0.34 in [0.05, 0.55] step 0.01;
    param harmonic = 0.14 in [0.0, 0.35] step 0.01;
  }
}

process {
  execute {
    let a = s;
    let rr = 0.52 + pinch * cos(lobes * a) + harmonic * sin((lobes * 2.0 - 1.0) * a);
    let rot = t * 0.15;
    let px = rr * cos(a + rot);
    let py = rr * sin(a + rot);
    output vec2(px, py);
  }
}

render {
  mode: curve;
  format: svg;
  clamp: false;
}`,
  },
];
