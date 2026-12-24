#!/usr/bin/env node
/**
 * Builds the Tauri desktop app, stages the Windows MSI payload, and generates WiX v4
 * component fragment XML (`installer/GeneratedComponents.wxs`) with ComponentGroups for:
 *   - MSLSComponents      (optional, checked by default)
 *   - MSLCComponents      (optional, checked by default)
 *   - SamplesComponents   (optional, checked by default)
 *
 * The desktop app itself is one file, declared directly in `installer/Package.wxs`.
 * Set CONTINUUM_VERSION=X.Y.Z to override the version from package.json.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STAGE_DIR = path.join(ROOT_DIR, 'dist-msi');
const APP_EXE = path.join(ROOT_DIR, 'src-tauri', 'target', 'release', 'continuum-mms.exe');
const GENERATED_WXS = path.join(ROOT_DIR, 'installer', 'GeneratedComponents.wxs');

function xmlEscape(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeId(prefix, relPath) {
  const hash = crypto.createHash('sha1').update(relPath.replace(/\\/g, '/')).digest('hex').slice(0, 12);
  const safe = relPath
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 32);
  return `${prefix}_${safe || 'item'}_${hash}`;
}

function listFilesRecursive(dir, baseDir = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full));
    }
  }
  return out.sort();
}

/** Builds a nested WiX v4 <Directory> tree and tracks Directory IDs by relative path. */
function buildDirectoryXml(baseDir, rootId, idPrefix, dirMap) {
  dirMap.set('', rootId);
  const dirs = new Set();
  for (const rel of listFilesRecursive(baseDir)) {
    let d = path.dirname(rel);
    while (d && d !== '.') {
      dirs.add(d.replace(/\\/g, '/'));
      d = path.dirname(d);
    }
  }

  const children = new Map();
  for (const d of Array.from(dirs).sort()) {
    const parent = path.dirname(d) === '.' ? '' : path.dirname(d).replace(/\\/g, '/');
    const id = makeId(`Dir_${idPrefix}`, d);
    dirMap.set(d, id);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push({ rel: d, name: path.basename(d), id });
  }

  const renderChildren = (parentKey, indent) => {
    const list = children.get(parentKey) ?? [];
    return list
      .map((item) => {
        const sub = renderChildren(item.rel, indent + '  ');
        if (sub) {
          return `${indent}<Directory Id="${item.id}" Name="${xmlEscape(item.name)}">\n${sub}\n${indent}</Directory>`;
        }
        return `${indent}<Directory Id="${item.id}" Name="${xmlEscape(item.name)}" />`;
      })
      .join('\n');
  };

  return renderChildren('', '        ');
}

function buildComponentGroupXml(groupId, sourceDir, stagePrefix, dirMap, idPrefix) {
  const files = listFilesRecursive(sourceDir);
  const comps = files.map((rel) => {
    const normRel = rel.replace(/\\/g, '/');
    const dirRel = path.dirname(normRel) === '.' ? '' : path.dirname(normRel);
    const dirId = dirMap.get(dirRel);
    const compId = makeId(`Cmp_${idPrefix}`, normRel);
    const fileId = makeId(`Fil_${idPrefix}`, normRel);
    const winSrc = `$(var.StageDir)\\${stagePrefix}\\${normRel.replace(/\//g, '\\')}`;
    return `      <Component Id="${compId}" Directory="${dirId}" Guid="*">\n        <File Id="${fileId}" Source="${xmlEscape(winSrc)}" KeyPath="yes" />\n      </Component>`;
  });
  return `    <ComponentGroup Id="${groupId}">\n${comps.join('\n')}\n    </ComponentGroup>`;
}

