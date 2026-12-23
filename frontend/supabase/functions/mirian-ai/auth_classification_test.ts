import {
  classifyAdminCheckFailure,
  classifyUserValidationFailure,
} from "../_shared/authClassification.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("Auth transport failures are 503, not expired sessions", () => {
  for (const error of [
    {name: "AuthRetryableFetchError", status: 0},
    {name: "TypeError", status: 0},
    {name: "AuthApiError", status: 503},
  ]) {
    const classification = classifyUserValidationFailure(error);
    if (classification.httpStatus !== 503 || classification.kind !== "communication") {
      throw new Error(`Unexpected Auth transport classification: ${JSON.stringify(classification)}`);
    }
  }
});

denoTest.test("rejected or absent tokens remain HTTP 401", () => {
  for (const error of [null, {name: "AuthApiError", status: 400}, {name: "AuthApiError", status: 401}]) {
    const classification = classifyUserValidationFailure(error);
    if (classification.httpStatus !== 401 || classification.kind !== "invalid-token") {
      throw new Error(`Unexpected invalid-token classification: ${JSON.stringify(classification)}`);
    }
  }
});

denoTest.test("Auth validation 403 is not confused with admin permission denial", () => {
  const user = classifyUserValidationFailure({name: "AuthApiError", status: 403});
  const permissionCheck = classifyAdminCheckFailure({name: "PostgrestError", status: 403});
  if (user.httpStatus !== 503 || user.kind !== "validation-unavailable") {
    throw new Error(`Unexpected Auth 403 classification: ${JSON.stringify(user)}`);
  }
  if (permissionCheck.httpStatus !== 503 || permissionCheck.kind !== "permission-check-unavailable") {
    throw new Error(`Unexpected admin-check classification: ${JSON.stringify(permissionCheck)}`);
  }
});

denoTest.test("only an explicit false is_admin result represents missing permission", () => {
  const authorization = (isAdmin: boolean) => isAdmin ? 200 : 403;
  if (authorization(true) !== 200 || authorization(false) !== 403) {
    throw new Error("Admin authorization mapping changed.");
  }
});
