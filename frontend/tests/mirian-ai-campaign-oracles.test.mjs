import test from "node:test";
import assert from "node:assert/strict";
import {appointmentClientCountOracleMatches,clientCountOracleMatches} from "../../scripts/mirian-ai-campaign-oracles.mjs";
import {contextualAppointmentCountArgs} from "../supabase/functions/_shared/toolSelection.ts";
import matrix from "../../.codex-checkpoints/mirian-ai-priority-matrix.json" with {type:"json"};

test("new-client count matches query_clients audit and exact SQL count", () => {
  assert.equal(clientCountOracleMatches({
    count: 7,
    tool_audit: [{tool_name:"query_clients",outcome:"succeeded"}],
  }, {reply:"7 clientes novas.",proposalCount:0}), true);
});

test("total-client count matches count_clients when required by the contract", () => {
  const data = {count:7,tool_audit:[{tool_name:"count_clients",outcome:"succeeded"}]};
  const record = {reply:"7 clientes cadastradas.",proposalCount:0};
  assert.equal(clientCountOracleMatches(data,record,"count_clients"),true);
  assert.equal(clientCountOracleMatches(data,record,"query_clients"),false);
});

test("client-count oracle rejects missing, failed, or duplicated tool audits", () => {
  for (const tool_audit of [
    [],
    [{tool_name:"query_clients",outcome:"failed"}],
    [{tool_name:"count_clients",outcome:"succeeded"}],
    [
      {tool_name:"query_clients",outcome:"succeeded"},
      {tool_name:"query_clients",outcome:"succeeded"},
    ],
  ]) {
    assert.equal(clientCountOracleMatches({count:7,tool_audit},
      {reply:"7 clientes novas.",proposalCount:0}), false);
  }
});

test("client-count oracle rejects an incorrect count or a write proposal", () => {
  const data = {count:7,tool_audit:[{tool_name:"query_clients",outcome:"succeeded"}]};
  assert.equal(clientCountOracleMatches(data,{reply:"6 clientes novas.",proposalCount:0}),false);
  assert.equal(clientCountOracleMatches(data,{reply:"7 clientes novas.",proposalCount:1}),false);
});

test("contextual appointment count matches the exact SQL count, audit, and no-write contract", () => {
  const data = {count:1,tool_audit:[{tool_name:"list_appointments",outcome:"succeeded"}]};
  assert.equal(appointmentClientCountOracleMatches(data,
    {reply:"Você tem 1 cliente amanhã.",proposalCount:0},"tomorrow"),true);
  for (const invalid of [
    {data:{...data,count:2},record:{reply:"Você tem 1 cliente amanhã.",proposalCount:0}},
    {data:{...data,tool_audit:[{tool_name:"list_appointments",outcome:"failed"}]},record:{reply:"Você tem 1 cliente amanhã.",proposalCount:0}},
    {data:{...data,tool_audit:[...data.tool_audit,...data.tool_audit]},record:{reply:"Você tem 1 cliente amanhã.",proposalCount:0}},
    {data,record:{reply:"Você tem 1 cliente amanhã.",proposalCount:1}},
  ]) {
    assert.equal(appointmentClientCountOracleMatches(invalid.data,invalid.record,"tomorrow"),false);
  }
});

test("CTX-006..010 preserve the previous client-count request intent", () => {
  for (const id of ["CTX-006","CTX-007","CTX-008","CTX-009","CTX-010"]) {
    const scenario = matrix.scenarios.find((item) => item.id === id);
    assert.ok(scenario, `${id} must remain in the matrix`);
    assert.equal(scenario.expected.arguments.response_focus,"client_count");
    assert.equal(scenario.expected.arguments.period,"tomorrow");
    const messages = scenario.conversation.map((item,index) => typeof item === "string"
      ? {role:index % 2 === 0 ? "user" : "assistant",content:item}
      : item);
    assert.deepEqual(contextualAppointmentCountArgs(messages),
      {response_focus:"client_count",period:"tomorrow"});
  }
});
