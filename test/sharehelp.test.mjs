// The help for sending a recipe: only what suits the device in hand (src/ui/device.ts, sharehelp.ts, sendhelp.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { cookie: '', documentElement: {}, querySelector: () => ({}) };
globalThis.location = { origin: 'https://popote.example', hostname: 'popote.example', hash: '' };
const { device } = await import('../src/ui/device.ts');
const { shareHelp, SHORTCUT } = await import('../src/ui/sharehelp.ts');
const { sendHelp } = await import('../src/ui/sendhelp.ts');

test('the device in hand; an iPad says it is a Mac', () => {
  const on = (userAgent, maxTouchPoints = 0) => device({ userAgent, maxTouchPoints });
  assert.equal(on('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), 'ios');
  assert.equal(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios');
  assert.equal(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'computer');
  assert.equal(on('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), 'android');
  assert.equal(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), 'computer');
});

test('the iOS shortcut is offered only once its link is set, and only there', () => {
  const link = 'https://www.icloud.com/shortcuts/abc';
  assert.equal(shareHelp('ios', { ...SHORTCUT, link: '' }), '');
  assert.ok(shareHelp('ios', { ...SHORTCUT, link }).includes(`href="${link}"`));
  assert.equal(shareHelp('computer', { ...SHORTCUT, link }), '');
  assert.ok(!shareHelp('android', { ...SHORTCUT, link }).includes(link));
  assert.ok(shareHelp('android').length > 0);
});

test('the bookmarklet is folded, with one way to install it', () => {
  const [computer, ios, android] = ['computer', 'ios', 'android'].map(d => sendHelp(d));
  for (const html of [computer, ios, android]) assert.match(html, /^<details class="send mt"><summary>/);
  assert.ok(computer.includes('id="sendLink"') && !computer.includes('id="sendCopy"'));
  assert.ok(ios.includes('id="sendCopy"') && !ios.includes('id="sendLink"'));
  assert.ok(!android.includes('id="send'));
});
