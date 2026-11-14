import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getClientBookingStartContext, canServiceUseClientStart, getAgendaDurationMinutes} from '../src/shared/dynamicSchedule.ts';
import {getAvailableClientStarts} from '../src/features/public/clientAvailability.ts';
import {getConfiguredClientStartMinutes} from '../src/shared/domain.ts';
import {isUnavailableBookingError} from '../src/shared/bookingErrors.ts';

const date = '2026-12-08';
const override = (time, available = true, day = date) => ({override_date: day, start_time: time, is_available: available});
const appointment = (startTime, durationMinutes, day = date) => ({id: startTime, date: day, startTime, durationMinutes, status: 'confirmed'});

test('08/12: 13h for 90 minutes plus authorized 14h30 repair never generates 15h', () => {
    const appointments = [appointment('13:00', 90), appointment('14:30', 20)];
    const overrides = [override('14:30')];
    const context = getClientBookingStartContext(date, appointments, overrides);
    assert.equal(getAgendaDurationMinutes(20), 30);
    assert(context.fixedStarts.includes(870));
    assert(!context.allStarts.includes(900));
    assert(!context.generatedStarts.some(x => x > 780 && x < 1020));
    assert(!getAvailableClientStarts(date, 20, appointments, [], overrides, 'Reparo de Unha (Unitário)').includes(900));
    assert(canServiceUseClientStart(870, 20, context, 'Reparo de Unha (Unitário)'));
});
test('15h is forbidden even with a stale context or a manual override', () => {
    const overrides = [override('15:00')];
    assert(!getConfiguredClientStartMinutes(date, overrides).includes(900));
    assert(!canServiceUseClientStart(900, 20, {date, fixedStarts: [900], generatedStarts: [], allStarts: [900]}));
});
test('all four January Tuesdays retain the 15h30 anchor and dynamic morning times', () => {
    for (const day of ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26']) {
        const context = getClientBookingStartContext(day, [appointment('08:30', 20, day)]);
        assert.deepEqual(context.fixedStarts, [510, 630, 810, 930, 1050, 1170]);
        assert(context.generatedStarts.includes(540));
        assert(canServiceUseClientStart(930, 90, context));
        assert(canServiceUseClientStart(1170, 120, context));
        assert(!canServiceUseClientStart(1170, 121, context));
    }
});
test('manual exceptions, removals and other traditional anchors are preserved', () => {
    const context = getClientBookingStartContext(date, [], [override('14:30'), override('09:00', false)]);
    assert.deepEqual(context.fixedStarts, [420, 660, 780, 870, 1020, 1140]);
    assert(canServiceUseClientStart(870, 30, context));
    assert(!canServiceUseClientStart(870, 31, context));
    assert(!canServiceUseClientStart(1140, 121, context));
});
test('booking conflicts report unavailable time while connection errors remain distinct', () => {
    for (const error of [{code: '23P01'}, {message: 'Horário indisponível'}, {message: 'Serviço não permitido às 13:00'}]) assert(isUnavailableBookingError(error));
    assert(!isUnavailableBookingError(new Error('Failed to fetch')));
    assert(!isUnavailableBookingError(null));
});
