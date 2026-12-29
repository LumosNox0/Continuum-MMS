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
  {
    id: 'preset-mslc-formula-raymarch',
    name: '3D Formula Raymarcher',
    filename: 'formula-raymarch.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Implicit f(x, y, z, t) = 0 raymarcher with Lipschitz step scaling & shape selector
;; Shapes: 0 = Gyroid Shell · 1 = Schwarz P Lattice · 2 = Metaball Orbit · 3 = Twisted Helix
@init
#FormulaRaymarch "3D Formula Raymarcher"
cs=RGB fps=60 res=640x640 dur=8
@shape=0[0..3:1]
@freq=3.4[1.5..6.5:0.1]
@thick=0.22[0.06..0.55:0.01]
@twist=0.6[0..2.2:0.05]
@step_scale=0.55[0.25..1:0.05]
@spin=0.45[0.1..1.5:0.05]

@process
f_gyroid(px,py,pz)=max(abs(sin(px*freq+t*0.8)*cos(py*freq)+sin(py*freq+t*0.5)*cos(pz*freq)+sin(pz*freq)*cos(px*freq-t*0.6))-thick,hypot(px,hypot(py,pz))-1.02)
f_schwarz(px,py,pz)=max(abs(cos(px*freq)+cos(py*freq)+cos(pz*freq)-sin(t*0.785)*0.45)-thick*1.35,hypot(px,hypot(py,pz))-1.02)
f_meta(px,py,pz)=smin(hypot(px-sin(t*1.2)*0.42,hypot(py-cos(t*0.9)*0.32,pz))-0.44,smin(hypot(px+sin(t*1.2)*0.42,hypot(py+cos(t*1.1)*0.28,pz-sin(t*0.8)*0.3))-0.38,hypot(px-cos(t*0.7)*0.25,hypot(py,pz+cos(t*1.0)*0.42))-0.34,0.32),0.32)
f_helix(px,py,pz)=max(sd_torus(rot2x(px,pz,py*twist*2.2+t),py,rot2y(px,pz,py*twist*2.2+t),0.66+0.08*sin(py*4+t*2),thick*0.85+0.06*cos(atan2(pz,px)*3)),abs(py)-0.95)
pick_shape(rx,ry,rz)=shape<0.5?f_gyroid(rx,ry,rz):shape<1.5?f_schwarz(rx,ry,rz):shape<2.5?f_meta(rx,ry,rz):f_helix(rx,ry,rz)
map_sdf(px,py,pz)=pick_shape(rot2x(px,pz,t*spin),rot2x(py,rot2y(px,pz,t*spin),t*spin*0.65),rot2y(py,rot2y(px,pz,t*spin),t*spin*0.65))
rlen=sqrt(x*x+y*y+2.89)
dx=x/rlen
dy=y/rlen
dz=-1.7/rlen
oz=2.65
t0=0.4
t1=t0+max(0,map_sdf(dx*t0,dy*t0,oz+dz*t0)*step_scale)
t2=t1+max(0,map_sdf(dx*t1,dy*t1,oz+dz*t1)*step_scale)
t3=t2+max(0,map_sdf(dx*t2,dy*t2,oz+dz*t2)*step_scale)
t4=t3+max(0,map_sdf(dx*t3,dy*t3,oz+dz*t3)*step_scale)
t5=t4+max(0,map_sdf(dx*t4,dy*t4,oz+dz*t4)*step_scale)
t6=t5+max(0,map_sdf(dx*t5,dy*t5,oz+dz*t5)*step_scale)
t7=t6+max(0,map_sdf(dx*t6,dy*t6,oz+dz*t6)*step_scale)
t8=t7+max(0,map_sdf(dx*t7,dy*t7,oz+dz*t7)*step_scale)
t9=t8+max(0,map_sdf(dx*t8,dy*t8,oz+dz*t8)*step_scale)
t10=t9+max(0,map_sdf(dx*t9,dy*t9,oz+dz*t9)*step_scale)
t11=t10+max(0,map_sdf(dx*t10,dy*t10,oz+dz*t10)*step_scale)
t12=t11+max(0,map_sdf(dx*t11,dy*t11,oz+dz*t11)*step_scale)
t13=t12+max(0,map_sdf(dx*t12,dy*t12,oz+dz*t12)*step_scale)
t14=t13+max(0,map_sdf(dx*t13,dy*t13,oz+dz*t13)*step_scale)
t15=t14+max(0,map_sdf(dx*t14,dy*t14,oz+dz*t14)*step_scale)
t16=t15+max(0,map_sdf(dx*t15,dy*t15,oz+dz*t15)*step_scale)
th=min(t16,5.8)
hx=dx*th
hy=dy*th
hz=oz+dz*th
hd=map_sdf(hx,hy,hz)
hit=hd<0.045?1:0
e=0.012
gnx=map_sdf(hx+e,hy,hz)-map_sdf(hx-e,hy,hz)
gny=map_sdf(hx,hy+e,hz)-map_sdf(hx,hy-e,hz)
gnz=map_sdf(hx,hy,hz+e)-map_sdf(hx,hy,hz-e)
gn=max(sqrt(gnx*gnx+gny*gny+gnz*gnz),0.0001)
nx=gnx/gn
ny=gny/gn
nz=gnz/gn
diff1=max(0,nx*0.58+ny*0.64+nz*0.50)
diff2=max(0,-nx*0.62-ny*0.28+nz*0.72)
ndv=clamp(-(nx*dx+ny*dy+nz*dz),0,1)
fres=pow(1-ndv,2.6)
irid=thin_film(280+th*95+shape*75,max(0.18,ndv),1.45)
hx1=0.58-dx
hy1=0.64-dy
hz1=0.50-dz
hl1=max(sqrt(hx1*hx1+hy1*hy1+hz1*hz1),0.0001)
spec=pow(max(0,(nx*hx1+ny*hy1+nz*hz1)/hl1),28)
glow=exp(-max(0,hd)*4.2)*0.24
bg_r=0.025+0.045*(1-r)+glow*0.22
bg_g=0.038+0.065*(1-r)+glow*0.55
bg_b=0.075+0.11*(1-r)+glow*0.95
mat_r=0.07+diff1*0.62+diff2*0.18+irid.r*(0.32+fres*0.55)+spec*0.95
mat_g=0.10+diff1*0.68+diff2*0.42+irid.g*(0.32+fres*0.55)+spec*0.98
mat_b=0.18+diff1*0.86+diff2*0.76+irid.b*(0.36+fres*0.65)+spec*1.0
R=hit>0.5?mat_r:bg_r
G=hit>0.5?mat_g:bg_g
B=hit>0.5?mat_b:bg_b

@post
mask spec_m=smoothstep(0.62,0.98,luma(in))
stage formula_bloom mask=spec_m blend {
  out=in+blur(in,3,1.4)*0.30
}
stage formula_finish blend {
  out=mix(in,convolve(in,k_sharpen(0.28)),0.20)
}

@render
mode=visual fmt=png clamp=true`,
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

@post
mask spec_hi=smoothstep(0.68,0.98,luma(in))
stage studio_bloom mask=spec_hi blend {
  out=in+blur(in,3,1.35)*0.28
}
stage rim_crisp blend {
  out=mix(in,convolve(in,k_sharpen(0.35)),0.22)
}

@render
out=visual fmt=png clamp=on`,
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
;; Seamless 4-bar TB-303 style resonant bassline, kick & crisp hat groove (16 beats @ 128 BPM = 7.500s)
#AcidArp "Acid Bassline & Arp"
cs=GRAY dur=7.5 sr=44100
@bpm=128.0[96.0..160.0:2.0]
@resonance=1.8[0.4..3.6:0.1]
@drive=1.9[0.8..3.5:0.1]

@process
notes=[55.0,55.0,110.0,55.0,65.41,55.0,73.42,82.41,55.0,110.0,55.0,82.41,98.0,73.42,65.41,61.74]
accents=[1.0,0.4,0.9,0.3,0.85,0.4,0.75,1.0,0.5,0.95,0.4,0.7,1.0,0.6,0.8,0.5]
gates=[1,0,1,1,1,0,1,1,1,1,0,1,1,1,1,0]
;; Lock loop period to an exact integer number of bars so beat 16 wraps directly into beat 1
loop_dur=60.0*16.0/bpm
tl=mod(t,loop_dur)
sixteenth=60.0/(bpm*4.0)
pos=tl/sixteenth
idx=floor(mod(pos,16.0))
st=mod(tl,sixteenth)
freq=notes[idx]
acc=accents[idx]
on=gates[idx]
;; Periodic 4-bar filter movement (starts and ends at identical value)
bar_mod=0.90+0.18*sin(TAU*tl/loop_dur)
;; Resonant sweeping filter envelope over phase-locked sawtooth harmonics (zero seam click)
fenv=exp(-st*(10.0-acc*3.5))*bar_mod
cutoff=1.3+fenv*(4.2+resonance*0.9)*acc
acid=0.0
repeat(5){
  h=__loop+1.0
  peak=exp(-abs(h-cutoff)*1.15)*resonance*0.55
  acid=acid+sin(TAU*freq*h*st)*(1.0/h)*(1.0+peak)*exp(-max(0.0,h-cutoff)*0.65)
}
aenv=(1.0-exp(-st*240.0))*exp(-st*(6.5-acc*2.2))*on
bass=acid*aenv*(0.44+acc*0.24)
;; Punchy 4-on-the-floor kick drum on beats 0, 4, 8, 12
kpos=mod(tl,sixteenth*4.0)
kick=sin(TAU*(46.0*kpos+(155.0/30.0)*(1.0-exp(-kpos*30.0))))*exp(-kpos*11.5)*0.62
;; Crisp off-beat metallic hi-hat
hpos=mod(tl+sixteenth*2.0,sixteenth*4.0)
hat=0.0
if hpos<0.075 then {
  hidx=floor(mod((tl+sixteenth*2.0)/(sixteenth*4.0),16.0))
  hnoise=hash(floor(hpos*18000.0),hidx)*2.0-1.0
  hat=hnoise*exp(-hpos*58.0)*0.22
}
;; Circularly-wrapped dotted-eighth echo so tail wraps seamlessly from bar 4 into bar 1
d_t=mod(tl-sixteenth*3.0+loop_dur,loop_dur)
d_idx=floor(mod(d_t/sixteenth,16.0))
d_st=mod(d_t,sixteenth)
delay=sin(TAU*notes[d_idx]*2.0*d_st)*(1.0-exp(-d_st*280.0))*exp(-d_st*14.0)*0.16*gates[d_idx]
=> tanh((bass+kick+hat+delay)*drive)*0.84

@post
stage acid_drive blend {
  out=saturate(sig,1.5)
}
stage tight_low blend {
  out=lowpass(sig,5400)
}
stage master_lim blend {
  out=limiter(sig,0.92)
}

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-mslc-ascii-invert-pulse',
    name: 'ASCII Invert Pulse (A/V)',
    filename: 'ascii-invert-pulse.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `;; Simple A/V ASCII lab: compare normal glyphs vs inverted cutout mask & cell-rate snapping
@init
#AsciiInvertPulse "ASCII Invert Pulse (A/V)"
cs=RGB fps=60 res=1920x1080 dur=4.0 sr=44100
@cell_px=42[18..108:6]
@invert_mask=1.0[0.0..1.0:1.0]
@split_compare=1.0[0.0..1.0:1.0]
@cell_snap=1.0[0.0..1.0:1.0]
@bpm=120[72..160:1]

@process
beat_dur=60.0/max(bpm,1.0)
bt=mod(t,beat_dur)
step_i=floor(t/beat_dur)
kick=exp(-bt*8.5)
hat=exp(-mod(t+beat_dur*0.5,beat_dur)*34.0)
px=cell_snap>0.5 ? (floor((u*1920.0)/cell_px)*cell_px+cell_px*0.5)/1920.0*2.0*(1920.0/1080.0)-(1920.0/1080.0) : x
py=cell_snap>0.5 ? 1.0-(floor((v*1080.0)/cell_px)*cell_px+cell_px*0.5)/1080.0*2.0 : y
pr=hypot(px,py)
pa=atan2(py,px)
ring=exp(-abs(pr-(0.28+kick*0.36))*7.5)
rays=0.5+0.5*sin(pa*6.0+t*1.2)
orb=exp(-pr*pr*(3.2-kick*1.4))
field=clamp(orb*0.82+ring*(0.65+rays*0.35),0.0,1.0)
R=clamp(field*(0.28+kick*0.85)+ring*0.42,0.0,1.0)
G=clamp(field*(0.68+0.30*rays),0.0,1.0)
B=clamp(0.18+field*0.88-kick*0.18,0.0,1.0)
notes=[261.63,311.13,392.0,466.16,523.25,392.0,311.13,261.63]
ni=mod(step_i,8.0)
f0=notes[ni]
kick_s=sin(TAU*(52.0+95.0*exp(-bt*28.0))*bt)*kick*0.58
arp_s=(sin(TAU*f0*t)+0.25*sin(TAU*f0*2.0*t))*exp(-bt*5.5)*0.24
hat_s=sin(t*18432.0+sin(t*7919.0)*4.0)*hat*0.08
fade=smoothstep(0.0,0.02,t)*(1.0-smoothstep(dur-0.06,dur,t))
=> tanh((kick_s+arp_s+hat_s)*1.15)*fade*0.82

@post
mask lum=luma(in)
mask glyph_norm=ascii_mask("dense",lum,cell_px,0.0)
mask glyph_inv=ascii_mask("dense",lum,cell_px,1.0)
stage ascii_mix blend {
  is_inv=split_compare>0.5 ? (u>0.5 ? 1.0 : 0.0) : invert_mask
  g=mix(glyph_norm,glyph_inv,is_inv)
  norm_col=mix(rgb(0.04,0.06,0.09),in*1.45+rgb(0.04,0.12,0.16),g)
  inv_col=mix(in*1.12+rgb(0.06,0.08,0.10),rgb(0.03,0.04,0.07),g)
  div_line=split_compare>0.5 ? (abs(u-0.5)<0.001 ? 1.0 : 0.0) : 0.0
  out=mix(mix(norm_col,inv_col,is_inv),rgb(0.9,0.94,1.0),div_line*0.7)
}
stage soft_lp blend {
  out=lowpass(sig,4200)
}
stage safe_lim blend {
  out=limiter(sig,0.85)
}

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-mslc-ascii-mask-lab',
    name: 'ASCII Luminance & Mask Lab',
    filename: 'ascii-mask-lab.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Post-processing showcase: procedural ASCII glyph masks driven by luminance & edges
@init
#AsciiMaskLab "ASCII Luminance & Mask Lab"
cs=RGB fps=60 res=640x480 dur=6.0
@ascii_size=0.017[0.006..0.08:0.002]
@invert_mask=0.0[0.0..1.0:1.0]
@blend_amt=0.92[0.0..1.0:0.02]

@process
swirl=sin(r*9.0-t*1.6+theta*2.0)*0.5+0.5
warp=fbm(x*2.4+t*0.25,y*2.4-t*0.18,4)
orb=exp(-r*r*1.85)
lum_field=clamp(orb*0.65+swirl*0.32+warp*0.28,0.0,1.0)
R=clamp(lum_field*0.22+pow(swirl,2.0)*0.82,0.0,1.0)
G=clamp(lum_field*0.88+warp*0.22,0.0,1.0)
B=clamp(0.28+lum_field*0.72,0.0,1.0)

@post
mask scene_lum=luma(in)
mask glyph_cov=ascii_mask("dense",scene_lum,ascii_size,invert_mask)
stage ascii_print blend {
  out=mix(in*0.10,in*1.55+rgb(0.06,0.18,0.26),glyph_cov*blend_amt)
}
stage edge_tint ch=G,B blend {
  out=mix(in,in+rgb(0.0,0.24,0.32)*edge_mag(orig),0.55)
}

@render
out=visual fmt=png clamp=on`,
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

@post
mask prism_hi=smoothstep(0.50,0.92,luma(in))
stage prism_glow mask=prism_hi blend {
  out=in+blur(in,2,1.1)*0.26
}
stage bass_glue blend {
  out=saturate(sig,1.35)
}

@render
out=av fmt=png clamp=on`,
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

@post
mask aurora_glow=smoothstep(0.42,0.88,luma(in))
stage shimmer_bloom mask=aurora_glow blend {
  out=in+blur(in,3,1.35)*0.26
}
stage sky_air blend {
  out=delay_echo(sig,0.22,0.38,0.24)
}

@render
out=av fmt=png clamp=on`,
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

@post
mask stained_hi=smoothstep(0.55,0.92,luma(in))
stage backlit_halo mask=stained_hi blend {
  out=in+blur(in,3,1.4)*0.26
}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-custom-kernel-studio',
    name: 'Custom Kernel Studio',
    filename: 'custom-kernels.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Custom-declared convolution kernels: non-square 3x7 anamorphic flare,
// 5x5 sculpted bas-relief emboss, 5x5 Laplacian-of-Gaussian (LoG) ridges,
// and a 7-tap 1D separable optical streak built from raw matrix literals.
program CustomKernelStudio "Custom Kernel Studio"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 640x480;
    duration: 6.0;
  }

  define {
    param relief_mix = 0.72 in [0.0, 1.0] step 0.02;
    param ridge_mix = 0.85 in [0.0, 1.5] step 0.02;
    param flare_mix = 0.58 in [0.0, 1.2] step 0.02;
    param chroma_sep = 0.45 in [0.0, 1.0] step 0.02;
  }
}

process {
  execute {
    // Architectural brass & cyan astrolabe dial designed for directional kernel response
    let ang = atan2(y, x);
    let spin = t * 0.42;

    // Stepped concentric engraved rings
    let rings = smoothstep(0.32, 0.72, sin(r * 28.0 - t * 1.1));
    let bezel = exp(-abs(r - 0.62) * 26.0);
    let inner = exp(-abs(r - 0.34) * 30.0);

    // 12 radial clock ticks / turbine vanes
    let vanes = pow(max(0.0, cos((ang + spin) * 6.0)), 6.0) * smoothstep(0.16, 0.24, r) * smoothstep(0.86, 0.64, r);

    // Fine brushed diagonal hatch texture (amplified cleanly by 5x5 relief kernel)
    let grain = sin((x * 0.82 - y * 0.57) * 58.0 + t * 0.8) * 0.5 + 0.5;
    let hatch = grain * 0.16 * smoothstep(0.95, 0.25, r);

    // Orbiting incandescent beacons (drive the 3x7 anamorphic wing flare)
    let b1x = cos(t * 0.85) * 0.48;
    let b1y = sin(t * 0.85) * 0.48;
    let b2x = cos(t * 0.85 + PI) * 0.48;
    let b2y = sin(t * 0.85 + PI) * 0.48;
    let b1 = exp(-((x - b1x) * (x - b1x) + (y - b1y) * (y - b1y)) * 52.0);
    let b2 = exp(-((x - b2x) * (x - b2x) + (y - b2y) * (y - b2y)) * 52.0);
    let core = exp(-r * r * 14.0);
    let beacons = b1 + b2 + core * 1.15;

    // Rich obsidian slate base with brushed gold metal & cyan specular highlights
    let plate = (rings * 0.38 + vanes * 0.58 + bezel * 0.92 + inner * 0.72 + hatch);
    let vig = smoothstep(1.42, 0.25, r);

    R = clamp((0.03 + plate * 0.74 + b1 * 1.10 + core * 0.95) * vig + 0.015, 0.0, 1.0);
    G = clamp((0.045 + plate * 0.54 + bezel * 0.22 + b1 * 0.72 + b2 * 0.88 + core * 0.82) * vig + 0.02, 0.0, 1.0);
    B = clamp((0.08 + plate * 0.26 + inner * 0.48 + b2 * 1.15 + core * 0.52) * vig + 0.03, 0.0, 1.0);
  }
}

post {
  // 1) Custom 7-tap 1D separable horizontal optical kernel (auto-optimized to H + V passes)
  kernel streak_7 = norm([0.10, 0.24, 0.58, 1.0, 0.58, 0.24, 0.10]);

  // 2) Custom non-square 3x7 split-wing anamorphic flare matrix
  kernel anamorphic_3x7 = norm([
    [0.08, 0.22, 0.58, 1.0, 0.58, 0.22, 0.08],
    [0.03, 0.10, 0.24, 0.42, 0.24, 0.10, 0.03],
    [0.08, 0.22, 0.58, 1.0, 0.58, 0.22, 0.08]
  ]);

  // 3) Custom 5x5 sculpted bas-relief directional emboss kernel
  kernel relief_5x5 = [
    [-2.0, -1.0, 0.0, 0.0, 0.0],
    [-1.0, -2.0, -1.0, 0.0, 0.0],
    [ 0.0, -1.0, 1.0, 1.0, 0.0],
    [ 0.0,  0.0, 1.0, 2.0, 1.0],
    [ 0.0,  0.0, 0.0, 1.0, 2.0]
  ] * 0.20;

  // 4) Custom 5x5 Laplacian-of-Gaussian (LoG) micro-ridge detector
  kernel log_5x5 = [
    [ 0.0,  0.0, -1.0,  0.0,  0.0],
    [ 0.0, -1.0, -2.0, -1.0,  0.0],
    [-1.0, -2.0, 16.0, -2.0, -1.0],
    [ 0.0, -1.0, -2.0, -1.0,  0.0],
    [ 0.0,  0.0, -1.0,  0.0,  0.0]
  ] * 0.11;

  // Shared masks derived from luminance & custom 5x5 LoG convolution
  mask hot_core = smoothstep(0.50, 0.92, luma(orig));
  mask log_ridge = clamp(abs(convolve_luma(orig, log_5x5)), 0.0, 1.0);

  // Stage A: 5x5 bas-relief carving blended across metallic tones
  stage sculpted_relief blend {
    let carved = clamp(convolve(orig, relief_5x5) * 1.15 + rgb(0.10, 0.11, 0.13), 0.0, 1.0);
    out = mix(in, in * 0.62 + carved * 0.88, relief_mix);
  }

  // Stage B: Fine glowing cyan/gold LoG contour etching along high-curvature ridges
  stage log_contours mask log_ridge blend {
    let tint = mix(rgb(0.08, 0.88, 1.0), rgb(1.0, 0.78, 0.34), hot_core);
    out = clamp(in + tint * log_ridge * ridge_mix, 0.0, 1.0);
  }

  // Stage C: Non-square 3x7 anamorphic wing flare gated to incandescent beacons
  stage wing_flare mask hot_core blend {
    let wing = convolve(orig, anamorphic_3x7);
    out = clamp(in + wing * rgb(1.15, 0.92, 0.76) * flare_mix, 0.0, 1.0);
  }

  // Stage D: Channel-targeted 1D separable streak on R & B for subtle optical chromatic smear
  stage optical_chroma channels R, B blend {
    let s = convolve_x(in, streak_7);
    out = mix(in, s, chroma_sep * 0.65);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-declarative-audio',
    name: 'Declarative Audio Export',
    filename: 'declarative-audio.mslc',
    variant: 'mslc',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#DeclarativeAudio "Declarative Audio Export"
cs=RGB fps=60 res=1280x720 dur=6.0 sr=48000
sr_t=48000
@bpm=118[80..150:1]
@cutoff=1400[400..4000:25] log(hz)
@shimmer=0.35[0.0..0.9:0.05]

@process
beat=t*bpm/60
bar_step=floor(beat*2)%8
root_hz=220*pow(2,(bar_step==0?0:bar_step==2?3:bar_step==4?7:bar_step==5?5:bar_step==6?10:12)/12)
env=exp(-fract(beat*2)*4.8)
sub=sin(2*PI*root_hz*0.5*t)*exp(-fract(beat)*4.2)*0.52
saw_a=(fract(root_hz*t)*2-1)*0.22
saw_b=(fract((root_hz*1.006)*t)*2-1)*0.22
lead=tanh((saw_a+saw_b)*(0.6+cutoff/1800))*env*0.58
kick=sin(2*PI*(48+92*exp(-fract(beat)*16))*t)*exp(-fract(beat)*9.5)*0.68
air=(rand(floor(t*12000),3.1)*2-1)*exp(-fract(beat*4)*22)*0.11*shimmer
fade=smoothstep(0,0.06,t)*(1-smoothstep(dur-0.25,dur,t))
=> clamp((sub+lead+kick+air)*fade,-1,1)

@post
stage warmth blend {
  out=saturate(sig,0.22)
}
stage master blend {
  out=limiter(sig,0.92)
}

@render
out=audio fmt=mp4 name="continuum-synth" codec=h264 quality=high clamp=on
disp: spectrogram fft beats`,
  },
  {
    id: 'preset-msls-autodiff-relief',
    name: 'Differentiable SDF Relief',
    filename: 'autodiff-relief.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program AutodiffRelief "Differentiable SDF Relief"

// Showcases: first-class symbolic/AD derivatives (deriv, ddx, ddy, grad,
// div, curl, lap), optional named arguments on user functions, swizzling,
// CMYK halftone print toggle, and clean seamless loop verification.

init {
  identity {
    colorspace: RGB;
    res: 640x360;
    fps: 30;
    duration: 4.0;
  }
  define {
    param relief = 1.0 in [0.2, 2.5] step 0.05 exp(e);
    param contour_freq = 14 in [4, 36] step 1 log(10);
    param halftone_amt = 0.0 in [0.0, 1.0] step 0.05;
  }
}

process {
  functions {
    fn shade(diff, spec, rim, tint_k) = mix(diff * 0.85 + spec * 0.55, diff + rim * 0.72, tint_k);
  }
  execute {
    let phase = t * TAU;
    let f = sin(r * 6.5 - phase) * 0.45 + 0.35 * sin(x * 4.5 + y * 2.5) + 0.20 * cos(x * 3.0 - y * 4.5 + phase);
    let dx = deriv(f, x);
    let dy = ddy(f);
    let g = grad(f);
    let dv = div(x * 0.35, y * 0.35);
    let cl = curl(x * y * 0.5);
    let lp = lap(f);

    let nx = -g.x * relief;
    let ny = -g.y * relief;
    let nz = 1.0;
    let inv_len = 1.0 / max(0.001, hypot(hypot(nx, ny), nz));
    let lx = cos(phase) * 0.65;
    let ly = sin(phase) * 0.55;
    let lz = 0.62;
    let diff = clamp((nx * lx + ny * ly + nz * lz) * inv_len, 0.0, 1.0);
    let spec = pow(clamp((nz + ny * ly * 0.7) * inv_len, 0.0, 1.0), 10.0);
    let rim = clamp(abs(lp) * 0.04 + abs(dx + dy) * 0.05, 0.0, 1.0);
    let contour = smoothstep(0.88, 1.0, abs(sin(f * contour_freq)));
    let lit = shade(diff, spec, rim, tint_k = 0.45);

    let sp = spectrum(460.0 + clamp(f * 0.5 + 0.5 + cl.x * 0.1 + dv * 0.05, 0.0, 1.0) * 190.0);
    output vec3(
      clamp(sp.r * lit + contour * 0.65, 0.0, 1.0),
      clamp(sp.g * lit + contour * 0.52, 0.0, 1.0),
      clamp(sp.b * lit + contour * 0.35, 0.0, 1.0)
    );
  }
}

post {
  stage cmyk blend {
    out = mix(in, halftone_cmyk(in, 6, 0.28), halftone_amt);
  }
  stage crisp blend {
    let vig = 1.0 - smoothstep(0.55, 1.45, hypot(u * 2.0 - 1.0, v * 2.0 - 1.0)) * 0.26;
    out = in |> pow(0.95);
    out = out * vig;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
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

@post
mask nebula_bright=smoothstep(0.45,0.92,luma(in))
stage cosmic_bloom mask=nebula_bright blend {
  out=in+blur(in,3,1.45)*0.30
}
stage edge_relief blend {
  out=mix(in,convolve(in,k_sharpen(0.32)),0.22)
}

@render
out=visual fmt=png clamp=on`,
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

@post
kernel fir_smooth=norm([1,2,3,2,1])
stage fir_tame blend {
  out=convolve_audio(sig,fir_smooth)
}
stage slap_echo blend {
  out=delay_echo(sig,0.14,0.34,0.22)
}
stage master_lim blend {
  out=limiter(sig,0.9)
}

@render
out=audio fmt=wav clamp=on`,
  },
  {
    id: 'preset-msls-geometry-synth',
    name: 'Geometry-to-Sound Synth',
    filename: 'geometry-synth.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `program GeometrySynth "Geometry-to-Sound Synth"

// Cross-domain A/V preset: the rendered curve/slice geometry IS the wavetable synth.
//   Audio -> wavetable() + sonify() + harmonic partials locked 1:1 to curve ratios
//   Visual -> Lissajous harmonic trace, SDF slice waveform, & phosphor glow post

init {
  identity {
    colorspace: RGB;
    res: 640x360;
    fps: 30;
    duration: 8.0;
    sr: 44100;
  }
  define {
    param base_hz = 110 in [55, 440] step 1 log(10);
    param harm_a = 3 in [1, 7] step 1;
    param harm_b = 4 in [1, 9] step 1;
    param phase_mod = 0.55 in [0.0, 1.5] step 0.02;
    param glow = 0.85 in [0.0, 1.5] step 0.05;
  }
}

process {
  functions {
    fn wave_y(ang, tt) = 0.58 * sin(ang * harm_a + tt * 1.5707963) + 0.28 * sin(ang * harm_b - tt * 0.7853981 + phase_mod * sin(ang * 2.0 + tt * 3.1415926));
  }

  execute {
    // 1. Live morphing scanline waveform (X = phase u, Y = wave amplitude)
    let wv = wave_y(u * TAU, t) * 0.44;
    let d_wave = abs(y - wv);
    let wave_line = smoothstep(0.028, 0.004, d_wave);
    let wave_halo = exp(-d_wave * 11.0) * 0.55;

    // 2. Parametric Lissajous knot centered in the viewport driven by the exact same ratios
    let d_liss = 9.0;
    for k = 0 to 31 {
      let ang = (k / 32.0) * TAU;
      let lx = sin(ang * harm_a + t * 0.7853981) * 0.82;
      let ly = sin(ang * harm_b - t * 1.5707963 + phase_mod * 2.0) * 0.62;
      let dk = hypot(x - lx, y - ly);
      d_liss = min(d_liss, dk);
    }
    let liss_dot = smoothstep(0.052, 0.012, d_liss);
    let liss_aura = exp(-d_liss * 7.5) * 0.42;

    // 3. Subtle CRT graticule + live scan beam
    let grid_x = smoothstep(0.008, 0.0, abs(fract(x * 2.5 + 0.5) - 0.5)) * 0.06;
    let grid_y = smoothstep(0.010, 0.0, abs(fract(y * 2.5 + 0.5) - 0.5)) * 0.06;
    let scan_x = fract(t * 0.5);
    let beam = exp(-abs(u - scan_x) * 26.0) * 0.22;

    let bg_c = rgb(0.025, 0.038, 0.068) + rgb(0.06, 0.16, 0.24) * (grid_x + grid_y + beam);
    let liss_c = mix(rgb(0.98, 0.42, 0.72), rgb(0.28, 0.92, 1.0), 0.5 + 0.5 * sin(u * 3.14159 + t));
    let wave_c = rgb(0.36, 0.96, 0.82);

    R = clamp(bg_c.r + wave_c.r * (wave_line + wave_halo * 0.65) + liss_c.r * (liss_dot + liss_aura * 0.7), 0.0, 1.0);
    G = clamp(bg_c.g + wave_c.g * (wave_line + wave_halo * 0.65) + liss_c.g * (liss_dot + liss_aura * 0.7), 0.0, 1.0);
    B = clamp(bg_c.b + wave_c.b * (wave_line + wave_halo * 0.65) + liss_c.b * (liss_dot + liss_aura * 0.7), 0.0, 1.0);

    // Cross-domain Audio Synthesis: sound literally follows the curve ratios + wavetable scan!
    let ph = t * base_hz;
    let geo_wt = wavetable(0.5 + 0.5 * sin(t * TAU * 0.25), ph, scan_x);
    let geo_curve = wave_y(TAU * fract(ph), t) * 0.42;
    let geo_scan = sonify(fract(ph), 0.5 + 0.18 * sin(t * TAU * 0.125)) * 0.25;
    let env_pulse = 0.58 + 0.42 * smoothstep(0.0, 0.15, sin(t * TAU * 0.5) * 0.5 + 0.5);
    let snd = (geo_wt * 0.36 + geo_curve * 0.64 + geo_scan) * env_pulse;
    let fade = smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(7.85, 7.995, t));
    output clamp(snd * fade, -1.0, 1.0);
  }
}

post {
  mask bright_m = smoothstep(0.32, 0.92, luma(in));
  stage phosphor_bloom mask=bright_m blend {
    out = in + blur(in, 4, 1.6) * (0.48 * glow);
  }
  stage tube_finish blend {
    let vig = 1.0 - smoothstep(0.58, 1.45, hypot(u * 2.0 - 1.0, v * 2.0 - 1.0)) * 0.26;
    out = mix(in, chroma_ab(in, 0.0018, 0.0), 0.45) * vig;
  }

  stage synth_hpf blend {
    out = highpass(sig, 42.0);
  }
  stage synth_echo blend {
    out = delay_echo(sig, 0.1875, 0.32, 0.22);
  }
  stage synth_lim blend {
    out = limiter(sig, 0.88);
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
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

post {
  kernel glow_k = k_gauss(2, 1.1);
  mask crest = smoothstep(0.56, 0.94, luma(in));

  stage bloom mask crest blend {
    out = in + convolve(in, glow_k) * 0.28;
  }

  stage edge_crisp channels R, G, B blend {
    out = mix(in, convolve(in, k_sharpen(0.45)), 0.25);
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

@post
stage knot_space blend {
  out=delay_echo(sig,0.18,0.40,0.26)
}
stage master_lim blend {
  out=limiter(sig,0.9)
}

@render
out=curve fmt=svg clamp=off`,
  },
  {
    id: 'preset-msls-human-voice',
    name: 'Human Voice & Breath (Speech)',
    filename: 'human-voice.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `// Intimate pure-math human vocal study with natural breathing, soft lip-part
// transient, phrase-end vocal creak, sighing exhale, and warm closed-mouth hum.
// Script: [inhale] "Hey... I'm still here." [lip-part + breath]
//         "Take a slow breath... listen." [sigh -> warm mm-hm hum]
program HumanVoiceStudy "Human Voice & Breath (Speech)"

init {
  identity {
    colorspace: GRAY;
    fps: 60;
    resolution: 640x360;
    duration: 9.0;
    sampleRate: 44100;
  }

  define {
    param pitch = 126.0 in [85.0, 235.0] step 1.0;
    param tract = 1.00 in [0.78, 1.24] step 0.01;
    param breathiness = 0.40 in [0.0, 0.9] step 0.02;
    param human_noise = 0.68 in [0.0, 1.0] step 0.02;
    param creak = 0.36 in [0.0, 1.0] step 0.02;
    param warmth = 0.40 in [0.0, 0.85] step 0.02;
  }
}

process {
  functions {
    fn win(tt, a, b, s) = smoothstep(a - s, a + s, tt) * (1.0 - smoothstep(b - s, b + s, tt));
    fn burst(tt, t0, decay, t1) = exp(-max(0.0, tt - t0) * decay) * step(t0, tt) * (1.0 - step(t1, tt));
    fn bump(tt, s, d) = tt <= s ? 0.0 : (tt >= s + d ? 0.0 : 0.5 * (1.0 - cos(TAU * (tt - s) / d)));
    fn bump_int(tt, s, d) = tt <= s ? 0.0 : (tt >= s + d ? 0.5 * d : 0.5 * ((tt - s) - (d / TAU) * sin(TAU * (tt - s) / d)));
  }

  execute {
    // Three intimate vocal sections:
    //   0: [inhale] "Hey... I'm still here."       (0.00 - 2.62s)
    //   1: [lip-part + breath] "Take a slow breath... listen." (2.62 - 6.02s)
    //   2: [warm exhale sigh -> soft mm-hm hum]    (6.02 - 9.00s)
    let sec = piecewise(t) { < 2.62: 0.0, < 6.02: 1.0, else: 2.0 };
    let lt = piecewise(t) { < 2.62: t, < 6.02: t - 2.62, else: t - 6.02 };

    // Exact C1-continuous prosodic intonation & antiderivative glottal phase
    let f0_base = piecewise(t) {
      < 2.62: 1.08 - 0.092 * lt + 0.24 * bump(lt, 0.50, 0.50) + 0.16 * bump(lt, 1.24, 0.42) + 0.19 * bump(lt, 1.72, 0.36) - 0.14 * bump(lt, 2.08, 0.52),
      < 6.02: 1.09 - 0.088 * lt + 0.22 * bump(lt, 0.58, 0.44) + 0.18 * bump(lt, 1.18, 0.52) + 0.14 * bump(lt, 1.82, 0.46) - 0.12 * bump(lt, 2.62, 0.72),
      else: 1.00 - 0.105 * lt + 0.14 * bump(lt, 0.72, 0.56) + 0.18 * bump(lt, 1.16, 0.44) - 0.12 * bump(lt, 1.62, 0.90)
    };
    let f0_int = piecewise(t) {
      < 2.62: 1.08 * lt - 0.046 * lt * lt + 0.24 * bump_int(lt, 0.50, 0.50) + 0.16 * bump_int(lt, 1.24, 0.42) + 0.19 * bump_int(lt, 1.72, 0.36) - 0.14 * bump_int(lt, 2.08, 0.52),
      < 6.02: 1.09 * lt - 0.044 * lt * lt + 0.22 * bump_int(lt, 0.58, 0.44) + 0.18 * bump_int(lt, 1.18, 0.52) + 0.14 * bump_int(lt, 1.82, 0.46) - 0.12 * bump_int(lt, 2.62, 0.72),
      else: 1.00 * lt - 0.0525 * lt * lt + 0.14 * bump_int(lt, 0.72, 0.56) + 0.18 * bump_int(lt, 1.16, 0.44) - 0.12 * bump_int(lt, 1.62, 0.90)
    };

    let f0_ratio = max(0.70, f0_base);
    // Organic laryngeal micro-jitter + relaxed breathing drift (zero robotic vibrato)
    let jitter_f = 0.0052 * sin(t * 29.3 + cos(t * 11.9) * 1.6) + 0.0034 * sin(t * 51.7 + sin(t * 17.3));
    let f0 = pitch * (f0_ratio + jitter_f);
    let vib_env = smoothstep(0.18, 0.55, lt) * 0.0085;
    let ph_jit = 0.013 * sin(t * 26.9) + 0.008 * sin(t * 44.3) + vib_env * sin(t * 32.0);
    let ph = pitch * f0_int + ph_jit;
    let glot_mod = 0.55 + 0.45 * sin(TAU * ph);

    // Cycle-to-cycle shimmer, soft glottal closure, and phrase-end vocal fry
    let shimmer = 0.93 + 0.042 * sin(t * 21.7 + cos(t * 8.9) * 1.4) + 0.028 * sin(t * 39.1);
    let end_drop = smoothstep(0.90, 0.73, f0_ratio);
    let fry = 1.0 - end_drop * creak * 0.42 * (0.5 + 0.5 * sin(TAU * ph * 0.5));
    let att_soft = 0.96 + end_drop * 0.85 + breathiness * 0.85;

    let f1 = 430.0;
    let f2 = 1350.0;
    let f3 = 2440.0;
    let nasal = 0.0;
    let lat = 0.0;
    let v_gain = 0.0;
    let unv = 0.0;
    let h_noise = 0.0;

    if (sec < 0.5) {
      // ── Section 0: [inhale] "Hey... I'm still here." ──
      // Soft natural inhalation (0.004 - 0.42s) with rising vocal-tract sweep
      let inh = bump(lt, 0.004, 0.42) * (0.75 + 0.25 * smoothstep(0.01, 0.26, lt));
      h_noise = inh > 0.003 ? (band_noise(t, 1380.0 + lt * 2600.0, 1280.0) * 0.44 + band_noise(t, 640.0, 520.0) * 0.18) * inh : 0.0;

      // "Hey" (soft /h/ + warm /eɪ/ diphthong)
      let whe = win(lt, 0.57, 0.96, 0.032);
      let heg = smoothstep(0.60, 0.92, lt);
      // "I'm" (open /aɪ/ -> warm nasal /m/)
      let wai = win(lt, 1.24, 1.48, 0.028);
      let aig = smoothstep(1.26, 1.46, lt);
      let wm = win(lt, 1.48, 1.61, 0.026);
      // "still" (/s/ + /t/ + /ɪ/ + dark /l/)
      let wih1 = win(lt, 1.77, 1.91, 0.022);
      let wl = win(lt, 1.91, 2.04, 0.024);
      // "here" (soft /h/ + /ɪ/ -> low rhotic /ɚ/)
      let wih2 = win(lt, 2.13, 2.27, 0.024);
      let wer = win(lt, 2.27, 2.52, 0.038);

      let vs = whe + wai + wm + wih1 + wl + wih2 + wer;
      let vn = max(0.0001, vs);
      f1 = (whe * mix(530.0, 345.0, heg) + wai * mix(730.0, 385.0, aig) + wm * 260.0 + wih1 * 405.0 + wl * 355.0 + wih2 * 395.0 + wer * 490.0) / vn * tract;
      f2 = (whe * mix(1840.0, 2240.0, heg) + wai * mix(1120.0, 2120.0, aig) + wm * 1060.0 + wih1 * 1960.0 + wl * 980.0 + wih2 * 2040.0 + wer * 1330.0) / vn * tract;
      f3 = (whe * 2520.0 + wai * 2500.0 + wm * 2240.0 + wih1 * 2550.0 + wl * 2580.0 + wih2 * 2520.0 + wer * 1540.0) / vn * tract;
      nasal = clamp(wm / vn, 0.0, 1.0);
      lat = clamp(wl / vn, 0.0, 1.0);

      let dyn = 0.90 + 0.16 * bump(lt, 0.54, 0.36) + 0.10 * bump(lt, 1.24, 0.28) - 0.18 * smoothstep(2.26, 2.56, lt);
      let gap = (1.0 - win(lt, 1.04, 1.19, 0.022)) * (1.0 - win(lt, 1.63, 1.75, 0.016));
      v_gain = clamp(vs, 0.0, 1.0) * gap * dyn * smoothstep(0.55, 0.61, lt) * (1.0 - smoothstep(2.42, 2.58, lt));

      let eh1 = win(lt, 0.45, 0.60, 0.024);
      let es = win(lt, 1.64, 1.74, 0.016);
      let et = burst(lt, 1.73, 140.0, 1.78) * 1.08;
      let eh2 = win(lt, 2.04, 2.15, 0.020);
      let exh = bump(lt, 0.90, 0.20) * 0.22;
      unv = (eh1 > 0.002 ? band_noise(t, 1780.0 * tract, 1180.0) * eh1 * 0.60 : 0.0) + (es > 0.002 ? band_noise(t, 5600.0, 1850.0) * es * 0.64 : 0.0) + (et > 0.002 ? band_noise(t, 4200.0, 1650.0) * et * 0.72 : 0.0) + (eh2 > 0.002 ? band_noise(t, 1850.0 * tract, 1100.0) * eh2 * 0.56 : 0.0) + (exh > 0.002 ? band_noise(t, 1550.0, 1300.0) * exh : 0.0);
    } else if (sec < 1.5) {
      // ── Section 1: [lip-part + breath] "Take a slow breath... listen." ──
      // Soft realistic mouth/lip-part click + subtle bridge inhale
      let lip_click = burst(lt, 0.09, 260.0, 0.125) * 0.28 + burst(lt, 0.105, 190.0, 0.145) * 0.14;
      let br_mid = bump(lt, 0.16, 0.30) * 0.36;
      h_noise = (lip_click > 0.002 ? band_noise(t, 2850.0, 1800.0) * lip_click : 0.0) + (br_mid > 0.003 ? band_noise(t, 1480.0 + lt * 1400.0, 1200.0) * br_mid : 0.0);

      // "Take" (/t/ + /eɪ/ + /k/)
      let wei = win(lt, 0.61, 0.85, 0.026);
      let eig = smoothstep(0.63, 0.83, lt);
      // "a" (unstressed soft schwa)
      let wsc1 = win(lt, 0.96, 1.09, 0.024);
      // "slow" (/s/ + /l/ + /oʊ/)
      let wl1 = win(lt, 1.24, 1.35, 0.022);
      let woh = win(lt, 1.35, 1.66, 0.030);
      let ohg = smoothstep(1.37, 1.64, lt);
      // "breath" (/b/ + /r/ + /ɛ/ + /θ/)
      let wr = win(lt, 1.77, 1.88, 0.022);
      let we = win(lt, 1.88, 2.13, 0.026);
      // "listen" (/l/ + /ɪ/ + /s/ + /ə/ + /n/)
      let wl2 = win(lt, 2.58, 2.68, 0.022);
      let wih = win(lt, 2.68, 2.83, 0.024);
      let wsc2 = win(lt, 2.94, 3.04, 0.022);
      let wn = win(lt, 3.04, 3.24, 0.034);

      let vs = wei + wsc1 + wl1 + woh + wr + we + wl2 + wih + wsc2 + wn;
      let vn = max(0.0001, vs);
      f1 = (wei * mix(520.0, 340.0, eig) + wsc1 * 485.0 + wl1 * 365.0 + woh * mix(500.0, 330.0, ohg) + wr * 385.0 + we * 585.0 + wl2 * 365.0 + wih * 405.0 + wsc2 * 475.0 + wn * 268.0) / vn * tract;
      f2 = (wei * mix(1860.0, 2240.0, eig) + wsc1 * 1420.0 + wl1 * 1050.0 + woh * mix(960.0, 690.0, ohg) + wr * 1140.0 + we * 1790.0 + wl2 * 1050.0 + wih * 1970.0 + wsc2 * 1430.0 + wn * 1680.0) / vn * tract;
      f3 = (wei * 2550.0 + wsc1 * 2400.0 + wl1 * 2610.0 + woh * 2280.0 + wr * 1510.0 + we * 2470.0 + wl2 * 2610.0 + wih * 2550.0 + wsc2 * 2410.0 + wn * 2510.0) / vn * tract;
      nasal = clamp(wn / vn, 0.0, 1.0);
      lat = clamp((wl1 + wl2) / vn, 0.0, 1.0);

      let dyn = 0.88 + 0.14 * bump(lt, 0.60, 0.28) - 0.18 * wsc1 + 0.12 * bump(lt, 1.32, 0.36) - 0.18 * smoothstep(2.45, 3.22, lt);
      let gap = (1.0 - win(lt, 0.87, 0.95, 0.014)) * (1.0 - win(lt, 1.12, 1.23, 0.016)) * (1.0 - win(lt, 1.69, 1.76, 0.015)) * (1.0 - win(lt, 2.24, 2.55, 0.024)) * (1.0 - win(lt, 2.84, 2.93, 0.014));
      v_gain = clamp(vs, 0.0, 1.0) * gap * dyn * smoothstep(0.58, 0.64, lt) * (1.0 - smoothstep(3.14, 3.30, lt));

      let et = burst(lt, 0.56, 145.0, 0.62) * 1.10;
      let ek = burst(lt, 0.89, 138.0, 0.94) * 1.02;
      let es1 = win(lt, 1.11, 1.25, 0.018);
      let eb = burst(lt, 1.72, 150.0, 1.77) * 0.68;
      let eth = win(lt, 2.12, 2.29, 0.020);
      let es2 = win(lt, 2.82, 2.95, 0.016);
      unv = (et > 0.002 ? band_noise(t, 4250.0, 1650.0) * et * 0.74 : 0.0) + (ek > 0.002 ? band_noise(t, 1820.0 * tract, 880.0) * ek * 0.70 : 0.0) + (es1 > 0.002 ? band_noise(t, 5650.0, 1850.0) * es1 * 0.68 : 0.0) + (eb > 0.002 ? band_noise(t, 760.0, 620.0) * eb * 0.52 : 0.0) + (eth > 0.002 ? band_noise(t, 4950.0, 2250.0) * eth * 0.62 : 0.0) + (es2 > 0.002 ? band_noise(t, 5550.0, 1800.0) * es2 * 0.62 : 0.0);
    } else {
      // ── Section 2: [gentle human sigh -> warm closed-mouth mm-hm hum] ──
      let sigh = bump(lt, 0.06, 0.64);
      h_noise = sigh > 0.003 ? (band_noise(t, 2050.0 - lt * 1250.0, 1450.0) * 0.44 + band_noise(t, 720.0 - lt * 260.0, 520.0) * 0.24) * sigh : 0.0;

      // Soft warm descending hum ("mm-hm...")
      let wh1 = win(lt, 0.68, 1.12, 0.055);
      let wh2 = win(lt, 1.12, 1.98, 0.065);
      let vs = wh1 + wh2;
      let vn = max(0.0001, vs);
      f1 = (wh1 * 268.0 + wh2 * mix(295.0, 252.0, smoothstep(1.12, 1.96, lt))) / vn * tract;
      f2 = (wh1 * 1040.0 + wh2 * mix(1160.0, 960.0, smoothstep(1.12, 1.96, lt))) / vn * tract;
      f3 = (wh1 * 2240.0 + wh2 * 2200.0) / vn * tract;
      nasal = 0.88;
      v_gain = clamp(vs, 0.0, 1.0) * 0.68 * smoothstep(0.64, 0.78, lt) * (1.0 - smoothstep(1.75, 2.28, lt));
      let eh_mid = bump(lt, 1.05, 0.16) * 0.26;
      unv = eh_mid > 0.002 ? band_noise(t, 1520.0 * tract, 1100.0) * eh_mid : 0.0;
    }

    let bw1 = mix(74.0, 134.0, nasal);
    let bw2 = mix(106.0, 240.0, nasal + lat * 0.4);
    let bw3 = mix(155.0, 305.0, nasal);
    let a2 = mix(0.84, 0.16, nasal) * mix(1.0, 0.54, lat);
    let a3 = mix(0.46, 0.07, nasal);
    let voiced = formant_bank(ph, f0, f1, f2, f3, bw1, bw2, bw3, 1.0, a2, a3, att_soft) * v_gain * shimmer * fry * (1.0 - 0.30 * nasal) * (1.0 - 0.14 * lat);

    // Subtle glottal breath air proportional to voicing + delicate room mic air floor
    let glot_air = v_gain > 0.01 ? band_noise(t, 2250.0, 1650.0) * v_gain * (0.062 + end_drop * 0.072) * (0.55 + breathiness) : 0.0;
    let room_air = band_noise(t, 920.0, 1400.0) * 0.0025;
    let human_mix = (h_noise + room_air) * (0.25 + human_noise * 1.10);
    let clip_fade = smoothstep(0.0, 0.025, t) * (1.0 - smoothstep(8.72, 8.98, t));

    output clamp((voiced * 1.48 + (unv + glot_air) * (0.42 + breathiness * 1.05) + human_mix * 1.15) * clip_fade, -1.0, 1.0);
  }
}

post {
  // Warm close-mic condenser chain (toggle PP to hear dry math vs studio polish)
  stage mic_hpf blend {
    out = highpass(sig, 68.0);
  }
  stage mic_silk blend {
    out = lowpass(sig, 7600.0);
  }
  stage tube_body blend {
    out = mix(sig, saturate(sig * 1.22, 1.26), warmth);
  }
  stage booth_early blend {
    out = delay_echo(sig, 0.015, 0.12, 0.08);
  }
  stage booth_tail blend {
    out = delay_echo(sig, 0.037, 0.15, 0.05);
  }
  stage master_lim blend {
    out = limiter(sig, 0.90);
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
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

@post
mask facet_edge=smoothstep(0.08,0.45,edge_mag(in))
stage prism_sharpen mask=facet_edge blend {
  out=mix(in,convolve(in,k_sharpen(0.65)),0.38)
}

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

@post
mask gilt_glint=smoothstep(0.62,0.96,luma(in))
stage gold_halo mask=gilt_glint blend {
  out=in+blur(in,2,1.1)*0.25
}
stage micro_bevel blend {
  out=mix(in,convolve(in,k_sharpen(0.45)),0.28)
}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-layered-dictionary',
    name: 'Layered Scene Dictionary',
    filename: 'layered-dictionary.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program LayeredDictionary "Layered Scene Dictionary"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 960x540;
    duration: 12.0;
  }

  define {
    param orbit_speed = 0.65 in [0.1, 2.0] step 0.05;
    param rim_glow = 0.72 in [0.0, 1.5] step 0.05;
  }
}

// Declarative scene objects referenced across layers
dictionary {
  object sun {
    active: 0..12;
    pos: [sin(t * 0.35) * 0.08, cos(t * 0.25) * 0.05, 0];
    radius: 0.24 + sin(t * 1.4) * 0.015;
    tint: 0.96;
  }

  object moon {
    active: 0..12;
    pos: [cos(t * orbit_speed) * 0.58, sin(t * orbit_speed) * 0.30, 0];
    radius: 0.095;
  }

  object ring_gate {
    active: 0..12;
    inner: 0.42;
    outer: 0.52;
  }
}

process {
  // Mask layer shared by foreground layers and selective post
  layer focus_mask mask {
    let sx = x - sun.pos.x;
    let sy = y - sun.pos.y;
    let r = sqrt(sx * sx + sy * sy);
    let vignette = 1.0 - smoothstep(0.35, 1.38, sqrt(x * x * 0.7 + y * y));
    out = clamp(vignette * (0.72 + 0.28 * exp(-r * 2.2)), 0.0, 1.0);
  }

  // Deep nebula backdrop layer
  layer backdrop {
    let w = warp_noise(x * 1.8 + t * 0.08, y * 1.8 - t * 0.05, 0.55, 4);
    let ridge = ridged(x * 2.5 - t * 0.06, y * 2.5 + w * 0.4, 4);
    R = 0.04 + ridge * 0.14 + w * 0.08;
    G = 0.07 + ridge * 0.20 + w * 0.15;
    B = 0.16 + ridge * 0.38 + w * 0.28;
  }

  // Sun & orbiting moon layer with cross-layer read from backdrop.luma and mask gating
  layer planets blend: add opacity: 0.96 mask: focus_mask {
    let dx = x - sun.pos.x;
    let dy = y - sun.pos.y;
    let sd = sqrt(dx * dx + dy * dy);
    let sun_core = 1.0 - smoothstep(sun.radius * 0.76, sun.radius * 1.06, sd);
    let corona = exp(-max(sd - sun.radius * 0.7, 0.0) * 6.5) * 0.85;
    let rays = 0.75 + 0.25 * sin(atan2(dy, dx) * 10.0 - t * 1.8);

    let mx = x - moon.pos.x;
    let my = y - moon.pos.y;
    let md = sqrt(mx * mx + my * my);
    let moon_disc = 1.0 - smoothstep(moon.radius * 0.85, moon.radius * 1.08, md);
    let moon_halo = exp(-max(md - moon.radius, 0.0) * 12.0) * 0.45;

    let bg_boost = 0.85 + backdrop.luma * 0.55;
    R = (sun_core * sun.tint + corona * rays * 1.05 + moon_disc * 0.42 + moon_halo * 0.35) * bg_boost;
    G = (sun_core * 0.66 + corona * rays * 0.52 + moon_disc * 0.68 + moon_halo * 0.72) * bg_boost;
    B = (sun_core * 0.24 + corona * rays * 0.18 + moon_disc * 0.98 + moon_halo * 1.0) * bg_boost;
  }

  // Thin orbital ring accent reading both sun & backdrop
  layer rim blend: screen opacity: 0.75 {
    let dx = x - sun.pos.x;
    let dy = (y - sun.pos.y) * 1.65;
    let rd = sqrt(dx * dx + dy * dy);
    let band = exp(-pow((rd - (ring_gate.inner + ring_gate.outer) * 0.5) * 28.0, 2.0));
    let shimmer = 0.5 + 0.5 * sin(atan2(dy, dx) * 6.0 + t * 2.2);
    let m = focus_mask.mask;
    R = band * shimmer * rim_glow * (0.55 + backdrop.r * 0.8) * m;
    G = band * shimmer * rim_glow * 0.78 * m;
    B = band * (0.7 + 0.3 * shimmer) * rim_glow * m;
  }
}

post {
  // Selective post pass applied ONLY to the planets layer before compositing
  layer planets {
    stage solar_pop {
      out = clamp(in * 1.12 + rgb(0.03, 0.015, 0.0), 0.0, 1.0);
    }
  }

  // Global post pass acting upon the composited frame
  stage final_grade blend {
    let vig = 1.0 - smoothstep(0.65, 1.45, sqrt(x * x * 0.72 + y * y));
    out = clamp(in * (0.86 + 0.2 * vig), 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  name: "layered-dictionary";
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-liquid-tank',
    name: 'Liquid Tank Simulation',
    filename: 'liquid-tank.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `program LiquidTank "Liquid Tank Simulation"

// Pure-math falling liquid simulation inside a glass border container.
//   PP OFF -> crisp, simplistic flat solid-colored silhouette (air / wall / liquid)
//   PP ON  -> separable thickness field, refraction, Beer-Lambert depth shading,
//             animated caustics, Fresnel rim, aerated foam crest, & glass glow
//   Motion -> deterministic oscillating faucet spout & harmonic surface slosh
//   Audio  -> Minnaert bubble plinks + rising tank cavity pitch + splash turbulence

init {
  identity {
    colorspace: RGB;
    res: 640x360;
    fps: 30;
    duration: 6.0;
    sr: 44100;
  }
  define {
    param pour_x = 0.0 in [-1.15, 1.15] step 0.02;
    param flow = 1.0 in [0.25, 2.0] step 0.05 exp(e);
    param gravity = 2.6 in [1.0, 5.0] step 0.1;
    param splash = 1.0 in [0.0, 1.8] step 0.05;
    param caustics_amt = 0.85 in [0.0, 1.6] step 0.05;
    param drain_mode = 1 in [0, 1] step 1;
  }
}

process {
  functions {
    fn smin(a, b, k) = (a + b - sqrt((a - b) * (a - b) + k * k)) * 0.5;
    fn hash1(n) = fract(sin(n * 127.1 + 311.7) * 43758.5453);
    fn bounce_x(x0, vx, tau, xL, xR) = xL + (mod(mod(x0 - xL + vx * tau, 2.0 * (xR - xL)) + 2.0 * (xR - xL), 2.0 * (xR - xL)) <= (xR - xL) ? mod(mod(x0 - xL + vx * tau, 2.0 * (xR - xL)) + 2.0 * (xR - xL), 2.0 * (xR - xL)) : 2.0 * (xR - xL) - mod(mod(x0 - xL + vx * tau, 2.0 * (xR - xL)) + 2.0 * (xR - xL), 2.0 * (xR - xL)));
    fn bubble_plink(tau, f0, decay) = tau >= 0.0 && tau < 0.35 ? sin(TAU * f0 * tau * (1.0 + 0.55 * tau)) * exp(-tau * decay) * smoothstep(0.0, 0.005, tau) : 0.0;
  }

  execute {
    // Container inner walls (border acts directly as the tank!)
    let xL = -1.62;
    let xR = 1.62;
    let yB = -0.86;
    let yTop = 1.18;

    // Seamless 6s fill-and-drain cycle (or continuous fill when drain_mode = 0)
    let tc = drain_mode > 0.5 ? mod(t, 6.0) : clamp(t, 0.0, 6.0);
    let drain_env = drain_mode > 0.5 ? smoothstep(4.85, 5.75, tc) : 0.0;
    let pour_active = drain_mode > 0.5 ? (1.0 - smoothstep(4.55, 4.92, tc)) : 1.0;
    let fill_t = clamp(tc, 0.0, 4.85);
    let fill_frac = clamp((0.05 + fill_t * 0.175 * clamp(flow, 0.25, 2.0)) * (1.0 - drain_env), 0.03, 0.92);
    let level_y = yB + fill_frac * 0.98;

    // Deterministic oscillating spout and harmonic surface slosh
    let spout_x = clamp(pour_x + sin(t * 2.0943951) * 0.14 * flow, xL + 0.18, xR - 0.18);

    // 1. Rising liquid pool + impact crater + radiating capillary waves + wall slosh + meniscus
    let dx_imp = abs(x - spout_x);
    let crater = -0.075 * pour_active * flow * exp(-(dx_imp * dx_imp) * 28.0);
    let crown = 0.068 * pour_active * splash * flow * exp(-((dx_imp - 0.17) * (dx_imp - 0.17)) * 34.0);
    let ripples = 0.032 * pour_active * splash * sin(dx_imp * 16.0 - t * 11.5) * exp(-dx_imp * 1.15);
    let slosh1 = 0.038 * (0.4 + 0.6 * fill_frac) * sin((x - xL) * 1.939 + t * 2.0943951) * sin(t * 3.1415926);
    let slosh2 = 0.018 * cos((x - xL) * 3.878 - t * 4.18879);
    let menL = 0.058 * exp(-max(0.0, x - xL) * 10.5);
    let menR = 0.058 * exp(-max(0.0, xR - x) * 10.5);
    let surf_y = level_y + crater + crown + ripples + slosh1 + slosh2 + menL + menR;
    let d_pool = y - surf_y;

    // 2. Falling liquid stream (conservation of flux: accelerates & narrows under gravity)
    let fall_d = max(0.0, yTop - y);
    let fall_spd = sqrt(1.4 + 2.0 * gravity * fall_d);
    let stream_r = (0.115 * sqrt(flow) / sqrt(fall_spd / 1.18)) * (0.86 + 0.16 * sin(y * 14.0 + t * 18.0));
    let stream_sway = spout_x + sin(y * 4.5 + t * 8.0) * 0.022 * fall_d * 0.5;
    let in_fall = y > surf_y - 0.08 ? 0.0 : 1.0;
    let d_stream = (abs(x - stream_sway) - max(0.012, stream_r)) + in_fall * 2.0 + (1.0 - pour_active) * 2.0;

    // Smooth metaball liquid distance field
    let d_liq = smin(d_pool, d_stream, 0.10);

    // 3. 10 ballistic splash droplets + falling beads (gravity, elastic border bounce, velocity stretch)
    for k = 0 to 9 {
      let fk = k;
      let period = 0.52 + hash1(fk + 1.3) * 0.42;
      let tau = mod(t + hash1(fk + 4.7) * period, period);
      let is_fall = k < 3 ? 1.0 : 0.0;

      // Falling detached stream beads vs splash droplets ejected from impact crown
      let vx_s = (hash1(fk + 9.2) - 0.5) * 2.35 * (0.55 + 0.55 * splash);
      let vy_s = (0.95 + hash1(fk + 13.7) * 1.15) * (0.45 + 0.65 * splash);
      let y_sp = level_y + 0.02 + vy_s * tau - 0.5 * gravity * tau * tau;
      let x_sp = bounce_x(spout_x, vx_s, tau, xL + 0.04, xR - 0.04);

      let y_fb = yTop - 0.5 * gravity * (tau * 1.15) * (tau * 1.15);
      let x_fb = spout_x + (hash1(fk + 2.1) - 0.5) * 0.06;

      let px = is_fall > 0.5 ? x_fb : x_sp;
      let py = is_fall > 0.5 ? y_fb : y_sp;
      let d_rad = (0.032 + hash1(fk + 17.4) * 0.028) * (is_fall > 0.5 ? sqrt(flow) * 1.1 : (0.55 + 0.5 * splash));
      let d_active = (py >= yB + 0.01 && pour_active > 0.15 && (is_fall <= 0.5 || py > level_y - 0.02)) ? 0.0 : 2.0;

      // Stretch droplet along vertical velocity for convincing liquid teardrop feel
      let vy_cur = is_fall > 0.5 ? -gravity * tau : (vy_s - gravity * tau);
      let stretch = clamp(1.0 + abs(vy_cur) * 0.32, 1.0, 2.2);
      let dd = hypot(x - px, (y - py) / stretch) - d_rad + d_active;
      d_liq = smin(d_liq, dd, 0.055);
    }

    // Clip liquid cleanly inside the container cavity
    let d_in_wall = max(max(xL - x, x - xR), yB - y);
    let inside_tank = d_in_wall <= 0.0 ? 1.0 : 0.0;
    let wall_mask = smoothstep(-0.008, 0.008, d_in_wall);

    // Subtle rising trapped air bubbles inside pool near impact zone
    let b_mask = 0.0;
    for b = 0 to 3 {
      let fb = b;
      let bper = 0.65 + hash1(fb + 31.1) * 0.5;
      let btau = mod(t + hash1(fb + 41.9) * bper, bper);
      let bx = spout_x + (hash1(fb + 52.3) - 0.5) * 0.72 + sin(btau * 11.0 + fb) * 0.035;
      let by = level_y - 0.24 + btau * 0.42;
      let br = 0.018 + hash1(fb + 61.7) * 0.016;
      let bv = (by < surf_y - 0.03 && by > yB + 0.04 && pour_active > 0.2) ? smoothstep(br + 0.006, br - 0.004, hypot(x - bx, y - by)) : 0.0;
      b_mask = max(b_mask, bv);
    }

    // Small top faucet nozzle framing the falling stream
    let noz_w = 0.14 * sqrt(flow) + 0.05;
    let noz = (y > 0.89 && abs(x - spout_x) < noz_w) ? 1.0 : 0.0;
    let liq_mask = smoothstep(0.014, -0.012, d_liq) * inside_tank * (1.0 - b_mask * 0.88);
    let solid_wall = max(wall_mask, noz);

    // Pure simplistic solid colors for PP OFF:
    //   Air = dark slate-navy (0.043, 0.071, 0.118)
    //   Wall/Nozzle = matte steel-slate (0.20, 0.26, 0.34)
    //   Liquid = flat solid cerulean blue (0.12, 0.64, 0.96)
    let base_r = mix(0.043, 0.20, solid_wall);
    let base_g = mix(0.071, 0.26, solid_wall);
    let base_b = mix(0.118, 0.34, solid_wall);
    R = mix(base_r, 0.12, liq_mask);
    G = mix(base_g, 0.64, liq_mask);
    B = mix(base_b, 0.96, liq_mask);

    // ── Water-physics-driven Audio Synthesis ─────────────────────────
    // 1. Rising air-column cavity resonance (empty tank ~290 Hz -> full ~960 Hz)
    let cavity_f = 290.0 + fill_frac * 670.0;
    let drain_whoosh = drain_env * (1.0 - drain_env) * 4.0;
    let flow_sig = pour_active * clamp(flow, 0.25, 2.0);
    let rush_mid = band_noise(t, cavity_f + 380.0, 520.0 + 360.0 * splash) * (0.20 * flow_sig + 0.16 * drain_whoosh);
    let rush_air = band_noise(t, 2850.0 + 1200.0 * fill_frac, 1900.0) * (0.11 * flow_sig * (0.45 + 0.65 * splash));
    let sub_body = band_noise(t, 165.0 + fill_frac * 95.0, 120.0) * (0.14 * flow_sig);

    // 2. Minnaert bubble plinks synced to droplet impact periods
    let plinks = 0.0;
    for m = 0 to 5 {
      let fm = m;
      let mper = 0.36 + hash1(fm + 7.4) * 0.34;
      let mtau = mod(t + hash1(fm + 19.2) * mper, mper);
      // Higher pitch as tank fills and for smaller droplets
      let f_minn = (380.0 + hash1(fm + 33.8) * 980.0) * (0.85 + 0.42 * fill_frac);
      let dec = 16.0 + hash1(fm + 44.1) * 18.0;
      plinks = plinks + bubble_plink(mtau, f_minn, dec) * (0.12 + 0.08 * hash1(fm + 55.6));
    }
    let water_snd = (rush_mid + rush_air + sub_body + plinks * (0.55 + 0.65 * splash) * flow_sig);
    let clip_fade = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(5.90, 5.995, t));
    output clamp(water_snd * clip_fade, -1.0, 1.0);
  }
}

post {
  kernel blur_k = k_gauss(4, 2.4);

  // Stage 1-2: Fast separable 9x9 Gaussian thickness & dome curvature field
  stage thickness_x blend {
    out = convolve_x(orig, blur_k, "clamp");
  }
  stage thickness_y blend {
    out = convolve_y(in, blur_k, "clamp");
  }

  // Stage 3: Full liquid shading, Beer-Lambert depth, caustics, Fresnel, foam & glass wall glow
  stage water_shade blend {
    let w_mask = smoothstep(0.30, 0.56, orig.b - orig.r);
    let wall_m = smoothstep(0.09, 0.16, orig.r) * (1.0 - w_mask);
    let air_m = clamp(1.0 - w_mask - wall_m, 0.0, 1.0);

    // Smooth dome thickness & surface edge derived strictly from the solid silhouette
    let thick = clamp((in.b - in.r) * 1.48, 0.0, 1.0);
    let rim = clamp(1.0 - smoothstep(0.36, 0.96, thick), 0.0, 1.0) * w_mask;
    let depth_t = clamp((1.0 - v) * 1.18 - 0.12, 0.0, 1.0);

    // Beer-Lambert water absorption (crystal aqua top -> deep sapphire floor)
    let shallow_c = rgb(0.18, 0.86, 0.98);
    let deep_c = rgb(0.02, 0.19, 0.46);
    let body_c = mix(shallow_c, deep_c, depth_t * (0.45 + 0.55 * thick));

    // Animated underwater caustics concentrated inside the liquid body
    let ca1 = caustics(x * 1.9, y * 1.9 - t * 0.35, t * 1.15, 3.0);
    let ca2 = caustics(x * 2.8 + 0.4, y * 2.8 + t * 0.25, t * 0.85, 2.2);
    let ca = clamp(ca1 * 0.65 + ca2 * 0.45, 0.0, 1.0) * caustics_amt;
    let ca_floor = ca * (0.35 + 0.85 * depth_t) * w_mask;

    // Fresnel grazing rim + subtle thin-film glint on droplets and crests
    let fr = fresnel(clamp(1.0 - rim * 0.92, 0.0, 1.0), 0.04);
    let irid = thin_film(310.0 + thick * 220.0, clamp(thick, 0.15, 1.0), 1.333);

    // Aerated bright foam crest along the air-water boundary
    let foam = w_mask * smoothstep(0.45, 0.86, 1.0 - abs(thick - 0.54) * 4.2);

    // Backlit tank air + caustic bounce glow cast just outside the liquid
    let air_grad = mix(rgb(0.025, 0.048, 0.088), rgb(0.075, 0.135, 0.225), clamp(1.0 - v, 0.0, 1.0));
    let glow = rgb(0.09, 0.48, 0.78) * (clamp(in.b - in.r, 0.0, 1.0) * 0.55 * caustics_amt);
    let air_c = air_grad + glow * (1.0 - wall_m);

    // Shaded glass container border with diagonal reflection + wet inner rim
    let sheen = smoothstep(0.18, 0.55, sin((u + v) * 4.2) * 0.5 + 0.5) * 0.10;
    let wet_rim = wall_m * clamp(in.b - in.r, 0.0, 1.0) * 1.15;
    let wall_c = rgb(0.16, 0.23, 0.33) + rgb(0.28, 0.42, 0.58) * sheen + rgb(0.14, 0.68, 0.92) * (wet_rim * 0.45 * (0.4 + 0.6 * ca));

    let water_c = body_c + rgb(0.32, 0.88, 1.0) * (ca_floor * 0.62) + rgb(0.84, 0.97, 1.0) * (fr * 0.68 + foam * 0.52) + irid * (rim * 0.18);

    out = air_c * air_m + wall_c * wall_m + water_c * w_mask;
  }

  // Stage 4: Subtle optical refraction & prismatic dispersion around liquid edges
  stage refract_glass blend {
    out = mix(in, refract_post(in, orig, 0.012), 0.72);
  }
  stage optic_finish blend {
    let vig = 1.0 - smoothstep(0.62, 1.48, hypot(u * 2.0 - 1.0, v * 2.0 - 1.0)) * 0.22;
    out = mix(in, dispersion(in, 0.002, 0.0), 0.35) * vig;
  }

  // ── Glass-tank Audio Post DSP ────────────────────────────────────
  stage tank_hpf blend {
    out = highpass(sig, 68.0);
  }
  stage tank_lpf blend {
    out = lowpass(sig, 5800.0);
  }
  stage glass_echo blend {
    out = delay_echo(sig, 0.044, 0.24, 0.14);
  }
  stage tank_lim blend {
    out = limiter(sig, 0.88);
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-macro-glyph-av',
    name: 'Macro-Glyph Sonify',
    filename: 'macro-glyph-av.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#MacroGlyphAV "Macro-Glyph Sonify"
;; Showcases: procedural macro-glyph declarations inside @init, live
;; "audio_wave" glyph ramp, cross-domain audio IS geometry primitives
;; (sonify, sonify_col, wavetable, curve_audio), named args, and pipes.
cs=RGB fps=30 res=640x360 dur=4.0 sr=44100
@cell_px=26[12..64:2]
@scan_y=0.5[0.1..0.9:0.02]
@tone=220[55..880:1] log(music)
@invert_mask=0[0..1:1]
glyph "@" { abs(x)+abs(y)<0.72 ? 1.0 : 0.0 }
glyph "+" { min(abs(x),abs(y))<0.24 ? 1.0 : 0.0 }
glyph "#" { abs(hypot(x,y)-0.58)<0.2 ? 1.0 : 0.0 }

@process
phase=t*TAU
wave=0.5+0.5*sin(x*5.0+phase)*cos(y*4.0-phase)
ring=smoothstep(0.06,0.0,abs(r-0.46-0.12*sin(atan2(y,x)*5.0+phase)))
scan_band=smoothstep(0.018,0.0,abs(v-scan_y))
R=clamp(wave*0.32+ring*0.95+scan_band*0.65,0.0,1.0)
G=clamp(wave*0.68+ring*0.58+scan_band*0.85,0.0,1.0)
B=clamp(0.28+wave*0.72+ring*0.32+scan_band*0.9,0.0,1.0)
s_row=sonify(u,scan_y)
s_col=sonify_col(v,0.5)
wt=wavetable(0.5+0.5*sin(t*TAU*0.25),t*tone,scan_y)
cv=curve_audio(cos(t*TAU*2.0),sin(t*TAU*3.0),0.0)
=>(s_row*0.35+s_col*0.15+wt*0.28+cv*0.22)|>clamp(-1.0,1.0)

@post
mask custom_m=ascii_mask("@",luma(in),size=cell_px,invert=invert_mask)
mask wave_m=ascii_mask("audio_wave",luma(in),size=cell_px,invert=0)
stage glyph_comp blend {
  out=mix(in*0.22,in*1.12+rgb(0.1,0.22,0.28),max(custom_m*0.8,wave_m*0.65))
}
stage optic_finish blend {
  vig=1.0-smoothstep(0.55,1.45,hypot(u*2.0-1.0,v*2.0-1.0))*0.24
  out=in|>chroma_ab(0.003)
  out=out*vig
}
stage hpf blend {
  out=highpass(sig,75.0)
}
stage lim blend {
  out=limiter(sig,0.88)
}

@render
out=av fmt=png clamp=on`,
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

@post
mask shore_hi=smoothstep(0.76,0.98,luma(in))
stage shoreline_halo mask=shore_hi blend {
  out=mix(in,in+blur(in,2,1.15)*0.22,0.75)
}
stage tonal_polish blend {
  out=clamp(pow(in,0.98)*1.02,0,1)
}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-midnight-phonk',
    name: 'Midnight Drift Phonk',
    filename: 'midnight-phonk.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `program MidnightPhonk "Midnight Drift Phonk"

// Seamless 8-bar Memphis / Drift Phonk banger (32 beats @ 150 BPM = 12.800s)
// Features:
//   - Iconic detuned 808 cowbell duo (540/800 ratio) in dark Phrygian with A/B hook variation
//   - Heavy clipped 808 sub-bass with punchy pitch-drop & bar-to-bar root slides
//   - Half-time trap snare/clap, rapid triplet hi-hat rolls & gritty tape saturation

init {
  identity {
    colorspace: GRAY;
    duration: 12.8;
    sr: 44100;
  }
  define {
    param bpm = 150.0 in [115.0, 175.0] step 1.0;
    param drive = 2.4 in [1.0, 4.5] step 0.1;
    param cowbell = 0.85 in [0.0, 1.4] step 0.05;
    param sub_amt = 0.95 in [0.2, 1.4] step 0.05;
    param roll_amt = 0.85 in [0.0, 1.4] step 0.05;
  }
}

process {
  functions {
    // Classic TR-808 metallic cowbell: detuned square pair (ratio ~1.481) with sharp snap
    fn cb_hit(tau, f_base, dec) = (tau >= 0.0 && tau < 0.34) ? tanh((square(TAU * f_base * tau) * 0.62 + square(TAU * f_base * 1.481 * tau) * 0.58 + sin(TAU * f_base * 2.0 * tau) * 0.22) * 1.65) * (1.0 - exp(-tau * 420.0)) * exp(-tau * dec) : 0.0;
    // Heavy clipped 808 kick-sub hybrid with pitch envelope
    fn kick_808(tau, f_sub, punch, dec) = (tau >= 0.0 && tau < 0.65) ? tanh(sin(TAU * (f_sub * tau + (punch / 34.0) * (1.0 - exp(-tau * 34.0)))) * (1.2 + sub_amt * 0.55)) * (1.0 - exp(-tau * 520.0)) * exp(-tau * dec) : 0.0;
  }

  execute {
    // Exact 8-bar (32-beat) seamless loop period at chosen BPM
    let loop_dur = 60.0 * 32.0 / bpm;
    let tl = mod(t, loop_dur);
    let step_dur = 60.0 / (bpm * 2.0); // 8th-note grid (64 steps across 8 bars)
    let beat_dur = 60.0 / bpm;
    let pos8 = tl / step_dur;
    let bar = floor(mod(tl / (beat_dur * 4.0), 8.0));
    let s16 = floor(mod(pos8, 16.0));
    let lt8 = mod(tl, step_dur);
    let s16_dur = step_dur * 0.5;
    let lt16 = mod(tl, s16_dur);
    let i16 = floor(mod(tl / s16_dur, 16.0));

    // Dark F Phrygian drift cowbell riff (MIDI notes, 0 = rest)
    let hookA = [65, 65, 66, 0, 68, 65, 66, 65, 65, 0, 72, 70, 68, 66, 65, 64];
    let hookB = [77, 72, 73, 0, 77, 73, 72, 68, 66, 65, 68, 66, 65, 64, 65, 0];
    let n_cb = bar < 4.0 ? hookA[s16] : hookB[s16];
    let oct_drop = (bar >= 6.0 && mod(s16, 4.0) == 2.0) ? 0.5 : 1.0;
    let cb_f = n_cb > 0.0 ? midi_hz(n_cb) * oct_drop : 0.0;
    let cb_dec = (mod(s16, 4.0) == 0.0) ? 8.5 : 12.5;
    // Slight flutter for gritty cassette/drift tape character (periodic across loop)
    let flutter = 1.0 + 0.004 * sin(TAU * tl * 2.0 / loop_dur * 8.0);
    let cb_dry = n_cb > 0.0 ? cb_hit(lt8, cb_f * flutter, cb_dec) : 0.0;
    // Circularly-wrapped 3/8-beat dark slap echo on cowbell
    let d_tl = mod(tl - step_dur * 3.0 + loop_dur, loop_dur);
    let d_bar = floor(mod(d_tl / (beat_dur * 4.0), 8.0));
    let d_s16 = floor(mod(d_tl / step_dur, 16.0));
    let d_lt = mod(d_tl, step_dur);
    let d_n = d_bar < 4.0 ? hookA[d_s16] : hookB[d_s16];
    let cb_echo = d_n > 0.0 ? cb_hit(d_lt, midi_hz(d_n) * flutter, 10.5) * 0.34 : 0.0;
    let cb_sig = (cb_dry + cb_echo) * cowbell * 0.34;

    // 808 Sub-bass progression following F1 -> Db1 -> Eb1 -> F1 dark roots
    let roots = [43.65, 43.65, 34.65, 38.89, 43.65, 41.20, 34.65, 38.89];
    let f_root = roots[bar];
    let k_pat = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0];
    let k_on = k_pat[i16];
    // Brief rhythmic bass sustain triggered on kick hits
    let k_sig = k_on > 0.5 ? kick_808(lt16, f_root, 145.0, 6.2) : 0.0;
    let k_tail = (k_pat[floor(mod(i16 + 15.0, 16.0))] > 0.5) ? kick_808(lt16 + s16_dur, f_root, 145.0, 6.2) * 0.72 : 0.0;
    // Extra heavy bass drop at start of bar 5 (drop section)
    let drop_boost = bar == 4.0 ? 1.12 : (bar == 3.0 && s16 >= 12.0 ? 0.55 : 1.0);
    let sub_sig = (k_sig + k_tail) * 0.58 * drop_boost;

    // Half-time trap snare/clap on beat 3 (i16 == 8) + bar-end turnaround fill
    let sn_on = (i16 == 8.0 || (bar == 3.0 && i16 == 14.0) || (bar == 7.0 && (i16 == 12.0 || i16 == 14.0))) ? 1.0 : 0.0;
    let sn_n = hash(floor(lt16 * 16500.0), i16 + bar * 17.0) * 2.0 - 1.0;
    let sn_body = sin(TAU * 185.0 * lt16) * exp(-lt16 * 32.0);
    let sn_sig = sn_on > 0.5 ? (sn_n * exp(-lt16 * 24.0) * 0.65 + sn_body * 0.42) * 0.52 * (1.0 - exp(-lt16 * 400.0)) : 0.0;

    // Rapid dark hi-hats with 1/32 triplet rolls on bars 2, 4, 6, 8
    let in_roll = (mod(bar, 2.0) == 1.0 && (i16 == 10.0 || i16 == 11.0 || i16 == 15.0)) ? 1.0 : 0.0;
    let ht_period = in_roll > 0.5 ? s16_dur / 3.0 : s16_dur;
    let ht_lt = mod(tl, ht_period);
    let ht_gain = in_roll > 0.5 ? 0.24 * roll_amt : (mod(i16, 2.0) == 0.0 ? 0.16 : 0.10);
    let ht_n = hash(floor(ht_lt * 22000.0), floor(tl / ht_period)) * 2.0 - 1.0;
    let ht_sig = ht_n * exp(-ht_lt * (in_roll > 0.5 ? 85.0 : 62.0)) * ht_gain * (1.0 - exp(-ht_lt * 500.0));

    // Dark atmospheric Memphis drone pad (subtle, periodic across 8 bars)
    let pad = (sin(TAU * f_root * 2.0 * tl) * 0.35 + sin(TAU * f_root * 3.0 * tl) * 0.22 + sin(TAU * f_root * 2.12 * tl) * 0.16) * 0.09;

    // Gentle sidechain pump against kick for that glued drift-phonk bounce
    let sc = 1.0 - 0.36 * k_on * exp(-lt16 * 14.0);
    let mix_sig = sub_sig + sn_sig + (cb_sig + pad) * sc + ht_sig;
    output tanh(mix_sig * drive) * 0.88;
  }
}

post {
  stage phonk_hp blend {
    out = highpass(sig, 32.0);
  }
  stage phonk_sat blend {
    out = saturate(sig, 1.45);
  }
  stage phonk_lp blend {
    out = lowpass(sig, 6400.0);
  }
  stage phonk_lim blend {
    out = limiter(sig, 0.92);
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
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

@post
mask peak_glow=smoothstep(0.52,0.95,luma(in))
stage gauss_halo mask=peak_glow blend {
  out=in+blur(in,3,1.5)*0.28
}

@render
out=visual fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-liquid-dnb',
    name: 'Neon Rainbreaks (DnB)',
    filename: 'neon-dnb.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `program NeonRainbreaks "Neon Rainbreaks (DnB)"

// Seamless 8-bar Liquid Drum & Bass roller (32 beats @ 160 BPM = 12.000s)
// Features:
//   - Crisp Amen-inspired two-step breakbeat with ghost snares & ride cymbals
//   - Warm Am9 -> Fmaj9 -> Dm9 -> Em7 electric piano chords with stereo-feel delay
//   - Rolling detuned Reese sub-bass with periodic filter breathing

init {
  identity {
    colorspace: GRAY;
    duration: 12.0;
    sr: 44100;
  }
  define {
    param bpm = 160.0 in [135.0, 180.0] step 1.0;
    param pad_mix = 0.85 in [0.0, 1.4] step 0.05;
    param bass_growl = 0.85 in [0.2, 1.5] step 0.05;
    param break_punch = 1.0 in [0.4, 1.5] step 0.05;
  }
}

process {
  functions {
    fn ep_chord(tau, f1, f2, f3, f4) = (sin(TAU * f1 * tau) * 0.42 + sin(TAU * f2 * tau) * 0.34 + sin(TAU * f3 * tau) * 0.30 + sin(TAU * f4 * tau) * 0.26 + sin(TAU * f2 * 2.0 * tau) * exp(-tau * 4.0) * 0.14) * (1.0 - exp(-tau * 75.0)) * exp(-tau * 1.15);
  }

  execute {
    let loop_dur = 60.0 * 32.0 / bpm;
    let tl = mod(t, loop_dur);
    let beat_dur = 60.0 / bpm;
    let bar_dur = beat_dur * 4.0;
    let s16_dur = beat_dur * 0.25;
    let bar = floor(mod(tl / bar_dur, 8.0));
    let chord_idx = floor(mod(bar, 4.0));
    let lt_bar = mod(tl, bar_dur);
    let i16 = floor(mod(tl / s16_dur, 16.0));
    let lt16 = mod(tl, s16_dur);

    // Lush minor-9th chord roots & voicings: Am9 -> Fmaj9 -> Dm9 -> Em7
    let c_r = [220.0, 174.61, 146.83, 164.81];
    let c_3 = [261.63, 220.0, 174.61, 196.0];
    let c_7 = [392.0, 329.63, 261.63, 293.66];
    let c_9 = [493.88, 392.0, 329.63, 392.0];
    let ep_dry = ep_chord(lt_bar, c_r[chord_idx], c_3[chord_idx], c_7[chord_idx], c_9[chord_idx]);
    // Circularly-wrapped 3/8-bar shimmer echo for lush liquid depth
    let dt_ep = mod(tl - beat_dur * 0.75 + loop_dur, loop_dur);
    let ci_d = floor(mod(floor(mod(dt_ep / bar_dur, 8.0)), 4.0));
    let lt_d = mod(dt_ep, bar_dur);
    let ep_echo = ep_chord(lt_d, c_r[ci_d], c_3[ci_d], c_7[ci_d], c_9[ci_d]) * 0.34;
    let pad_sig = (ep_dry + ep_echo) * 0.24 * pad_mix;

    // Rolling Reese bass (detuned dual sawtooth + clean sub sine breathing smoothly)
    let b_hz = c_r[chord_idx] * 0.25; // deep octave (A1=55, F1=43.65, D1=36.7, E1=41.2)
    let reese_lfo = 0.5 + 0.5 * sin(TAU * tl * 4.0 / loop_dur);
    let reese = (saw(TAU * b_hz * 0.994 * tl) + saw(TAU * b_hz * 1.006 * tl)) * 0.22 * (0.55 + 0.45 * reese_lfo) * bass_growl;
    let sub = sin(TAU * b_hz * tl) * 0.44;
    // Slight sidechain duck on kick hits
    let k_pat = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
    let sn_pat = [0, 0, 0, 0, 1, 0, 0, 0.35, 0, 0.35, 0, 0, 1, 0, 0, 0.4];
    let k_on = k_pat[i16];
    let sc = 1.0 - 0.38 * k_on * exp(-lt16 * 18.0);
    let bass_sig = (sub + reese * 0.7) * sc * 0.68;

    // Two-step DnB breakbeat: snappy kick, crisp snare + ghost notes, rolling ride/hat
    let k_sig = k_on > 0.5 ? sin(TAU * (52.0 * lt16 + (160.0 / 42.0) * (1.0 - exp(-lt16 * 42.0)))) * exp(-lt16 * 16.0) * 0.62 : 0.0;
    let sn_amt = sn_pat[i16];
    let sn_n = hash(floor(lt16 * 19000.0), i16 + bar * 13.0) * 2.0 - 1.0;
    let sn_body = sin(TAU * 210.0 * lt16) * exp(-lt16 * 34.0);
    let sn_sig = sn_amt > 0.0 ? (sn_n * exp(-lt16 * 26.0) * 0.68 + sn_body * 0.42) * 0.48 * sn_amt * (1.0 - exp(-lt16 * 420.0)) : 0.0;
    // Fast 16th-note ride/hat with subtle groove velocity
    let h_vel = mod(i16, 4.0) == 0.0 ? 0.16 : (mod(i16, 2.0) == 0.0 ? 0.11 : 0.07);
    let h_n = hash(floor(lt16 * 24000.0), i16 * 3.0 + bar) * 2.0 - 1.0;
    let hat_sig = h_n * exp(-lt16 * 64.0) * h_vel;
    let drums = (k_sig + sn_sig + hat_sig) * break_punch;

    // Subtle floating bell arpeggio on bars 5-8 for melodic lift
    let arp_n = [69, 72, 76, 83, 77, 81, 76, 72];
    let ai = floor(mod(tl / (beat_dur * 0.5), 8.0));
    let alt = mod(tl, beat_dur * 0.5);
    let arp_f = midi_hz(arp_n[ai]);
    let arp_sig = bar >= 4.0 ? (sin(TAU * arp_f * alt) + sin(TAU * arp_f * 2.0 * alt) * 0.25) * (1.0 - exp(-alt * 140.0)) * exp(-alt * 6.5) * 0.14 * pad_mix : 0.0;

    output tanh((pad_sig + bass_sig + drums + arp_sig) * 1.45) * 0.88;
  }
}

post {
  stage dnb_hp blend {
    out = highpass(sig, 35.0);
  }
  stage dnb_echo blend {
    out = delay_echo(sig, 0.1875, 0.28, 0.16);
  }
  stage dnb_lp blend {
    out = lowpass(sig, 7600.0);
  }
  stage dnb_lim blend {
    out = limiter(sig, 0.92);
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-post-fx-lab',
    name: 'Post-FX Primitive Lab',
    filename: 'post-fx-lab.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `// Post-processing primitive showcase: texture-backed 11-tap Gaussian blur,
// separable dilate/erode morphology, edge-preserving bilateral denoise,
// directional chromatic aberration, 4-stop gradient-map LUT, and blue-noise dithering.
program PostFxPrimitiveLab "Post-FX Primitive Lab"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 640x480;
    duration: 6.0;
  }

  define {
    param bloom_amt = 0.44 in [0.0, 1.0] step 0.02;
    param morph_amt = 0.35 in [0.0, 1.0] step 0.02;
    param chroma_amt = 0.0045 in [0.0, 0.015] step 0.0005;
    param dither_lv = 7.0 in [2.0, 16.0] step 1.0;
    param dither_mix = 0.38 in [0.0, 1.0] step 0.02;
  }
}

process {
  execute {
    let ang = atan2(y, x);
    let fold = sin(ang * 5.0 + t * 0.7) * 0.16;
    let ring1 = exp(-abs(r - 0.56 - fold * 0.5) * 24.0);
    let ring2 = exp(-abs(r - 0.28 + fold * 0.3) * 28.0);
    let facets = fbm(x * 3.1 + cos(t * 0.32) * 0.6, y * 3.1 + sin(t * 0.28) * 0.6, 4);
    let grid = smoothstep(0.78, 0.94, max(abs(sin(x * 16.0)), abs(sin(y * 16.0)))) * 0.18;
    let core = exp(-r * r * 12.0);
    let base = clamp(facets * 0.52 + ring1 * 0.78 + ring2 * 0.64 + core * 0.95 + grid, 0.0, 1.0);
    R = clamp(base * 0.85 + ring1 * 0.22 + core * 0.20, 0.0, 1.0);
    G = clamp(base * 0.78 + ring2 * 0.25 + facets * 0.15, 0.0, 1.0);
    B = clamp(base * 0.92 + facets * 0.22 + grid * 0.55, 0.0, 1.0);
  }
}

post {
  // Large 11-tap separable Gaussian kernel (uploaded as RGBA32F GPU texture)
  kernel gauss_11 = k_gauss(5, 2.35);
  mask hi = smoothstep(0.46, 0.88, luma(orig));

  // Separable morphological dilation halo
  stage morph_dilate mask hi blend {
    out = mix(in, dilate(orig, 2), morph_amt);
  }

  // Texture-backed 11-tap separable blur for wide soft halation
  stage wide_bloom mask hi blend {
    out = mix(in, convolve(in, gauss_11), bloom_amt);
  }

  // Edge-preserving bilateral denoise for smooth sculpted bands
  stage smooth_denoise blend {
    out = mix(in, bilateral(in, 2, 1.8, 0.22), 0.55);
  }

  // Directional chromatic aberration
  stage lens_chroma blend {
    out = chroma_ab(in, chroma_amt, 0.22);
  }

  // 4-stop cinematic gradient-map LUT
  stage cinema_lut blend {
    out = grad_map(in, rgb(0.03, 0.05, 0.12), rgb(0.06, 0.48, 0.64), rgb(0.96, 0.66, 0.24), rgb(1.0, 0.95, 0.84));
  }

  // Blue-noise ordered dithering for print-like tonal grain
  stage blue_grain blend {
    out = mix(in, blue_dither(in, dither_lv, 1.0), dither_mix);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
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

@post
stage tone_polish blend {
  out=in
}

@render
out=curve fmt=svg clamp=off`,
  },
  {
    id: 'preset-msls-brazilian-phonk',
    name: 'Rio Bassline Phonk',
    filename: 'brazilian-phonk.msls',
    variant: 'msls',
    domain: 'audio',
    isPreset: true,
    updatedAt: 0,
    code: `program BrazilianPhonk "Rio Bassline Phonk"

// Seamless 8-bar Funk Carioca / Brazilian Phonk anthem (32 beats @ 128 BPM = 15.000s)
// Features:
//   - Syncopated Tamborzão kick bounce + metallic pitched cowbell stabs
//   - Formant-synthesized vocal chop hook (pure math vocal tract!)
//   - Monstrous saturated octave 808 bassline + 4-bar A/B arrangement drop

init {
  identity {
    colorspace: GRAY;
    duration: 15.0;
    sr: 44100;
  }
  define {
    param bpm = 128.0 in [110.0, 148.0] step 1.0;
    param drive = 2.6 in [1.0, 4.8] step 0.1;
    param chop_amt = 0.85 in [0.0, 1.4] step 0.05;
    param bass_amt = 1.0 in [0.3, 1.5] step 0.05;
  }
}

process {
  functions {
    fn tamb_kick(tau, f_base) = (tau >= 0.0 && tau < 0.38) ? tanh(sin(TAU * (f_base * tau + (190.0 / 38.0) * (1.0 - exp(-tau * 38.0)))) * 1.8) * (1.0 - exp(-tau * 500.0)) * exp(-tau * 9.5) : 0.0;
    fn metallic_stab(tau, f0) = (tau >= 0.0 && tau < 0.24) ? (pulse(TAU * f0 * tau, 0.34) * 0.52 + square(TAU * f0 * 1.498 * tau) * 0.42 + sin(TAU * f0 * 3.0 * tau) * 0.25) * (1.0 - exp(-tau * 380.0)) * exp(-tau * 15.0) : 0.0;
  }

  execute {
    let loop_dur = 60.0 * 32.0 / bpm;
    let tl = mod(t, loop_dur);
    let beat_dur = 60.0 / bpm;
    let s16_dur = beat_dur * 0.25;
    let bar = floor(mod(tl / (beat_dur * 4.0), 8.0));
    let i16 = floor(mod(tl / s16_dur, 16.0));
    let lt16 = mod(tl, s16_dur);

    // Classic Tamborzão 16-step groove: booming syncopated low-mid kicks
    let k_pat = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0];
    let k_on = k_pat[i16];
    let k_prev = k_pat[floor(mod(i16 + 15.0, 16.0))];
    let root_notes = [38, 38, 41, 36, 38, 38, 45, 43];
    let r_hz = midi_hz(root_notes[bar]);
    let kick_sig = (k_on > 0.5 ? tamb_kick(lt16, 48.0) : 0.0) + (k_prev > 0.5 ? tamb_kick(lt16 + s16_dur, 48.0) * 0.45 : 0.0);

    // Huge distorted 808/Reese bassline hitting the off-beat syncopations
    let b_pat = [1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0];
    let b_oct = (bar >= 4.0 && mod(i16, 4.0) == 2.0) ? 2.0 : 1.0;
    let b_on = b_pat[i16];
    let b_raw = saw(TAU * r_hz * b_oct * lt16) * 0.48 + sin(TAU * r_hz * lt16) * 0.72 + square(TAU * r_hz * 0.5 * lt16) * 0.25;
    let b_env = (1.0 - exp(-lt16 * 260.0)) * exp(-lt16 * 7.5);
    let bass_sig = b_on > 0.5 ? tanh(b_raw * (1.5 + bass_amt * 0.7)) * b_env * 0.56 * bass_amt : 0.0;

    // Pitched cowbell/brass stab riff with bar 5-8 double-time energy
    let stab_a = [62, 0, 62, 65, 0, 69, 65, 0, 62, 0, 74, 0, 69, 65, 64, 0];
    let stab_b = [74, 0, 74, 72, 69, 0, 72, 69, 65, 0, 69, 72, 74, 72, 69, 65];
    let sn = bar < 4.0 ? stab_a[i16] : stab_b[i16];
    let stab_sig = sn > 0.0 ? metallic_stab(lt16, midi_hz(sn)) * 0.28 : 0.0;

    // Formant vocal chop hook ("ah / eh / oh" hype chant synced to the beat)
    let v_pat = [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];
    let v_f1 = [720, 520, 440, 650, 760, 480, 580, 420];
    let v_f2 = [1220, 1850, 920, 1520, 1340, 1980, 1180, 960];
    let v_pitch = midi_hz(bar < 4.0 ? 50.0 : 57.0);
    let v_env = (1.0 - exp(-lt16 * 180.0)) * exp(-lt16 * 11.5);
    let v_raw = v_pat[i16] > 0.5 ? formant_bank(lt16 * v_pitch, v_pitch, v_f1[bar], v_f2[bar], 2650.0, 95.0, 130.0, 170.0) * v_env * 0.36 * chop_amt : 0.0;

    // Crisp rimshot/clack & sizzling shaker on 16ths
    let clack_on = (i16 == 4.0 || i16 == 12.0 || (bar == 7.0 && i16 >= 13.0)) ? 1.0 : 0.0;
    let cl_n = hash(floor(lt16 * 14000.0), i16) * 2.0 - 1.0;
    let clack = clack_on > 0.5 ? (cl_n * exp(-lt16 * 36.0) * 0.58 + sin(TAU * 420.0 * lt16) * exp(-lt16 * 48.0) * 0.42) * 0.38 : 0.0;
    let sh_n = hash(floor(lt16 * 26000.0), i16 + bar * 19.0) * 2.0 - 1.0;
    let shaker = sh_n * exp(-lt16 * 72.0) * (mod(i16, 2.0) == 1.0 ? 0.14 : 0.07);

    // Subtle 1-bar buildup filter dip before the bar-5 drop (continuous!)
    let build_env = (bar == 3.0) ? (0.72 + 0.28 * smoothstep(0.0, 1.0, i16 / 16.0)) : 1.0;
    let mix_sig = (kick_sig * 0.56 + bass_sig * build_env + stab_sig + v_raw + clack + shaker);
    output tanh(mix_sig * drive) * 0.88;
  }
}

post {
  stage rio_hp blend {
    out = highpass(sig, 34.0);
  }
  stage rio_sat blend {
    out = saturate(sig, 1.5);
  }
  stage rio_lp blend {
    out = lowpass(sig, 7200.0);
  }
  stage rio_lim blend {
    out = limiter(sig, 0.92);
  }
}

render {
  mode: audio;
  format: wav;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-speech-synth',
    name: 'Showcase: "Hello from Continuum."',
    filename: 'hello-continuum.msls',
    variant: 'msls',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `// Multi-scene A/V showcase narrated 100% by pure-math Rodet FOF speech.
// Opens on the native audio_view(u, v, 2.0) waveform + STFT spectrogram, then
// jump-cuts via piecewise(t) across Harmonic Field, Domain-Warped Nebula with
// procedural ripple masks, 3D SDF Raymarching, and a Post-FX split-mask lab.
program HelloContinuum "Showcase: Hello from Continuum."

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 640x360;
    duration: 15.5;
    sampleRate: 22050;
  }

  define {
    param pitch = 136.0 in [88.0, 230.0] step 1.0;
    param tract = 1.0 in [0.78, 1.28] step 0.01;
    param breath = 0.16 in [0.0, 0.7] step 0.02;
    param warmth = 0.22 in [0.0, 0.8] step 0.02;
    param fx_mix = 0.82 in [0.0, 1.0] step 0.02;
  }
}

process {
  functions {
    fn win(tt, a, b, s) = smoothstep(a - s, a + s, tt) * (1.0 - smoothstep(b - s, b + s, tt));
    fn burst(tt, t0, decay, t1) = exp(-max(0.0, tt - t0) * decay) * step(t0, tt) * (1.0 - step(t1, tt));
    fn bump(tt, s, d) = tt <= s ? 0.0 : (tt >= s + d ? 0.0 : 0.5 * (1.0 - cos(TAU * (tt - s) / d)));
    fn bump_int(tt, s, d) = tt <= s ? 0.0 : (tt >= s + d ? 0.5 * d : 0.5 * ((tt - s) - (d / TAU) * sin(TAU * (tt - s) / d)));
    fn smin3(a, b, k) = min(a, b) - max(k - abs(a - b), 0.0) * max(k - abs(a - b), 0.0) * 0.25 / max(k, 0.0001);
    fn scene_sdf(px, py, pz, tt) = min(sd_torus(rot2x(px, pz, tt * 0.8), py, rot2y(px, pz, tt * 0.8), 0.56, 0.16), sd_sphere(px - cos(tt * 1.45) * 0.72, py - sin(tt * 1.9) * 0.22, pz - sin(tt * 1.45) * 0.72, 0.22));
  }

  execute {
    // ── Scene selector (piecewise(t) expression) ──
    let scene = piecewise(t) { < 2.45: 0.0, < 5.15: 1.0, < 8.05: 2.0, < 10.85: 3.0, < 13.45: 4.0, else: 5.0 };

    // ── Visual synthesis (renders only the active scene per pixel) ──
    let cr = 0.0;
    let cg = 0.0;
    let cb = 0.0;

    if (scene < 0.5) {
      // Scene 0: Signature Audio View (wet/dry waveform + STFT spectrogram)
      let av = audio_view(u, v, 2.0);
      let glow = exp(-r * r * 1.8) * (0.04 + rms * 0.16);
      let vig = 1.0 - smoothstep(0.75, 1.85, r) * 0.18;
      cr = clamp((av.r + glow * 0.25) * vig, 0.0, 1.0);
      cg = clamp((av.g + glow * 0.65) * vig, 0.0, 1.0);
      cb = clamp((av.b + glow * 1.0) * vig, 0.0, 1.0);
    } else if (scene < 1.5) {
      // Scene 1: Harmonic Interference Field (sound reactive)
      let lt = t - 2.45;
      let px = x - sin(lt * 0.8) * 0.14;
      let py = y - cos(lt * 0.6) * 0.1;
      let pr = hypot(px, py);
      let zoom_f = 1.0 + sin(lt * 0.7) * 0.18;
      let wave = sin(px * 9.5 * zoom_f + lt * 2.2) * cos(py * 9.5 * zoom_f - lt * 1.7);
      let rings = sin(pr * (16.0 + bass * 8.0) - lt * 4.2 + mid * 2.0);
      let field = 0.5 + 0.5 * (wave * 0.55 + rings * 0.45);
      let core = exp(-pr * pr * 2.6) * (0.45 + rms * 0.85);
      let halo = exp(-abs(pr - 0.58 - bass * 0.18) * 14.0) * (0.4 + high * 0.6);
      cr = clamp(0.05 + pow(field, 2.2) * 0.35 + core * 0.25 + halo * 0.95, 0.0, 1.0);
      cg = clamp(0.10 + pow(field, 1.4) * 0.68 + core * 0.62 + halo * 0.58, 0.0, 1.0);
      cb = clamp(0.22 + pow(field, 0.9) * 0.78 + core * 0.95 + halo * 0.22, 0.0, 1.0);
    } else if (scene < 2.5) {
      // Scene 2: Domain-Warped Nebula + Procedural Pulse Ripple Mask
      let lt = t - 5.15;
      let qx = fbm(x * 1.9 + lt * 0.22, y * 1.9 - lt * 0.14, 3);
      let qy = fbm(x * 1.9 - lt * 0.18 + 3.7, y * 1.9 + lt * 0.21 + 1.4, 3);
      let neb = fbm(x * 2.6 + qx * 1.7 + sin(lt * 0.35) * 0.2, y * 2.6 + qy * 1.7 + cos(lt * 0.3) * 0.2, 4);
      let focus_x = sin(lt * 0.9) * 0.45;
      let focus_y = cos(lt * 0.65) * 0.24;
      let d_ptr = hypot(x - focus_x, y - focus_y);
      let ptr_mask = smoothstep(0.68 + rms * 0.25, 0.08, d_ptr);
      let rip_t = mod(lt, 1.45);
      let rip_r = rip_t * 1.35;
      let rip = exp(-abs(d_ptr - rip_r) * 18.0) * exp(-rip_t * 1.35);
      let reveal = clamp(ptr_mask * 0.9 + rip * 1.2 + smoothstep(0.55, 0.86, neb) * 0.35, 0.0, 1.0);
      let nr = 0.07 + neb * 0.28 + qx * 0.16;
      let ng = 0.05 + neb * 0.14 + qy * 0.26;
      let nb = 0.18 + neb * 0.62;
      let gr = 0.98 * (0.45 + neb * 0.75) + rip * 0.4;
      let gg = 0.72 * (0.42 + qx * 0.85) + rip * 0.55;
      let gb = 0.22 + qy * 0.35 + rip * 0.75;
      cr = clamp(mix(nr, gr, reveal) + rms * 0.08, 0.0, 1.0);
      cg = clamp(mix(ng, gg, reveal) + rms * 0.05, 0.0, 1.0);
      cb = clamp(mix(nb, gb, reveal) + high * 0.10, 0.0, 1.0);
    } else if (scene < 3.5) {
      // Scene 3: Raymarched 3D SDF Sculpture (torus + orbiting sphere)
      let lt = t - 8.05;
      let cam_ang = lt * 0.65;
      let cam_d = 2.45 - sin(lt * 0.5) * 0.25;
      let rox = sin(cam_ang) * cam_d;
      let roy = 0.58 + sin(lt * 0.75) * 0.22;
      let roz = cos(cam_ang) * cam_d;
      let rdx_b = -sin(cam_ang);
      let rdz_b = -cos(cam_ang);
      let rrx = cos(cam_ang);
      let rrz = -sin(cam_ang);
      let rdx = norm3x(rdx_b * 1.55 + rrx * x, -0.24 + y, rdz_b * 1.55 + rrz * x);
      let rdy = norm3y(rdx_b * 1.55 + rrx * x, -0.24 + y, rdz_b * 1.55 + rrz * x);
      let rdz = norm3z(rdx_b * 1.55 + rrx * x, -0.24 + y, rdz_b * 1.55 + rrz * x);
      let td = 0.0;
      let hit = 0.0;
      for k = 0 to 39 {
        let h = scene_sdf(rox + rdx * td, roy + rdy * td, roz + rdz * td, lt);
        if (h < 0.004) { hit = 1.0; break; }
        td = td + h;
        if (td > 6.5) { break; }
      }
      if (hit > 0.5) {
        let hx = rox + rdx * td;
        let hy = roy + rdy * td;
        let hz = roz + rdz * td;
        let eps = 0.006;
        let gx = scene_sdf(hx + eps, hy, hz, lt) - scene_sdf(hx - eps, hy, hz, lt);
        let gy = scene_sdf(hx, hy + eps, hz, lt) - scene_sdf(hx, hy - eps, hz, lt);
        let gz = scene_sdf(hx, hy, hz + eps, lt) - scene_sdf(hx, hy, hz - eps, lt);
        let nx = norm3x(gx, gy, gz);
        let ny = norm3y(gx, gy, gz);
        let nz = norm3z(gx, gy, gz);
        let diff = max(0.0, dot3(nx, ny, nz, 0.58, 0.68, 0.45));
        let rim = pow(max(0.0, 1.0 - max(0.0, -dot3(nx, ny, nz, rdx, rdy, rdz))), 2.6);
        let spec = pow(max(0.0, dot3(nx, ny, nz, 0.35, 0.78, 0.52)), 24.0);
        let band = 0.5 + 0.5 * sin(atan2(hz, hx) * 4.0 + hy * 6.0);
        cr = clamp(0.08 + diff * mix(0.18, 0.92, band) + spec * 0.9 + rim * 0.32, 0.0, 1.0);
        cg = clamp(0.14 + diff * mix(0.62, 0.48, band) + spec * 0.95 + rim * 0.76, 0.0, 1.0);
        cb = clamp(0.24 + diff * mix(0.95, 0.72, band) + spec * 1.0 + rim * 1.0 + rms * 0.16, 0.0, 1.0);
      } else {
        let sky = clamp(0.5 + rdy * 0.8, 0.0, 1.0);
        let flr = rdy < -0.02 ? exp(-abs(fract(rox - rdx * (roy + 0.9) / rdy) - 0.5) * 18.0) * 0.12 : 0.0;
        cr = clamp(0.04 + sky * 0.06 + flr * 0.4, 0.0, 1.0);
        cg = clamp(0.06 + sky * 0.11 + flr * 0.8, 0.0, 1.0);
        cb = clamp(0.12 + sky * 0.22 + flr * 1.0, 0.0, 1.0);
      }
    } else if (scene < 4.5) {
      // Scene 4: Geometric Lattice base (post block sweeps LUT + chroma + dither mask!)
      let lt = t - 10.85;
      let rot_x = rot2x(x, y, lt * 0.28);
      let rot_y = rot2y(x, y, lt * 0.28);
      let cells = sin(rot_x * 11.0 + lt * 1.8) * sin(rot_y * 11.0 - lt * 1.4);
      let radial = sin(r * 18.0 - lt * 4.5);
      let bar = exp(-abs(r - 0.48 - bass * 0.12) * 16.0);
      let g = clamp(0.5 + 0.5 * (cells * 0.55 + radial * 0.45), 0.0, 1.0);
      cr = clamp(0.08 + pow(g, 1.5) * 0.82 + bar * 0.85, 0.0, 1.0);
      cg = clamp(0.12 + g * 0.68 + bar * 0.55, 0.0, 1.0);
      cb = clamp(0.24 + (1.0 - g * 0.45) * 0.72 + bar * 0.35, 0.0, 1.0);
    } else {
      // Scene 5: Finale — Live Audio View blended with gentle aurora rings
      let lt = t - 13.45;
      let av = audio_view(u, v, 2.0);
      let ring = exp(-abs(r - 0.36 - sin(lt * 2.0) * 0.08 - rms * 0.18) * 14.0);
      let aura = exp(-r * r * 1.4) * (0.14 + bass * 0.22);
      cr = clamp(av.r * 0.88 + ring * 0.18 + aura * 0.12, 0.0, 1.0);
      cg = clamp(av.g * 0.90 + ring * 0.68 + aura * 0.45, 0.0, 1.0);
      cb = clamp(av.b * 0.94 + ring * 0.95 + aura * 0.75, 0.0, 1.0);
    }

    R = cr;
    G = cg;
    B = cb;
    A = 1.0;

    // ── Pure-Math Narrated Speech Engine (analytic integrated prosody + Rodet FOF) ──
    let t_scene = scene;
    let lt_s = piecewise(t) { < 2.45: t, < 5.15: t - 2.45, < 8.05: t - 5.15, < 10.85: t - 8.05, < 13.45: t - 10.85, else: t - 13.45 };

    // Expressive sentence-by-sentence intonation contour + EXACT antiderivative phase
    let f0_base = piecewise(t) {
      < 2.45: 1.05 - 0.072 * lt_s + 0.16 * bump(lt_s, 0.18, 0.42) + 0.08 * bump(lt_s, 0.72, 0.32) + 0.18 * bump(lt_s, 1.28, 0.50) - 0.08 * bump(lt_s, 1.84, 0.38),
      < 5.15: 1.06 - 0.068 * lt_s + 0.17 * bump(lt_s, 0.18, 0.38) + 0.13 * bump(lt_s, 1.12, 0.38) + 0.15 * bump(lt_s, 1.70, 0.40) - 0.07 * bump(lt_s, 2.18, 0.36),
      < 8.05: 1.04 - 0.062 * lt_s + 0.17 * bump(lt_s, 0.14, 0.38) + 0.13 * bump(lt_s, 1.38, 0.44) + 0.14 * bump(lt_s, 2.24, 0.42) - 0.08 * bump(lt_s, 2.48, 0.30),
      < 10.85: 1.07 - 0.068 * lt_s + 0.14 * bump(lt_s, 0.22, 0.40) + 0.16 * bump(lt_s, 1.08, 0.42) + 0.12 * bump(lt_s, 1.98, 0.46) - 0.08 * bump(lt_s, 2.26, 0.32),
      < 13.45: 1.05 - 0.066 * lt_s + 0.15 * bump(lt_s, 0.14, 0.36) + 0.12 * bump(lt_s, 0.78, 0.40) + 0.16 * bump(lt_s, 1.90, 0.46) - 0.08 * bump(lt_s, 2.18, 0.32),
      else: 1.04 - 0.105 * lt_s + 0.15 * bump(lt_s, 0.16, 0.42) + 0.12 * bump(lt_s, 0.96, 0.48) - 0.09 * bump(lt_s, 1.44, 0.42)
    };
    let f0_int = piecewise(t) {
      < 2.45: 1.05 * lt_s - 0.036 * lt_s * lt_s + 0.16 * bump_int(lt_s, 0.18, 0.42) + 0.08 * bump_int(lt_s, 0.72, 0.32) + 0.18 * bump_int(lt_s, 1.28, 0.50) - 0.08 * bump_int(lt_s, 1.84, 0.38),
      < 5.15: 1.06 * lt_s - 0.034 * lt_s * lt_s + 0.17 * bump_int(lt_s, 0.18, 0.38) + 0.13 * bump_int(lt_s, 1.12, 0.38) + 0.15 * bump_int(lt_s, 1.70, 0.40) - 0.07 * bump_int(lt_s, 2.18, 0.36),
      < 8.05: 1.04 * lt_s - 0.031 * lt_s * lt_s + 0.17 * bump_int(lt_s, 0.14, 0.38) + 0.13 * bump_int(lt_s, 1.38, 0.44) + 0.14 * bump_int(lt_s, 2.24, 0.42) - 0.08 * bump_int(lt_s, 2.48, 0.30),
      < 10.85: 1.07 * lt_s - 0.034 * lt_s * lt_s + 0.14 * bump_int(lt_s, 0.22, 0.40) + 0.16 * bump_int(lt_s, 1.08, 0.42) + 0.12 * bump_int(lt_s, 1.98, 0.46) - 0.08 * bump_int(lt_s, 2.26, 0.32),
      < 13.45: 1.05 * lt_s - 0.033 * lt_s * lt_s + 0.15 * bump_int(lt_s, 0.14, 0.36) + 0.12 * bump_int(lt_s, 0.78, 0.40) + 0.16 * bump_int(lt_s, 1.90, 0.46) - 0.08 * bump_int(lt_s, 2.18, 0.32),
      else: 1.04 * lt_s - 0.0525 * lt_s * lt_s + 0.15 * bump_int(lt_s, 0.16, 0.42) + 0.12 * bump_int(lt_s, 0.96, 0.48) - 0.09 * bump_int(lt_s, 1.44, 0.42)
    };
    let f0_ratio = max(0.76, f0_base);
    // Clean micro-humanization (avoids robotic warble / gravelly pitch instability)
    let jitter_f = 0.0018 * sin(t * 21.3 + cos(t * 9.1) * 1.1) + 0.0010 * sin(t * 37.7);
    let f0 = pitch * (f0_ratio + jitter_f);
    let ph_jit = 0.004 * sin(t * 19.3) + 0.002 * sin(t * 31.1);
    let ph = pitch * f0_int + ph_jit;
    let glot_mod = 0.62 + 0.38 * sin(TAU * ph);

    // Subtle organic shimmer & soft phrase-end rounding (clean studio voice, not raspy)
    let shimmer = 0.96 + 0.022 * sin(t * 17.9 + cos(t * 7.3)) + 0.014 * sin(t * 29.3);
    let end_soft = smoothstep(0.90, 0.78, f0_ratio);
    let fry_mod = 1.0 - end_soft * 0.06 * (0.5 + 0.5 * sin(TAU * ph * 0.5));
    let att_soft = 0.96 + end_soft * 0.35 + breath * 0.45;

    // Coarticulated voiced targets per phrase (Peterson-Barney / Klatt Hz)
    let f1 = 440.0;
    let f2 = 1380.0;
    let f3 = 2460.0;
    let nasal = 0.0;
    let lat = 0.0;
    let v_gain = 0.0;
    let unv = 0.0;

    if (t_scene < 0.5) {
      // "Hello from Continuum."
      let we = win(lt_s, 0.145, 0.255, 0.020);
      let wl = win(lt_s, 0.255, 0.338, 0.018);
      let woh = win(lt_s, 0.338, 0.558, 0.022);
      let ohg = smoothstep(0.36, 0.54, lt_s);
      let wr = win(lt_s, 0.742, 0.822, 0.018);
      let wuh = win(lt_s, 0.822, 0.928, 0.020);
      let wm1 = win(lt_s, 0.928, 1.012, 0.018);
      let waa = win(lt_s, 1.195, 1.320, 0.020);
      let wn1 = win(lt_s, 1.320, 1.398, 0.018);
      let wih = win(lt_s, 1.520, 1.648, 0.020);
      let wn2 = win(lt_s, 1.648, 1.720, 0.018);
      let wy = win(lt_s, 1.720, 1.800, 0.018);
      let wuu = win(lt_s, 1.800, 1.950, 0.022);
      let wm2 = win(lt_s, 1.950, 2.090, 0.024);
      let vs = we + wl + woh + wr + wuh + wm1 + waa + wn1 + wih + wn2 + wy + wuu + wm2;
      let vn = max(0.0001, vs);
      f1 = (we * 530.0 + wl * 365.0 + woh * mix(500.0, 325.0, ohg) + wr * 385.0 + wuh * 620.0 + wm1 * 260.0 + waa * 710.0 + wn1 * 270.0 + wih * 400.0 + wn2 * 270.0 + wy * 280.0 + wuu * 305.0 + wm2 * 260.0) / vn * tract;
      f2 = (we * 1840.0 + wl * 1050.0 + woh * mix(940.0, 680.0, ohg) + wr * 1120.0 + wuh * 1200.0 + wm1 * 1070.0 + waa * 1100.0 + wn1 * 1680.0 + wih * 1990.0 + wn2 * 1720.0 + wy * 2290.0 + wuu * 850.0 + wm2 * 1050.0) / vn * tract;
      f3 = (we * 2480.0 + wl * 2620.0 + woh * mix(2320.0, 2240.0, ohg) + wr * 1540.0 + wuh * 2390.0 + wm1 * 2260.0 + waa * 2430.0 + wn1 * 2520.0 + wih * 2560.0 + wn2 * 2540.0 + wy * 2880.0 + wuu * 2240.0 + wm2 * 2240.0) / vn * tract;
      nasal = clamp((wm1 + wn1 + wn2 + wm2) / vn, 0.0, 1.0);
      lat = clamp(wl / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.585, 0.720, 0.014)) * (1.0 - win(lt_s, 1.035, 1.175, 0.014)) * (1.0 - win(lt_s, 1.410, 1.500, 0.012));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.135, 0.165, lt_s) * (1.0 - smoothstep(2.03, 2.15, lt_s));
      let eh = win(lt_s, 0.068, 0.155, 0.018);
      let ef = win(lt_s, 0.650, 0.748, 0.016);
      let ek = burst(lt_s, 1.138, 165.0, 1.186) * 0.92 + win(lt_s, 1.148, 1.198, 0.010) * 0.24;
      let et = burst(lt_s, 1.464, 180.0, 1.508) * 0.90 + win(lt_s, 1.472, 1.522, 0.010) * 0.22;
      unv = (eh > 0.002 ? band_noise(t, 1680.0 * tract, 950.0) * eh * 0.34 : 0.0) + (ef > 0.002 ? band_noise(t, 3800.0, 1800.0) * ef * 0.42 : 0.0) + (ek > 0.002 ? band_noise(t, 1750.0 * tract, 760.0) * ek * 0.52 : 0.0) + (et > 0.002 ? band_noise(t, 3600.0, 1400.0) * et * 0.54 : 0.0);
    } else if (t_scene < 1.5) {
      // "Pure math makes live art."
      let wj = win(lt_s, 0.185, 0.248, 0.018);
      let wuu = win(lt_s, 0.248, 0.415, 0.022);
      let wr1 = win(lt_s, 0.415, 0.520, 0.018);
      let wm1 = win(lt_s, 0.630, 0.715, 0.018);
      let wae = win(lt_s, 0.715, 0.920, 0.022);
      let wm2 = win(lt_s, 1.145, 1.225, 0.018);
      let wei = win(lt_s, 1.225, 1.430, 0.022);
      let eig = smoothstep(1.24, 1.41, lt_s);
      let wl = win(lt_s, 1.715, 1.795, 0.018);
      let wai = win(lt_s, 1.795, 2.005, 0.022);
      let aig = smoothstep(1.82, 1.99, lt_s);
      let wv = win(lt_s, 2.005, 2.095, 0.018);
      let waa = win(lt_s, 2.185, 2.365, 0.022);
      let wr2 = win(lt_s, 2.365, 2.455, 0.018);
      let vs = wj + wuu + wr1 + wm1 + wae + wm2 + wei + wl + wai + wv + waa + wr2;
      let vn = max(0.0001, vs);
      f1 = (wj * 285.0 + wuu * 395.0 + wr1 * 385.0 + wm1 * 260.0 + wae * 685.0 + wm2 * 260.0 + wei * mix(520.0, 340.0, eig) + wl * 365.0 + wai * mix(730.0, 360.0, aig) + wv * 340.0 + waa * 710.0 + wr2 * 390.0) / vn * tract;
      f2 = (wj * 2240.0 + wuu * 1000.0 + wr1 * 1150.0 + wm1 * 1070.0 + wae * 1730.0 + wm2 * 1070.0 + wei * mix(1860.0, 2230.0, eig) + wl * 1050.0 + wai * mix(1130.0, 2130.0, aig) + wv * 1150.0 + waa * 1100.0 + wr2 * 1130.0) / vn * tract;
      f3 = (wj * 2880.0 + wuu * 2240.0 + wr1 * 1540.0 + wm1 * 2260.0 + wae * 2440.0 + wm2 * 2260.0 + wei * 2540.0 + wl * 2620.0 + wai * 2500.0 + wv * 2380.0 + waa * 2440.0 + wr2 * 1540.0) / vn * tract;
      nasal = clamp((wm1 + wm2) / vn, 0.0, 1.0);
      lat = clamp(wl / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.540, 0.618, 0.014)) * (1.0 - win(lt_s, 0.945, 1.125, 0.014)) * (1.0 - win(lt_s, 1.445, 1.695, 0.014)) * (1.0 - win(lt_s, 2.110, 2.175, 0.012));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.165, 0.200, lt_s) * (1.0 - smoothstep(2.41, 2.48, lt_s));
      let ep = burst(lt_s, 0.130, 175.0, 0.185) * 0.95;
      let eth = win(lt_s, 0.955, 1.065, 0.016);
      let ek = burst(lt_s, 1.460, 165.0, 1.505) * 0.90;
      let es = win(lt_s, 1.525, 1.645, 0.016);
      let et = burst(lt_s, 2.495, 175.0, 2.555) * 0.95;
      unv = (ep > 0.002 ? band_noise(t, 1180.0, 780.0) * ep * 0.52 : 0.0) + (eth > 0.002 ? band_noise(t, 4200.0, 1700.0) * eth * 0.36 : 0.0) + (ek > 0.002 ? band_noise(t, 1780.0 * tract, 780.0) * ek * 0.54 : 0.0) + (es > 0.002 ? band_noise(t, 4850.0, 1450.0) * es * 0.54 : 0.0) + (et > 0.002 ? band_noise(t, 3650.0, 1380.0) * et * 0.56 : 0.0);
    } else if (t_scene < 2.5) {
      // "Masks follow sound and touch."
      let wm = win(lt_s, 0.120, 0.195, 0.018);
      let wae1 = win(lt_s, 0.195, 0.385, 0.020);
      let waa = win(lt_s, 0.815, 0.975, 0.020);
      let wl = win(lt_s, 0.975, 1.062, 0.018);
      let woh = win(lt_s, 1.062, 1.255, 0.022);
      let ohg = smoothstep(1.08, 1.24, lt_s);
      let wau = win(lt_s, 1.485, 1.715, 0.022);
      let aug = smoothstep(1.50, 1.70, lt_s);
      let wn1 = win(lt_s, 1.715, 1.805, 0.018);
      let wae2 = win(lt_s, 1.965, 2.125, 0.020);
      let wn2 = win(lt_s, 2.125, 2.205, 0.018);
      let wuh = win(lt_s, 2.385, 2.575, 0.022);
      let vs = wm + wae1 + waa + wl + woh + wau + wn1 + wae2 + wn2 + wuh;
      let vn = max(0.0001, vs);
      f1 = (wm * 260.0 + wae1 * 685.0 + waa * 710.0 + wl * 365.0 + woh * mix(500.0, 325.0, ohg) + wau * mix(720.0, 360.0, aug) + wn1 * 270.0 + wae2 * 670.0 + wn2 * 270.0 + wuh * 620.0) / vn * tract;
      f2 = (wm * 1070.0 + wae1 * 1730.0 + waa * 1100.0 + wl * 1050.0 + woh * mix(940.0, 690.0, ohg) + wau * mix(1180.0, 820.0, aug) + wn1 * 1700.0 + wae2 * 1720.0 + wn2 * 1700.0 + wuh * 1200.0) / vn * tract;
      f3 = (wm * 2260.0 + wae1 * 2440.0 + waa * 2420.0 + wl * 2620.0 + woh * 2300.0 + wau * 2320.0 + wn1 * 2520.0 + wae2 * 2440.0 + wn2 * 2520.0 + wuh * 2390.0) / vn * tract;
      nasal = clamp((wm + wn1 + wn2) / vn, 0.0, 1.0);
      lat = clamp(wl / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.405, 0.795, 0.014)) * (1.0 - win(lt_s, 1.280, 1.465, 0.014)) * (1.0 - win(lt_s, 1.825, 1.945, 0.014)) * (1.0 - win(lt_s, 2.225, 2.365, 0.014));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.105, 0.145, lt_s) * (1.0 - smoothstep(2.53, 2.63, lt_s));
      let es1 = win(lt_s, 0.405, 0.485, 0.014) + win(lt_s, 0.550, 0.640, 0.014) + win(lt_s, 1.355, 1.475, 0.016);
      let ek = burst(lt_s, 0.495, 165.0, 0.545) * 0.90;
      let ef = win(lt_s, 0.720, 0.818, 0.016);
      let ed = burst(lt_s, 1.835, 185.0, 1.880) * 0.58 + burst(lt_s, 2.230, 185.0, 2.275) * 0.58;
      let et = burst(lt_s, 2.330, 175.0, 2.380) * 0.95;
      let ech = burst(lt_s, 2.585, 125.0, 2.640) * 0.78 + win(lt_s, 2.600, 2.745, 0.016) * 0.56;
      unv = (es1 > 0.002 ? band_noise(t, 4800.0, 1450.0) * es1 * 0.50 : 0.0) + (ek > 0.002 ? band_noise(t, 1780.0 * tract, 780.0) * ek * 0.52 : 0.0) + (ef > 0.002 ? band_noise(t, 3850.0, 1750.0) * ef * 0.42 : 0.0) + (ed > 0.002 ? band_noise(t, 2600.0, 1200.0) * ed * 0.44 : 0.0) + (et > 0.002 ? band_noise(t, 3650.0, 1380.0) * et * 0.56 : 0.0) + (ech > 0.002 ? band_noise(t, 2750.0, 1250.0) * ech * 0.58 : 0.0);
    } else if (t_scene < 3.5) {
      // "Three D shapes in code."
      let wr = win(lt_s, 0.220, 0.335, 0.018);
      let wi1 = win(lt_s, 0.335, 0.555, 0.022);
      let wi2 = win(lt_s, 0.700, 0.960, 0.022);
      let wei = win(lt_s, 1.200, 1.430, 0.022);
      let eig = smoothstep(1.22, 1.41, lt_s);
      let wih = win(lt_s, 1.675, 1.860, 0.020);
      let wn = win(lt_s, 1.860, 1.970, 0.018);
      let woh = win(lt_s, 2.130, 2.460, 0.024);
      let ohg = smoothstep(2.15, 2.44, lt_s);
      let vs = wr + wi1 + wi2 + wei + wih + wn + woh;
      let vn = max(0.0001, vs);
      f1 = (wr * 385.0 + wi1 * 285.0 + wi2 * 285.0 + wei * mix(520.0, 340.0, eig) + wih * 405.0 + wn * 270.0 + woh * mix(500.0, 325.0, ohg)) / vn * tract;
      f2 = (wr * 1150.0 + wi1 * 2280.0 + wi2 * 2280.0 + wei * mix(1860.0, 2230.0, eig) + wih * 1970.0 + wn * 1700.0 + woh * mix(940.0, 680.0, ohg)) / vn * tract;
      f3 = (wr * 1540.0 + wi1 * 2940.0 + wi2 * 2940.0 + wei * 2540.0 + wih * 2560.0 + wn * 2520.0 + woh * 2300.0) / vn * tract;
      nasal = clamp(wn / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.575, 0.680, 0.014)) * (1.0 - win(lt_s, 0.985, 1.180, 0.014)) * (1.0 - win(lt_s, 1.445, 1.655, 0.014)) * (1.0 - win(lt_s, 1.995, 2.110, 0.014));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.20, 0.24, lt_s) * (1.0 - smoothstep(2.42, 2.52, lt_s));
      let eth = win(lt_s, 0.125, 0.225, 0.016);
      let ed1 = burst(lt_s, 0.648, 165.0, 0.695) * 0.72 + burst(lt_s, 2.485, 165.0, 2.540) * 0.64;
      let esh = win(lt_s, 1.060, 1.198, 0.016);
      let ep = burst(lt_s, 1.452, 175.0, 1.500) * 0.88;
      let es = win(lt_s, 1.515, 1.615, 0.014);
      let ek = burst(lt_s, 2.075, 165.0, 2.125) * 0.94;
      unv = (eth > 0.002 ? band_noise(t, 4200.0, 1700.0) * eth * 0.36 : 0.0) + (ed1 > 0.002 ? band_noise(t, 2650.0, 1200.0) * ed1 * 0.48 : 0.0) + (esh > 0.002 ? band_noise(t, 2550.0, 1150.0) * esh * 0.58 : 0.0) + (ep > 0.002 ? band_noise(t, 1200.0, 760.0) * ep * 0.50 : 0.0) + (es > 0.002 ? band_noise(t, 4800.0, 1450.0) * es * 0.50 : 0.0) + (ek > 0.002 ? band_noise(t, 1780.0 * tract, 780.0) * ek * 0.54 : 0.0);
    } else if (t_scene < 4.5) {
      // "Kernels blur and crisp tone."
      let wer1 = win(lt_s, 0.175, 0.355, 0.020);
      let wn1 = win(lt_s, 0.355, 0.435, 0.018);
      let wsc = win(lt_s, 0.435, 0.515, 0.018);
      let wl1 = win(lt_s, 0.515, 0.595, 0.018);
      let wl2 = win(lt_s, 0.800, 0.885, 0.018);
      let wer2 = win(lt_s, 0.885, 1.115, 0.022);
      let wae = win(lt_s, 1.200, 1.345, 0.020);
      let wn2 = win(lt_s, 1.345, 1.425, 0.018);
      let wr = win(lt_s, 1.568, 1.655, 0.018);
      let wih = win(lt_s, 1.655, 1.785, 0.020);
      let woh = win(lt_s, 2.085, 2.335, 0.024);
      let ohg = smoothstep(2.11, 2.32, lt_s);
      let wn3 = win(lt_s, 2.335, 2.455, 0.022);
      let vs = wer1 + wn1 + wsc + wl1 + wl2 + wer2 + wae + wn2 + wr + wih + woh + wn3;
      let vn = max(0.0001, vs);
      f1 = (wer1 * 490.0 + wn1 * 270.0 + wsc * 500.0 + wl1 * 365.0 + wl2 * 365.0 + wer2 * 490.0 + wae * 680.0 + wn2 * 270.0 + wr * 385.0 + wih * 400.0 + woh * mix(500.0, 325.0, ohg) + wn3 * 270.0) / vn * tract;
      f2 = (wer1 * 1350.0 + wn1 * 1700.0 + wsc * 1450.0 + wl1 * 1050.0 + wl2 * 1050.0 + wer2 * 1350.0 + wae * 1720.0 + wn2 * 1700.0 + wr * 1140.0 + wih * 1990.0 + woh * mix(940.0, 680.0, ohg) + wn3 * 1700.0) / vn * tract;
      f3 = (wer1 * 1680.0 + wn1 * 2520.0 + wsc * 2420.0 + wl1 * 2620.0 + wl2 * 2620.0 + wer2 * 1680.0 + wae * 2440.0 + wn2 * 2520.0 + wr * 1540.0 + wih * 2560.0 + woh * 2300.0 + wn3 * 2520.0) / vn * tract;
      nasal = clamp((wn1 + wn2 + wn3) / vn, 0.0, 1.0);
      lat = clamp((wl1 + wl2) / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.615, 0.780, 0.014)) * (1.0 - win(lt_s, 1.135, 1.185, 0.012)) * (1.0 - win(lt_s, 1.445, 1.550, 0.014)) * (1.0 - win(lt_s, 1.805, 2.065, 0.014));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.155, 0.195, lt_s) * (1.0 - smoothstep(2.40, 2.50, lt_s));
      let ek = burst(lt_s, 0.125, 165.0, 0.172) * 0.94 + burst(lt_s, 1.520, 165.0, 1.566) * 0.92;
      let eb = burst(lt_s, 0.755, 185.0, 0.798) * 0.56;
      let ez = win(lt_s, 0.605, 0.695, 0.014);
      let es = win(lt_s, 1.795, 1.885, 0.014);
      let ep = burst(lt_s, 1.905, 175.0, 1.958) * 0.84;
      let et = burst(lt_s, 2.035, 175.0, 2.085) * 0.95;
      unv = (ek > 0.002 ? band_noise(t, 1780.0 * tract, 780.0) * ek * 0.54 : 0.0) + (eb > 0.002 ? band_noise(t, 760.0, 560.0) * eb * 0.44 : 0.0) + (ez > 0.002 ? band_noise(t, 4200.0, 1550.0) * ez * 0.36 : 0.0) + (es > 0.002 ? band_noise(t, 4800.0, 1450.0) * es * 0.50 : 0.0) + (ep > 0.002 ? band_noise(t, 1200.0, 760.0) * ep * 0.48 : 0.0) + (et > 0.002 ? band_noise(t, 3650.0, 1380.0) * et * 0.56 : 0.0);
    } else {
      // "Welcome home."
      let ww = win(lt_s, 0.160, 0.275, 0.020);
      let we = win(lt_s, 0.275, 0.435, 0.020);
      let wl = win(lt_s, 0.435, 0.520, 0.018);
      let wsc = win(lt_s, 0.605, 0.750, 0.020);
      let wm1 = win(lt_s, 0.750, 0.865, 0.020);
      let woh = win(lt_s, 1.100, 1.475, 0.024);
      let ohg = smoothstep(1.12, 1.45, lt_s);
      let wm2 = win(lt_s, 1.475, 1.715, 0.028);
      let vs = ww + we + wl + wsc + wm1 + woh + wm2;
      let vn = max(0.0001, vs);
      f1 = (ww * 300.0 + we * 530.0 + wl * 365.0 + wsc * 500.0 + wm1 * 260.0 + woh * mix(500.0, 325.0, ohg) + wm2 * 260.0) / vn * tract;
      f2 = (ww * 720.0 + we * 1840.0 + wl * 1050.0 + wsc * 1450.0 + wm1 * 1070.0 + woh * mix(940.0, 680.0, ohg) + wm2 * 1050.0) / vn * tract;
      f3 = (ww * 2220.0 + we * 2480.0 + wl * 2620.0 + wsc * 2420.0 + wm1 * 2260.0 + woh * 2280.0 + wm2 * 2240.0) / vn * tract;
      nasal = clamp((wm1 + wm2) / vn, 0.0, 1.0);
      lat = clamp(wl / vn, 0.0, 1.0);
      let gap = (1.0 - win(lt_s, 0.535, 0.595, 0.012)) * (1.0 - win(lt_s, 0.895, 1.075, 0.018));
      v_gain = clamp(vs, 0.0, 1.0) * gap * smoothstep(0.14, 0.19, lt_s) * (1.0 - smoothstep(1.62, 1.82, lt_s));
      let ek = burst(lt_s, 0.545, 165.0, 0.598) * 0.88;
      let eh = win(lt_s, 0.990, 1.112, 0.018);
      unv = (ek > 0.002 ? band_noise(t, 1780.0 * tract, 780.0) * ek * 0.52 : 0.0) + (eh > 0.002 ? band_noise(t, 1680.0 * tract, 950.0) * eh * 0.36 : 0.0);
    }

    // Subtle human pre-phrase breath air (soft, never drowning out opening consonants)
    let inhale_env = (t_scene < 0.5 ? bump(lt_s, 0.00, 0.065) * 0.08 : 0.0) + (t_scene > 0.5 && t_scene < 1.5 ? bump(lt_s, 0.00, 0.09) * 0.07 : 0.0) + (t_scene > 2.5 && t_scene < 3.5 ? bump(lt_s, 0.00, 0.09) * 0.07 : 0.0) + (t_scene > 4.5 ? bump(lt_s, 0.01, 0.10) * 0.08 : 0.0);
    let inhale = inhale_env > 0.004 ? band_noise(t, 1550.0 + lt_s * 1600.0, 1200.0) * inhale_env : 0.0;

    // Gentle voiced-fricative modulation for 'v' and 'z'
    let vf_env = (t_scene > 0.5 && t_scene < 1.5 ? win(lt_s, 2.00, 2.11, 0.016) : 0.0) + (t_scene > 3.5 && t_scene < 4.5 ? win(lt_s, 0.59, 0.70, 0.014) : 0.0);
    let vf_buzz = vf_env > 0.005 ? band_noise(t, 3600.0, 1500.0) * vf_env * glot_mod * 0.24 : 0.0;

    let bw1 = mix(72.0, 126.0, nasal);
    let bw2 = mix(98.0, 224.0, nasal + lat * 0.35);
    let bw3 = mix(148.0, 285.0, nasal);
    let a2 = mix(0.88, 0.18, nasal) * mix(1.0, 0.58, lat);
    let a3 = mix(0.42, 0.08, nasal);
    let voiced = v_gain > 0.001 ? formant_bank(ph, f0, f1, f2, f3, bw1, bw2, bw3, 1.0, a2, a3, att_soft) * v_gain * shimmer * fry_mod * (1.0 - 0.30 * nasal) * (1.0 - 0.12 * lat) : 0.0;
    let n_air = v_gain > 0.01 ? band_noise(t, 2200.0, 1500.0) * v_gain * (0.018 + end_soft * 0.020) : 0.0;
    let clip_fade = smoothstep(0.0, 0.02, t) * (1.0 - smoothstep(15.32, 15.49, t));
    output clamp((voiced * 1.42 + (unv + n_air + vf_buzz + inhale) * (0.48 + breath * 0.90)) * clip_fade, -1.0, 1.0);
  }
}

post {
  // Visual mask sweeping cleanly across Scene 4
  mask fx_split = piecewise(t) {
    < 10.85: 0.0,
    < 13.45: smoothstep(-0.04, 0.04, x - sin((t - 10.85) * 2.1) * 0.65),
    else: 0.0
  };

  // Visual Post-FX stack gated by real-time mask fx_split (bypassed by PP toggle!)
  stage split_chroma mask fx_split blend {
    out = mix(in, chroma_ab(in, 0.006, 0.22), fx_mix);
  }
  stage split_lut mask fx_split blend {
    out = mix(in, grad_map(in, rgb(0.03, 0.05, 0.14), rgb(0.06, 0.56, 0.72), rgb(0.96, 0.66, 0.22), rgb(1.0, 0.96, 0.86)), fx_mix);
  }
  stage split_dither mask fx_split blend {
    out = mix(in, blue_dither(in, 6.0, 1.0), fx_mix * 0.42);
  }

  // Clean close-mic studio vocal chain (no metallic short comb-filter delays)
  stage hpf_clean blend {
    out = highpass(sig, 82.0);
  }
  stage lpf_silk blend {
    out = lowpass(sig, 6000.0);
  }
  stage tube_presence blend {
    out = mix(sig, saturate(sig * 1.16, 1.20), warmth);
  }
  stage studio_room blend {
    out = delay_echo(sig, 0.068, 0.08, 0.045);
  }
  stage broadcast_lim blend {
    out = limiter(sig, 0.92);
  }
}

render {
  mode: av;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-msls-spectral-optics',
    name: 'Spectral Optics & Pipes',
    filename: 'spectral-optics.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program SpectralOptics "Spectral Optics & Pipes"

// Showcases: spectral wavelengths, thin-film iridescence, Fresnel, caustics,
// dispersion, refraction, bokeh, CMYK halftone, vector swizzling (.bgr, .yx),
// pipe chains (|>), autodiff (grad, curl), and log(10)/exp(e) param curves.

init {
  identity {
    colorspace: RGB;
    res: 640x360;
    fps: 30;
    duration: 4.0;
  }
  define {
    param nm_span = 230 in [40, 480] step 1 log(10);
    param film_mix = 0.52 in [0.0, 1.0] step 0.01 exp(e);
    param disp = 0.006 in [0.0, 0.025] step 0.001;
    param bokeh_r = 1 in [0, 3] step 1;
    param cmyk_mix = 0.0 in [0.0, 1.0] step 0.05;
  }
}

process {
  execute {
    let phase = t * TAU;
    let warp_f = sin(r * 7.5 - phase) * 0.55 + 0.45 * cos(x * 4.2 + y * 3.1 + phase);
    let g = grad(warp_f);
    let fl = curl(x * y + 0.22 * sin(r * 5.0 - phase));
    let gv = vec2(g.x, g.y).yx;
    let edge = gv.len * 0.08;

    let lambda = 415.0 + clamp(r * 0.52 + 0.14 * warp_f + fl.y * 0.08, 0.0, 1.0) * nm_span;
    let sp = spectrum(lambda);
    let ndv = clamp(1.0 - r * 0.48, 0.12, 1.0);
    let tf = thin_film(260.0 + warp_f * 280.0 + fl.x * 110.0, ndv, 1.47);
    let fr = fresnel(clamp(1.0 - r * 0.72, 0.0, 1.0), 0.04);
    let ca = caustics(x * 1.45, y * 1.45, t * 0.5, 3.0);

    let base = rgb(
      clamp(sp.r * (1.0 - film_mix) + tf.r * film_mix + fr * 0.42 + ca * 0.28 + edge, 0.0, 1.0),
      clamp(sp.g * (1.0 - film_mix) + tf.g * film_mix + fr * 0.34 + ca * 0.24, 0.0, 1.0),
      clamp(sp.b * (1.0 - film_mix) + tf.b * film_mix + fr * 0.50 + ca * 0.36 + edge * 0.5, 0.0, 1.0)
    );
    let prism_shift = base.bgr;
    let pk = 0.18 + 0.16 * sin(phase);
    output vec3(
      mix(base.r, prism_shift.r, pk),
      mix(base.g, prism_shift.g, pk),
      mix(base.b, prism_shift.b, pk)
    );
  }
}

post {
  stage prism blend {
    out = dispersion(in, disp, 0.0);
  }
  stage refract blend {
    out = refract_post(in, luma(orig), 0.014);
  }
  stage lens blend {
    out = bokeh(in, bokeh_r, 6);
  }
  stage print_cmyk blend {
    out = mix(in, halftone_cmyk(in, 6, 0.26), cmyk_mix);
  }
  stage finish blend {
    let vig = 1.0 - smoothstep(0.55, 1.45, hypot(u * 2.0 - 1.0, v * 2.0 - 1.0)) * 0.28;
    out = in |> chroma_ab(0.002) |> pow(0.95);
    out = out * vig;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-synthwave-fuji',
    name: 'Synthwave Fuji Sunset',
    filename: 'synthwave-fuji.mslc',
    variant: 'mslc',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `;; Retro synthwave sunset with perspective grid, Mt. Fuji, sun cuts, and drifting clouds
@init
#SynthwaveFujiSunset "Synthwave Fuji Sunset"
cs=RGB fps=60 res=960x540 dur=16.0
@battery=1.0[0.0..1.0:0.02]

@process
;; Scalar SDF helpers (single-expression, strictly ordered)
dsq(vx, vy) = vx * vx + vy * vy
sd_box2(px, py, bx, by) = hypot(max(abs(px) - bx, 0.0), max(abs(py) - by, 0.0)) + min(max(abs(px) - bx, abs(py) - by), 0.0)
seg_h(px, py, ax, ay, bx, by) = clamp(dot2(px - ax, py - ay, bx - ax, by - ay) / max(dsq(bx - ax, by - ay), 1e-6), 0.0, 1.0)
sd_line(px, py, ax, ay, bx, by) = hypot((px - ax) - (bx - ax) * seg_h(px, py, ax, ay, bx, by), (py - ay) - (by - ay) * seg_h(px, py, ax, ay, bx, by))
trap_t(apx, py, r1, r2, he) = clamp(((r2 - apx) * (r2 - r1) + (he - py) * (2.0 * he)) / (dsq(r2 - r1, 2.0 * he)), 0.0, 1.0)
trap_cax(apx, py, r1, r2) = apx - min(apx, py < 0.0 ? r1 : r2)
trap_cay(py, he) = abs(py) - he
trap_cbx(apx, py, r1, r2, he) = apx - r2 + (r2 - r1) * trap_t(apx, py, r1, r2, he)
trap_cby(apx, py, r1, r2, he) = py - he + 2.0 * he * trap_t(apx, py, r1, r2, he)
sd_trap(px, py, r1, r2, he) = ((trap_cbx(abs(px), py, r1, r2, he) < 0.0 && trap_cay(py, he) < 0.0) ? -1.0 : 1.0) * sqrt(min(dsq(trap_cax(abs(px), py, r1, r2), trap_cay(py, he)), dsq(trap_cbx(abs(px), py, r1, r2, he), trap_cby(abs(px), py, r1, r2, he))))
cloud_cx(a1x, b1x, a2x, b2x, w) = 0.5 * (max(a1x + w * 1.5, a2x + w * 1.5) + min(b1x - w * 1.5, b2x - w * 1.5))
cloud_cy(a1y, a2y) = 0.5 * (a1y + a2y)
cloud_box(px, py, a1x, a1y, b1x, b1y, a2x, a2y, b2x, b2y, w) = sd_box2(px - cloud_cx(a1x, b1x, a2x, b2x, w), py - cloud_cy(a1y, a2y), 0.04, abs(a2y - a1y) * 0.5) + w
sd_cloud(px, py, a1x, a1y, b1x, b1y, a2x, a2y, b2x, b2y, w) = min(smin(sd_line(px, py, a1x, a1y, b1x, b1y), cloud_box(px, py, a1x, a1y, b1x, b1y, a2x, a2y, b2x, b2y, w), 0.05), smin(sd_line(px, py, a2x, a2y, b2x, b2y), cloud_box(px, py, a1x, a1y, b1x, b1y, a2x, a2y, b2x, b2y, w), 0.05))
sun_disc(sx, sy, bat) = clamp(smoothstep(0.3, 0.29, hypot(sx, sy)) * clamp(3.0 * sin((sy + t * 0.2 * (bat + 0.02)) * 100.0) + clamp(sy * 14.0 + 1.0, -6.0, 6.0), 0.0, 1.0), 0.0, 1.0) + smoothstep(0.7, 0.0, hypot(sx, sy)) * 0.6
;; Horizon fog band
fog = smoothstep(0.1, -0.02, abs(y + 0.2))
fog3 = fog * fog * fog
;; Lower half: perspective neon grid
gy = 3.0 / (abs(y + 0.2) + 0.05)
gx = x * gy
sz_x = gy * 0.01
sz_y = gy * gy * 0.002
gux = abs(fract(gx) - 0.5)
guy = abs(fract(gy + t * 4.0 * (battery + 0.05)) - 0.5)
ln_x = smoothstep(sz_x, 0.0, gux) + smoothstep(sz_x * 5.0, 0.0, gux) * 0.4 * battery
ln_y = smoothstep(sz_y, 0.0, guy) + smoothstep(sz_y * 5.0, 0.0, guy) * 0.4 * battery
grid_val = clamp(ln_x + ln_y, 0.0, 3.0)
gr_r = mix(0.0, 1.0, grid_val)
gr_g = mix(0.1, 0.5, grid_val)
gr_b = mix(0.2, 1.0, grid_val)
;; Upper half: sky, sliced sun, Mt. Fuji silhouette + snow wave + outline, clouds
fuji_d = min(y * 4.5 - 0.5, 1.0)
uy = y - (battery * 1.1 - 0.51)
sun_x = x + 0.75
sun_y = uy + 0.2
sun_val = sun_disc(sun_x, sun_y, battery)
sun_mix = sun_y * 2.0 + 0.2
s_r = mix(0.0, mix(1.0, 1.0, sun_mix), sun_val)
s_g = mix(0.0, mix(0.2, 0.4, sun_mix), sun_val)
s_b = mix(0.0, mix(1.0, 0.1, sun_mix), sun_val)
;; Mt. Fuji trapezoid & animated snow line
fuji_val = sd_trap(x - 0.75, uy + 0.5, 1.75 + pow(uy * uy, 2.1), 0.2, 0.5)
in_fuji = step(fuji_val, 0.0)
out_fuji = step(0.0, fuji_val)
wave_val = uy + sin(x * 20.0 + t * 2.0) * 0.05 + 0.2
wave_w = smoothstep(0.0, 0.01, wave_val)
fuji_edge = 1.0 - smoothstep(0.0, 0.01, abs(fuji_val))
f_r = mix(s_r, mix(0.0, 1.0, fuji_d), in_fuji)
f_g = mix(s_g, mix(0.0, 0.0, fuji_d), in_fuji)
f_b = mix(s_b, mix(0.25, 0.5, fuji_d), in_fuji)
f_r = mix(f_r, 1.0, wave_w * in_fuji)
f_g = mix(f_g, 0.5, wave_w * in_fuji)
f_b = mix(f_b, 1.0, wave_w * in_fuji)
f_r = mix(f_r, 1.0, fuji_edge)
f_g = mix(f_g, 0.5, fuji_edge)
f_b = mix(f_b, 1.0, fuji_edge)
;; Horizon gradient additive pass (matches original shader blend)
hz_t = clamp(uy * 3.5 + 3.0, 0.0, 1.0)
h_r = f_r + mix(f_r, mix(1.0, 0.0, hz_t), out_fuji)
h_g = f_g + mix(f_g, mix(0.12, 0.0, hz_t), out_fuji)
h_b = f_b + mix(f_b, mix(0.8, 0.2, hz_t), out_fuji)
;; Drifting neon-outlined clouds
cloud_x = mod(x + t * 0.1, 4.0) - 2.0
ct = t * 0.5
cy1 = -0.5
cloud1 = sd_cloud(cloud_x, uy, 0.1 + sin(ct + 140.5) * 0.1, cy1, 1.05 + cos(ct * 0.9 - 36.56) * 0.1, cy1, 0.2 + cos(ct * 0.867 + 387.165) * 0.1, 0.25 + cy1, 0.5 + cos(ct * 0.9675 - 15.162) * 0.09, 0.25 + cy1, 0.075)
cy2 = -0.6
cloud2 = sd_cloud(cloud_x, uy, -0.9 + cos(ct * 1.02 + 541.75) * 0.1, cy2, -0.5 + sin(ct * 0.9 - 316.56) * 0.1, cy2, -1.5 + cos(ct * 0.867 + 37.165) * 0.1, 0.25 + cy2, -0.6 + sin(ct * 0.9675 + 665.162) * 0.09, 0.25 + cy2, 0.075)
cloud_val = min(cloud1, cloud2)
cloud_fill = 1.0 - smoothstep(0.0749, 0.075, cloud_val)
cloud_rim = 1.0 - smoothstep(0.0, 0.01, abs(cloud_val - 0.075))
u_r = mix(h_r, 0.0, cloud_fill) + cloud_rim
u_g = mix(h_g, 0.0, cloud_fill) + cloud_rim
u_b = mix(h_b, 0.2, cloud_fill) + cloud_rim
;; Split horizon at y = -0.2, add fog glow, apply battery desaturation
is_grid = y < -0.2 ? 1.0 : 0.0
c_r = mix(u_r, gr_r, is_grid) + fog3
c_g = mix(u_g, gr_g, is_grid) + fog3
c_b = mix(u_b, gr_b, is_grid) + fog3
R = mix(c_r * 0.5, c_r, battery * 0.7)
G = mix(c_r * 0.5, c_g, battery * 0.7)
B = mix(c_r * 0.5, c_b, battery * 0.7)

@render
out=visual fmt=mp4 name="synthwave-fuji" clamp=on`,
  },
  {
    id: 'preset-msls-temporal-flow',
    name: 'Temporal Curl & History',
    filename: 'temporal-flow.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program TemporalFlow "Temporal Curl & History"

// Showcases: persistent simulation state (state/next), multi-frame history
// ring buffer (history, history_uv, optical_flow, flow_warp), autodiff
// curl/grad/lap operators, vector swizzling (.yx, .bgr), and pipe chains.

init {
  identity {
    colorspace: RGB;
    res: 512x512;
    fps: 30;
    duration: 4.0;
  }
  define {
    param echo_mix = 0.62 in [0.0, 0.92] step 0.02;
    param warp_amt = 0.018 in [0.0, 0.06] step 0.002;
    param swirl = 1.6 in [0.2, 4.0] step 0.1 exp(e);
  }
  state pos = vec2(0.0, 0.0);
  state vel = vec2(0.028, 0.019);
}

process {
  execute {
    let phase = t * TAU;
    let flow = curl(sin(x * 3.0 + phase * 0.5) * cos(y * 3.0 - phase * 0.5));
    let nx = pos.x + vel.x * 0.35 + 0.022 * sin(phase);
    let ny = pos.y + vel.y * 0.35 + 0.022 * cos(phase * 2.0);
    next pos = vec2(sin(nx * 1.4) * 0.65, cos(ny * 1.3) * 0.65);
    next vel = vec2(-sin(phase) * 0.04, cos(phase) * 0.04);

    let h = history(3, x, y);
    let hu = history_uv(1, u, v);
    let oflow = optical_flow(u, v);
    let fw = flow_warp(u, v, warp_amt);

    let d1 = smoothstep(0.24, 0.0, hypot(x - pos.x, y - pos.y));
    let d2 = smoothstep(0.18, 0.0, hypot(x + pos.y, y - pos.x));
    let ribbons = 0.5 + 0.5 * sin((x * flow.y - y * flow.x) * swirl * 4.5 + phase);
    let fresh = rgb(
      clamp(d1 * 0.95 + ribbons * 0.34 + abs(oflow.x) * 1.8, 0.0, 1.0),
      clamp(d2 * 0.90 + ribbons * 0.62 + abs(oflow.y) * 1.8, 0.0, 1.0),
      clamp(d1 * 0.45 + d2 * 0.85 + 0.25 + ribbons * 0.40, 0.0, 1.0)
    );
    let tr = mix(h.r, fw.r, 0.45);
    let tg = mix(h.g, fw.g, 0.45);
    let tb = mix(h.b, fw.b, 0.45);
    let em = echo_mix * (1.0 - d1 * 0.55);
    output vec3(
      clamp(mix(fresh.r, tb * 0.5 + hu.r * 0.5, em), 0.0, 1.0),
      clamp(mix(fresh.g, tg * 0.5 + hu.g * 0.5, em), 0.0, 1.0),
      clamp(mix(fresh.b, tr * 0.5 + hu.b * 0.5, em), 0.0, 1.0)
    );
  }
}

post {
  stage echo_polish blend {
    let vig = 1.0 - smoothstep(0.55, 1.45, hypot(u * 2.0 - 1.0, v * 2.0 - 1.0)) * 0.26;
    out = in |> chroma_ab(0.005) |> pow(0.95);
    out = out * vig;
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  },
  {
    id: 'preset-mslc-tracker-pulse',
    name: 'Tracker Micro-Score',
    filename: 'tracker-pulse.mslc',
    variant: 'mslc',
    domain: 'av',
    isPreset: true,
    updatedAt: 0,
    code: `@init
#TrackerPulse "Tracker Micro-Score"
;; Showcases: live tracker micro-score (pat, pat_gate, pat_note, pat_vel),
;; log(music) & exp(e) params, persistent state orbit, optional named args
;; on ascii_mask, pipe chains (|>), and audio post DSP.
cs=RGB fps=30 res=640x360 dur=4.0 sr=44100
@bpm=120[60..200:1]
@cutoff=1400[80..12000:1] log(music)
@drive=0.32[0.0..1.0:0.01] exp(e)
@cell_px=24[10..64:2]
@invert_mask=0[0..1:1]
state orbit=0.0

@process
next orbit=orbit+0.025
pulse=pat("x . o x | [x x] . o .",t,bpm,9.0)
kick=pat_gate("x . . . | x . . .",t,bpm)
vel=pat_vel("X . o x | x . O .",t,bpm)
freq=pat_note("c3 e3 g3 b3 | a3 g3 e3 d3",t,bpm)
ring=smoothstep(0.09,0.0,abs(r-0.28-pulse*0.36))
px=cos(orbit*TAU)*0.42
py=sin(orbit*TAU)*0.42
dot=smoothstep(0.18,0.0,hypot(x-px,y-py))
grid=smoothstep(0.04,0.0,abs(sin(x*10.0+t*TAU*0.5)*sin(y*6.0)))
glow=clamp(ring*0.9+dot*0.85+kick*0.35*exp(-r*2.4)+grid*0.18,0.0,1.0)
R=clamp(glow*(0.35+vel*0.75)+kick*0.25,0.0,1.0)
G=clamp(ring*0.82+dot*0.55+grid*0.24,0.0,1.0)
B=clamp(glow*0.92+(1.0-r)*0.22+pulse*0.25,0.0,1.0)
sub=sin(TAU*55.0*t)*kick*0.42
lead=(sin(TAU*freq*t)+0.35*sin(TAU*freq*2.0*t))*pulse*vel*0.28
=>(sub+lead)|>clamp(-1.0,1.0)

@post
mask m=ascii_mask("dense",luma(in),size=cell_px,invert=invert_mask)
stage ascii_mix blend {
  out=mix(in,in*0.12+rgb(0.18,0.92,0.78)*0.92,m*0.58)
}
stage bloom_v blend {
  vig=1.0-smoothstep(0.58,1.45,hypot(u*2.0-1.0,v*2.0-1.0))*0.26
  out=in|>chroma_ab(0.004)
  out=out*vig
}
stage filt blend {
  out=lowpass(sig,cutoff)
}
stage grit blend {
  out=mix(sig,saturate(sig*(1.0+drive*2.2),1.25),drive)
}
stage lim blend {
  out=limiter(sig,0.88)
}

@render
out=av fmt=png clamp=on`,
  },
  {
    id: 'preset-msls-twilight-shrine-fog',
    name: 'Twilight Shrine Fog',
    filename: 'shrine-rolling-fog.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program TwilightShrineFog "Twilight Shrine Fog"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 540x960;
    duration: 16.0;
  }

  define {
    param fog_density = 0.62 in [0.0, 1.0] step 0.02;
    param fog_speed = 0.24 in [0.04, 0.80] step 0.02;
    param fog_height = 0.0 in [-0.35, 0.30] step 0.02;
  }
}

// Static scene anchors (no time terms: only the rolling fog moves)
dictionary {
  object shrine_core {
    active: 0..16;
    pos: [-0.01, 0.14, 0];
    half_w: 0.35;
    half_h: 0.25;
  }

  object lantern_l {
    active: 0..16;
    pos: [-0.69, -0.05, 0];
    radius: 0.048;
  }

  object lantern_m {
    active: 0..16;
    pos: [-0.43, 0.09, 0];
    radius: 0.058;
  }

  object lantern_r {
    active: 0..16;
    pos: [0.66, 0.01, 0];
    radius: 0.048;
  }
}

process {
  // Static silhouette mask for the voxel pagoda, stilts, railings, and lanterns
  layer shrine_mask mask {
    let px = x + 0.01;
    let abs_px = abs(px);

    // Finial spire (3 stepped stone blocks)
    let spire_top = step(abs_px, 0.052) * step(0.99, y) * step(y, 1.16);
    let spire_mid = step(abs_px, 0.088) * step(0.90, y) * step(y, 1.02);
    let spire_bot = step(abs_px, 0.125) * step(0.83, y) * step(y, 0.92);

    // Upturned curved pagoda roof (stepped voxel profile)
    let eave_curl = pow(clamp(abs_px / 0.78, 0.0, 1.0), 3.0) * 0.085;
    let roof_bot_y = 0.455 + eave_curl;
    let roof_top_y = max(0.855 - abs_px * 0.62, 0.575 + eave_curl * 0.85);
    let roof_body = step(abs_px, 0.77) * step(roof_bot_y, y) * step(y, roof_top_y);
    let roof_horn_l = step(-0.80, px) * step(px, -0.60) * step(0.51, y) * step(y, 0.61);
    let roof_horn_r = step(0.60, px) * step(px, 0.80) * step(0.51, y) * step(y, 0.61);
    let roof_m = clamp(spire_top + spire_mid + spire_bot + roof_body + roof_horn_l + roof_horn_r, 0.0, 1.0);

    // Stepped cantilevered timber eaves under the roof
    let eave_u = step(abs_px, 0.59) * step(0.39, y) * step(y, 0.475);
    let eave_l = step(abs_px, 0.49) * step(0.33, y) * step(y, 0.405);

    // Main crimson shrine walls + flanking spruce fence cages
    let walls = step(abs_px, 0.355) * step(-0.17, y) * step(y, 0.34);
    let cage_l = step(-0.47, px) * step(px, -0.22) * step(-0.17, y) * step(y, 0.32);
    let cage_r = step(0.22, px) * step(px, 0.47) * step(-0.17, y) * step(y, 0.32);
    let rail_bars = (1.0 - step(abs(y - 0.085), 0.018)) * (1.0 - step(abs(y - 0.175), 0.016)) * (1.0 - step(abs(y - 0.005), 0.016));
    let cage_gap_l = step(-0.41, px) * step(px, -0.27) * step(-0.08, y) * step(y, 0.25) * rail_bars;
    let cage_gap_r = step(0.27, px) * step(px, 0.41) * step(-0.08, y) * step(y, 0.25) * rail_bars;
    let cages = clamp((cage_l - cage_gap_l) + (cage_r - cage_gap_r), 0.0, 1.0);

    // Timber platform deck & support stilts descending into hilltop
    let deck = step(-0.80, px) * step(px, 0.77) * step(-0.34, y) * step(y, -0.16);
    let stilt_1 = step(abs(px + 0.68), 0.045) * step(-0.74, y) * step(y, -0.33);
    let stilt_2 = step(abs(px + 0.42), 0.045) * step(-0.74, y) * step(y, -0.33);
    let stilt_3 = step(abs(px - 0.42), 0.045) * step(-0.74, y) * step(y, -0.33);
    let stilt_4 = step(abs(px - 0.65), 0.045) * step(-0.74, y) * step(y, -0.33);
    let stilts = clamp(stilt_1 + stilt_2 + stilt_3 + stilt_4, 0.0, 1.0);

    // Three lantern posts and lantern housings
    let post_l = step(abs(x - lantern_l.pos.x), 0.024) * step(-0.17, y) * step(y, lantern_l.pos.y - 0.01);
    let post_m = step(abs(x - lantern_m.pos.x), 0.028) * step(-0.17, y) * step(y, lantern_m.pos.y - 0.01);
    let post_r = step(abs(x - lantern_r.pos.x), 0.024) * step(-0.17, y) * step(y, lantern_r.pos.y - 0.01);
    let lant_l = step(abs(x - lantern_l.pos.x), 0.040) * step(abs(y - lantern_l.pos.y), 0.052);
    let lant_m = step(abs(x - lantern_m.pos.x), 0.048) * step(abs(y - lantern_m.pos.y), 0.062);
    let lant_r = step(abs(x - lantern_r.pos.x), 0.040) * step(abs(y - lantern_r.pos.y), 0.052);
    let lanterns = clamp(post_l + post_m + post_r + lant_l + lant_m + lant_r, 0.0, 1.0);

    out = clamp(roof_m + eave_u + eave_l + walls + cages + deck + stilts + lanterns, 0.0, 1.0);
  }

  // Static silhouette mask for stepped voxel hill, wooden stairs, bamboo & grass tufts
  layer hill_mask mask {
    let step_idx = floor((x + 1.0) * 5.2);
    let hill_wave = 0.08 * sin(step_idx * 1.9 + 0.7) + 0.05 * cos(step_idx * 3.1);
    let ridge_y = -0.62 + hill_wave - step(0.45, x) * 0.07 + step(x, -0.58) * 0.14;
    let base_hill = step(y, ridge_y);

    let t_step_1 = step(x, -0.18) * step(y, -0.84 + floor((x + 1.0) * 4.5) * 0.025 * sin(floor((x + 1.0) * 4.5) * 2.7));
    let t_step_2 = step(x, 0.22) * step(y, -1.16);
    let t_step_3 = step(y, -1.46);
    let hill_solid = clamp(base_hill + t_step_1 + t_step_2 + t_step_3, 0.0, 1.0);

    // Foreground diagonal wooden staircase descending from front deck to bottom-right
    let stair_prog = clamp((-0.16 - y) / 1.62, 0.0, 1.0);
    let stair_cx = 0.25 + stair_prog * 0.44;
    let stair_hw = 0.155 + stair_prog * 0.042;
    let stair_m = step(abs(x - stair_cx), stair_hw) * step(-1.78, y) * step(y, -0.15);

    // Static segmented bamboo stalks framing left cliff, mid-left, and right terrace
    let b1 = step(abs(x + 0.88), 0.022) * step(-1.78, y) * step(y, -0.34);
    let b2 = step(abs(x + 0.81), 0.017) * step(-1.45, y) * step(y, -0.38);
    let b3 = step(abs(x + 0.69), 0.022) * step(-1.78, y) * step(y, -0.52);
    let b4 = step(abs(x + 0.56), 0.016) * step(-1.28, y) * step(y, -0.58);
    let b5 = step(abs(x + 0.27), 0.020) * step(-1.12, y) * step(y, -0.44);
    let b6 = step(abs(x + 0.21), 0.014) * step(-0.98, y) * step(y, -0.52);
    let b7 = step(abs(x - 0.62), 0.016) * step(-0.88, y) * step(y, -0.38);
    let b8 = step(abs(x + 0.42), 0.019) * step(-1.78, y) * step(y, -1.04);
    let b9 = step(abs(x + 0.74), 0.020) * step(-1.78, y) * step(y, -1.10);
    let bamboo_m = clamp(b1 + b2 + b3 + b4 + b5 + b6 + b7 + b8 + b9, 0.0, 1.0);

    // Small bamboo leaf canopy tufts at top of stalks
    let l1 = step(abs(x + 0.86), 0.085) * step(abs(y + 0.36), 0.055) * step(0.42, noise(x * 38.0, y * 28.0));
    let l2 = step(abs(x + 0.26), 0.075) * step(abs(y + 0.45), 0.045) * step(0.40, noise(x * 42.0, y * 30.0));
    let l3 = step(abs(x - 0.62), 0.068) * step(abs(y + 0.40), 0.042) * step(0.42, noise(x * 40.0, y * 30.0));
    let l4 = step(abs(x + 0.66), 0.090) * step(abs(y + 1.08), 0.050) * step(0.40, noise(x * 36.0, y * 26.0));
    let tuft_edge = step(ridge_y - 0.02, y) * step(y, ridge_y + 0.11) * step(0.56, noise(floor(x * 36.0) * 0.65, floor(y * 36.0) * 0.45)) * (1.0 - step(abs(x - 0.25), 0.15));

    out = clamp(hill_solid + stair_m + bamboo_m + l1 + l2 + l3 + l4 + tuft_edge, 0.0, 1.0);
  }

  // Strictly static twilight sky with crimson-coral sunset clouds & high stars
  layer sky {
    let h = clamp((y + 0.82) / 2.58, 0.0, 1.0);

    let c0_r = 1.0;
    let c0_g = 0.94;
    let c0_b = 0.90;
    let c1_r = 0.94;
    let c1_g = 0.56;
    let c1_b = 0.60;
    let c2_r = 0.46;
    let c2_g = 0.19;
    let c2_b = 0.48;
    let c3_r = 0.05;
    let c3_g = 0.05;
    let c3_b = 0.23;

    let t1 = smoothstep(0.0, 0.22, h);
    let t2 = smoothstep(0.18, 0.50, h);
    let t3 = smoothstep(0.46, 0.96, h);

    let grad_r = mix(mix(mix(c0_r, c1_r, t1), c2_r, t2), c3_r, t3);
    let grad_g = mix(mix(mix(c0_g, c1_g, t1), c2_g, t2), c3_g, t3);
    let grad_b = mix(mix(mix(c0_b, c1_b, t1), c2_b, t2), c3_b, t3);

    // Dramatic static cumulus clouds backlit bright coral-crimson from the low sun
    let cw = warp_noise(x * 1.65 + 0.4, y * 1.25 - 0.15, 0.55, 4);
    let cd = fbm(x * 2.1 + cw * 0.45 + 1.2, y * 1.9 - cw * 0.35 + 0.6, 5);
    let cd_lit = fbm(x * 2.1 + cw * 0.45 + 1.2, y * 1.9 - cw * 0.35 + 0.50, 4);
    let cloud_mask = smoothstep(0.44, 0.72, cd) * smoothstep(-0.35, 0.18, y) * (1.0 - smoothstep(1.38, 1.78, y) * 0.45);
    let cloud_rim = clamp((cd - cd_lit) * 3.8 + 0.35, 0.0, 1.0) * (1.0 - smoothstep(0.32, 1.48, y) * 0.42);
    let cloud_r = mix(0.14, 0.98, cloud_rim);
    let cloud_g = mix(0.08, 0.36 + (1.0 - h) * 0.28, cloud_rim);
    let cloud_b = mix(0.30, 0.48 + (1.0 - h) * 0.12, cloud_rim);

    // Lower horizon haze glow peeking right behind the shrine terrace
    let sg_dy = (y + 0.58) * 3.6;
    let sun_glow = exp(-(sg_dy * sg_dy)) * (0.68 + 0.32 * exp(-x * x * 1.1));

    // Subtle crisp static stars near the midnight zenith
    let s_cell_x = floor(x * 46.0);
    let s_cell_y = floor(y * 46.0);
    let s_seed = noise(s_cell_x * 1.37 + 9.2, s_cell_y * 1.91 - 4.7);
    let s_dx = fract(x * 46.0) - 0.5;
    let s_dy = fract(y * 46.0) - 0.5;
    let s_dot = step(0.955, s_seed) * (1.0 - smoothstep(0.04, 0.18, sqrt(s_dx * s_dx + s_dy * s_dy))) * smoothstep(1.05, 1.48, y) * (1.0 - cloud_mask * 0.85);

    R = clamp(mix(grad_r, cloud_r, cloud_mask * 0.90) + sun_glow * 0.32 + s_dot * 0.92, 0.0, 1.0);
    G = clamp(mix(grad_g, cloud_g, cloud_mask * 0.88) + sun_glow * 0.28 + s_dot * 0.94, 0.0, 1.0);
    B = clamp(mix(grad_b, cloud_b, cloud_mask * 0.88) + sun_glow * 0.22 + s_dot * 1.0, 0.0, 1.0);
  }

  // Animated Layer 1: Soft backlit valley fog rolling behind the shrine stilts
  layer fog_back blend: normal opacity: 1.0 {
    let drift_a = t * fog_speed;
    let drift_b = t * fog_speed * 0.62;
    let band_y = y - fog_height;
    let height_env = (1.0 - smoothstep(-0.34, -0.02, band_y)) * smoothstep(-1.18, -0.62, band_y);
    let w_back = warp_noise(x * 1.45 - drift_a, band_y * 2.8 + 0.3, 0.65, 4);
    let plume = fbm(x * 2.15 - drift_b * 1.15 + w_back * 0.55, band_y * 3.8 + w_back * 0.35, 4);
    let wisp = smoothstep(0.28, 0.78, plume);
    let alpha_b = clamp(height_env * wisp * fog_density * 0.85, 0.0, 0.85);

    let tint_r = 0.94;
    let tint_g = 0.76;
    let tint_b = 0.82;
    R = mix(sky.r, tint_r, alpha_b);
    G = mix(sky.g, tint_g, alpha_b);
    B = mix(sky.b, tint_b, alpha_b);
  }

  // Strictly static voxel shrine, deepslate roof, lattice windows, and glowing lanterns
  layer shrine blend: normal mask: shrine_mask {
    let px = x + 0.01;
    let abs_px = abs(px);

    // Block-quantized Minecraft UV grid
    let bx = floor(px * 26.0);
    let by = floor(y * 26.0);
    let fx = fract(px * 26.0);
    let fy = fract(y * 26.0);
    let block_var = noise(bx * 0.83 + 3.1, by * 1.17 - 2.4) * 0.14 - 0.07;

    // 1. Roof & finial stone-brick material (deepslate charcoal + indigo sky rim)
    let eave_curl = pow(clamp(abs_px / 0.78, 0.0, 1.0), 3.0) * 0.085;
    let is_roof = step(0.45 + eave_curl * 0.9, y);
    let row_shift = mod(by, 2.0) * 0.5;
    let brick_fx = fract(px * 19.0 + row_shift);
    let brick_fy = fract(y * 22.0);
    let mortar = clamp(step(0.90, brick_fx) + step(brick_fx, 0.07) + step(0.88, brick_fy) + step(brick_fy, 0.08), 0.0, 1.0);
    let roof_shade = 0.23 + 0.18 * smoothstep(0.48, 0.98, y) + block_var;
    let roof_side_cool = 1.0 - step(0.0, px) * 0.22;
    let roof_eave_ao = smoothstep(0.46 + eave_curl, 0.56 + eave_curl, y) * 0.52 + 0.48;
    let roof_col_r = (roof_shade * roof_side_cool * 0.92 + (1.0 - mortar) * 0.06) * roof_eave_ao + 0.04;
    let roof_col_g = (roof_shade * roof_side_cool * 0.98 + (1.0 - mortar) * 0.07) * roof_eave_ao + 0.05;
    let roof_col_b = (roof_shade * roof_side_cool * 1.24 + (1.0 - mortar) * 0.09) * roof_eave_ao + 0.09;

    // 2. Timber eaves, corbels, deck & railings (warm spruce/oak planks)
    let wood_grain = sin(px * 140.0 + block_var * 8.0) * 0.03 + noise(px * 52.0, floor(y * 42.0) * 0.7) * 0.08;
    let plank_seam = step(0.89, fy) + step(0.92, fx);
    let under_eave_ao = smoothstep(0.32, 0.48, y);
    let wood_base_r = clamp(0.46 + wood_grain - plank_seam * 0.12 - under_eave_ao * 0.10, 0.12, 0.75);
    let wood_base_g = clamp(0.30 + wood_grain * 0.75 - plank_seam * 0.09 - under_eave_ao * 0.08, 0.08, 0.55);
    let wood_base_b = clamp(0.15 + wood_grain * 0.45 - plank_seam * 0.05 - under_eave_ao * 0.05, 0.04, 0.34);

    // Darker deck fascia & balusters along front ledge
    let is_deck = step(y, -0.16);
    let baluster = step(0.42, fract(px * 16.0)) * step(-0.30, y) * step(y, -0.18);
    let deck_r = wood_base_r * (0.72 + baluster * 0.34) * smoothstep(-0.74, -0.26, y);
    let deck_g = wood_base_g * (0.70 + baluster * 0.32) * smoothstep(-0.74, -0.26, y);
    let deck_b = wood_base_b * (0.68 + baluster * 0.28) * smoothstep(-0.74, -0.26, y);

    // 3. Crimson shrine walls (rich dark red painted wood)
    let is_wall = step(abs_px, 0.24) * step(-0.17, y) * step(y, 0.34);
    let wall_seam = step(0.90, fract(y * 28.0)) * 0.10;
    let wall_r = clamp(0.56 + block_var - wall_seam, 0.22, 0.78);
    let wall_g = clamp(0.13 + block_var * 0.35 - wall_seam * 0.5, 0.04, 0.28);
    let wall_b = clamp(0.11 + block_var * 0.30 - wall_seam * 0.5, 0.04, 0.24);

    // Front shrine door / red altar box below windows
    let is_door = step(abs(px - 0.01), 0.075) * step(-0.16, y) * step(y, 0.005);
    let door_frame = clamp(step(0.058, abs(px - 0.01)) + step(-0.018, y), 0.0, 1.0);
    let door_r = mix(0.42, 0.58, door_frame);
    let door_g = mix(0.09, 0.14, door_frame);
    let door_b = mix(0.08, 0.11, door_frame);

    // 4. Stacked glowing warm lattice windows (oak 4-pane grid)
    let win_x = step(abs(px - 0.01), 0.078);
    let win_lo = win_x * step(0.025, y) * step(y, 0.170);
    let win_hi = win_x * step(0.188, y) * step(y, 0.328);
    let in_win = clamp(win_lo + win_hi, 0.0, 1.0);
    let wy_lo = (y - 0.097) / 0.073;
    let wy_hi = (y - 0.258) / 0.070;
    let wy_rel = win_lo * wy_lo + win_hi * wy_hi;
    let wx_rel = (px - 0.01) / 0.078;
    let bar_v = step(abs(wx_rel), 0.14);
    let bar_h = step(abs(wy_rel), 0.16);
    let bar_edge = clamp(step(0.76, abs(wx_rel)) + step(0.76, abs(wy_rel)), 0.0, 1.0);
    let win_bar = clamp(bar_v + bar_h + bar_edge, 0.0, 1.0);
    let win_glow_r = mix(1.0, 0.62, win_bar);
    let win_glow_g = mix(0.95, 0.42, win_bar);
    let win_glow_b = mix(0.74, 0.21, win_bar);

    // 5. Fence cages (lighter warm spruce posts flanking crimson wall)
    let is_cage = step(0.23, abs_px) * step(abs_px, 0.48) * step(-0.17, y) * step(y, 0.34);
    let cage_r = clamp(0.74 + wood_grain - plank_seam * 0.10, 0.38, 0.90);
    let cage_g = clamp(0.51 + wood_grain * 0.72 - plank_seam * 0.08, 0.25, 0.68);
    let cage_b = clamp(0.28 + wood_grain * 0.42 - plank_seam * 0.05, 0.12, 0.42);

    // Combine base architectural materials
    let body_r = mix(mix(wood_base_r, wall_r, is_wall), cage_r, is_cage);
    let body_g = mix(mix(wood_base_g, wall_g, is_wall), cage_g, is_cage);
    let body_b = mix(mix(wood_base_b, wall_b, is_wall), cage_b, is_cage);

    let body2_r = mix(body_r, door_r, is_door);
    let body2_g = mix(body_g, door_g, is_door);
    let body2_b = mix(body_b, door_b, is_door);

    let body3_r = mix(body2_r, win_glow_r, in_win);
    let body3_g = mix(body2_g, win_glow_g, in_win);
    let body3_b = mix(body2_b, win_glow_b, in_win);

    let arch_r = mix(mix(body3_r, deck_r, is_deck), roof_col_r, is_roof);
    let arch_g = mix(mix(body3_g, deck_g, is_deck), roof_col_g, is_roof);
    let arch_b = mix(mix(body3_b, deck_b, is_deck), roof_col_b, is_roof);

    // 6. Three glowing lanterns (static bright amber-white cores + dark iron caps)
    let dl_lx = x - lantern_l.pos.x;
    let dl_ly = y - lantern_l.pos.y;
    let dl_l = sqrt(dl_lx * dl_lx + dl_ly * dl_ly);
    let dl_mx = x - lantern_m.pos.x;
    let dl_my = y - lantern_m.pos.y;
    let dl_m = sqrt(dl_mx * dl_mx + dl_my * dl_my);
    let dl_rx = x - lantern_r.pos.x;
    let dl_ry = y - lantern_r.pos.y;
    let dl_r = sqrt(dl_rx * dl_rx + dl_ry * dl_ry);

    let cap_l = step(abs(x - lantern_l.pos.x), 0.042) * step(abs(y - (lantern_l.pos.y + 0.040)), 0.015);
    let cap_m = step(abs(x - lantern_m.pos.x), 0.050) * step(abs(y - (lantern_m.pos.y + 0.048)), 0.017);
    let cap_r = step(abs(x - lantern_r.pos.x), 0.042) * step(abs(y - (lantern_r.pos.y + 0.040)), 0.015);
    let is_cap = clamp(cap_l + cap_m + cap_r, 0.0, 1.0);

    let core_l = step(abs(x - lantern_l.pos.x), 0.032) * step(abs(y - lantern_l.pos.y), 0.030);
    let core_m = step(abs(x - lantern_m.pos.x), 0.040) * step(abs(y - lantern_m.pos.y), 0.038);
    let core_r = step(abs(x - lantern_r.pos.x), 0.032) * step(abs(y - lantern_r.pos.y), 0.030);
    let is_core = clamp(core_l + core_m + core_r, 0.0, 1.0);

    // Warm golden light spill bounced from lanterns & windows onto nearby wood & walls
    let dw_x = px - 0.01;
    let dw_y = y - 0.17;
    let spill = exp(-dl_l * 7.5) * 0.42 + exp(-dl_m * 6.0) * 0.65 + exp(-dl_r * 7.5) * 0.42 + exp(-sqrt(dw_x * dw_x + dw_y * dw_y) * 5.2) * 0.30;

    let lit_r = clamp(arch_r + spill * 0.62, 0.0, 1.0);
    let lit_g = clamp(arch_g + spill * 0.36, 0.0, 1.0);
    let lit_b = clamp(arch_b + spill * 0.10, 0.0, 1.0);

    let fin_r = mix(mix(lit_r, 0.18, is_cap), 1.0, is_core);
    let fin_g = mix(mix(lit_g, 0.19, is_cap), 0.94, is_core);
    let fin_b = mix(mix(lit_b, 0.23, is_cap), 0.62, is_core);

    R = fin_r;
    G = fin_g;
    B = fin_b;
  }

  // Strictly static voxel hill, dirt ledges, grassy caps, wooden staircase & bamboo
  layer terrain blend: normal mask: hill_mask {
    let px_x = floor(x * 34.0);
    let px_y = floor(y * 34.0);
    let dirt_n = noise(px_x * 0.72 + 1.4, px_y * 0.88 - 3.2);
    let pebble = step(0.76, noise(px_x * 1.9 + 5.7, px_y * 1.7 + 2.3));
    let dirt_r = clamp(0.42 + dirt_n * 0.22 - pebble * 0.14, 0.16, 0.64);
    let dirt_g = clamp(0.24 + dirt_n * 0.14 - pebble * 0.09, 0.09, 0.42);
    let dirt_b = clamp(0.13 + dirt_n * 0.08 - pebble * 0.05, 0.05, 0.24);

    let step_idx = floor((x + 1.0) * 5.2);
    let ridge_y = -0.62 + 0.08 * sin(step_idx * 1.9 + 0.7) + 0.05 * cos(step_idx * 3.1) - step(0.45, x) * 0.07 + step(x, -0.58) * 0.14;
    let lip_0 = step(ridge_y - 0.085, y) * step(y, ridge_y + 0.11);
    let lip_1 = step(-0.92, y) * step(y, -0.80) * step(x, -0.18);
    let lip_2 = step(-1.24, y) * step(y, -1.12) * step(x, 0.22);
    let lip_3 = step(-1.54, y) * step(y, -1.42);
    let grass_m = clamp(lip_0 + lip_1 + lip_2 + lip_3, 0.0, 1.0);

    let g_noise = noise(px_x * 0.95 - 2.1, px_y * 0.95 + 4.3);
    let grass_r = clamp(0.25 + g_noise * 0.20, 0.12, 0.50);
    let grass_g = clamp(0.48 + g_noise * 0.28, 0.24, 0.78);
    let grass_b = clamp(0.14 + g_noise * 0.10, 0.07, 0.28);

    let ao_band = clamp(exp(-abs(y - (ridge_y - 0.095)) * 22.0) * 0.40 + exp(-abs(y + 0.93) * 24.0) * 0.35 * step(x, -0.18) + exp(-abs(y + 1.25) * 24.0) * 0.35 * step(x, 0.22) + exp(-abs(y + 1.55) * 24.0) * 0.35, 0.0, 0.55);
    let hill_r = mix(dirt_r, grass_r, grass_m) * (1.0 - ao_band);
    let hill_g = mix(dirt_g, grass_g, grass_m) * (1.0 - ao_band);
    let hill_b = mix(dirt_b, grass_b, grass_m) * (1.0 - ao_band);

    // Foreground diagonal wooden staircase (15 crisp alternating plank steps)
    let stair_prog = clamp((-0.16 - y) / 1.62, 0.0, 1.0);
    let stair_cx = 0.25 + stair_prog * 0.44;
    let stair_hw = 0.155 + stair_prog * 0.042;
    let is_stair = step(abs(x - stair_cx), stair_hw) * step(-1.78, y) * step(y, -0.15);
    let step_phase = fract(stair_prog * 14.5);
    let is_tread = step(0.38, step_phase);
    let edge_shadow = step(0.92, abs(x - stair_cx) / max(stair_hw, 0.001));
    let st_grain = sin((x - stair_cx) * 120.0 + floor(stair_prog * 14.5) * 3.1) * 0.03;
    let st_r = clamp((mix(0.30, 0.56, is_tread) + st_grain) * (1.0 - edge_shadow * 0.28), 0.12, 0.72);
    let st_g = clamp((mix(0.19, 0.38, is_tread) + st_grain * 0.7) * (1.0 - edge_shadow * 0.28), 0.08, 0.50);
    let st_b = clamp((mix(0.09, 0.19, is_tread) + st_grain * 0.4) * (1.0 - edge_shadow * 0.28), 0.04, 0.28);

    let stair_sh = step(-1.78, y) * step(y, -0.16) * exp(-max((stair_cx - stair_hw) - x, 0.0) * 14.0) * step(x, stair_cx - stair_hw) * 0.38;

    // Segmented green bamboo culms with crisp dark horizontal nodes
    let b1 = step(abs(x + 0.88), 0.022) * step(-1.78, y) * step(y, -0.34);
    let b2 = step(abs(x + 0.81), 0.017) * step(-1.45, y) * step(y, -0.38);
    let b3 = step(abs(x + 0.69), 0.022) * step(-1.78, y) * step(y, -0.52);
    let b4 = step(abs(x + 0.56), 0.016) * step(-1.28, y) * step(y, -0.58);
    let b5 = step(abs(x + 0.27), 0.020) * step(-1.12, y) * step(y, -0.44);
    let b6 = step(abs(x + 0.21), 0.014) * step(-0.98, y) * step(y, -0.52);
    let b7 = step(abs(x - 0.62), 0.016) * step(-0.88, y) * step(y, -0.38);
    let b8 = step(abs(x + 0.42), 0.019) * step(-1.78, y) * step(y, -1.04);
    let b9 = step(abs(x + 0.74), 0.020) * step(-1.78, y) * step(y, -1.10);
    let is_bamboo = clamp(b1 + b2 + b3 + b4 + b5 + b6 + b7 + b8 + b9, 0.0, 1.0);
    let b_joint = step(0.86, fract(y * 7.8));
    let b_shade = 0.72 + 0.28 * sin(x * 165.0);
    let bm_r = mix(0.28, 0.14, b_joint) * b_shade;
    let bm_g = mix(0.60, 0.34, b_joint) * b_shade;
    let bm_b = mix(0.14, 0.07, b_joint) * b_shade;

    let h_r = mix(hill_r * (1.0 - stair_sh), st_r, is_stair);
    let h_g = mix(hill_g * (1.0 - stair_sh), st_g, is_stair);
    let h_b = mix(hill_b * (1.0 - stair_sh), st_b, is_stair);

    R = mix(h_r, bm_r, is_bamboo);
    G = mix(h_g, bm_g, is_bamboo);
    B = mix(h_b, bm_b, is_bamboo);
  }

  // Animated Layer 2: Rolling foreground twilight fog drifting over hill & lower stairs
  layer fog_front blend: screen opacity: 0.92 {
    let f_drift1 = t * fog_speed;
    let f_drift2 = t * fog_speed * 1.48;
    let band_y = y - fog_height;

    // Strictly 0.0 everywhere above y = -0.08 + fog_height so sky, roof, windows & lanterns stay crisp & frozen
    let top_cut = 1.0 - smoothstep(-0.56, -0.08, band_y);
    let low_boost = smoothstep(-0.18, -1.45, band_y) * 0.55 + 0.45;

    let warp_f = warp_noise(x * 1.25 - f_drift1, band_y * 2.15 + 1.7, 0.72, 4);
    let billow_a = fbm(x * 1.75 - f_drift1 * 1.25 + warp_f * 0.65, band_y * 2.95 + warp_f * 0.30, 5);
    let billow_b = fbm(x * 2.85 - f_drift2 * 0.90 - warp_f * 0.40 + 4.3, band_y * 3.60 - 0.5, 4);

    let mist_shape = smoothstep(0.26, 0.76, billow_a * 0.64 + billow_b * 0.36);
    let mist_amt = clamp(top_cut * low_boost * mist_shape * fog_density, 0.0, 0.85);

    // Warm golden glow tinted into fog passing beneath the lanterns, lavender-rose elsewhere
    let wl_x = x - lantern_l.pos.x;
    let wl_y = y - (lantern_l.pos.y - 0.22);
    let wm_x = x - lantern_m.pos.x;
    let wm_y = y - (lantern_m.pos.y - 0.25);
    let wr_x = x - lantern_r.pos.x;
    let wr_y = y - (lantern_r.pos.y - 0.22);
    let lant_l_warm = exp(-sqrt(wl_x * wl_x + wl_y * wl_y) * 2.8);
    let lant_m_warm = exp(-sqrt(wm_x * wm_x + wm_y * wm_y) * 2.6);
    let lant_r_warm = exp(-sqrt(wr_x * wr_x + wr_y * wr_y) * 2.8);
    let warm_tint = clamp(lant_l_warm + lant_m_warm * 1.15 + lant_r_warm, 0.0, 1.0);

    let fog_r = mix(0.68, 0.98, warm_tint);
    let fog_g = mix(0.58, 0.76, warm_tint);
    let fog_b = mix(0.76, 0.54, warm_tint);

    R = fog_r * mist_amt;
    G = fog_g * mist_amt;
    B = fog_b * mist_amt;
  }
}

post {
  // Subtle static twilight vignette framing the shrine
  stage shrine_vignette blend {
    let vig = 1.0 - smoothstep(0.78, 1.95, sqrt(x * x * 0.92 + y * y * 0.55));
    out = clamp(in * (0.86 + 0.14 * vig), 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: mp4;
  name: "shrine-rolling-fog";
  clamp: true;
}`,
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

@post
stage room_echo blend {
  out=delay_echo(sig,0.21,0.34,0.24)
}
stage soft_lim blend {
  out=limiter(sig,0.9)
}

@render
out=curve fmt=svg clamp=off`,
  },
  {
    id: 'preset-msls-voronoi-noise',
    name: 'Voronoi & Warped Noise',
    filename: 'voronoi-noise.msls',
    variant: 'msls',
    domain: 'visual',
    isPreset: true,
    updatedAt: 0,
    code: `program VoronoiNoise "Voronoi & Warped Noise"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 1024x576;
    duration: 10.0;
  }

  define {
    param scale = 4.2 in [1.5, 10.0] step 0.1;
    param warp_amt = 0.65 in [0.0, 1.6] step 0.05;
    param jitter = 0.92 in [0.0, 1.0] step 0.02;
  }
}

// Note: post block is intentionally omitted here to demonstrate that post is optional.
process {
  res_x: 1024;
  res_y: 576;

  execute {
    let drift_x = t * 0.18;
    let drift_y = t * 0.11;

    let qx = perlin(x * 1.4 + drift_x, y * 1.4 - drift_y);
    let qy = simplex(x * 1.4 - drift_y, y * 1.4 + drift_x);

    let px = x * scale + qx * warp_amt;
    let py = y * scale + qy * warp_amt;

    let cell_f1 = voronoi(px, py, jitter);
    let cell_edge = voronoi_edge(px, py, jitter);
    let cell_id = voronoi_id(px, py, jitter);

    let vein = 1.0 - smoothstep(0.02, 0.14, cell_edge);
    let ridge = ridged(px * 0.45, py * 0.45, 4);
    let turb = turbulence(px * 0.35 + t * 0.1, py * 0.35, 3);
    let warp = warp_noise(x * 2.2 + qx * 0.25, y * 2.2 + qy * 0.25, warp_amt, 3);
    let grain = rand_range(-0.02, 0.02, x * 240.0, y * 240.0, 7.0);

    let base_hue = cell_id * 0.55 + warp * 0.32 + t * 0.03;
    let shade = (1.0 - smoothstep(0.05, 0.95, cell_f1)) * 0.72 + turb * 0.28;

    R = clamp(0.10 + shade * (0.35 + 0.55 * sin(base_hue * 6.283)) + vein * (0.65 + ridge * 0.35) + grain, 0.0, 1.0);
    G = clamp(0.14 + shade * (0.45 + 0.40 * sin(base_hue * 6.283 + 2.1)) + vein * 0.88 + grain, 0.0, 1.0);
    B = clamp(0.24 + shade * (0.58 + 0.35 * sin(base_hue * 6.283 + 4.2)) + vein * (0.95 + ridge * 0.2) + grain, 0.0, 1.0);
  }
}

render {
  mode: visual;
  format: png;
  name: "voronoi-noise";
  clamp: true;
}`,
  },
];
