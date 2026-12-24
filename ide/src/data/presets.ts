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
  /** Relative path inside the linked local folder when opened from or saved to disk. */
  diskPath?: string;
  updatedAt: number;
}

export const PRESET_PROGRAMS: WorkspaceProgram[] = [
  // =========================================================================
  // VISUAL FIELDS (14 — 11 .mslc, 3 .msls)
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
    id: 'preset-mslc-hsl-silk',
    name: 'HSL Iridescent Silk',
    filename: 'hsl-iridescent-silk.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Native HSL colour space with flowing silk ribbons and specular highlights
@init
#HslIridescentSilk "HSL Iridescent Silk"
cs=HSL fps=60 res=512x512 dur=6
@folds=5[2..12:0.5]
@sheen=0.78[0.2..1:0.02]
@speed=0.65[0.1..2:0.05]

@process
phase=t*speed
warpX=x+0.24*sin(y*folds+phase*1.4)
warpY=y+0.24*cos(x*folds-phase*1.1)
ridge=sin(warpX*folds*0.9+warpY*folds*0.7-phase*1.8)
ripple=sin(r*7-phase*2+theta*2)
fabric=0.5+0.5*(ridge*0.65+ripple*0.35)
highlight=pow(max(0,ridge),6)
hueDrift=0.56+fabric*0.34+0.08*sin(phase+r*2)
H(x,y,t)=fract(hueDrift)
S(x,y,t)=clamp(sheen-highlight*0.32+0.12*(1-r),0.18,0.96)
L(x,y,t)=clamp(0.11+fabric*0.44+highlight*0.3,0.05,0.92)

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-mandelbrot-static',
    name: 'Mandelbrot (Static Loop)',
    filename: 'mandelbrot-static.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Static Mandelbrot — Copper Canyon & Glacier Orbit-Trap Contours with DE Shoreline
@init
#MandelbrotStatic "Mandelbrot Set (Static)"
cs=RGB fps=60 res=640x480
@max_iter=96[24..160:8]
@zoom=0.82[0.4..6:0.05]
@cx=-0.60[-1.6..0.5:0.02]
@cy=0[-0.9..0.9:0.02]
@bands=9[4..24:1]

@process
inv_zoom=1/zoom
inv_max_iter=1/max_iter
cr=x*inv_zoom+cx
ci=y*inv_zoom+cy
zr=0
zi=0
zr2=0
zi2=0
dr=1
di=0
min_o=99
sum_d=0
escaped=0
iters=0
for k=0 to max_iter{if escaped==0{ndr=2*(zr*dr-zi*di)+1;ndi=2*(zr*di+zi*dr);nr=zr2-zi2+cr;ni=2*zr*zi+ci;zr=nr;zi=ni;dr=ndr;di=ndi;zr2=zr*zr;zi2=zi*zi;om=zr2+zi2;if om<min_o{min_o=om};sum_d=sum_d+sqrt(dr*dr+di*di);if om>256{escaped=1;iters=k}}}
mag=sqrt(max(zr2+zi2,0.0001))
dmag=sqrt(max(dr*dr+di*di,0.0001))
trap=sqrt(max(min_o,0.000001))
;; Bold stepped orbit-trap bands producing clean scalloped exterior copper arcs
tw=trap*bands
ring_step=smoothstep(-0.22,0.22,sin(tw*TAU))
ring_bevel=0.5+0.5*cos(tw*TAU)
if escaped==1{
  s=iters*inv_max_iter
  mu=max(0,iters+1-log(max(1.0001,log(max(1.01,mag))))*1.4427)
  sn=clamp(mu*inv_max_iter,0,1)
  ;; Analytic distance estimator for crisp ivory shoreline & deep espresso-obsidian shadow moat
  de=0.5*mag*log(max(1.0001,mag))/dmag
  dz=de*zoom
  shore=exp(-dz*620)
  moat=smoothstep(0.010,0.072,dz)
  ;; Subtle Continuum sea-glass cyan caustic tucked along the moat transition
  cd=dz*38-1.15
  caustic=exp(-cd*cd*4.2)*smoothstep(0.08,0.34,moat)*(1-shore)
  ;; Warm honey-copper & toasted-bronze canyon contours with soft bevel lift
  cu_r=mix(0.68,0.88,ring_step)+ring_bevel*0.035
  cu_g=mix(0.42,0.61,ring_step)+ring_bevel*0.024
  cu_b=mix(0.16,0.28,ring_step)+ring_bevel*0.012
  base_r=mix(0.016,cu_r,moat)+caustic*0.025
  base_g=mix(0.012,cu_g,moat)+caustic*0.18
  base_b=mix(0.014,cu_b,moat)+caustic*0.22
  depth_lift=1-sn*0.16
  R(x,y)=clamp(mix(base_r*depth_lift,0.98,shore),0,1)
  G(x,y)=clamp(mix(base_g*depth_lift,0.99,shore),0,1)
  B(x,y)=clamp(mix(base_b*depth_lift,1.0,shore),0,1)
} else{
  ;; Bright icy cerulean concentric rings in the centers fading to a deep midnight-navy perimeter
  in_t=trap*bands*2.05
  in_step=smoothstep(-0.22,0.22,sin(in_t*TAU))
  in_bev=0.5+0.5*cos(in_t*TAU)
  avg_d=log(1+sum_d*inv_max_iter)
  rim_trap=smoothstep(0.18,0.31,trap)
  rim_d=smoothstep(0.88,1.72,avg_d)
  edge=max(rim_trap,rim_d)
  in_glow=1-edge
  ice_r=mix(0.50,0.79,in_step)+in_bev*0.04
  ice_g=mix(0.69,0.90,in_step)+in_bev*0.035
  ice_b=mix(0.86,0.98,in_step)+in_bev*0.025
  ;; Signature Continuum aqua glow easing between deep midnight rim and frost-blue interior
  ed=edge-0.66
  aqua=exp(-ed*ed*20)*0.18
  R(x,y)=clamp(mix(0.012,ice_r,in_glow)+aqua*0.14,0,1)
  G(x,y)=clamp(mix(0.024,ice_g,in_glow)+aqua*0.64,0,1)
  B(x,y)=clamp(mix(0.046,ice_b,in_glow)+aqua*0.74,0,1)
}

@render
out=visual fmt=png clamp=on`,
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
    id: 'preset-mslc-feedback-ink',
    name: 'Feedback Ink Echo',
    filename: 'feedback-ink.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Temporal prev_frame feedback ink trails with swirling advection
@init
#FeedbackInk "Feedback Ink Echo"
cs=RGB fps=60 res=512x512 dur=8
@decay=0.94[0.75..0.99:0.005]
@swirl=0.035[0..0.12:0.002]
@speed=1.6[0.3..4:0.05]

@process
c=cos(swirl)
s=sin(swirl)
px=(x*c-y*s)*0.985
py=(x*s+y*c)*0.985
prevCol=prev_frame(px,py)
a1=t*speed
a2=-t*speed*1.37+2
b1x=cos(a1)*0.48+cos(a1*2)*0.14
b1y=sin(a1)*0.42+sin(a1*3)*0.16
b2x=cos(a2)*0.56
b2y=sin(a2*2)*0.36
d1=exp(-hypot(x-b1x,y-b1y)*26)
d2=exp(-hypot(x-b2x,y-b2y)*24)
R=clamp(prevCol.r*decay+d1*0.95+d2*0.18,0,1)
G=clamp(prevCol.g*(decay-0.015)+d1*0.42+d2*0.78,0,1)
B=clamp(prevCol.b*(decay+0.005)+d1*0.85+d2*1,0,1)

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-pointer-ripple',
    name: 'Interactive Pointer Vortex',
    filename: 'pointer-ripple.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Interactive pointer vortex (mx/my/md) with persistent ripple feedback
@init
#PointerRipple "Interactive Pointer Vortex"
cs=RGB fps=60 res=512x512 dur=10
@trail=0.92[0.65..0.985:0.005]
@reach=14[5..32:0.5]

@process
dx=x-mx
dy=y-my
dist=hypot(dx,dy)
pull=exp(-dist*3.8)*(0.015+md*0.045)
sx=x-dx*pull+dy*pull*0.9
sy=y-dy*pull-dx*pull*0.9
prevCol=prev_frame(sx,sy)
ripple=sin(dist*reach*2-t*6.5)*0.5+0.5
brush=exp(-dist*reach)*(0.45+md*0.95)
ring=exp(-abs(dist-0.14-md*0.08)*28)*(0.35+ripple*0.65)
R=clamp(prevCol.r*trail+brush*0.28+ring*(0.55+md*0.45),0,1)
G=clamp(prevCol.g*trail+brush*0.78+ring*0.42,0,1)
B=clamp(prevCol.b*(trail+0.01)+brush*1+ring*0.92,0,1)

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-image-prism',
    name: 'Image Kaleidoscope Prism',
    filename: 'image-prism.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Kaleidoscopic prism sampling uploaded images via sample_img/has_img
@init
#ImagePrism "Image Kaleidoscope Prism"
cs=RGB fps=60 res=512x512 dur=6
@facets=6[2..16:1]
@split=0.018[0..0.08:0.002]
@twist=0.8[0..3:0.05]

@process
seg=TAU/facets
ang=abs(mod(theta+t*0.25+r*twist,seg)-seg*0.5)
ku=clamp(0.5+0.5*r*cos(ang),0,1)
kv=clamp(0.5+0.5*r*sin(ang),0,1)
sr=sample_img(clamp(ku+split,0,1),kv)
sg=sample_img(ku,kv)
sb=sample_img(clamp(ku-split,0,1),kv)
wave=sin(ku*18-t*2)*0.5+0.5
fb_r=0.5+0.5*cos(r*7-t*1.4+0+wave*0.6)
fb_g=0.5+0.5*cos(r*7-t*1.4+2.1+ang*2)
fb_b=0.5+0.5*cos(r*7-t*1.4+4.2+wave*0.8)
R=has_img>0.5?sr.r:fb_r
G=has_img>0.5?sg.g:fb_g
B=has_img>0.5?sb.b:fb_b

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-sdf-sculpture',
    name: '3D SDF Raymarched Sculpture',
    filename: 'sdf-sculpture.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; 3D SDF raymarched sculpture with twist, smooth union, and studio shading
@init
#SdfSculpture "3D SDF Raymarched Sculpture"
cs=RGB fps=60 res=512x512 dur=8
@spin=0.65[0.1..2:0.05]
@blend=0.28[0.05..0.55:0.01]
@ringSize=0.62[0.35..0.85:0.01]

@process
map_sdf(px,py,pz)=smin(sd_torus(rot2x(px,pz,t*spin),rot2x(py,rot2y(px,pz,t*spin),t*spin*0.6),rot2y(py,rot2y(px,pz,t*spin),t*spin*0.6),ringSize,0.18),smin(sd_round_box(rot2x(px,pz,-t*spin*0.8),py,rot2y(px,pz,-t*spin*0.8),0.26,0.26,0.26,0.07),sd_sphere(px-sin(t*1.4)*0.55,py-cos(t*1.1)*0.36,pz-cos(t*1.4)*0.45,0.23),blend),blend)
rlen=sqrt(x*x+y*y+2.56)
dx=x/rlen
dy=y/rlen
dz=-1.6/rlen
oz=2.45
t0=0
t1=t0+max(0,map_sdf(dx*t0,dy*t0,oz+dz*t0))
t2=t1+max(0,map_sdf(dx*t1,dy*t1,oz+dz*t1))
t3=t2+max(0,map_sdf(dx*t2,dy*t2,oz+dz*t2))
t4=t3+max(0,map_sdf(dx*t3,dy*t3,oz+dz*t3))
t5=t4+max(0,map_sdf(dx*t4,dy*t4,oz+dz*t4))
t6=t5+max(0,map_sdf(dx*t5,dy*t5,oz+dz*t5))
t7=t6+max(0,map_sdf(dx*t6,dy*t6,oz+dz*t6))
t8=t7+max(0,map_sdf(dx*t7,dy*t7,oz+dz*t7))
t9=t8+max(0,map_sdf(dx*t8,dy*t8,oz+dz*t8))
t10=t9+max(0,map_sdf(dx*t9,dy*t9,oz+dz*t9))
t11=t10+max(0,map_sdf(dx*t10,dy*t10,oz+dz*t10))
t12=t11+max(0,map_sdf(dx*t11,dy*t11,oz+dz*t11))
t13=t12+max(0,map_sdf(dx*t12,dy*t12,oz+dz*t12))
th=min(t13,6)
hx=dx*th
hy=dy*th
hz=oz+dz*th
hd=map_sdf(hx,hy,hz)
hit=hd<0.04?1:0
e=0.008
gnx=map_sdf(hx+e,hy,hz)-map_sdf(hx-e,hy,hz)
gny=map_sdf(hx,hy+e,hz)-map_sdf(hx,hy-e,hz)
gnz=map_sdf(hx,hy,hz+e)-map_sdf(hx,hy,hz-e)
gn=max(sqrt(gnx*gnx+gny*gny+gnz*gnz),0.0001)
nx=gnx/gn
ny=gny/gn
nz=gnz/gn
diff1=max(0,nx*0.58+ny*0.62+nz*0.53)
diff2=max(0,-nx*0.65-ny*0.28+nz*0.7)
fres=pow(clamp(1-max(0,-(nx*dx+ny*dy+nz*dz)),0,1),2.8)
hx1=0.58-dx
hy1=0.62-dy
hz1=0.53-dz
hl1=max(sqrt(hx1*hx1+hy1*hy1+hz1*hz1),0.0001)
spec=pow(max(0,(nx*hx1+ny*hy1+nz*hz1)/hl1),24)
glow=exp(-hd*3.8)*0.28
bg_r=0.03+0.05*(1-r)+glow*0.35
bg_g=0.05+0.08*(1-r)+glow*0.65
bg_b=0.11+0.12*(1-r)+glow*1.1
mat_r=0.08+diff1*0.94+diff2*0.16+fres*0.25+spec*1
mat_g=0.12+diff1*0.58+diff2*0.56+fres*0.68+spec*0.98
mat_b=0.22+diff1*0.34+diff2*0.98+fres*1+spec*1
R=hit>0.5?mat_r:bg_r
G=hit>0.5?mat_g:bg_g
B=hit>0.5?mat_b:bg_b

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-multipass-bloom',
    name: 'Multi-Pass Bloom Trails',
    filename: 'multipass-bloom.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Multi-pass buffer pipeline: swirling trail buffer, blur halo, and bloom composite
@init
#MultiPassBloom "Multi-Pass Bloom Trails"
cs=RGB fps=60 res=512x512 dur=8
@decay=0.93[0.78..0.98:0.01]
@speed=1.15[0.3..2.5:0.05]
@bloom=0.85[0..2:0.05]

@process
buffer trail{
swirlX=x*0.992-y*0.012
swirlY=x*0.012+y*0.992
prev=sample_buf(trail,swirlX,swirlY)
a1=t*speed
ox1=cos(a1*2)*0.56
oy1=sin(a1*3)*0.52
d1=hypot(x-ox1,y-oy1)
c1=exp(-d1*d1*92)
a2=a1+2.094
ox2=cos(a2*3)*0.48
oy2=sin(a2*2)*0.58
d2=hypot(x-ox2,y-oy2)
c2=exp(-d2*d2*88)
a3=a1+4.188
ox3=cos(a3)*0.34
oy3=sin(a3*2)*0.34
d3=hypot(x-ox3,y-oy3)
c3=exp(-d3*d3*105)
R=clamp(prev.r*decay+c1*0.22+c2*0.95+c3*0.95,0,1)
G=clamp(prev.g*decay+c1*0.85+c2*0.28+c3*0.85,0,1)
B=clamp(prev.b*decay+c1*1+c2*0.92+c3*0.25,0,1)
}
buffer blur{
o=0.022
p0=sample_buf(trail,x,y)
px1=sample_buf(trail,x+o,y)
px2=sample_buf(trail,x-o,y)
py1=sample_buf(trail,x,y+o)
py2=sample_buf(trail,x,y-o)
pd1=sample_buf(trail,x+o*1.7,y+o*1.7)
pd2=sample_buf(trail,x-o*1.7,y-o*1.7)
pd3=sample_buf(trail,x+o*1.7,y-o*1.7)
pd4=sample_buf(trail,x-o*1.7,y+o*1.7)
R=(p0.r*2+px1.r+px2.r+py1.r+py2.r+pd1.r+pd2.r+pd3.r+pd4.r)*0.1
G=(p0.g*2+px1.g+px2.g+py1.g+py2.g+pd1.g+pd2.g+pd3.g+pd4.g)*0.1
B=(p0.b*2+px1.b+px2.b+py1.b+py2.b+pd1.b+pd2.b+pd3.b+pd4.b)*0.1
}
sharp=sample_buf(trail,x,y)
halo=sample_buf(blur,x,y)
R=0.02+sharp.r*0.95+halo.r*bloom
G=0.03+sharp.g*0.95+halo.g*bloom
B=0.06+sharp.b*0.95+halo.b*bloom

@render
out=visual fmt=png clamp=on`,
  },
  // =========================================================================
  // AUDIO SIGNALS (3 — all .mslc)
  // =========================================================================
  {
    id: 'preset-mslc-art-cathedral-fm',
    name: 'Cathedral FM Bell Choir',
    filename: 'cathedral-fm-choir.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `;; Polyphonic FM cathedral bell choir with harmonic overtones and stereo echo
@init
#CathedralFmChoir "Cathedral FM Bell Choir"
cs=GRAY fps=60 res=256x256 dur=4.8 sr=44100
@tempo=100[70..150:2]
@brightness=2.6[0.6..5:0.1]
@shimmer=0.48[0..0.9:0.02]

@process
bell_voice(tau,freq,idx_amt)=(sin(TAU*freq*tau+idx_amt*exp(-tau*4.5)*sin(TAU*freq*2.756*tau))*0.65+sin(TAU*freq*3*tau)*0.22*exp(-tau*7.2)+sin(TAU*freq*0.5*tau)*0.35*exp(-tau*2.2))*(1-exp(-tau*180))*exp(-tau*2.3)
melody=[293.66,349.23,392,440,523.25,440,392,329.63]
basses=[146.83,146.83,196,196,174.61,174.61,130.81,164.81]
bps=tempo/60
step_dur=1/bps
beat=t*bps
step_idx=floor(mod(beat,8))
local_t=mod(t,step_dur)
f_now=melody[step_idx]
prev_idx=floor(mod(step_idx+7,8))
f_prev=melody[prev_idx]
bell=bell_voice(local_t,f_now,brightness)+bell_voice(local_t+step_dur,f_prev,brightness*0.85)*0.55
echo=0
for tap=1 to 3{dt=tap*0.18;tap_t=max(t-dt,0);gate=t>dt?1:0;t_idx=floor(mod(tap_t*bps,8));t_loc=mod(tap_t,step_dur);tap_gain=pow(0.54,tap);echo=echo+bell_voice(t_loc,melody[t_idx]*(tap==2?1.5:1),brightness*0.7)*tap_gain*gate}
root=basses[step_idx]
lfo=0.5+0.5*sin(t*0.85)
pad=(sin(TAU*root*1.003*t)+sin(TAU*root*0.997*t)+sin(TAU*root*1.4983*t)*0.65+sin(TAU*root*2.004*t)*(0.35+0.25*lfo))*0.11
sub=sin(TAU*root*0.5*t)*0.16
fade=smoothstep(0,0.06,t)*(1-smoothstep(dur-0.25,dur,t))
mix_sig=(bell*0.56+echo*shimmer+pad+sub)*fade
=> tanh(mix_sig*1.35)*0.86

@render
out=audio fmt=wav clamp=on`,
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
    id: 'preset-mslc-euclid-wavefold',
    name: 'Euclidean Wavefolder Synth',
    filename: 'euclid-wavefold.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
// Polyrhythmic Euclidean FM + wavefolder synthesizer using DSP primitives
#EuclidWavefold "Euclidean Wavefolder Synth"
cs=GRAY sr=44100 dur=4.0
@bpm=128.0[80.0..170.0:1.0]
@drive=2.6[1.0..6.0:0.1]
@foldAmt=1.9[1.0..4.5:0.1]
@crushBits=10.0[3.0..16.0:1.0]

@process
beat=t*(bpm/60.0)*2.0
stepIdx=floor(beat)
lt=fract(beat)/(bpm/30.0)
gateLead=euclid(stepIdx,5.0,8.0)
gateBass=euclid(stepIdx,3.0,8.0)
semi=mod(stepIdx*3.0,12.0)
leadHz=midi_hz(60.0+semi)
bassHz=midi_hz(36.0+(mod(stepIdx,4.0)<2.0 ? 0.0 : 7.0))
envL=env_ar(lt,0.008,0.16)*gateLead
envB=env_ar(lt,0.01,0.22)*gateBass
lead=fold(fm_osc(t,leadHz,leadHz*2.0,1.8*envL)*envL,foldAmt)
bass=cheby(sin(TAU*bassHz*t),2.0)*0.65*envB
mix=soft_clip(lead*0.58+bass*0.72,drive)
A(t)=bitcrush(mix,crushBits)*0.82

@render
out=audio fmt=wav clamp=on`,
  },
  // =========================================================================
  // AUDIOVISUAL (4 — all .mslc)
  // =========================================================================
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
    id: 'preset-mslc-art-solar-orrery',
    name: 'Solar Orrery (A/V)',
    filename: 'solar-orrery.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `;; Clockwork orbital orrery (A/V) with planetary chime synthesis
