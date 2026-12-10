import {transientInfrastructureStatus} from "../_shared/infrastructureFailure.ts";

const denoTest = (globalThis as typeof globalThis & {Deno:{test(name:string,test:()=>void):void}}).Deno;

denoTest.test("database and runtime deadlines map to 504 without exposing the error", () => {
  for (const error of [
    Object.assign(new Error("deadline exceeded"), {name:"TimeoutError"}),
    Object.assign(new Error("operation aborted"), {name:"AbortError"}),
    Object.assign(new Error("canceling statement due to statement timeout"), {code:"57014"}),
  ]) {
    if (transientInfrastructureStatus(error) !== 504) throw new Error("Timeout was not classified as 504.");
  }
});

denoTest.test("connection and fetch failures map to 503, while business errors keep their normal path", () => {
  const connection = Object.assign(new Error("connect ECONNREFUSED"), {code:"ECONNREFUSED"});
  const fetch = Object.assign(new TypeError("fetch failed"), {cause:{code:"ECONNRESET"}});
  if (transientInfrastructureStatus(connection) !== 503 || transientInfrastructureStatus(fetch) !== 503) {
    throw new Error("A connection failure was not classified as 503.");
  }
  if (transientInfrastructureStatus(new Error("Cliente não encontrada.")) !== null) {
    throw new Error("A business error was misclassified as a transient infrastructure failure.");
  }
});
