export function renderMirianAiGithubSeed(source, {ids, fixture}) {
  if (!Array.isArray(ids) || ids.length !== 3 || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    throw new Error("Synthetic seed requires three valid local Auth UUIDs.");
  }
  if (!fixture || !Array.isArray(fixture.clientEmails) || fixture.clientEmails.length !== 2 ||
      !Array.isArray(fixture.clientNames) || fixture.clientNames.length !== 2 ||
      !Array.isArray(fixture.clientPhones) || fixture.clientPhones.length !== 2 ||
      !Array.isArray(fixture.appointmentIds) || fixture.appointmentIds.length !== 2) {
    throw new Error("Synthetic seed fixture is incomplete.");
  }
  const uuids = [...fixture.appointmentIds, fixture.notificationId, fixture.referralId, fixture.waitingListId, fixture.waitingRequestId];
  if (uuids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) throw new Error("Synthetic seed fixture contains an invalid UUID.");
  const safeText = [...fixture.clientEmails, ...fixture.clientNames, ...fixture.clientPhones, fixture.runId, fixture.serviceName, fixture.dedupeKey, fixture.referralCode];
  if (safeText.some((value) => typeof value !== "string" || !/^[A-Za-z0-9@._ -]+$/.test(value))) {
    throw new Error("Synthetic seed fixture contains unsafe SQL text.");
  }
  if (!Number.isSafeInteger(fixture.serviceId) || fixture.serviceId < 1) throw new Error("Synthetic seed fixture has an invalid service ID.");

  const values = {
    __ADMIN_AUTH_ID__: ids[0],
    __CLIENT_A_AUTH_ID__: ids[1],
    __CLIENT_B_AUTH_ID__: ids[2],
    __CLIENT_A_EMAIL__: fixture.clientEmails[0],
    __CLIENT_B_EMAIL__: fixture.clientEmails[1],
    __CLIENT_A_NAME__: fixture.clientNames[0],
    __CLIENT_B_NAME__: fixture.clientNames[1],
    __CLIENT_A_PHONE__: fixture.clientPhones[0],
    __CLIENT_B_PHONE__: fixture.clientPhones[1],
    __FIXTURE_RUN_ID__: fixture.runId,
    __FIXTURE_SERVICE_ID__: String(fixture.serviceId),
    __FIXTURE_SERVICE_NAME__: fixture.serviceName,
    __APPOINTMENT_ID_1__: fixture.appointmentIds[0],
    __APPOINTMENT_ID_2__: fixture.appointmentIds[1],
    __FINANCE_APPOINTMENT_ROW__: "",
    __CONTEXTUAL_CORRECTION_APPOINTMENT_ROW__: "",
    __CLIENT_DATA_QUALITY_PROFILE_SQL__: "",
    __NOTIFICATION_ID__: fixture.notificationId,
    __REFERRAL_ID__: fixture.referralId,
    __WAITING_LIST_ID__: fixture.waitingListId,
    __WAITING_REQUEST_ID__: fixture.waitingRequestId,
    __FIXTURE_DEDUPE_KEY__: fixture.dedupeKey,
    __FIXTURE_REFERRAL_CODE__: fixture.referralCode,
  };
  let seed = source;
  for (const [placeholder, value] of Object.entries(values)) seed = seed.replaceAll(placeholder, value);
  const unresolved = seed.match(/__[A-Z0-9_]+__/);
  if (unresolved) throw new Error(`Synthetic seed has an unresolved fixture marker: ${unresolved[0]}.`);
  if (!seed.includes("\\set ON_ERROR_STOP on")) throw new Error("Synthetic seed is missing its psql fail-fast directive.");
  seed = seed.replace("\\set ON_ERROR_STOP on", "\\set ON_ERROR_STOP on\nBEGIN;");
  return `${seed.trimEnd()}\nCOMMIT;\n`;
}
