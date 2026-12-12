import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  wrapDeg,
  bearingDeg,
  bearingTo,
  relativeBearing,
  forwardVector,
  cardinal,
  distance2D,
} from '../src/core/coordinate.ts';

test('wrapDeg normalizes to [0, 360)', () => {
  assert.equal(wrapDeg(0), 0);
  assert.equal(wrapDeg(370), 10);
  assert.equal(wrapDeg(-10), 350);
  assert.equal(wrapDeg(720), 0);
});

test('bearingDeg computes compass bearing from east/north components', () => {
  assert.equal(bearingDeg(1, 0), 90);   // due East
  assert.equal(bearingDeg(0, 1), 0);    // due North
  assert.equal(bearingDeg(0, -1), 180); // due South
  assert.equal(bearingDeg(-1, 0), 270); // due West
});

test('bearingTo handles world positions (north is -Z)', () => {
  // Device 3m East and 2m North of the phone
  const b = bearingTo(3, -2, 0, 0);
  assert.ok(Math.abs(b - 56.31) < 0.1, `expected ~56.31°, got ${b}`);
  // Device to the North
  assert.equal(bearingTo(0, -5, 0, 0), 0);
  // Device to the South
  assert.equal(bearingTo(0, 5, 0, 0), 180);
});

test('relativeBearing is wrapped to [-180, 180)', () => {
  assert.equal(relativeBearing(45, 30), 15);
  assert.equal(relativeBearing(10, 350), 20);
  assert.equal(relativeBearing(170, 10), 160);
  assert.equal(relativeBearing(5, 350), 15);
});

test('forwardVector matches heading convention', () => {
  const fwd0 = forwardVector(0);
  assert.ok(Math.abs(fwd0.x) < 1e-9 && Math.abs(fwd0.z - -1) < 1e-9, `N: ${fwd0.x},${fwd0.z}`);
  const fwd90 = forwardVector(90);
  assert.ok(Math.abs(fwd90.x - 1) < 1e-9 && Math.abs(fwd90.z) < 1e-9, `E: ${fwd90.x},${fwd90.z}`);
  const h = forwardVector(45);
  assert.ok(Math.abs(h.x - Math.sin(Math.PI / 4)) < 1e-12);
});

test('cardinal labels', () => {
  assert.equal(cardinal(0), 'N');
  assert.equal(cardinal(45), 'NE');
  assert.equal(cardinal(90), 'E');
  assert.equal(cardinal(135), 'SE');
  assert.equal(cardinal(180), 'S');
  assert.equal(cardinal(315), 'NW');
});

test('distance2D', () => {
  assert.equal(distance2D(0, 0, 3, 4), 5);
});
