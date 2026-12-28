import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_VIDEO_DEFAULT_HEIGHT,
  AUDIO_VIDEO_DEFAULT_WIDTH,
  DEFAULT_AUDIO_VIDEO_VISUALS,
  MAX_AUDIO_VIDEO_DURATION_SEC,
  computeTimelineTicks,
  countActiveAudioVisualLayers,
  createAudioVisualDefaultsFromPreview,
  formatAudioVideoBadge,
  toggleAudioVisualLayer,
} from '../ide/src/engine/audioVideoVisuals';
import {
  DEFAULT_RENDER_EXPORT_SETTINGS,
  packPlanarStereoAudioData,
} from '../ide/src/engine/mediaExport';

test('audio visual defaults match 16:9 HD and full-length duration cap', () => {
  assert.equal(AUDIO_VIDEO_DEFAULT_WIDTH, 1280);
  assert.equal(AUDIO_VIDEO_DEFAULT_HEIGHT, 720);
  assert.ok(MAX_AUDIO_VIDEO_DURATION_SEC >= 600);
  assert.deepEqual(DEFAULT_RENDER_EXPORT_SETTINGS.audioVideoVisuals, DEFAULT_AUDIO_VIDEO_VISUALS);
  assert.equal(countActiveAudioVisualLayers(DEFAULT_AUDIO_VIDEO_VISUALS), 1);
});

test('toggleAudioVisualLayer combines layers and guards the last active layer', () => {
  let state = { ...DEFAULT_AUDIO_VIDEO_VISUALS };
  // Guard: waveform is the only active layer
  const blocked = toggleAudioVisualLayer(state, 'waveform');
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.next.waveform, true);

  // Enable spectrogram + fftSpectrum alongside waveform
  const r1 = toggleAudioVisualLayer(state, 'spectrogram');
  assert.equal(r1.blocked, false);
  state = r1.next;
  const r2 = toggleAudioVisualLayer(state, 'fftSpectrum');
  assert.equal(r2.blocked, false);
  state = r2.next;
  assert.equal(countActiveAudioVisualLayers(state), 3);

  // Now waveform can be disabled
  const r3 = toggleAudioVisualLayer(state, 'waveform');
  assert.equal(r3.blocked, false);
  assert.equal(r3.next.waveform, false);
  assert.equal(r3.next.spectrogram, true);
  assert.equal(r3.next.fftSpectrum, true);
});

test('createAudioVisualDefaultsFromPreview reflects preview mode', () => {
  const waveDefaults = createAudioVisualDefaultsFromPreview(false);
  assert.equal(waveDefaults.waveform, true);
  assert.equal(waveDefaults.spectrogram, false);
  assert.equal(waveDefaults.fftSpectrum, false);
  assert.equal(waveDefaults.playhead, true);
  assert.equal(waveDefaults.barRuler, true);
  assert.equal(waveDefaults.labels, true);

  const specDefaults = createAudioVisualDefaultsFromPreview(true);
  assert.equal(specDefaults.waveform, false);
  assert.equal(specDefaults.spectrogram, true);
  assert.equal(specDefaults.fftSpectrum, true);
});

test('formatAudioVideoBadge describes active layers and bypass state', () => {
  assert.equal(
    formatAudioVideoBadge({ ...DEFAULT_AUDIO_VIDEO_VISUALS, spectrogram: true, fftSpectrum: true }, true, false),
    'STFT + WAVE + FFT'
  );
  assert.equal(
    formatAudioVideoBadge({ ...DEFAULT_AUDIO_VIDEO_VISUALS }, true, true),
    'WAVE WET/DRY'
  );
  assert.equal(
    formatAudioVideoBadge({ ...DEFAULT_AUDIO_VIDEO_VISUALS }, false, true),
    'DRY · PP BYPASSED'
  );
});

test('computeTimelineTicks aligns to BPM bars and falls back to seconds', () => {
  // 120 BPM => 2s per bar => 8s is 4 exact bars
  const barTicks = computeTimelineTicks(8, 120);
  const labeledBars = barTicks.filter((t) => t.label.length > 0).map((t) => t.label);
  assert.deepEqual(labeledBars, ['B1', 'B2', 'B3', 'B4']);
  assert.ok(barTicks.some((t) => !t.isMajor)); // Beat subdivisions present for short loops

  // Long 64-bar track stays readable (<= 12 labeled bars)
  const longTicks = computeTimelineTicks(128, 120, 12);
  const longLabels = longTicks.filter((t) => t.label.length > 0);
  assert.ok(longLabels.length > 0 && longLabels.length <= 12);
  assert.equal(longLabels[0].label, 'B1');

  // Fallback seconds ticks when BPM is null
  const secTicks = computeTimelineTicks(10, null);
  assert.equal(secTicks[0].label, '0s');
  assert.ok(secTicks.every((t) => t.isMajor));
  assert.ok(secTicks.every((t) => t.frac >= 0 && t.frac <= 1));
});

test('packPlanarStereoAudioData outputs exact f32-planar layout', () => {
  const left = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  const right = new Float32Array([-0.1, -0.2, -0.3, -0.4]);
  const full = packPlanarStereoAudioData(left, right);
  assert.equal(full.length, 8);
  assert.deepEqual(Array.from(full.subarray(0, 4)).map((v) => Number(v.toFixed(2))), [0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(Array.from(full.subarray(4, 8)).map((v) => Number(v.toFixed(2))), [-0.1, -0.2, -0.3, -0.4]);

  const slice = packPlanarStereoAudioData(left, right, 1, 2);
  assert.equal(slice.length, 4);
  assert.deepEqual(Array.from(slice).map((v) => Number(v.toFixed(2))), [0.2, 0.3, -0.2, -0.3]);
});
