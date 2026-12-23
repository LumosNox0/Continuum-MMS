# Continuum-MMS

**Continuum-MMS** is an app-first creative coding studio for defining, analyzing, and synthesizing procedural visuals, audio signals, parametric curves, and combined audiovisual compositions using two isolated languages:

- **MSLS** (`.msls`) — Modular, block-structured standard syntax (`init`, `process`, `render`)
- **MSLC** (`.mslc`) — Concise, stage-ordered compact syntax (`@init`, `@process`, `@render`)

Both languages share one optimized mathematical IR, CPU register-slot executor, and GLSL ES 3.00 shader compiler while remaining strictly isolated as separate runtime language packs that can be installed independently.

## Features

- **VS Code–Style Workspace Explorer**: Hierarchical nested folders and files with inline create/rename, drag-and-drop moving (with cycle prevention), context menus, live filtering with auto-expanded ancestors, duplicate-to-workspace for built-in presets, safe in-app folder delete confirmation, and automatic migration from flat saved files.
- **Runtime-Detectable Language Packs**: `MSLS` and `MSLC` compile into discrete runtime packs (`pack.mjs` + standalone Node `cli.mjs` + `pack.json`) loaded dynamically at startup. If one pack is omitted during Windows Setup, the IDE launches cleanly and gracefully disables only that dialect.
- **Real-Time GPU Rendering & Exports**: WebGL2 shader compilation with dead-helper pruning, early-exit loops, LRU shader cache, and isolated offscreen GPU exports (`PNG`, `JPG`, `WEBP`, `SVG`, `MP4`, `WEBM`, `WAV`, `MP3`, `CSV`) with non-blocking progress notifications.
- **Windows MSI Installer (WiX v4)**: Automated GitHub Actions workflow (`.github/workflows/build-windows-msi.yml`) producing a WiX v4 MSI with a `WixUI_FeatureTree` custom setup dialog for:
  - **Continuum-MMS IDE** *(required)*
  - **MSLS Language Pack** *(optional, checked by default)*
  - **MSLC Language Pack** *(optional, checked by default)*
  - **Sample Media Library** *(optional, checked by default — installed into the app's `samples/` folder)*
- **Fullscreen Inspection & Studio Settings**: Auto-hiding scrim bar with timeline scrubbing, cursor-centered wheel zoom, GPU re-rendering for still/paused zoom & pan, and hovering Settings cog menu for themes, accents, and editor preferences.

## Project Structure

```text
continuum-mms/
├── ide/                  # Studio UI, Workspace Explorer, GPU/audio/export engines, platform adapters
├── languages/
│   ├── core/             # Platform-agnostic IR, lexer, optimizer, executor, GLSL compiler, pack registry
│   ├── msls/             # Isolated MSLS parser, serializer, runtime pack entry, and Node CLI
│   └── mslc/             # Isolated MSLC parser, serializer, runtime pack entry, and Node CLI
├── samples/              # Optional reference curves, images, sounds, and videos
├── installer/            # WiX v4 .wixproj, Package.wxs (FeatureTree), RTF license, and desktop launcher
├── rust-renderer/        # Companion Rust GPU renderer crate
├── scripts/              # Language pack bundler, MSI stager, and sample media generator
├── tests/                # Automated language, optimizer, workspace tree, pack, and installer tests
└── .github/workflows/    # build-windows-msi.yml CI workflow
```

## Getting Started

```bash
# Install dependencies
npm install

# Run development studio on port 3000
npm run dev

# Build standalone MSLS and MSLC runtime/CLI packs
npm run build:packs

# Type-check, run tests, build IDE, and compile language packs
npm run check

# Stage Windows MSI payload and generate WiX v4 component fragment
npm run stage:msi
```

## CLI Language Packs

Each compiled language pack includes a standalone Node.js CLI:

```bash
node dist-packs/languages/msls/cli.mjs check path/to/file.msls
node dist-packs/languages/mslc/cli.mjs glsl path/to/file.mslc
```

Supported commands: `check`, `ast`, `format`, `glsl`.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Starts the Vite dev server on port 3000 (serving `ide/`, `languages/`, and `samples/`) |
| `npm run build` | Builds the production IDE web bundle |
| `npm run build:packs` | Bundles standalone `MSLS` and `MSLC` runtime & CLI packs into `dist-packs/` |
| `npm run stage:msi` | Builds IDE + packs, stages `dist-msi/`, and generates `installer/GeneratedComponents.wxs` |
| `npm run lint` | Runs strict TypeScript type-checking (`tsc --noEmit`) |
| `npm test` | Runs the automated test suite |
| `npm run check` | Runs type-checking, tests, IDE build, and language pack build |

## License

MIT — see [LICENSE](LICENSE).
