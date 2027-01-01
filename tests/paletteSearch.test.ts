import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePaletteMath,
  extractProgramSymbols,
  looksLikeMathExpr,
  parseLineJump,
  parsePaletteQuery,
} from '../ide/src/editor/paletteSearch';
import type { FbmslProgram } from '../languages/core/types';

test('parsePaletteQuery detects supported prefixes', () => {
  assert.deepEqual(parsePaletteQuery(''), { mode: 'all', term: '' });
  assert.deepEqual(parsePaletteQuery('  plasma'), { mode: 'all', term: 'plasma' });
  assert.deepEqual(parsePaletteQuery('~foo'), { mode: 'recents', term: 'foo' });
  assert.deepEqual(parsePaletteQuery('> format'), { mode: 'actions', term: 'format' });
  assert.deepEqual(parsePaletteQuery('#synth'), { mode: 'files', term: 'synth' });
  assert.deepEqual(parsePaletteQuery('@freq'), { mode: 'symbols', term: 'freq' });
  assert.deepEqual(parsePaletteQuery('?fbm'), { mode: 'docs', term: 'fbm' });
  assert.deepEqual(parsePaletteQuery(':42:8'), { mode: 'line', term: '42:8' });
  assert.deepEqual(parsePaletteQuery('=2+2'), { mode: 'math', term: '2+2' });
});

test('parseLineJump parses line and optional column with clamping', () => {
  assert.deepEqual(parseLineJump('12', 100), { line: 12, column: 1 });
  assert.deepEqual(parseLineJump('12:7', 100), { line: 12, column: 7 });
  assert.deepEqual(parseLineJump('999', 50), { line: 50, column: 1 });
  assert.equal(parseLineJump('0', 50), null);
  assert.equal(parseLineJump('abc', 50), null);
});

test('evaluatePaletteMath computes arithmetic, constants, and math functions safely', () => {
  assert.equal(evaluatePaletteMath('2 + 3 * 4')?.formatted, '14');
  assert.equal(evaluatePaletteMath('(2 + 3) * 4')?.formatted, '20');
  assert.equal(evaluatePaletteMath('2 ** 3 ** 2')?.formatted, '512');
  assert.equal(evaluatePaletteMath('0.1 + 0.2')?.formatted, '0.3');
  assert.equal(evaluatePaletteMath('440 * 2^(12/12)')?.formatted, '880');
  assert.equal(evaluatePaletteMath('sin(pi / 2)')?.formatted, '1');
  assert.equal(evaluatePaletteMath('clamp(12, 0, 10)')?.formatted, '10');
  assert.equal(evaluatePaletteMath('tau / 2')?.value.toFixed(6), Math.PI.toFixed(6));
  assert.equal(evaluatePaletteMath('1 / 0'), null);
  assert.equal(evaluatePaletteMath('window.alert(1)'), null);
  assert.equal(evaluatePaletteMath('hello world'), null);
});

test('looksLikeMathExpr ignores bare numbers and plain words', () => {
  assert.equal(looksLikeMathExpr('42'), false);
  assert.equal(looksLikeMathExpr('e'), false);
  assert.equal(looksLikeMathExpr('plasma'), false);
  assert.equal(looksLikeMathExpr('440 * 1.5'), true);
  assert.equal(looksLikeMathExpr('sin(pi/4)'), true);
});

test('extractProgramSymbols extracts params, functions, buffers, masks, layers, objects, and stages', () => {
  const span = (line: number) => ({ line, column: 1, offset: 0, length: 1 });
  const program = {
    variant: 'msls',
    name: 'Demo',
    title: 'Demo',
    init: {
      present: true,
      identity: {} as FbmslProgram['init']['identity'],
      plugins: [],
      samples: [],
      channels: [],
      variables: [],
      params: [{ name: 'freq', defaultValue: 6, min: 1, max: 20, step: 0.5, span: span(5) }],
      palettes: [{ name: 'sunset', stops: [], span: span(8) }],
    },
    dictionary: {
      present: true,
      objects: [{ name: 'sun', properties: {}, span: span(12) }],
    },
    process: {
      present: true,
      functions: [{ name: 'wave', params: ['x', 't'], body: {} as never, span: span(16) }],
      buffers: [{ name: 'trail', operations: [], span: span(20) }],
      masks: [{ name: 'rim', expr: {} as never, span: span(24) }],
      layers: [{ name: 'fg', blend: 'add', operations: [], span: span(28) }],
      operations: [],
    },
    post: {
      present: true,
      items: [{ kind: 'stage', name: 'bloom', span: span(35) }],
    },
    render: {} as FbmslProgram['render'],
  } as unknown as FbmslProgram;

  const symbols = extractProgramSymbols(program);
  assert.equal(symbols.length, 8);
  assert.deepEqual(
    symbols.map((s) => `${s.kind}:${s.name}@${s.line}`),
    [
      'param:freq@5',
      'palette:sunset@8',
      'object:sun@12',
      'fn:wave(x, t)@16',
      'buffer:trail@20',
      'mask:rim@24',
      'layer:fg@28',
      'stage:bloom@35',
    ]
  );
});
