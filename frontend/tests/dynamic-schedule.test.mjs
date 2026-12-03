import assert from 'node:assert/strict';
import {test} from 'node:test';
import {getClientBookingStartContext as context, canServiceUseClientStart as allows} from '../src/shared/dynamicSchedule.ts';

const date = '2026-10-27';
const appointment = (startTime, durationMinutes, serviceName = 'Serviço futuro') => ({
    id: startTime, date, startTime, durationMinutes, serviceName, status: 'confirmed',
});

for (const [duration, end, fits, exceeds] of [[90,510,30,90],[150,570,90,120],[180,600,60,90]]) {
    test(`anchor 07:00 permits ${duration} minutes; dynamic ending ${end} respects next anchor`, () => {
        const c = context(date, [appointment('07:00', duration)]);
        assert.equal(allows(420, duration, c), true);
        assert.ok(c.fixedStarts.includes(540));
        assert.ok(c.fixedStarts.includes(660));
        assert.ok(c.generatedStarts.includes(end));
        assert.equal(allows(end, fits, c), true);
        assert.equal(allows(end, exceeds, c), false);
    });
}

test('any service name generates endings, including a chain from dynamic starts', () => {
    for (const name of ['Normal', 'Esmaltação', 'Serviço futuro']) {
        const c = context(date, [appointment('09:00',30,name),appointment('09:30',60,name)]);
        assert.deepEqual(c.generatedStarts, [570,630]);
        assert.equal(allows(630,30,c),true);
        assert.equal(allows(630,60,c),false);
    }
});

test('invalid dynamic crossing cannot seed further endings; excluded booking cannot seed itself', () => {
    assert.deepEqual(context(date,[appointment('07:00',90),appointment('08:30',90)]).generatedStarts,[510]);
    assert.deepEqual(context(date,[appointment('07:00',90)],[],'07:00').generatedStarts,[]);
    assert.deepEqual(context(date,[{...appointment('07:00',90),status:'cancelled'}]).generatedStarts,[]);
});

test('effective overrides change classification and the next boundary', () => {
    const appointments = [appointment('07:00',90)];
    const add = {override_date:date,start_time:'08:30',is_available:true};
    assert.equal(allows(510,180,context(date,appointments,[add])),true);
    assert.equal(allows(510,30,context(date,appointments,[{...add,is_available:false}])),false);
    assert.equal(allows(510,150,context(date,appointments,[{override_date:date,start_time:'09:00',is_available:false}])),true);
});

test('repair occupation remains unchanged and no dynamic starts follow the final public anchor', () => {
    assert.ok(context(date,[appointment('09:00',20,'Reparo de Unha (Unitário)')]).generatedStarts.includes(570));
    assert.deepEqual(context(date,[appointment('19:00',90),appointment('20:30',30)]).generatedStarts,[]);
    assert.equal(allows(1230,30,context(date,[appointment('19:00',90)])),false);
});

test('sábado encerra os inícios públicos em 13:00', () => {
    const saturday = '2026-10-31';
    const c = context(saturday, [{...appointment('07:00', 90), date: saturday}]);
    assert.deepEqual(c.generatedStarts, [510]);
    assert.equal(c.allStarts.includes(810), false);
    assert.equal(c.allStarts.includes(840), false);
});

test('12:30 never appears for clients on any weekday, service duration, or public override', () => {
    const week = ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18'];
    for (const currentDate of week) {
        for (const duration of [20, 30, 60, 90, 120, 180]) {
            const source = {...appointment('11:00', duration), date: currentDate};
            const c = context(currentDate, [source]);
            assert.equal(c.generatedStarts.includes(750), false, `${currentDate}, duration ${duration}`);
            assert.equal(c.allStarts.includes(750), false, `${currentDate}, duration ${duration}`);
            assert.equal(allows(750, duration, c, 'Qualquer serviço'), false);
        }

        const lunchOverride = {override_date: currentDate, start_time: '12:30', is_available: true};
        const overridden = context(currentDate, [], [lunchOverride]);
        assert.equal(overridden.allStarts.includes(750), false, `${currentDate}, public override`);
        assert.equal(allows(750, 30, overridden), false);
    }
});

test('Tuesday 2027 lunch slot is suppressed while its other dynamic starts remain', () => {
    const tuesday = '2027-01-05';
    const c = context(tuesday, [
        {...appointment('10:30', 120), date: tuesday},
        {...appointment('13:30', 60), date: tuesday},
    ]);
    assert.equal(c.generatedStarts.includes(750), false);
    assert.equal(c.allStarts.includes(750), false);
    assert.ok(c.allStarts.includes(14 * 60 + 30));
    assert.ok(c.fixedStarts.includes(13 * 60 + 30));
    assert.equal(allows(13 * 60 + 30, 60, c, 'Alongamento'), true);
});
