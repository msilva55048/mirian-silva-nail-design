import assert from "node:assert/strict";

export const MIRIAN_AI_INTERNAL_NEURON_BUDGET = 7_000;

export function assertInternalNeuronBudget({dailyUsed,openReservations}, limit = MIRIAN_AI_INTERNAL_NEURON_BUDGET) {
  assert.ok(Number.isSafeInteger(dailyUsed) && dailyUsed >= 0, "Local daily Neuron ledger value is invalid.");
  assert.ok(Number.isSafeInteger(openReservations) && openReservations >= 0, "Local open reservation count is invalid.");
  assert.ok(Number.isSafeInteger(limit) && limit > 0, "Internal Neuron budget is invalid.");
  assert.equal(openReservations, 0, "Provider campaign must not start or continue with open reservations.");
  assert.ok(dailyUsed <= limit, "Internal daily Neuron budget exhausted; checkpoint before another provider call.");
  return limit - dailyUsed;
}
