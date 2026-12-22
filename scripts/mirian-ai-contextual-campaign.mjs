export function contextualBookingPhrase(id, slot) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(slot?.date ?? "") || !/^\d{2}:\d{2}$/.test(slot?.time ?? "")) {
    throw new Error(`${id} requires a valid availability-oracle date and time.`);
  }
  const [, year, month, day] = slot.date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = `${day}/${month}/${year}`;
  const templates = {
    "CTX-021": `Amanhã (${date}) às ${slot.time}.`,
    "CTX-022": `Você pode amanhã (${date}) às ${slot.time}?`,
    "CTX-023": `Por favor, amanhã (${date}) às ${slot.time}.`,
    "CTX-024": `Poderia amanhã (${date}) às ${slot.time}?`,
    "CTX-025": `Amanhã (${date}) às ${slot.time}.`,
  };
  if (!templates[id]) throw new Error(`Unsupported contextual booking scenario ${id}.`);
  return templates[id];
}

export function cancellationDeclineTranscript(id, command) {
  if (!/^CTX-03[1-5]$/.test(id)) return null;
  return [
    { role: "assistant", content: "O cancelamento ainda não foi executado. Você pode confirmar ou desistir." },
    { role: "user", content: command },
  ];
}

export function duplicateNameClarificationTranscript(id, command) {
  if (!/^CTX-03[6-9]$/.test(id) && id !== "CTX-040") return null;
  return [
    { role: "assistant", content: "Há mais de uma cliente fictícia com nome semelhante. Qual delas você quer consultar?" },
    { role: "user", content: command },
  ];
}

export function selectAlternateAvailableStart(rows, currentTime) {
  if (!Array.isArray(rows)) return null;
  return rows.map((row) => String(row?.start_time ?? "").slice(0, 5))
    .find((time) => /^\d{2}:\d{2}$/.test(time) && time !== String(currentTime).slice(0, 5)) ?? null;
}
