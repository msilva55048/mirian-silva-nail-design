import assert from "node:assert/strict";
import test from "node:test";
import {SpeechTranscriptAccumulator} from "../src/features/shared/speechRecognitionTranscript.ts";

const event = (resultIndex, ...segments) => ({
  resultIndex,
  results: segments.map(([transcript, isFinal]) => [{transcript, isFinal}]),
});

test("accumulates consecutive pt-BR results, replaces interim text with final without duplication", () => {
  const transcript = new SpeechTranscriptAccumulator();
  assert.deepEqual(transcript.update(event(0, ["Agende para", false])), {
    finalTranscript: "", partialTranscript: "Agende para", transcript: "Agende para",
  });
  assert.deepEqual(transcript.update(event(0, ["Agende para", true], ["amanh�", false])), {
    finalTranscript: "Agende para", partialTranscript: "amanh�", transcript: "Agende para amanh�",
  });
  assert.deepEqual(transcript.update(event(1, ["Agende para", true], ["amanh� �s 11 horas", true])), {
    finalTranscript: "Agende para amanh� �s 11 horas", partialTranscript: "", transcript: "Agende para amanh� �s 11 horas",
  });
});

test("uses resultIndex to preserve unchanged segments and discard shortened interim tail", () => {
  const transcript = new SpeechTranscriptAccumulator();
  transcript.update(event(0, ["Quais s�o", true], ["os hor�rios", false], ["de amanh�", false]));
  assert.deepEqual(transcript.update(event(1, ["Quais s�o", true], ["os hor�rios dispon�veis", true])), {
    finalTranscript: "Quais s�o os hor�rios dispon�veis", partialTranscript: "", transcript: "Quais s�o os hor�rios dispon�veis",
  });
});

test("reset, empty results, and silence leave no stale or duplicated transcript", () => {
  const transcript = new SpeechTranscriptAccumulator();
  transcript.update(event(0, ["Consultar agenda", true]));
  assert.deepEqual(transcript.update({resultIndex: 0, results: []}), {
    finalTranscript: "", partialTranscript: "", transcript: "",
  });
  transcript.update(event(0, ["Consultar agenda", true]));
  transcript.reset();
  assert.deepEqual(transcript.snapshot(), {finalTranscript: "", partialTranscript: "", transcript: ""});
});