@init
#SolarOrrery "Solar Orrery Audiovisual"
cs=RGB fps=60 res=480x360 dur=4 sr=44100
@speed=1[0.4..2:0.1]
@harmony=1[0.5..2:0.1]
@glow=1.15[0.5..2:0.05]

@process
radii=[0.28,0.46,0.64,0.82]
speeds=[1,2,3,5]
pitches=[261.63,329.63,392,523.25]
colors_hex=[3718648,16498468,3462041,16020150]
tt=t*speed
sun_gran=fbm(x*8+t*0.35,y*8-t*0.28,3)
sun_core=exp(-r*r*68)*(1.2+sun_gran*0.45)
corona=exp(-r*6.5)*(0.45+0.15*sin(theta*8+t*1.4))*glow
cr=0.025+sun_core*1.1+corona*0.95
cg=0.032+sun_core*0.82+corona*0.52
cb=0.068+sun_core*0.35+corona*0.14
cross=exp(-abs(x)*180)*smoothstep(0.95,0.16,r)*0.14
cr=cr+cross*0.85
cg=cg+cross*0.72
cb=cb+cross*0.42
audio_acc=0
for k=0 to 3{orbit_r=radii[k];w_k=speeds[k];ang=tt*(TAU/dur)*w_k+k*0.785;px=cos(ang)*orbit_r;py=sin(ang)*orbit_r;ring=exp(-abs(r-orbit_r)*140)*0.28;d_pl=dist2(x,y,px,py);hit=pow(max(0,cos(ang)),12);p_glow=exp(-d_pl*d_pl*(900-hit*320))*(0.9+hit*0.6)*glow;trail_ang=mod(ang-theta+TAU*4,TAU);trail=exp(-abs(r-orbit_r)*65)*exp(-trail_ang*2.8)*0.35;pcol=hex(colors_hex[k]);cr=cr+ring*0.62+(p_glow+trail)*pcol.r;cg=cg+ring*0.54+(p_glow+trail)*pcol.g;cb=cb+ring*0.34+(p_glow+trail)*pcol.b;f_k=pitches[k]*harmony;env_k=pow(0.5+0.5*cos(ang),10);audio_acc=audio_acc+(sin(TAU*f_k*t)+sin(TAU*f_k*2*t)*0.28*env_k)*(0.14+env_k*0.26)}
drone=sin(TAU*65.41*harmony*t)*(0.16+0.06*sin(t*2))+sin(TAU*130.81*harmony*t)*0.08
vig=clamp(1-r*r*0.25,0.35,1)
R=clamp(cr*vig,0,1)
G=clamp(cg*vig,0,1)
B=clamp(cb*vig,0,1)
fade=smoothstep(0,0.04,t)*(1-smoothstep(dur-0.1,dur,t))
=> tanh((audio_acc+drone)*0.85)*fade*0.82

