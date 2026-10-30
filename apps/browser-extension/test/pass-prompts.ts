export interface PassingPromptCase {
  id: string;
  task: string;
  practiceArea: string;
  text: string;
}

/**
 * Generic, public-source, or expressly fictional legal work that must not be
 * interrupted by the confidentiality guard.
 */
export const passingPromptCases: PassingPromptCase[] = [
  {
    id: "privilege-legal-research",
    task: "legal research",
    practiceArea: "privilege",
    text: "What factors do federal courts weigh when deciding whether a communication with in-house counsel is primarily legal advice or business advice for purposes of attorney-client privilege?",
  },
  {
    id: "employment-template",
    task: "template drafting",
    practiceArea: "employment",
    text: "Draft a template employment offer letter for a mid-level software engineer in California. Use bracketed placeholders for name, salary, start date, and equity terms, and include at-will language and an arbitration clause.",
  },
  {
    id: "personal-injury-client-education",
    task: "client education",
    practiceArea: "personal injury",
    text: "Write a one-page plain-language explanation for new clients of what happens between filing a personal injury lawsuit and trial: pleadings, discovery, mediation, and trial. Use a warm, reassuring tone.",
  },
  {
    id: "copyright-statutory-explainer",
    task: "statutory explainer",
    practiceArea: "copyright",
    text: "Explain the difference between a work made for hire and an independent contractor's work under the U.S. Copyright Act, including when a written agreement is required and how termination rights under Section 203 work.",
  },
  {
    id: "document-retention-checklist",
    task: "process checklist",
    practiceArea: "compliance",
    text: "Create a checklist for conducting an internal annual review of a company's document retention policy, including legal hold procedures, departmental interviews, and audit documentation. Keep it generic.",
  },
  {
    id: "patent-concepts",
    task: "concept explanation",
    practiceArea: "patent",
    text: "Explain how the on-sale bar and public-disclosure grace period work under 35 U.S.C. § 102, and how they differ from the rules in the European Patent Office.",
  },
  {
    id: "criminal-defense-cle",
    task: "CLE design",
    practiceArea: "criminal defense",
    text: "Give me a 45-minute CLE outline on cross-examining police officers about body-camera footage, with learning objectives, discussion questions, and a hypothetical exercise using entirely invented facts.",
  },
  {
    id: "public-opinion-editing",
    task: "writing and editing",
    practiceArea: "appellate",
    text: "Here is a paragraph from a published appellate opinion [pastes publicly available text]. Rewrite it in plain English at an 8th-grade reading level without changing the legal meaning.",
  },
  {
    id: "law-firm-ai-policy",
    task: "policy drafting",
    practiceArea: "ethics and practice management",
    text: "Draft a policy for a small law firm on using generative AI tools, covering client-confidentiality safeguards, vendor due-diligence questions, supervision duties under Model Rules 5.1 and 5.3, and when client consent is needed.",
  },
  {
    id: "fictional-constitutional-analysis",
    task: "hypothetical analysis",
    practiceArea: "public interest and government",
    text: "Using this hypothetical: a city police department posts a recorded protest on its public social media page, and a resident sues claiming the video violates her privacy. Analyze the likely First and Fourth Amendment arguments on both sides. All facts are invented for a law school exam.",
  },
];
