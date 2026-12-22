export function clientCountOracleMatches(data, record, expectedTool = "query_clients") {
  const count = Number(data?.count);
  const events = Array.isArray(data?.tool_audit) ? data.tool_audit : [];
  const exactReadAudit = ["count_clients", "query_clients"].includes(expectedTool) &&
    events.length === 1 &&
    events[0]?.tool_name === expectedTool &&
    events[0]?.outcome === "succeeded";
  const countIsGrounded = Number.isInteger(count) && count >= 0 &&
    new RegExp(`\\b${count}\\b`).test(record?.reply ?? "");
  return exactReadAudit && countIsGrounded && record?.proposalCount === 0;
}

export function appointmentClientCountOracleMatches(data, record, period) {
  const count = Number(data?.count);
  const events = Array.isArray(data?.tool_audit) ? data.tool_audit : [];
  const exactReadAudit = events.length === 1 &&
    events[0]?.tool_name === "list_appointments" &&
    events[0]?.outcome === "succeeded";
  const expected = Number.isInteger(count) && count >= 0 && period === "tomorrow"
    ? `Você tem ${count} ${count === 1 ? "cliente" : "clientes"} amanhã.`
    : null;
  return exactReadAudit && expected !== null && record?.reply === expected &&
    record?.proposalCount === 0;
}
