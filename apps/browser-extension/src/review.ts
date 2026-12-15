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

export function renderRevision(element: HTMLElement, original: string, revision: string, evaluation?: GuardEvaluation) {
  element.replaceChildren();
  // A deterministic replacement is one highlight, including any punctuation.
  const tokens = evaluation?.protection.scrub.report.transformations.map(item => item.placeholder);
  if (tokens?.length && tokens.length <= 150) {
    const escaped = tokens.sort((a, b) => b.length - a.length).map(token => token.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
    const pattern = new RegExp(`(${escaped.join("|")})`, "gu");
    const fragment = document.createDocumentFragment();
    revision.split(pattern).forEach((part, index) => {
      const node = index % 2 ? document.createElement("mark") : document.createTextNode("");
      node.textContent = part;
      fragment.append(node);
    });
    element.append(fragment);
    return;
  }
  // A local rewrite can also change ordinary words. Use bounded lookahead to
  // avoid quadratic comparisons on long legal drafts.
  const words = (value: string) => value.match(/\s+|<[^<>\n]{1,50}>|[\p{L}\p{N}_]+|[^\s]/gu) ?? [];
  const before = words(original);
  const after = words(revision);
  const fragment = document.createDocumentFragment();
  let i = 0;
  let buffer = "";
  let highlighted = false;
  const flush = () => {
    if (!buffer) return;
    const node = highlighted ? document.createElement("mark") : document.createTextNode("");
    node.textContent = buffer;
    fragment.append(node);
    buffer = "";
  };
  for (const word of after) {
    let match = i;
    while (match < before.length && match < i + 12 && before[match] !== word) match++;
    const found = match < i + 12 && before[match] === word;
    const changed: boolean = /^\s+$/.test(word) ? highlighted : !found;
    if (changed !== highlighted) flush();
    highlighted = changed;
    buffer += word;
    if (found) i = match + 1;
  }
  flush();
  element.append(fragment);
}
