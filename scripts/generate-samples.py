#!/usr/bin/env python3
"""
Generates real, usable sample media files under public/samples/ and writes
src/library/sampleManifest.json with exact measured file metadata.
"""
import colorsys
import json
import math
import os
import random
import struct
import subprocess
import wave
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "samples")
MANIFEST_PATH = os.path.join(ROOT, "ide", "src", "library", "sampleManifest.json")


def ensure_dir(path: str) -> None:
    os.makedirs(path, exist_ok=True)


def write_png_rgb(path: str, width: int, height: int, rgb_bytes: bytes) -> None:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    stride = width * 3
    raw = bytearray((stride + 1) * height)
    for y in range(height):
        raw[y * (stride + 1)] = 0  # filter type None
        src = y * stride
        raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)] = rgb_bytes[src : src + stride]

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", idat))
        f.write(chunk(b"IEND", b""))


def write_svg_plot(
    path: str,
    title: str,
    formula: str,
    polylines: list[tuple[str, list[tuple[float, float]]]],
    width: int = 640,
    height: int = 420,
    x_range: tuple[float, float] = (-1.1, 1.1),
    y_range: tuple[float, float] = (-1.1, 1.1),
) -> None:
    pad_l, pad_r, pad_t, pad_b = 44, 24, 48, 36
    pw = width - pad_l - pad_r
    ph = height - pad_t - pad_b
    xmin, xmax = x_range
    ymin, ymax = y_range

    def sx(x: float) -> float:
        return pad_l + (x - xmin) / (xmax - xmin) * pw

    def sy(y: float) -> float:
        return pad_t + (ymax - y) / (ymax - ymin) * ph

    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">',
        f'  <rect width="{width}" height="{height}" fill="#0b0e14"/>',
        f'  <rect x="{pad_l}" y="{pad_t}" width="{pw}" height="{ph}" fill="#0f1520" stroke="#1f2837" stroke-width="1"/>',
    ]

    # Grid lines
    for i in range(1, 8):
        gx = pad_l + pw * i / 8
        lines.append(f'  <line x1="{gx:.1f}" y1="{pad_t}" x2="{gx:.1f}" y2="{pad_t + ph}" stroke="#172030" stroke-width="1"/>')
    for j in range(1, 6):
        gy = pad_t + ph * j / 6
        lines.append(f'  <line x1="{pad_l}" y1="{gy:.1f}" x2="{pad_l + pw}" y2="{gy:.1f}" stroke="#172030" stroke-width="1"/>')

    # Principal axes if within range
    if ymin <= 0 <= ymax:
        y0 = sy(0)
        lines.append(f'  <line x1="{pad_l}" y1="{y0:.1f}" x2="{pad_l + pw}" y2="{y0:.1f}" stroke="#334155" stroke-width="1.2"/>')
    if xmin <= 0 <= xmax:
        x0 = sx(0)
        lines.append(f'  <line x1="{x0:.1f}" y1="{pad_t}" x2="{x0:.1f}" y2="{pad_t + ph}" stroke="#334155" stroke-width="1.2"/>')

    # Curves
    for color, pts in polylines:
        d = " ".join(
            f'{"M" if idx == 0 else "L"}{sx(x):.2f},{sy(y):.2f}'
            for idx, (x, y) in enumerate(pts)
        )
        lines.append(
            f'  <path d="{d}" fill="none" stroke="{color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'
        )

    # Labels
    esc = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    lines.append(f'  <text x="{pad_l}" y="26" fill="#e2e8f0" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" font-weight="600">{esc(title)}</text>')
    lines.append(f'  <text x="{width - pad_r}" y="26" text-anchor="end" fill="#79c0ff" font-family="ui-monospace, monospace" font-size="11">{esc(formula)}</text>')
    lines.append(f'  <text x="{pad_l}" y="{height - 12}" fill="#64748b" font-family="ui-monospace, monospace" font-size="10">x: [{xmin:.2g}, {xmax:.2g}]</text>')
    lines.append(f'  <text x="{width - pad_r}" y="{height - 12}" text-anchor="end" fill="#64748b" font-family="ui-monospace, monospace" font-size="10">y: [{ymin:.2g}, {ymax:.2g}]</text>')
    lines.append("</svg>")

    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def write_wav_mono(path: str, samples: list[float], sample_rate: int = 44100) -> None:
    clamped = [max(-1.0, min(1.0, s)) for s in samples]
    pcm = struct.pack(f"<{len(clamped)}h", *(int(s * 32767) for s in clamped))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)


