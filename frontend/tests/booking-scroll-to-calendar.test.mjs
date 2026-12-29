import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const modal = readFileSync(new URL('../src/features/public/views/BookingModal.tsx', import.meta.url), 'utf8');

test('choosing a service takes the screen to the calendar below the services', () => {
  assert.match(modal, /calendarRef\.current\?\.scrollIntoView\(\{behavior: "smooth", block: "start"\}\)/);
  assert.match(modal, /ref=\{calendarRef\} className="booking-modal"/);
  assert.match(modal, /\[bookingStep, selectedService\]/);
  assert.doesNotMatch(modal, /scrollTo\(\{top: 0\}\)/);
});
