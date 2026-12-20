import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyDevice,
  deviceImageUrl,
  displayNameFor,
  isSpiroBike,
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

test('T-prefixed names render as SPIRO EV BIKE', () => {
  // Any BLE device whose name begins with "T" displays as SPIRO EV BIKE.
  assert.equal(isSpiroBike('T1 Bike'), true);
  assert.equal(isSpiroBike('tracker'), true);   // literal T-rule wins
  assert.equal(isSpiroBike('watch'), false);
  assert.equal(isSpiroBike(null), false);
  assert.equal(classifyDevice('T1', null), 'spiro');
  assert.equal(classifyDevice('Tracker Ultra', null), 'spiro');  // T-rule precedes keyword match
  assert.equal(classifyDevice('tracker', null), 'spiro');
  assert.equal(deviceImageUrl('spiro'), 'devices/spiro-bike.png');
  assert.equal(displayNameFor('T1 Bike'), 'SPIRO EV BIKE');
  assert.equal(displayNameFor('TRAVELLER'), 'SPIRO EV BIKE');
  assert.equal(displayNameFor('watch'), 'watch');
  assert.equal(displayNameFor(null), 'Unknown');
});