def encode_mp4(path: str, width: int, height: int, fps: int, frame_count: int, frame_fn) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "24",
        "-preset",
        "veryfast",
        "-movflags",
        "+faststart",
        "-an",
        path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    for idx in range(frame_count):
        t = idx / fps
        proc.stdin.write(frame_fn(idx, t, width, height))
    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"ffmpeg failed for {path} with exit code {ret}")


def build_curves() -> list[dict]:
    cdir = os.path.join(OUT_DIR, "curves")
    ensure_dir(cdir)
    entries = []

    def add_svg(fid, filename, name, description, formula, polylines, xr, yr):
        path = os.path.join(cdir, filename)
        write_svg_plot(path, name, formula, polylines, x_range=xr, y_range=yr)
        size = os.path.getsize(path)
        entries.append({
            "id": fid,
            "uri": f"sample:curves/{filename}",
            "name": name,
            "filename": filename,
            "category": "curves",
            "format": "SVG",
            "mimeType": "image/svg+xml",
            "publicUrl": f"/samples/curves/{filename}",
            "sizeBytes": size,
            "description": description,
            "metadata": f"SVG · 640×420 · {sum(len(p[1]) for p in polylines)} pts",
            "details": {"width": 640, "height": 420, "formula": formula, "points": sum(len(p[1]) for p in polylines)},
        })

    def add_csv(fid, filename, name, description, formula, headers, rows):
        path = os.path.join(cdir, filename)
        with open(path, "w", encoding="utf-8") as f:
            f.write(",".join(headers) + "\n")
            for r in rows:
                f.write(",".join(f"{v:.6f}" for v in r) + "\n")
        size = os.path.getsize(path)
        entries.append({
            "id": fid,
            "uri": f"sample:curves/{filename}",
            "name": name,
            "filename": filename,
            "category": "curves",
            "format": "CSV",
            "mimeType": "text/csv",
            "publicUrl": f"/samples/curves/{filename}",
            "sizeBytes": size,
            "description": description,
            "metadata": f"CSV · {len(rows)} rows · {len(headers)} cols",
            "details": {"rows": len(rows), "columns": headers, "formula": formula},
        })

    # 1. Sine & Cosine
    n = 240
    sine_pts = [(2 * math.pi * i / (n - 1), math.sin(2 * math.pi * i / (n - 1))) for i in range(n)]
    cos_pts = [(2 * math.pi * i / (n - 1), math.cos(2 * math.pi * i / (n - 1))) for i in range(n)]
    add_svg(
        "sine_wave",
        "sine-wave.svg",
        "Sine & Cosine Wave",
        "Reference harmonic waves over one full period [0, 2π].",
        "y = sin(x), cos(x)",
        [("#4991fa", sine_pts), ("#34d399", cos_pts)],
        (0, 2 * math.pi),
        (-1.25, 1.25),
    )

    # 2. Lissajous 3:2
    pts = [
        (math.sin(3 * (2 * math.pi * i / 360) + math.pi / 2), math.sin(2 * (2 * math.pi * i / 360)))
        for i in range(361)
    ]
    add_svg(
        "lissajous_3_2",
        "lissajous-3-2.svg",
        "Lissajous Figure (3:2)",
        "Closed harmonic phase trajectory with frequency ratio 3:2.",
        "x = sin(3s+π/2), y = sin(2s)",
        [("#79c0ff", pts)],
        (-1.2, 1.2),
        (-1.2, 1.2),
    )

    # 3. Archimedean spiral
    pts = []
    for i in range(401):
        th = 6 * math.pi * i / 400
        r = th / (6 * math.pi)
        pts.append((r * math.cos(th), r * math.sin(th)))
    add_svg(
        "archimedean_spiral",
        "archimedean-spiral.svg",
        "Archimedean Spiral",
        "Constant-pitch outward polar spiral across three full turns.",
        "r = θ / (6π)",
        [("#d2a8ff", pts)],
        (-1.15, 1.15),
        (-1.15, 1.15),
    )

    # 4. Rose curve k=5
    pts = []
    for i in range(361):
        th = math.pi * i / 360
        r = math.cos(5 * th)
        pts.append((r * math.cos(th), r * math.sin(th)))
    add_svg(
        "rose_curve_k5",
        "rose-curve-k5.svg",
        "Five-Petal Rose Curve",
        "Polar rhodonea curve with odd symmetry parameter k = 5.",
        "r = cos(5θ)",
        [("#f472b6", pts)],
        (-1.15, 1.15),
        (-1.15, 1.15),
    )

    # 5. Damped harmonic oscillator
    pts = []
    env_pos = []
    env_neg = []
    for i in range(321):
        t = 10.0 * i / 320
        env = math.exp(-0.32 * t)
        pts.append((t, env * math.cos(5.5 * t)))
        env_pos.append((t, env))
        env_neg.append((t, -env))
    add_svg(
        "damped_harmonic",
        "damped-harmonic.svg",
        "Damped Harmonic Oscillator",
        "Exponentially decaying cosine with upper and lower envelope bounds.",
        "y = e^(-0.32t) · cos(5.5t)",
        [("#475569", env_pos), ("#475569", env_neg), ("#f59e0b", pts)],
        (0, 10),
        (-1.15, 1.15),
    )

    # 6. Hyperbolic level curves (x^2 - y^2 = c)
    polylines = []
    for c_val, col in [(-0.6, "#38bdf8"), (-0.25, "#79c0ff"), (0.25, "#a78bfa"), (0.6, "#c084fc")]:
        branch1, branch2 = [], []
        if c_val > 0:
            for i in range(81):
                y = -1.0 + 2.0 * i / 80
                x = math.sqrt(y * y + c_val)
                if x <= 1.2:
                    branch1.append((x, y))
                    branch2.append((-x, y))
        else:
            for i in range(81):
                x = -1.0 + 2.0 * i / 80
                y = math.sqrt(x * x - c_val)
                if y <= 1.2:
                    branch1.append((x, y))
                    branch2.append((x, -y))
        if branch1:
            polylines.append((col, branch1))
        if branch2:
            polylines.append((col, branch2))
    add_svg(
        "hyperbolic_contours",
        "hyperbolic-contours.svg",
        "Hyperbolic Saddle Contours",
        "Level-set contours of the saddle surface z = x² − y².",
        "x² − y² = c",
        polylines,
        (-1.25, 1.25),
        (-1.25, 1.25),
    )

    # 7. Epitrochoid CSV dataset
    R, r, d = 5.0, 3.0, 4.0
    epi_rows = []
    for i in range(361):
        t = 6.0 * math.pi * i / 360
        x = ((R + r) * math.cos(t) - d * math.cos((R + r) / r * t)) / (R + r + d)
        y = ((R + r) * math.sin(t) - d * math.sin((R + r) / r * t)) / (R + r + d)
        epi_rows.append((t, x, y))
    add_csv(
        "epitrochoid_data",
        "epitrochoid-data.csv",
        "Epitrochoid Coordinates",
        "Normalized parametric (t, x, y) coordinates for an epitrochoid curve.",
        "R=5, r=3, d=4",
        ["t", "x", "y"],
        epi_rows,
    )

    # 8. Gaussian distribution CSV dataset
    gauss_rows = []
    inv_sqrt2pi = 1.0 / math.sqrt(2.0 * math.pi)
    for i in range(201):
        x = -4.0 + 8.0 * i / 200
        pdf = inv_sqrt2pi * math.exp(-0.5 * x * x)
        cdf = 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))
        gauss_rows.append((x, pdf, cdf))
    add_csv(
        "gaussian_bell_data",
        "gaussian-bell-data.csv",
        "Gaussian Bell Distribution",
        "Standard normal probability density (PDF) and cumulative distribution (CDF).",
        "φ(x), Φ(x)",
        ["x", "pdf", "cdf"],
        gauss_rows,
    )

    # 9. Normalized Sinc CSV dataset
    sinc_rows = []
    for i in range(241):
        x = -6.0 + 12.0 * i / 240
        y = 1.0 if abs(x) < 1e-9 else math.sin(math.pi * x) / (math.pi * x)
        sinc_rows.append((x, y))
    add_csv(
        "sinc_cardinal_data",
        "sinc-cardinal-data.csv",
        "Normalized Sinc Function",
        "Cardinal sine impulse-response curve over [-6, 6].",
        "sinc(x) = sin(πx)/(πx)",
        ["x", "y"],
        sinc_rows,
    )

    return entries


