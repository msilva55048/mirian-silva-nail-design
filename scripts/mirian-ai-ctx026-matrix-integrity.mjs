import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";

export function assertOnlyCtx026Changed(before, after) {
  assert.equal(after.length,before.length);
  const previous=new Map(before.map((item)=>[item.id,item]));
  const changed=after.filter((item)=>JSON.stringify(item)!==JSON.stringify(previous.get(item.id))).map((item)=>item.id);
  assert.deepEqual(changed,["CTX-026"],"Evidence persistence may update only the individually tested CTX-026 scenario.");
  return changed;
}

const mode=process.argv[2];
const snapshotPath=process.argv[3];
const invokedDirectly=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(invokedDirectly){
const matrixPath=".codex-checkpoints/mirian-ai-priority-matrix.json";
assert.ok(["snapshot","assert"].includes(mode)&&snapshotPath,"Usage: node ... snapshot|assert <snapshot-path>.");
const matrix=JSON.parse(await readFile(matrixPath,"utf8"));
if(mode==="snapshot"){
  await writeFile(snapshotPath,JSON.stringify(matrix.scenarios),{flag:"wx"});
  console.log(JSON.stringify({mode,total:matrix.scenarios.length}));
}else{
  const before=JSON.parse(await readFile(snapshotPath,"utf8"));
  const changed=assertOnlyCtx026Changed(before,matrix.scenarios);
  console.log(JSON.stringify({mode,total:matrix.scenarios.length,changedScenarioIds:changed}));
}
}
