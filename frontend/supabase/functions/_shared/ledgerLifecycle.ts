/**
 * Only an explicit provider request-rejection response is safe to release.
 * Timeouts, quota responses, network errors and 5xx remain indeterminate.
 */
export function isDefiniteNonBillableProviderRejection(status: number) {
  return [400, 401, 403, 404, 413, 415, 422].includes(status);
}
