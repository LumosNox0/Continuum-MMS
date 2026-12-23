# Continuum Rust + wgpu GPU Renderer (Companion Crate)

This crate implements a WebGPU/WebGL-capable `wgpu` + `wasm-bindgen` fullscreen-triangle renderer matching Continuum's FBMSL uniform buffer contract (`meta`, `offsets`, `tone`).

> **Note:** Rust (`rustc` / `cargo` / `wasm-pack`) is not installed in this hosted build container, so the live app currently executes GPU-accelerated rendering directly through **WebGL2 (GLSL ES 3.00)** (`src/fbmsl/glslCompiler.ts` + `src/engine/gpuRenderer.ts`).

## Building Locally

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
wasm-pack build rust-renderer --target web --release
```

This emits `rust-renderer/pkg/` containing the compiled `.wasm` binary and TypeScript bindings for `WgpuFieldRenderer`.
