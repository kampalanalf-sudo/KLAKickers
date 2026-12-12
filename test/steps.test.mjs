import { test } from 'node:test';
import assert from 'node:assert/strict';

import { StepDetector } from '../src/core/steps.ts';

test('step detection fires on impacts and not on a steady plateau', () => {
  const d = new StepDetector(300, 0.35, 4);
  // plateau
  let steps = 0;
  for (let i = 0; i < 40; i++) {
    if (d.update(0.2, 1.0, 0.3, i * 20).step) steps++;
  }
  assert.equal(steps, 0, 'steady magnitude should not produce steps');

  // now inject spikes
  let spikes = 0;
  for (let i = 0; i < 8; i++) {
    if (d.update(0.4, 2.6, 0.5, 1000 + i * 700).step) spikes++;
  }
  assert.ok(spikes >= 2, `expected multiple steps from spikes, got ${spikes}`);
});

test('step detector respects the minimum inter-step interval', () => {
  const d = new StepDetector(350, 0.35, 4);
  let steps = 0;
  for (let i = 0; i < 20; i++) {
    const r = d.update(0.4, 2.6, 0.5, 1000 + i * 120);
    if (r.step) steps++;
  }
  assert.ok(steps <= 3, `expected sparse steps, got ${steps}`);
});

test('reset clears state', () => {
  const d = new StepDetector(300, 0.35, 4);
  d.update(0.4, 2.6, 0.5, 1000);
  const before = d.steps;
  d.reset();
  assert.equal(d.steps, 0);
});
