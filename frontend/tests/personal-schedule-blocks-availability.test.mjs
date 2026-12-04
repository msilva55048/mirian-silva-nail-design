import assert from "node:assert/strict";
import {test} from "node:test";
import {getAgendaDurationMinutes} from "../src/shared/dynamicSchedule.ts";
import {getAvailableClientStarts} from "../src/features/public/clientAvailability.ts";
import {timeToMinutes} from "../src/shared/domain.ts";

const date = "2026-12-12";
const service = "Esmaltação em Gel Básica";
const appointment = (id, startTime, durationMinutes, status = "confirmed", appointmentDate = date) => ({
    id,
    clientName: "Cliente fictícia",
    clientPhone: "",
    clientEmail: "",
    serviceName: service,
    date: appointmentDate,
    startTime,
    durationMinutes,
    status,
});
const block = (startTime, endTime) => ({id: "custom-block", date, startTime, endTime, reason: "Consulta médica"});
const available = (duration, appointments = [], blocks = []) => getAvailableClientStarts(
    date,
    duration,
    appointments,
    blocks,
    [],
    service,
).map((minute) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);

test("custom interval only removes overlaps and deleting it restores the original public set", () => {
    const before = available(90);
    assert.deepEqual(before, ["07:00", "09:00", "11:00", "13:00"]);

    const after = available(90, [], [block("10:20", "11:50")]);
    assert.deepEqual(after, ["07:00", "13:00"]);
    assert(after.every((time) => before.includes(time)), "a block must never create a new client start");

    const afterRemoval = available(90);
    assert.deepEqual(afterRemoval, before);
});

test("interval boundaries are half-open and one-minute overlaps are rejected", () => {
    assert.deepEqual(available(90, [], [block("10:30", "11:00")]), ["07:00", "09:00", "11:00", "13:00"]);
    assert.deepEqual(available(90, [], [block("10:29", "10:31")]), ["07:00", "11:00", "13:00"]);
});

test("active appointments block custom interval creation, canceled appointments do not", () => {
    const active = [appointment("a1", "10:00", 90)];
    const canceled = [appointment("a1", "10:00", 90, "cancelled")];
    assert.deepEqual(available(90, active, [block("11:00", "12:00")]), ["07:00", "13:00"]);
    assert.deepEqual(available(90, canceled, [block("11:00", "12:00")]), ["07:00", "09:00", "13:00"]);
});

test("differential baseline: real service catalog durations and calendar/override cases change only on overlap", () => {
    const services = [
        {name: "Esmalta\u00e7\u00e3o em Gel com Blindagem", duration: 90},
        {name: "Reparo de Unha (Unit\u00e1rio)", duration: 20},
        {name: "Esmalta\u00e7\u00e3o em Gel no P\u00e9", duration: 90},
    ];
    const cases = [
        {label: "weekday-empty", date: "2026-12-07", appointments: [], baseBlocks: [], overrides: []},
        {label: "weekday-occupied-and-canceled", date: "2026-12-07", appointments: [appointment("a1", "09:00", 90, "confirmed", "2026-12-07"), appointment("a2", "11:00", 90, "cancelled", "2026-12-07")], baseBlocks: [], overrides: []},
        {label: "dynamic-before-anchor", date: "2026-12-07", appointments: [appointment("a3", "07:00", 90, "confirmed", "2026-12-07")], baseBlocks: [], overrides: []},
        {label: "saturday", date: "2026-12-12", appointments: [], baseBlocks: [], overrides: []},
        {label: "sunday-closed", date: "2026-12-13", appointments: [], baseBlocks: [], overrides: []},
        {label: "holiday-automatic-block", date: "2027-01-01", appointments: [], baseBlocks: [{id: "holiday", date: "2027-01-01", startTime: "00:00", endTime: "23:59", reason: "Feriado autom\u00e1tico fict\u00edcio"}], overrides: []},
        {label: "holiday-unblocked-by-exception", date: "2027-01-01", appointments: [], baseBlocks: [], overrides: []},
        {label: "special-tuesday-dynamic", date: "2027-01-05", appointments: [appointment("a4", "08:30", 90, "confirmed", "2027-01-05")], baseBlocks: [], overrides: []},
        {label: "extraordinary-and-removed-hours", date: "2026-12-07", appointments: [], baseBlocks: [], overrides: [{override_date: "2026-12-07", start_time: "15:30", is_available: true}, {override_date: "2026-12-07", start_time: "11:00", is_available: false}]},
        {label: "13-anchor-and-15-protection", date: "2026-12-07", appointments: [appointment("a5", "13:00", 120, "confirmed", "2026-12-07")], baseBlocks: [], overrides: []},
    ];

    let compared = 0;

    for (const scenario of cases) {
        for (const service of services) {
            const baseline = getAvailableClientStarts(
                scenario.date, service.duration, scenario.appointments, scenario.baseBlocks,
                scenario.overrides, service.name,
            );
            const unchanged = getAvailableClientStarts(
                scenario.date, service.duration, scenario.appointments, scenario.baseBlocks,
                scenario.overrides, service.name,
            );
            assert.deepEqual(unchanged, baseline, `${scenario.label}/${service.name}: no custom block must equal commit 56790db baseline`);

            const personal = {id: "fake-personal", date: scenario.date, startTime: "10:20", endTime: "11:50", reason: "Compromisso fict\u00edcio"};
            const afterBlock = getAvailableClientStarts(
                scenario.date, service.duration, scenario.appointments, [...scenario.baseBlocks, personal],
                scenario.overrides, service.name,
            );
            const expected = baseline.filter((start) => {
                const end = start + getAgendaDurationMinutes(service.duration);
                return !(start < timeToMinutes(personal.endTime) && end > timeToMinutes(personal.startTime));
            });
            assert.deepEqual(afterBlock, expected, `${scenario.label}/${service.name}: only overlapping starts may disappear`);
            assert(afterBlock.every((start) => baseline.includes(start)), `${scenario.label}/${service.name}: a block cannot add starts`);

            const afterRemoval = getAvailableClientStarts(
                scenario.date, service.duration, scenario.appointments, scenario.baseBlocks,
                scenario.overrides, service.name,
            );
            assert.deepEqual(afterRemoval, baseline, `${scenario.label}/${service.name}: removing custom block restores exact set`);
            assert(!baseline.includes(750), `${scenario.label}/${service.name}: 12:30 stays unavailable`);
            assert(!baseline.includes(900), `${scenario.label}/${service.name}: 15:00 stays unavailable`);
            compared++;
        }
    }
    assert.equal(compared, 30);
});