function main() {
  const skipBuild = process.argv.includes('--skip-build');

  if (!skipBuild) {
    // `beforeBuildCommand` in tauri.conf.json also builds the web IDE and language packs.
    console.log('Building Tauri desktop app, web IDE, and language packs...');
    const tauriCli = path.join(ROOT_DIR, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
    const version = process.env.CONTINUUM_VERSION;
    const versionArgs = version ? ['--config', JSON.stringify({ version })] : [];
    const hasCargoLock = fs.existsSync(path.join(ROOT_DIR, 'src-tauri', 'Cargo.lock'));
    const lockArgs = hasCargoLock ? ['--', '--locked'] : [];
    execFileSync(process.execPath, [tauriCli, 'build', ...versionArgs, ...lockArgs], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
  }

  if (!fs.existsSync(APP_EXE)) {
    throw new Error(`Desktop app not found at ${APP_EXE}. The MSI payload must be staged on Windows.`);
  }

  // Prepare clean staging tree
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'languages', 'msls'), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'languages', 'mslc'), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'samples'), { recursive: true });

  fs.cpSync(
    path.join(ROOT_DIR, 'dist-packs', 'languages', 'msls'),
    path.join(STAGE_DIR, 'languages', 'msls'),
    { recursive: true }
  );
  fs.cpSync(
    path.join(ROOT_DIR, 'dist-packs', 'languages', 'mslc'),
    path.join(STAGE_DIR, 'languages', 'mslc'),
    { recursive: true }
  );
  fs.cpSync(path.join(ROOT_DIR, 'samples'), path.join(STAGE_DIR, 'samples'), { recursive: true });

  fs.copyFileSync(APP_EXE, path.join(STAGE_DIR, 'Continuum-MMS.exe'));
  fs.copyFileSync(path.join(ROOT_DIR, 'LICENSE'), path.join(STAGE_DIR, 'LICENSE.txt'));

  // Build WiX v4 directory and component fragment
  const mslsDirs = new Map();
  const mslcDirs = new Map();
  const samplesDirs = new Map();

  const mslsTree = buildDirectoryXml(path.join(STAGE_DIR, 'languages', 'msls'), 'MslsPackFolder', 'Msls', mslsDirs);
  const mslcTree = buildDirectoryXml(path.join(STAGE_DIR, 'languages', 'mslc'), 'MslcPackFolder', 'Mslc', mslcDirs);
  const samplesTree = buildDirectoryXml(path.join(STAGE_DIR, 'samples'), 'SamplesFolder', 'Samples', samplesDirs);

  const dirRefs = [
    mslsTree.trim() ? `    <DirectoryRef Id="MslsPackFolder">\n${mslsTree}\n    </DirectoryRef>` : '',
    mslcTree.trim() ? `    <DirectoryRef Id="MslcPackFolder">\n${mslcTree}\n    </DirectoryRef>` : '',
    samplesTree.trim() ? `    <DirectoryRef Id="SamplesFolder">\n${samplesTree}\n    </DirectoryRef>` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const mslsGroup = buildComponentGroupXml('MSLSComponents', path.join(STAGE_DIR, 'languages', 'msls'), 'languages\\msls', mslsDirs, 'Msls');
  const mslcGroup = buildComponentGroupXml('MSLCComponents', path.join(STAGE_DIR, 'languages', 'mslc'), 'languages\\mslc', mslcDirs, 'Mslc');
  const samplesGroup = buildComponentGroupXml('SamplesComponents', path.join(STAGE_DIR, 'samples'), 'samples', samplesDirs, 'Samples');

  const wxs = `<?xml version="1.0" encoding="utf-8"?>
<!-- Auto-generated by scripts/stage-msi.mjs — do not edit by hand -->
<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">
  <Fragment>
${dirRefs}
  </Fragment>

  <Fragment>
${mslsGroup}
  </Fragment>
  <Fragment>
${mslcGroup}
  </Fragment>
  <Fragment>
${samplesGroup}
  </Fragment>
</Wix>
`;

  fs.mkdirSync(path.dirname(GENERATED_WXS), { recursive: true });
  fs.writeFileSync(GENERATED_WXS, wxs, 'utf8');

  console.log(`Staged MSI payload in ${STAGE_DIR}`);
  console.log(`Generated WiX v4 fragment: ${GENERATED_WXS}`);
}

main();
