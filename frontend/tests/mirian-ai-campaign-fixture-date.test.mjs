import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {assertProviderFreeDailyLedgerUnchanged} from "../../scripts/mirian-ai-ledger-date-oracle.mjs";
import {assertInternalNeuronBudget} from "../../scripts/mirian-ai-internal-neuron-budget.mjs";
import {cancellationDeclineTranscript, contextualBookingPhrase, duplicateNameClarificationTranscript, selectAlternateAvailableStart} from "../../scripts/mirian-ai-contextual-campaign.mjs";

const fixtureRunner = await readFile(new URL("../../scripts/mirian-ai-local-fixture-e2e.mjs", import.meta.url), "utf8");
const confirmationRunner = await readFile(new URL("../../scripts/mirian-ai-context-confirmations-e2e.mjs",import.meta.url),"utf8");

test("contextual campaign fixtures derive tomorrow from São Paulo database time", () => {
  assert.match(fixtureRunner, /select \(timezone\('America\/Sao_Paulo',now\(\)\)::date \+ 1\)::text/);
  assert.match(fixtureRunner, /p_date:contextualDate/);
  assert.doesNotMatch(fixtureRunner, /2026-12-10|2026-12-11|11\/12\/2026/);
  assert.equal(contextualBookingPhrase("CTX-021",{date:"2026-12-12",time:"07:00"}),"Amanhã (12/12/2026) às 07:00.");
  assert.equal(contextualBookingPhrase("CTX-022",{date:"2027-01-02",time:"08:00"}),"Você pode amanhã (02/01/2027) às 08:00?");
  assert.throws(()=>contextualBookingPhrase("CTX-021",{date:"2026-12-12",time:"bad"}),/valid availability-oracle/);
});

test("cancellation decline campaign preserves the prior assistant confirmation exchange", () => {
  for (const id of ["CTX-031","CTX-032","CTX-033","CTX-034","CTX-035"]) {
    const transcript=cancellationDeclineTranscript(id,"Desisti.");
    assert.deepEqual(transcript.map(({role})=>role),["assistant","user"]);
    assert.match(transcript[0].content,/cancelamento ainda não foi executado/i);
    assert.equal(transcript[1].content,"Desisti.");
  }
  assert.equal(cancellationDeclineTranscript("CTX-030","Desisti."),null);
});

test("duplicate-name clarification campaign preserves assistant context before the follow-up", () => {
  for (const id of ["CTX-036","CTX-037","CTX-038","CTX-039","CTX-040"]) {
    const transcript=duplicateNameClarificationTranscript(id,"A primeira.");
    assert.deepEqual(transcript.map(({role})=>role),["assistant","user"]);
    assert.match(transcript[0].content,/mais de uma cliente fictícia/i);
    assert.match(transcript[0].content,/qual delas/i);
  }
  assert.equal(duplicateNameClarificationTranscript("CTX-041","A primeira."),null);
});

test("write confirmation fixtures use an independently available slot", () => {
  assert.equal(selectAlternateAvailableStart([{start_time:"09:00:00"},{start_time:"10:00:00"}],"09:00"),"10:00");
  assert.equal(selectAlternateAvailableStart([{start_time:"09:00:00"},{start_time:"10:00:00"}],"10:00"),"09:00");
  assert.equal(selectAlternateAvailableStart([{start_time:"09:00:00"}],"09:00"),null);
  assert.match(confirmationRunner,/list_admin_available_starts/);
});

test("provider-free ledger check accepts UTC rollover only when later-day usage stays zero", () => {
  assert.match(fixtureRunner, /'usageDate',days\.day::date::text/);
  assert.equal(assertProviderFreeDailyLedgerUnchanged({startDate:"2026-12-11",startTotal:1972,rows:[
    {usageDate:"2026-12-11",total:1972},{usageDate:"2026-12-12",total:0},
  ]}),true);
  assert.throws(()=>assertProviderFreeDailyLedgerUnchanged({startDate:"2026-12-11",startTotal:1972,rows:[
    {usageDate:"2026-12-11",total:1972},{usageDate:"2026-12-12",total:1},
  ]}),/crossing a UTC date boundary/);
});

test("provider campaigns use only the internal ledger budget and refuse open reservations", () => {
  assert.equal(assertInternalNeuronBudget({dailyUsed:774,openReservations:0}),6226);
  assert.throws(()=>assertInternalNeuronBudget({dailyUsed:7001,openReservations:0}),/budget exhausted/);
  assert.throws(()=>assertInternalNeuronBudget({dailyUsed:774,openReservations:1}),/open reservations/);
});
