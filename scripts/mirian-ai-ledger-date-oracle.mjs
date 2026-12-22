import assert from "node:assert/strict";

export function assertProviderFreeDailyLedgerUnchanged({startDate,startTotal,rows}) {
  assert.match(startDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Number.isSafeInteger(startTotal)&&startTotal>=0);
  assert.ok(Array.isArray(rows)&&rows.length>0);
  assert.equal(rows[0].usageDate,startDate,"Daily ledger snapshot must include the campaign start date.");
  assert.equal(Number(rows[0].total),startTotal,"The start-date Neuron total changed during the provider-free campaign.");
  for(const row of rows.slice(1)) {
    assert.match(row.usageDate,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal(Number(row.total),0,"Provider-free campaign changed Neuron usage after crossing a UTC date boundary.");
  }
  return true;
}
