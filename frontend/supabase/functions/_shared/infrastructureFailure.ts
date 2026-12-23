type Failure = unknown;

function details(error: Failure) {
  if (error instanceof Error) {
    const record = error as Error & {code?: unknown; cause?: unknown};
    const cause = record.cause && typeof record.cause === "object"
      ? record.cause as {code?: unknown; name?: unknown}
      : null;
    return {
      name: error.name,
      message: error.message,
      code: typeof record.code === "string" ? record.code : typeof cause?.code === "string" ? cause.code : "",
      causeName: typeof cause?.name === "string" ? cause.name : "",
    };
  }
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    return {
      name: typeof record.name === "string" ? record.name : "",
      message: typeof record.message === "string" ? record.message : "",
      code: typeof record.code === "string" ? record.code : "",
      causeName: "",
    };
  }
  return {name:"",message:typeof error === "string" ? error : "",code:"",causeName:""};
}

/** Maps confirmed transport/deadline failures to retryable HTTP statuses without exposing internals. */
export function transientInfrastructureStatus(error: Failure): 503 | 504 | null {
  const value = details(error);
  const timeout = /^(?:TimeoutError|AbortError)$/.test(value.name) ||
    /^(?:ETIMEDOUT|ESOCKETTIMEDOUT|57014|command-timeout)$/i.test(value.code) ||
    /(?:timed?\s*out|deadline exceeded|statement timeout|canceling statement due to statement timeout)/i.test(value.message);
  if (timeout) return 504;
  const transport = /^(?:ECONNRESET|ECONNREFUSED|ECONNABORTED|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|ECONNFAIL)$/i.test(value.code) ||
    /^(?:TypeError|FetchError|NetworkError)$/.test(value.name) &&
      /(?:fetch failed|network|connection|socket|connect|dns)/i.test(value.message) ||
    /(?:connection (?:refused|reset|closed|terminated)|socket hang up|network is unreachable|could not connect to server)/i.test(value.message);
  return transport ? 503 : null;
}