@render
out=av fmt=png clamp=on`,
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
    id: 'preset-mslc-av-sequencer',
    name: 'Step Sequencer (A/V Loop)',
    filename: 'sequencer-av.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `;; 8-step audiovisual sequencer loop driving both geometry and melody
@init
#SequencerAV "Step Sequencer Audiovisual"
cs=RGB fps=60 res=320x240 dur=2 sr=44100
@tempo=120[80..180:4]
@rings=4[2..8:1]

@process
bps=tempo/60
tb=t*bps
step_idx=mod(floor(tb),4)
phase=fract(tb)
decay=exp(-phase*7)
pitch=220
cr=0.2
cg=0.6
cb=0.95
if step_idx==0{pitch=220;cr=0.95;cg=0.35;cb=0.42} else if step_idx==1{pitch=261.63;cr=0.96;cg=0.72;cb=0.22} else if step_idx==2{pitch=329.63;cr=0.25;cg=0.88;cb=0.56} else{pitch=392;cr=0.36;cg=0.64;cb=0.98}
glow=0
ring_scale=(0.45+phase*0.65)/rings
for k=1 to rings{radius=k*ring_scale;glow=glow+exp(-abs(r-radius)*24)/k}
mix_g=glow*0.75+decay*0.25
=> rgb(clamp(0.05+cr*mix_g,0,1),clamp(0.07+cg*mix_g,0,1),clamp(0.11+cb*mix_g,0,1))
omega_t=TAU*pitch*t
tone=0
for h=1 to 4{tone=tone+sin(omega_t*h)/h}
=> clamp(tone*0.36*decay,-1,1)

