import { guardReasons, type GuardEvaluation } from "./guard";

export const services: Record<string, string> = { chatgpt: "ChatGPT", claude: "Claude", clio: "Clio", harvey: "Harvey" };

export function serviceFromHost(host: string): string {
  if (host === "chatgpt.com" || host.endsWith(".chatgpt.com")) return "chatgpt";
  if (host === "claude.ai") return "claude";
  if (host === "clio.com" || host.endsWith(".clio.com")) return "clio";
  if (host === "harvey.ai" || host.endsWith(".harvey.ai")) return "harvey";
  return "unknown";
}

export function describeReview({ decision, protection, policy }: GuardEvaluation) {
  const changes = protection.scrub.report.transformations.reduce((sum, item) => sum + item.occurrences, 0);
  const count = `${changes} proposed change${changes === 1 ? "" : "s"}`;
  const has = (...kinds: string[]) => policy.findings.some(f => kinds.includes(f.kind));
  const signal = (kind: string) => protection.narrative.signals.some(s => s.kind === kind);
  switch (decision) {
    case "block": {
      const reason = has("secret_token", "private_key") || protection.reasonCodes.includes("secrets_detected")
        ? "Remove the credential or private key before continuing."
        : has("government_id", "health_information", "financial_account", "credit_card")
          ? "This destination restricts regulated identifiers. Remove them before continuing."
          : protection.reasonCodes.includes("insufficient_deidentification")
            ? "The suggested edits may still identify this matter. Review the remaining details."
            : "Your policy prevents sharing this content with this destination.";
      return { title: "Sending blocked", reason, count, changes };
    }
    case "flag": {
      const reason = signal("jurisdiction_constellation")
        ? "The combination of locations and legal details could identify this matter, even without names."
        : signal("exact_structural_detail")
          ? "Specific counts and document details could identify this matter, even without names."
          : protection.narrative.action === "flag"
            ? "The combination of facts could identify this matter, even without names."
            : has("attorney_client", "confidential_marker")
              ? "This content appears to be privileged or confidential. Check what you can share."
              : "Review identifying details before sharing this content.";
      return { title: "This matter may be identifiable", reason, count, changes };
    }
    case "sanitize": {
      const names: Record<string, string> = {
        person: "name", client: "client name", witness: "witness name", government_id: "government ID",
        phone: "phone number", email: "email address", organization: "organization name",
      };
      const categories = new Set(protection.scrub.report.transformations.map(({ kind }) => names[kind] ?? kind.replaceAll("_", " ")));
      const labels = new Intl.ListFormat("en").format([...categories].slice(0, 3)
        .map(label => (/^[aeiou]/i.test(label) ? "an " : "a ") + label));
      const reason = categories.size > 3
        ? `Review replacements for ${categories.size} kinds of identifying details.`
        : `Local Lens found ${labels}. Check the replacements before sharing.`;
      return { title: "Identifying details found", reason, count, changes };
    }
    case "allow":
      return { title: "No issues detected", reason: "Check the context yourself before sending.", changes: 0, count: "" };
  }
}

export function renderReasons(element: HTMLElement, evaluation: GuardEvaluation) {
  const { scrub } = evaluation.protection;
  const categories = scrub.report.transformations.map(entry => `${entry.kind.replaceAll("_", " ")} (${entry.occurrences})`);
  const reasons = guardReasons(evaluation);
  if (categories.length) reasons.unshift(`Suggested replacements for ${categories.join(", ")}.`);
  if (!reasons.length) reasons.push("Your policy applies to this destination.");
  element.replaceChildren(...reasons.map(reason => {
    const li = document.createElement("li");
    li.textContent = reason;
    return li;
  }));
}

// A location candidate can be a whole phrase, not one finding per city.
// Count only a complete list attached to an already flagged interview count.
function interviewLocations(source: string): number {
  const context = source.match(/\b\d{1,4}\s+interviews?\s+(?:in|at|near)\s+([^.;:!?\n]{1,220})/i)?.[1];
  if (!context) return 0;
  const place = String.raw`\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,3}`;
  const list = context.match(new RegExp(`^(?:${place},\\s+){0,10}${place},?\\s+and\\s+${place}(?=\\s|[,.]|$)`, "u"));
  return list ? new Set(list[0].split(/,\s*(?:and\s+)?|\s+and\s+/)).size : 0;
}

