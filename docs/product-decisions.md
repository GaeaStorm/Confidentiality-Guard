# Product decisions needed before pilot

1. **Policy owner:** Decide whether Information Security, General Counsel, the privacy office, or a joint committee can approve rules and exceptions.
2. **Sanctioned tenants:** Enumerate approved ChatGPT, Clio, and Harvey tenant/workspace identifiers, regions, features, and connected apps—not merely domains.
3. **Default action:** Choose warn or block per data class. A warning is coaching; it is not reliable prevention.
4. **Overrides:** Decide who may override, whether a reason is required, and which findings can never be overridden.
5. **Matter context:** Identify the source of truth for client restrictions, ethical walls, outside-counsel guidelines, and matter sensitivity.
6. **Telemetry:** Define retention, access, incident workflow, employee notice, labor consultation, and whether usernames are necessary.
7. **Device scope:** Decide whether the pilot covers managed Chrome/Edge only or must include native apps, Office add-ins, Safari, Firefox, and mobile.
8. **Availability:** Define fail-open/fail-closed behavior during policy, extension, or collector outages.
9. **Data geography:** Map each approved vendor tenant and collector to contractual residency requirements.
10. **Pilot metrics:** Track prevented high-confidence disclosures, override rate, false-positive rate, time-to-decision, and extension health—not raw prompt volume.
11. **Matter dictionary:** Choose the authoritative source for parties, aliases, witnesses, experts, firms, locations, assets, projects, and code names, and define when that dictionary is refreshed.
12. **Reversal vault:** Decide whether placeholders may be restored, which local component holds the encrypted mapping, and when it is destroyed.
13. **Residual risk:** Set the maximum risk band per client and destination; do not let end users silently relax that threshold.
