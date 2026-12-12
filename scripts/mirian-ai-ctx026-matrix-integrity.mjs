import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";

export function assertOnlyEvidenceScenariosChanged(before, after, evidenceRows) {
  assert.equal(after.length,before.length);
  const previous=new Map(before.map((item)=>[item.id,item]));
  assert.equal(previous.size,before.length,"Snapshot contains duplicate scenario IDs.");
  assert.ok(evidenceRows.some((item)=>item.scenarioId==="CTX-026"),"The isolated CTX-026 evidence row is required.");
  const evidenceIds=new Set(after.filter((scenario)=>evidenceRows.some((row)=>row.scenarioId===scenario.id||(scenario.evidenceAliases??[]).includes(row.scenarioId))).map((scenario)=>scenario.id));
  const changed=after.filter((item)=>JSON.stringify(item)!==JSON.stringify(previous.get(item.id))).map((item)=>item.id);
  const unexpected=changed.filter((id)=>!evidenceIds.has(id));
  assert.deepEqual(unexpected,[],"Matrix persistence changed a scenario that has no matching independent evidence row.");
  return changed;
}

const mode=process.argv[2];
const snapshotPath=process.argv[3];
const evidencePath=process.argv[4];
const invokedDirectly=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(invokedDirectly){
const matrixPath=".codex-checkpoints/mirian-ai-priority-matrix.json";
assert.ok(["snapshot","assert"].includes(mode)&&snapshotPath&&(mode==="snapshot"||evidencePath),"Usage: node ... snapshot <snapshot-path> | assert <snapshot-path> <evidence-path>.");
const matrix=JSON.parse(await readFile(matrixPath,"utf8"));
if(mode==="snapshot"){
  await writeFile(snapshotPath,JSON.stringify(matrix.scenarios),{flag:"wx"});
  console.log(JSON.stringify({mode,total:matrix.scenarios.length}));
}else{
  const before=JSON.parse(await readFile(snapshotPath,"utf8"));
  const rows=(await readFile(evidencePath,"utf8")).split(/\r?\n/).filter(Boolean).map((line)=>JSON.parse(line));
  const changed=assertOnlyEvidenceScenariosChanged(before,matrix.scenarios,rows);
  console.log(JSON.stringify({mode,total:matrix.scenarios.length,changedScenarioIds:changed,evidenceScenarioIds:[...new Set(rows.map((row)=>row.scenarioId))]}));
}
}
