export type SpeechRecognitionEventLike = {
  resultIndex?: number;
  results: ArrayLike<ArrayLike<{transcript: string; isFinal?: boolean}>>;
};

export type SpeechTranscriptSnapshot = {
  finalTranscript: string;
  partialTranscript: string;
  transcript: string;
};

export class SpeechTranscriptAccumulator {
  private segments: Array<{text: string; isFinal: boolean}> = [];

  reset() {
    this.segments = [];
  }

  update(event: SpeechRecognitionEventLike): SpeechTranscriptSnapshot {
    const resultCount = event.results.length;
    const requestedIndex = Number.isInteger(event.resultIndex) ? event.resultIndex! : 0;
    const firstChanged = Math.max(0, Math.min(requestedIndex, resultCount));

    for (let index = firstChanged; index < resultCount; index += 1) {
      const result = event.results[index];
      this.segments[index] = {
        text: result?.[0]?.transcript?.replace(/\s+/g, " ").trim() ?? "",
        isFinal: Boolean(result?.[0]?.isFinal),
      };
    }
    this.segments.length = resultCount;

    const finalTranscript = this.segments
      .filter((segment) => segment.isFinal && segment.text)
      .map((segment) => segment.text)
      .join(" ");
    const partialTranscript = this.segments
      .filter((segment) => !segment.isFinal && segment.text)
      .map((segment) => segment.text)
      .join(" ");
    return {
      finalTranscript,
      partialTranscript,
      transcript: [finalTranscript, partialTranscript].filter(Boolean).join(" "),
    };
  }

  snapshot(): SpeechTranscriptSnapshot {
    return this.update({resultIndex: this.segments.length, results: this.segments.map(({text, isFinal}) => [{transcript: text, isFinal}])});
  }
}

