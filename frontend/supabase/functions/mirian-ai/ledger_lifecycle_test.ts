import { isDefiniteNonBillableProviderRejection } from "../_shared/ledgerLifecycle.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("explicit provider request rejections can release a reservation", () => {
  for (const status of [400, 401, 403, 404, 413, 415, 422]) {
    if (!isDefiniteNonBillableProviderRejection(status)) {
      throw new Error(
        `Expected HTTP ${status} to be treated as an explicit rejection.`,
      );
    }
  }
});

denoTest.test("ambiguous, transient, quota, and server errors retain reservation", () => {
  for (const status of [0, 408, 425, 429, 500, 502, 503, 504]) {
    if (isDefiniteNonBillableProviderRejection(status)) {
      throw new Error(`HTTP ${status} must keep its full reservation.`);
    }
  }
});