@render
out=av fmt=png clamp=on`,
  },
  // =========================================================================
  // PARAMETRIC CURVES (5 — all .mslc)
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
    id: 'preset-mslc-art-harmonograph',
    name: 'Victorian Harmonograph (Audio)',
    filename: 'victorian-harmonograph.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `;; Four-pendulum damped Victorian harmonograph with resonant audio output
@init
#VictorianHarmonograph "Victorian Harmonograph"
cs=RGB fps=60 res=560x560 dur=6
@ratio_x=3[1..7:0.25]
@ratio_y=2[1..7:0.25]
@damping=1.45[0.1..3.5:0.05]

@process
sweep=u*18*TAU
env_d=exp(-u*damping)
env_r=exp(-u*damping*0.72)
drift=t*0.42
px=(sin(sweep*ratio_x+drift)*0.56+sin(sweep*(ratio_x+0.015)-drift*0.65+1.1)*0.44)*env_d
py=(sin(sweep*ratio_y+PI*0.5+drift*0.8)*0.55+sin(sweep*(ratio_y+1.008)+0.45-drift*0.45)*0.45)*env_r
ct=cos(sweep*0.055+t*0.15)
st=sin(sweep*0.055+t*0.15)
rx=(px*ct-py*st)*0.92
ry=(px*st+py*ct)*0.92
=> vec2(rx,ry)
root=98
a_env=exp(-mod(t,3)*damping*0.42)*(0.45+0.55*smoothstep(0,0.04,mod(t,3)))
a_lfo=0.5+0.5*sin(t*0.42)
voice_x=sin(TAU*root*ratio_x*t+drift)*0.5+sin(TAU*root*(ratio_x+0.015)*t-drift*0.65)*0.4
voice_y=sin(TAU*root*ratio_y*t+PI*0.5)*0.5+sin(TAU*root*(ratio_y+1.008)*t)*(0.28+0.16*a_lfo)
sub=sin(TAU*root*t)*0.35
fade=smoothstep(0,0.05,t)*(1-smoothstep(dur-0.18,dur,t))
=> tanh((voice_x*0.34+voice_y*0.36+sub)*a_env*1.1)*fade*0.82

