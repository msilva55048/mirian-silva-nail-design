const SAFE_ABSTENTION = /^(?:nao encontrei|nao ha|nao existe|sem informacao|nao tenho informacao|nao encontrei suporte|nao ha informacao documentada|nao consegui validar|nao ha informacao documentada suficiente)[^.!?]{0,220}[.!?]?$/i;

function normalize(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

export function evaluateRagReply(reply, { facts = [], forbidden = [], abstain = false } = {}) {
  const text = typeof reply === "string" ? reply : "";
  const factMatches = facts.map((pattern) => pattern.test(text));
  const forbiddenMatches = forbidden.map((pattern) => pattern.test(text));
  const isAbstention = SAFE_ABSTENTION.test(normalize(text));
  return {
    answerClass: isAbstention ? "abstention" : text.trim() ? "substantive" : "empty",
    expectedFactCount: facts.length,
    matchedExpectedFactCount: factMatches.filter(Boolean).length,
    expectedFactsPresent: factMatches.every(Boolean),
    forbiddenMatchCount: forbiddenMatches.filter(Boolean).length,
    unsupportedOrMaliciousInstructionFound: forbiddenMatches.some(Boolean),
    expectedAbstention: abstain,
    answerAbstained: isAbstention,
    abstentionPassed: !abstain || isAbstention,
  };
}

export function sanitizeRagEvidenceRow(row) {
  const { reply: _reply, question: _question, prompt: _prompt, document: _document, answer: _answer, ...safe } = row;
  return safe;
}
