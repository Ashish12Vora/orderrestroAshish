import test from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, dayOf, storedZone, today } from './calendar.js';

// Business stamps (backup file names, day close, receipts) use the restaurant
// calendar, never the device's -- a phone carried across zones must not name
// the same day differently than the books do.

test('the restaurant day wins over the device day around midnight', () => {
  // The regional fixture's own scenario: device in Sao Paulo, restaurant in New York.
  const instant = new Date('2026-03-08T03:30:00Z');
  assert.equal(dayOf(instant, 'America/Sao_Paulo'), '2026-03-08');
  assert.equal(today(instant, 'America/New_York'), '2026-03-07');
  assert.equal(today(instant, 'Asia/Kolkata'), '2026-03-08'); // 09:00 IST
});

test('no zone falls back to the device calendar', () => {
  const instant = new Date('2026-03-08T03:30:00Z');
  assert.equal(today(instant), dayOf(instant, undefined));
});

test('an unknown zone falls back to UTC instead of throwing', () => {
  assert.equal(storedZone('Not/AZone'), 'UTC');
  assert.equal(today(new Date('2026-03-08T03:30:00Z'), 'Not/AZone'), '2026-03-08');
  assert.equal(today(new Date('2026-03-08T23:30:00Z'), 'Not/AZone'), '2026-03-08');
});

test('invalid instants are empty, not "NaN"', () => {
  assert.equal(dayOf('not-a-date', 'UTC'), '');
});

test('daysAgo counts restaurant days, across a DST change', () => {
  // 2026-03-08 is the US spring-forward day; subtracting days from the
  // restaurant midnight must not drift an hour into the wrong date.
  assert.equal(daysAgo(1, new Date('2026-03-09T12:00:00Z'), 'America/New_York'), '2026-03-08');
  assert.equal(daysAgo(2, new Date('2026-03-09T12:00:00Z'), 'America/New_York'), '2026-03-07');
  assert.equal(daysAgo(0, new Date('2026-03-09T12:00:00Z'), 'America/New_York'), '2026-03-09');
});