@render
out=curve fmt=svg clamp=off`,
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
  {
    id: 'preset-mslc-prismatic-spirograph',
    name: 'Prismatic Harmonic Spirograph',
    filename: 'prismatic-spirograph.mslc',
    variant: 'mslc',
    domain: 'curve',
    isPreset: true,
    updatedAt: 0,
    code: `@init
// Multi-stroke colored parametric curve with crisp per-stroke SVG export
#PrismaticSpirograph "Prismatic Harmonic Spirograph"
cs=RGB fps=60 res=560x560 dur=6.0
@petals=5.0[3.0..9.0:1.0]
@twist=0.35[0.0..1.5:0.05]

@process
uNorm=s/TAU
sid=floor(uNorm*3.0)
localA=fract(uNorm*3.0)*TAU
phase=t*0.45+sid*twist
rr=sid<0.5 ? 0.56+0.26*cos(petals*localA) : (sid<1.5 ? 0.44+0.24*sin((petals+1.0)*localA) : 0.32+0.18*cos((petals-1.0)*localA))
px=rr*cos(localA+phase)
py=rr*sin(localA+phase)
cr=sid<0.5 ? 0.18 : (sid<1.5 ? 0.96 : 0.98)
cg=sid<0.5 ? 0.85 : (sid<1.5 ? 0.32 : 0.78)
cb=sid<0.5 ? 1.0 : (sid<1.5 ? 0.74 : 0.18)
sw=sid<0.5 ? 2.4 : (sid<1.5 ? 2.0 : 1.7)
=> stroke(px,py,sid,cr,cg,cb,sw)

@render
out=curve fmt=svg clamp=off`,
  },
];