// The source only qualifies existing evidence for this review. No source
// snippets, exact interview totals or matched names go into the returned rows.
export function riskBreakdown(evaluation: GuardEvaluation, source: string): { label: string; detail: string }[] {
  const { narrative, scrub } = evaluation.protection;
  const signals = new Map(narrative.signals.map(signal => [signal.kind, signal]));
  const rows: { label: string; detail: string }[] = [];
  const interviews = signals.has("exact_structural_detail") && /\b\d{1,4}\s+interviews?\b/i.test(source);
  const jurisdictions = signals.get("jurisdiction_constellation");
  if (jurisdictions) {
    rows.push({ label: `${jurisdictions.count} jurisdictions`, detail: "This combination of jurisdictions can narrow the search to a particular matter." });
  } else if (interviews && signals.has("composite_fingerprint") && scrub.recognition.reviewCandidatesByKind.location) {
    const count = interviewLocations(source);
    if (count > 1) rows.push({ label: `${count} named locations`, detail: "Together, the locations could point to one investigation." });
  }
  if (signals.has("exact_structural_detail")) {
    rows.push(interviews
      ? { label: "Exact interview count", detail: "Someone familiar with the matter could recognize the total." }
      : { label: "Exact count", detail: "A precise count can be matched to a report or filing." });
  }
  if (signals.has("specialized_legal_issue")) {
    rows.push(/\bwhistleblow(?:er|ing)\b/i.test(source)
      ? { label: "Whistleblower context", detail: "The issue combined with other facts could identify the case." }
      : { label: "Specific legal issue", detail: "The issue may distinguish this matter from similar cases." });
  }
  if (signals.has("document_reference")) {
    rows.push({ label: "Document reference", detail: "The requested document adds a clue about the source." });
  }
  if (signals.has("semantic_source_similarity")) {
    rows.push({ label: "Similar subject matter", detail: "The prompt resembles a document indexed on this device." });
  }
  return rows;
}

type RevisionPart = { text: string; changed: boolean };

export function revisionParts(original: string, revision: string, evaluation?: GuardEvaluation): RevisionPart[] {
  if (original === revision) return revision ? [{ text: revision, changed: false }] : [];
  const parts: RevisionPart[] = [];
  let cursor = 0;
  const highlight = (start: number, end: number) => {
    if (start > cursor) parts.push({ text: revision.slice(cursor, start), changed: false });
    parts.push({ text: revision.slice(start, end), changed: true });
    cursor = end;
  };

  // Each deterministic replacement stays independently editable, including
  // its punctuation. A model rewrite needs a fresh word comparison instead.
  const tokens = evaluation?.protection.sanitizedText === revision
    ? evaluation.protection.scrub.report.transformations.map(item => item.placeholder).filter(Boolean)
    : undefined;
  if (tokens?.length && tokens.length <= 150) {
    const escaped = tokens.sort((a, b) => b.length - a.length).map(token => token.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
    for (const match of revision.matchAll(new RegExp(escaped.join("|"), "gu"))) {
      highlight(match.index, match.index + match[0].length);
    }
  } else {
    // Preserve the common suffix even when many source words were removed.
    // Bound lookahead elsewhere to keep long draft comparisons linear.
    const word = /<[^<>\n]{1,50}>|[\p{L}\p{M}\p{N}_]+|[^\s]/gu;
    const before = original.match(word) ?? [];
    const after = revision.match(word) ?? [];
    while (before.length && after.length && before.at(-1) === after.at(-1)) {
      before.pop();
      after.pop();
    }
    let i = 0;
    let position = 0;
    let start: number | undefined;
    let end = 0;
    for (const token of after) {
      const offset = revision.indexOf(token, position);
      position = offset + token.length;
      let match = i;
      while (match < before.length && match < i + 12 && before[match] !== token) match++;
      if (match < i + 12 && before[match] === token) {
        if (start !== undefined) highlight(start, end);
        start = undefined;
        i = match + 1;
      } else {
        start ??= offset;
        end = position;
      }
    }
    if (start !== undefined) highlight(start, end);
  }
  if (cursor < revision.length) parts.push({ text: revision.slice(cursor), changed: false });
  return parts;
}

export function renderRevision(element: HTMLElement, original: string, revision: string, evaluation?: GuardEvaluation) {
  const fragment = document.createDocumentFragment();
  for (const { changed, text } of revisionParts(original, revision, evaluation)) {
    const node = changed ? document.createElement("mark") : document.createTextNode("");
    node.textContent = text;
    fragment.append(node);
  }
  element.replaceChildren(fragment);
}
