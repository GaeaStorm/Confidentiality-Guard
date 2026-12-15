import { resolveLocalPolicy, type Policy } from "@confidentiality-guard/policy-engine";
import { parsePolicy } from "./policy-editor";
import type { AuditEvent, Message, Response } from "./messages";
import { getLocalModelAvailabilityInBackground, suggestGeneralizedPromptInBackground } from "./local-generalizer";
import { nativeModelClient } from "./local-model-client";
import { MAX_PDF_ENTITY_CHARS, pdfBrandInstructions, pdfEntityInstructions, readPdfEntityGroups } from "./pdf-entity-scan";

const EVENTS_KEY = "auditEvents";
const POLICY_KEY = "policy";
const MAX_EVENTS = 250;

const getPolicy = async (): Promise<{ policy: Policy; managed: boolean }> => {
  const managed: Record<string, unknown> = await chrome.storage.managed
    .get(POLICY_KEY)
    .catch((): Record<string, unknown> => ({}));
  if (managed[POLICY_KEY]) return { policy: managed[POLICY_KEY] as Policy, managed: true };
  const local = await chrome.storage.local.get([POLICY_KEY, "policyRevision"]);
  const stored = local[POLICY_KEY] as Policy | undefined;
  // A policy explicitly saved after Claude support may intentionally omit it.
  const policy = stored && local.policyRevision === 2 ? stored : resolveLocalPolicy(stored);
  return { policy, managed: false };
};

const appendAuditEvent = async (event: AuditEvent): Promise<void> => {
  const stored = await chrome.storage.local.get(EVENTS_KEY);
  const events = (stored[EVENTS_KEY] as AuditEvent[] | undefined) ?? [];
  await chrome.storage.local.set({ [EVENTS_KEY]: [event, ...events].slice(0, MAX_EVENTS) });
};

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse: (response: Response) => void) => {
  void (async () => {
    try {
      switch (message.type) {
        case "GET_POLICY": {
          const result = await getPolicy();
          sendResponse({ ok: true, ...result });
          break;
        }
        case "GET_EVENTS": {
          const stored = await chrome.storage.local.get(EVENTS_KEY);
          sendResponse({ ok: true, events: (stored[EVENTS_KEY] as AuditEvent[] | undefined) ?? [] });
          break;
        }
        case "GET_LOCAL_MODEL_STATUS":
          sendResponse({ ok: true, availability: await getLocalModelAvailabilityInBackground() });
          break;
        case "START_LOCAL_MODEL":
          if (!sender.url?.startsWith(chrome.runtime.getURL(""))) {
            sendResponse({ ok: false, error: "Start the model from the Local Lens menu." });
            break;
          }
          await nativeModelClient.start();
          sendResponse({ ok: true });
          break;
        case "GENERALIZE_PROMPT":
          sendResponse({ ok: true, suggestion: await suggestGeneralizedPromptInBackground(message.source) });
          break;
        case "FIND_PDF_ENTITY_NAMES": {
          const { excerpt } = message;
          if (sender.url?.split(/[?#]/, 1)[0] !== chrome.runtime.getURL("playground.html")
            || typeof excerpt !== "string" || !excerpt.trim() || excerpt.length > MAX_PDF_ENTITY_CHARS) {
            sendResponse({ ok: false, error: "Open a searchable PDF in the extension’s Playground." });
            break;
          }
          const answer = await nativeModelClient.chat([
            { role: "system", content: message.brands ? pdfBrandInstructions : pdfEntityInstructions },
            { role: "user", content: JSON.stringify({ filingExcerpt: excerpt }) },
          ]);
          sendResponse({ ok: true, groups: readPdfEntityGroups(answer, excerpt) });
          break;
        }
        case "AUDIT_EVENT":
          await appendAuditEvent(message.event);
          sendResponse({ ok: true });
          break;
        case "SAVE_POLICY":
          if (sender.url !== chrome.runtime.getURL("options.html") || (await getPolicy()).managed) {
            sendResponse({ ok: false, error: "Policy changes are unavailable here." });
            break;
          }
          await chrome.storage.local.set({ [POLICY_KEY]: parsePolicy(JSON.stringify(message.policy)), policyRevision: 2 });
          sendResponse({ ok: true });
          break;
      }
    } catch (error) {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : "Unknown extension error" });
    }
  })();
  return true;
});