def build_images() -> list[dict]:
    idir = os.path.join(OUT_DIR, "images")
    ensure_dir(idir)
    entries = []

    def add_png(fid, filename, name, description, w, h, buf):
        path = os.path.join(idir, filename)
        write_png_rgb(path, w, h, bytes(buf))
        size = os.path.getsize(path)
        entries.append({
            "id": fid,
            "uri": f"sample:images/{filename}",
            "name": name,
            "filename": filename,
            "category": "images",
            "format": "PNG",
            "mimeType": "image/png",
            "publicUrl": f"/samples/images/{filename}",
            "sizeBytes": size,
            "description": description,
            "metadata": f"PNG · {w}×{h} · RGB",
            "details": {"width": w, "height": h, "channels": 3},
        })

    W = H = 512

    # 1. Calibration Checkerboard
    buf = bytearray(W * H * 3)
    o = 0
    for y in range(H):
        cy = (y * 8) // H
        for x in range(W):
            cx = (x * 8) // W
            v = 232 if (cx + cy) % 2 == 0 else 24
            buf[o] = v; buf[o+1] = v; buf[o+2] = v
            o += 3
    add_png("calibration_checker", "calibration-checker-512.png", "Calibration Checkerboard", "High-contrast 8×8 grid for spatial transform and UV verification.", W, H, buf)

    # 2. Radial Zone Plate
    buf = bytearray(W * H * 3)
    o = 0
    for y in range(H):
        ny = (y / (H - 1)) * 2.0 - 1.0
        for x in range(W):
            nx = (x / (W - 1)) * 2.0 - 1.0
            r2 = nx * nx + ny * ny
            v = int((0.5 + 0.5 * math.cos(r2 * 56.0)) * 255)
            buf[o] = v; buf[o+1] = v; buf[o+2] = v
            o += 3
    add_png("radial_zone_plate", "radial-zone-plate-512.png", "Radial Zone Plate", "Quadratic chirp ring chart for frequency response and aliasing tests.", W, H, buf)

    # 3. RGB Gradient Ramp
    buf = bytearray(W * H * 3)
    o = 0
    for y in range(H):
        g = int((1.0 - y / (H - 1)) * 255)
        for x in range(W):
            r = int((x / (W - 1)) * 255)
            b = int((0.5 + 0.5 * math.sin((x / W + y / H) * math.pi)) * 255)
            buf[o] = r; buf[o+1] = g; buf[o+2] = b
            o += 3
    add_png("rgb_gradient_ramp", "rgb-gradient-ramp-512.png", "RGB Gradient Ramp", "Smooth bilinear color ramp for bit-depth and interpolation checks.", W, H, buf)

    # 4. SMPTE-style color bars (512x384)
    bw, bh = 512, 384
    bars = [
        (235, 235, 235), (235, 235, 16), (16, 235, 235), (16, 235, 16),
        (235, 16, 235), (235, 16, 16), (16, 16, 235),
    ]
    buf = bytearray(bw * bh * 3)
    o = 0
    for y in range(bh):
        for x in range(bw):
            if y < int(bh * 0.72):
                col = bars[min(6, (x * 7) // bw)]
            elif y < int(bh * 0.84):
                step = (x * 8) // bw
                v = int(step / 7 * 255)
                col = (v, v, v)
            else:
                col = (int((x / (bw - 1)) * 255), int((1 - x / (bw - 1)) * 200), 120)
            buf[o], buf[o+1], buf[o+2] = col
            o += 3
    add_png("smpte_color_bars", "smpte-color-bars-512.png", "Color Bars & Gray Steps", "Broadcast-inspired 7-bar color chart with 8-step luminance ramp.", bw, bh, buf)

    # 5. Two-source wave interference
    buf = bytearray(W * H * 3)
    o = 0
    for y in range(H):
        ny = (y / (H - 1)) * 2.0 - 1.0
        for x in range(W):
            nx = (x / (W - 1)) * 2.0 - 1.0
            d1 = math.hypot(nx + 0.36, ny)
            d2 = math.hypot(nx - 0.36, ny)
            val = 0.5 + 0.25 * math.sin(d1 * 38.0) + 0.25 * math.sin(d2 * 38.0)
            buf[o] = int(max(0, min(255, val * 90 + 18)))
            buf[o+1] = int(max(0, min(255, val * 205 + 18)))
            buf[o+2] = int(max(0, min(255, (val ** 0.75) * 245)))
            o += 3
    add_png("concentric_interference", "concentric-interference-512.png", "Two-Source Wave Interference", "Constructive and destructive superposition of two radial sources.", W, H, buf)

    # 6. Mandelbrot fractal (384x384 for speed & compactness)
    fw = fh = 384
    buf = bytearray(fw * fh * 3)
    max_iter = 64
    o = 0
    for y in range(fh):
        ci = (y / (fh - 1)) * 2.4 - 1.2
        for x in range(fw):
            cr = (x / (fw - 1)) * 2.8 - 2.1
            zr = zi = 0.0
            it = 0
            while zr * zr + zi * zi <= 4.0 and it < max_iter:
                zr, zi = zr * zr - zi * zi + cr, 2.0 * zr * zi + ci
                it += 1
            if it == max_iter:
                buf[o] = 8; buf[o+1] = 12; buf[o+2] = 20
            else:
                t = it / max_iter
                buf[o] = int(255 * (0.1 + 0.9 * (t ** 0.6)))
                buf[o+1] = int(255 * (0.2 + 0.75 * math.sin(t * math.pi)))
                buf[o+2] = int(255 * (0.35 + 0.65 * (1.0 - t * 0.5)))
            o += 3
    add_png("mandelbrot_fractal", "mandelbrot-fractal-384.png", "Mandelbrot Escape Set", "64-iteration escape-time fractal in the complex plane.", fw, fh, buf)

    # 7. Seamless multi-octave value noise (256x256)
    nw = nh = 256
    rng = random.Random(42)
    def value_grid(period: int):
        return [[rng.random() for _ in range(period)] for _ in range(period)]
    octaves = [(value_grid(p), p, amp) for p, amp in [(4, 0.5), (8, 0.25), (16, 0.14), (32, 0.08), (64, 0.03)]]
    def smooth(u: float) -> float:
        return u * u * (3 - 2 * u)
    buf = bytearray(nw * nh * 3)
    o = 0
    for y in range(nh):
        fy = y / nh
        for x in range(nw):
            fx = x / nw
            acc = 0.0
            for grid, p, amp in octaves:
                gx = fx * p
                gy = fy * p
                x0 = int(gx) % p
                y0 = int(gy) % p
                x1 = (x0 + 1) % p
                y1 = (y0 + 1) % p
                tx = smooth(gx - int(gx))
                ty = smooth(gy - int(gy))
                a = grid[y0][x0] * (1 - tx) + grid[y0][x1] * tx
                b = grid[y1][x0] * (1 - tx) + grid[y1][x1] * tx
                acc += (a * (1 - ty) + b * ty) * amp
            v = int(max(0, min(255, acc * 255)))
            buf[o] = v; buf[o+1] = v; buf[o+2] = v
            o += 3
    add_png("seamless_fbm_noise", "seamless-fbm-noise-256.png", "Seamless FBM Noise", "Tileable 5-octave fractional Brownian motion grayscale texture.", nw, nh, buf)

    # 8. Polar HSV color wheel (384x384)
    cw = ch = 384
    buf = bytearray(cw * ch * 3)
    o = 0
    for y in range(ch):
        ny = (y / (ch - 1)) * 2.0 - 1.0
        for x in range(cw):
            nx = (x / (cw - 1)) * 2.0 - 1.0
            r = math.hypot(nx, ny)
            if r <= 0.94:
                h = (math.atan2(ny, nx) / (2 * math.pi)) % 1.0
                s = min(1.0, r / 0.94)
                rr, gg, bb = colorsys.hsv_to_rgb(h, s, 0.96)
                buf[o] = int(rr * 255); buf[o+1] = int(gg * 255); buf[o+2] = int(bb * 255)
            else:
                buf[o] = 11; buf[o+1] = 14; buf[o+2] = 20
            o += 3
    add_png("polar_hsv_wheel", "polar-hsv-wheel-384.png", "Polar HSV Color Wheel", "Hue-angle and radial-saturation reference wheel.", cw, ch, buf)

    return entries


def build_videos() -> list[dict]:
    vdir = os.path.join(OUT_DIR, "videos")
    ensure_dir(vdir)
    entries = []
    W = H = 256
    FPS = 24

    def add_video(fid, filename, name, description, frames, frame_fn):
        path = os.path.join(vdir, filename)
        encode_mp4(path, W, H, FPS, frames, frame_fn)
        size = os.path.getsize(path)
        dur = round(frames / FPS, 2)
        entries.append({
            "id": fid,
            "uri": f"sample:videos/{filename}",
            "name": name,
            "filename": filename,
            "category": "videos",
            "format": "MP4",
            "mimeType": "video/mp4",
            "publicUrl": f"/samples/videos/{filename}",
            "sizeBytes": size,
            "description": description,
            "metadata": f"MP4 · {W}×{H} · {FPS} fps · {dur:.1f}s",
            "details": {"width": W, "height": H, "fps": FPS, "frames": frames, "durationSec": dur},
        })

    # Precompute normalized grid for fast generation
    xs = [(x / (W - 1)) * 2.0 - 1.0 for x in range(W)]
    ys = [(y / (H - 1)) * 2.0 - 1.0 for y in range(H)]

    # 1. Travelling sine wave
    def wave_frame(idx, t, w, h):
        buf = bytearray(w * h * 3)
        phase = (idx / 60) * 2 * math.pi
        o = 0
        for ny in ys:
            for nx in xs:
                wv = 0.5 + 0.5 * math.sin(nx * 6.5 - phase + ny * 3.2)
                buf[o] = int(28 + wv * 185)
                buf[o+1] = int(68 + wv * 155)
                buf[o+2] = int(145 + (1 - wv) * 95)
                o += 3
        return bytes(buf)
    add_video("travelling_sine_wave", "travelling-sine-wave.mp4", "Travelling Sine Wave", "Seamless 60-frame diagonal wave interference loop.", 60, wave_frame)

    # 2. Expanding radial rings
    r_grid = [[math.hypot(nx, ny) for nx in xs] for ny in ys]
    def rings_frame(idx, t, w, h):
        buf = bytearray(w * h * 3)
        phase = (idx / 60) * 2 * math.pi
        o = 0
        for ry in r_grid:
            for r in ry:
                v = 0.5 + 0.5 * math.sin(r * 22.0 - phase * 2.0)
                fade = max(0.15, 1.0 - r * 0.55)
                val = v * fade
                buf[o] = int(val * 110 + 12)
                buf[o+1] = int(val * 215 + 16)
                buf[o+2] = int(val * 245 + 10)
                o += 3
        return bytes(buf)
    add_video("expanding_rings", "expanding-rings.mp4", "Expanding Radial Rings", "Concentric radial pulse loop for temporal analysis.", 60, rings_frame)

    # 3. Rotating HSV color wheel
    ang_grid = [[math.atan2(ny, nx) / (2 * math.pi) for nx in xs] for ny in ys]
    def wheel_frame(idx, t, w, h):
        buf = bytearray(w * h * 3)
        rot = idx / 60
        o = 0
        for y_i in range(h):
            ry = r_grid[y_i]
            ay = ang_grid[y_i]
            for x_i in range(w):
                r = ry[x_i]
                if r <= 0.88:
                    rr, gg, bb = colorsys.hsv_to_rgb((ay[x_i] + rot) % 1.0, min(1.0, r / 0.88), 0.94)
                    buf[o] = int(rr * 255); buf[o+1] = int(gg * 255); buf[o+2] = int(bb * 255)
                else:
                    buf[o] = 11; buf[o+1] = 14; buf[o+2] = 20
                o += 3
        return bytes(buf)
    add_video("color_wheel_sweep", "color-wheel-sweep.mp4", "Color Wheel Sweep", "Smoothly rotating full-spectrum HSV reference disc.", 60, wheel_frame)

    # 4. Rotating Lissajous trace
    def liss_frame(idx, t, w, h):
        buf = bytearray(w * h * 3)
        # Fill dark bg
        for i in range(0, w * h * 3, 3):
            buf[i] = 11; buf[i+1] = 14; buf[i+2] = 20
        delta = (idx / 72) * 2 * math.pi
        for s_i in range(420):
            s = (s_i / 420) * 2 * math.pi
            px = int((math.sin(3 * s + delta) * 0.78 * 0.5 + 0.5) * (w - 1))
            py = int((math.sin(2 * s) * 0.78 * 0.5 + 0.5) * (h - 1))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    qx, qy = px + dx, py + dy
                    if 0 <= qx < w and 0 <= qy < h:
                        o = (qy * w + qx) * 3
                        buf[o] = 92; buf[o+1] = 175; buf[o+2] = 250
        return bytes(buf)
    add_video("rotating_lissajous", "rotating-lissajous.mp4", "Rotating Lissajous Curve", "Phase-sweeping 3:2 Lissajous figure over 72 frames.", 72, liss_frame)

    # 5. Diagonal scrolling checker
    def scroll_frame(idx, t, w, h):
        buf = bytearray(w * h * 3)
        shift = int((idx / 48) * 64)
        o = 0
        for y in range(h):
            cy = ((y + shift) // 32)
            for x in range(w):
                cx = ((x + shift) // 32)
                v = 225 if (cx + cy) % 2 == 0 else 28
                buf[o] = v; buf[o+1] = v; buf[o+2] = v
                o += 3
        return bytes(buf)
    add_video("checker_scroll_test", "checker-scroll-test.mp4", "Motion Calibration Checker", "Constant-velocity diagonal scrolling checkerboard test.", 48, scroll_frame)

    return entries


def build_sounds() -> list[dict]:
    sdir = os.path.join(OUT_DIR, "sounds")
    ensure_dir(sdir)
    entries = []
    SR = 44100

    def add_wav(fid, filename, name, description, samples):
        path = os.path.join(sdir, filename)
        write_wav_mono(path, samples, SR)
        size = os.path.getsize(path)
        dur = round(len(samples) / SR, 2)
        entries.append({
            "id": fid,
            "uri": f"sample:sounds/{filename}",
            "name": name,
            "filename": filename,
            "category": "sounds",
            "format": "WAV",
            "mimeType": "audio/wav",
            "publicUrl": f"/samples/sounds/{filename}",
            "sizeBytes": size,
            "description": description,
            "metadata": f"WAV · 44.1 kHz · {dur:.1f}s",
            "details": {"sampleRate": SR, "channels": 1, "bitDepth": 16, "durationSec": dur, "samples": len(samples)},
        })

    # 1. Pure 440 Hz sine
    dur = 2.0
    n = int(SR * dur)
    add_wav(
        "sine_440hz",
        "sine-440hz-a4.wav",
        "440 Hz Sine Tone (A4)",
        "Pure reference sinusoid with smooth fade-in and fade-out envelope.",
        [math.sin(2 * math.pi * 440 * i / SR) * min(1.0, i / (SR * 0.03), (n - i) / (SR * 0.08)) * 0.55 for i in range(n)],
    )

    # 2. Logarithmic chirp 120 -> 2400 Hz
    dur = 2.5
    n = int(SR * dur)
    phase = 0.0
    buf = []
    for i in range(n):
        u = i / n
        f = 120.0 * (2400.0 / 120.0) ** u
        phase += 2 * math.pi * f / SR
        env = min(1.0, i / (SR * 0.02), (n - i) / (SR * 0.08))
        buf.append(math.sin(phase) * env * 0.5)
    add_wav("log_chirp", "log-chirp-120-2400hz.wav", "Log Frequency Sweep", "Exponential chirp spanning 120 Hz to 2400 Hz.", buf)

    # 3. C4-E4-G4 major triad
    dur = 2.5
    n = int(SR * dur)
    freqs = [261.63, 329.63, 392.00]
    buf = []
    for i in range(n):
        t = i / SR
        env = min(1.0, t / 0.12) * math.exp(-0.55 * t)
        s = sum(math.sin(2 * math.pi * f * t) + 0.25 * math.sin(4 * math.pi * f * t) for f in freqs) / (len(freqs) * 1.25)
        buf.append(s * env * 0.72)
    add_wav("major_triad", "major-triad-chord.wav", "C Major Triad Pad", "Harmonic C4–E4–G4 chord with gentle decay envelope.", buf)

    # 4. FM Bell
    dur = 2.0
    n = int(SR * dur)
    buf = []
    for i in range(n):
        t = i / SR
        mod = math.sin(2 * math.pi * 616.0 * t) * 2.8 * math.exp(-2.8 * t)
        env = math.exp(-1.9 * t) * min(1.0, t / 0.004)
        buf.append(math.sin(2 * math.pi * 440.0 * t + mod) * env * 0.6)
    add_wav("fm_bell", "fm-bell-synthesis.wav", "FM Metallic Bell", "Two-operator frequency-modulation bell synthesis hit.", buf)

    # 5. White noise burst
    dur = 1.5
    n = int(SR * dur)
    rng = random.Random(101)
    buf = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        raw = rng.uniform(-1.0, 1.0)
        lp = lp * 0.72 + raw * 0.28
        env = min(1.0, t / 0.04, (dur - t) / 0.12)
        buf.append(lp * env * 0.75)
    add_wav("shaped_noise", "shaped-noise-burst.wav", "Shaped Noise Burst", "Low-pass filtered pseudo-random noise calibration burst.", buf)

    # 6. Square-to-sawtooth harmonic progression
    dur = 2.0
    n = int(SR * dur)
    buf = []
    for i in range(n):
        t = i / SR
        u = i / n
        f = 220.0
        sq = sum(math.sin(2 * math.pi * f * k * t) / k for k in (1, 3, 5, 7))
        saw = sum(math.sin(2 * math.pi * f * k * t) / k for k in range(1, 8)) * 0.65
        env = min(1.0, t / 0.03, (dur - t) / 0.08)
        buf.append(((1 - u) * sq + u * saw) * env * 0.45)
    add_wav("harmonic_morph", "square-saw-morph.wav", "Square–Saw Harmonic Morph", "Additive Fourier crossfade from odd-harmonic square to sawtooth.", buf)

    # 7. Metronome pulse train 120 BPM
    dur = 2.0
    n = int(SR * dur)
    buf = []
    for i in range(n):
        t = i / SR
        beat_t = t % 0.5
        beat_idx = int(t / 0.5)
        click_f = 1320.0 if beat_idx == 0 else 880.0
        buf.append(math.sin(2 * math.pi * click_f * beat_t) * math.exp(-55.0 * beat_t) * 0.7)
    add_wav("metronome_120bpm", "metronome-pulse-120bpm.wav", "Metronome 120 BPM", "Four-beat rhythmic pulse train with accented downbeat.", buf)

    # 8. Sub-bass drop
    dur = 1.5
    n = int(SR * dur)
    phase = 0.0
    buf = []
    for i in range(n):
        t = i / SR
        f = 36.0 + 130.0 * math.exp(-4.2 * t)
        phase += 2 * math.pi * f / SR
        env = min(1.0, t / 0.008) * math.exp(-1.5 * t)
        buf.append(math.sin(phase) * env * 0.8)
    add_wav("sub_bass_drop", "sub-bass-drop.wav", "Sub-Bass Pitch Drop", "Exponential pitch-envelope sweep from 166 Hz down to 36 Hz.", buf)

    return entries


def main() -> None:
    ensure_dir(OUT_DIR)
    curves = build_curves()
    images = build_images()
    videos = build_videos()
    sounds = build_sounds()
    manifest = {
        "version": 1,
        "categories": {
            "curves": len(curves),
            "images": len(images),
            "videos": len(videos),
            "sounds": len(sounds),
        },
        "files": curves + images + videos + sounds,
    }
    ensure_dir(os.path.dirname(MANIFEST_PATH))
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    ts_manifest_path = os.path.join(os.path.dirname(MANIFEST_PATH), "sampleManifest.ts")
    with open(ts_manifest_path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated by scripts/generate-samples.py from actual files under public/samples/\n")
        f.write("export const SAMPLE_MANIFEST = ")
        json.dump(manifest, f, indent=2)
        f.write(" as const;\n")

    total_kb = sum(item["sizeBytes"] for item in manifest["files"]) / 1024
    print(f"Generated {len(manifest['files'])} real sample files ({total_kb:.1f} KB total):")
    for k, v in manifest["categories"].items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
