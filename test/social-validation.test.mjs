import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validateDisplayName, normalizeAccent, DEFAULT_PROFILE } from '../src/social/profile.ts';
import { validateMessage, MESSAGE_MAX_LEN } from '../src/social/messages.ts';
import { normalizeFriendRequest, friendHasAccess } from '../src/social/friends.ts';
import { presenceChannelName, isPresenceStatusVisible } from '../src/social/presence.ts';

test('validateDisplayName rejects empty', () => {
  assert.equal(validateDisplayName('').ok, false);
  assert.equal(validateDisplayName('   ').ok, false);
  assert.equal(validateDisplayName(123).ok, false);
});

test('validateDisplayName rejects > 30 and control chars, accepts normal', () => {
  assert.equal(validateDisplayName('a'.repeat(31)).ok, false);
  assert.equal(validateDisplayName('bad\u0001name').ok, false);
  const ok = validateDisplayName('  Alex  ');
  assert.equal(ok.ok, true);
  assert.equal(ok.value, 'Alex');
});

test('normalizeAccent rejects invalid, keeps valid lowercase', () => {
  assert.equal(normalizeAccent('not-a-color'), DEFAULT_PROFILE.accent);
  assert.equal(normalizeAccent('#AABBCC'), '#aabbcc');
  assert.equal(normalizeAccent('#6ee7ff'), '#6ee7ff');
});

test('validateMessage rejects empty / over-limit / non-string, accepts normal', () => {
  assert.equal(validateMessage('').ok, false);
  assert.equal(validateMessage('a'.repeat(MESSAGE_MAX_LEN + 1)).ok, false);
  assert.equal(validateMessage(null).ok, false);
  const ok = validateMessage('  hello  ');
  assert.equal(ok.ok, true);
  assert.equal(ok.value, 'hello');
});

test('normalizeFriendRequest rejects self-friend, normalizes shape', () => {
  assert.equal(normalizeFriendRequest('u1', 'u1').ok, false);
  const ok = normalizeFriendRequest('u1', 'u2');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { requester_id: 'u1', addressee_id: 'u2' });
});

test('friendHasAccess requires accepted friendship', () => {
  assert.equal(friendHasAccess([]), false);
  assert.equal(friendHasAccess(['pending']), false);
  assert.equal(friendHasAccess(['blocked']), false);
  assert.equal(friendHasAccess(['accepted']), true);
});

test('presence channel is scoped, visible status is allowlisted', () => {
  assert.equal(presenceChannelName('u1'), 'world:presence:u1');
  assert.equal(isPresenceStatusVisible('online'), true);
  assert.equal(isPresenceStatusVisible('idle'), false);
  assert.equal(isPresenceStatusVisible('offline'), false);
});
