import { defaultPolicy, type Policy } from "@confidentiality-guard/policy-engine";
import type { AuditEvent, Message, Response } from "./messages";
import { getLocalModelAvailabilityInBackground, suggestGeneralizedPromptInBackground } from "./local-generalizer";

const EVENTS_KEY = "auditEvents";
const POLICY_KEY = "policy";
const MAX_EVENTS = 250;

const getPolicy = async (): Promise<{ policy: Policy; managed: boolean }> => {
  const managed: Record<string, unknown> = await chrome.storage.managed
    .get(POLICY_KEY)
    .catch((): Record<string, unknown> => ({}));
  if (managed[POLICY_KEY]) return { policy: managed[POLICY_KEY] as Policy, managed: true };
  const local = await chrome.storage.local.get(POLICY_KEY);
  return { policy: (local[POLICY_KEY] as Policy | undefined) ?? defaultPolicy, managed: false };
};

const appendAuditEvent = async (event: AuditEvent): Promise<void> => {
  const stored = await chrome.storage.local.get(EVENTS_KEY);
  const events = (stored[EVENTS_KEY] as AuditEvent[] | undefined) ?? [];
  await chrome.storage.local.set({ [EVENTS_KEY]: [event, ...events].slice(0, MAX_EVENTS) });
};

chrome.runtime.onMessage.addListener((message: Message, _sender, sendResponse: (response: Response) => void) => {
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
        case "GENERALIZE_PROMPT":
          sendResponse({ ok: true, suggestion: await suggestGeneralizedPromptInBackground(message.source) });
          break;
        case "AUDIT_EVENT":
          await appendAuditEvent(message.event);
          sendResponse({ ok: true });
          break;
        case "SAVE_POLICY":
          await chrome.storage.local.set({ [POLICY_KEY]: message.policy });
          sendResponse({ ok: true });
          break;
      }
    } catch (error) {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : "Unknown extension error" });
    }
  })();
  return true;
});
