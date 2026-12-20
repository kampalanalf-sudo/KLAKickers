import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyDevice,
  deviceImageUrl,
} from '../src/core/device-type.ts';

test('classifyDevice maps names to the closest rendered device class', () => {
  assert.equal(classifyDevice('Apple Watch', null), 'watch');
  assert.equal(classifyDevice('My smartwatch', null), 'watch');
  assert.equal(classifyDevice('AirPods Pro', null), 'earbuds');
  assert.equal(classifyDevice('JBL EarBuds', null), 'earbuds');
  assert.equal(classifyDevice('Fitbit', null), 'tracker');
  assert.equal(classifyDevice('Key fob', null), 'keyfob');
  assert.equal(classifyDevice('Doorbell Camera', null), 'camera');
  assert.equal(classifyDevice('Sony Home Speaker', null), 'speaker');
  assert.equal(classifyDevice('Google Pixel', null), 'phone');
});

test('classifyDevice is case-insensitive and falls back to generic', () => {
  assert.equal(classifyDevice('SMART WATCH', null), 'watch');
  assert.equal(classifyDevice('unnamed device', null), 'generic');
  assert.equal(classifyDevice(null, null), 'generic');
  assert.equal(classifyDevice('', null), 'generic');
});

test('classifyDevice does not leak "cam" as camera on generic words', () => {
  // "camera" keyword must be word-anchored enough that "Camper phone" does not match camera first.
  assert.equal(classifyDevice('Camper', null), 'generic');
});

test('deviceImageUrl produces the file path used by the sprite loader', () => {
  assert.equal(deviceImageUrl('avatar'), 'devices/avatar-human.png');
  assert.equal(deviceImageUrl('watch'), 'devices/watch.png');
  assert.equal(deviceImageUrl('earbuds'), 'devices/earbuds.png');
  assert.equal(deviceImageUrl('generic'), 'devices/generic.png');
});
