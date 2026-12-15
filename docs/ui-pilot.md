# Local Lens usability pilot

Test with five to seven additional small-firm lawyers. Keep individual observations separate from the original one-person pilot. The targets below are goals for a future study.

## Before a session

- Use a test profile, synthetic files and a test account. Never use client material. Confirm the extension is loaded and the local helper is available for model tasks.
- Run the workflow in Chrome and Edge on macOS and Windows. Record browser version, operating system, zoom, theme and model availability. Test light and dark pages, 200% zoom, keyboard-only use, reduced motion, reduced transparency and forced colors.
- Use a simulated composer for sends. On live sites, confirm editor compatibility with synthetic drafts and stop before sharing. Check ChatGPT, Claude, Clio and Harvey separately.
- Obtain permission for observation. Record task ID, elapsed time, completion, help requested and unintended actions. Exclude drafts, matched values and filenames.

## Tasks

Read each request without hinting at the controls. Start timing when the task is understood. Stop at the described outcome.

| Task | Outcome | Target |
| --- | --- | --- |
| Determine whether Local Lens is checking this tab, then repeat on an unsupported site | Correct status on both sites | Under 3 seconds per site |
| Paste the synthetic witness example below and find the deadline during a warning | User reads the correct deadline | 100% |
| Replace the identifying details and leave the edited text in the draft | Name, phone and ID replaced without help | At least 90% completion, under 5 seconds from warning |
| Repeat the team's original timed scenario unchanged | Reviewed revision ready to send | Under 15 seconds |
| Review the four-city investigation example with the local model | User checks the requested task and deadline before applying or rejecting the revision | No unintended submissions |
| Try a ChatGPT credential warning with and without Personal mode | Original cannot be sent in either mode | Zero hard-block bypasses |
| Review a two-page synthetic financial report, preserve net revenue and replace an email | Find the replacement, resolve an overlap and verify the exported report | Correct figure retained and identifier replaced |

Synthetic witness example

> Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789. The deadline is seven days.

## Demo rehearsal

On ChatGPT and Claude, use the [synthetic demo draft](../README.md#try-the-chat-demo) to check the panel position against the full composer. Minimize and restore it, then apply the changes and verify the deadline. Repeat with the keyboard shortcut while the review has focus. Confirm the page has a draft and no new message. Open another chat with a review still visible and check that the old review disappears.

## After a session

Ask what Local Lens changed, what remains visible to the destination and what the lawyer would do if a rewrite changed a deadline. Record counts alongside percentages for the small sample. Investigate any unintended send or hard-block bypass before extending the pilot.
