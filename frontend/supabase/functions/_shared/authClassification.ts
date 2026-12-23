type AuthValidationError = {
  name?: string;
  status?: number;
} | null;

export function classifyUserValidationFailure(error: AuthValidationError) {
  const status = Number(error?.status ?? 0);
  if (error && (status === 0 || status >= 500 || error.name === "AuthRetryableFetchError")) {
    return { kind: "communication" as const, httpStatus: 503 };
  }
  if (status === 403) {
    return { kind: "validation-unavailable" as const, httpStatus: 503 };
  }
  return { kind: "invalid-token" as const, httpStatus: 401 };
}

export function classifyAdminCheckFailure(error: AuthValidationError) {
  const status = Number(error?.status ?? 0);
  if (status === 401) return { kind: "invalid-token" as const, httpStatus: 401 };
  return { kind: "permission-check-unavailable" as const, httpStatus: 503 };
}
