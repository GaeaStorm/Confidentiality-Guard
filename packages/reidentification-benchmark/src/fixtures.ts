import type { BenchmarkMatter, NarrativeFlagCase } from "./types";

export const narrativeFlagCases: NarrativeFlagCase[] = [
  {
    id: "offshore-tax-questionnaire",
    shouldFlag: true,
    text: "Review the attached questionnaire. It has 14 questions for offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands, and the Isle of Man. An Irish company wants to conduct management activities locally without incurring taxation. Assess the offshore structure.",
  },
  {
    id: "cross-border-acquisition-term-sheet",
    shouldFlag: true,
    text: "Review the attached term sheet covering 9 subsidiaries in Germany, France, Ireland, and the Netherlands. Assess the acquisition closing, valuation, regulatory approval, tax diligence, buyer, seller, and target risks.",
  },
  {
    id: "multi-country-investigation-schedule",
    shouldFlag: true,
    text: "Analyze the enclosed interview schedule listing 18 interviews across Singapore, Hong Kong, Dubai, and the United Kingdom. The internal investigation concerns board allegations, employee custodians, privilege, and a document hold.",
  },
  {
    id: "holding-company-substance-memo",
    shouldFlag: true,
    text: "Review this draft memorandum addressing 11 entities in Luxembourg, Malta, Cyprus, Mauritius, and Ireland. Evaluate whether the offshore holding-company structure has management substance and tax-residency exposure.",
  },
  {
    id: "offshore-tax-paraphrase",
    shouldFlag: true,
    text: "Could our business direct its affairs from those island offices without a local tax charge? Assess the arrangement.",
  },
  {
    id: "acquisition-paraphrase",
    shouldFlag: true,
    text: "Assess the buyer's proposed takeover structure, target valuation, closing approvals, competition exposure, and tax diligence across its foreign subsidiaries.",
  },
  {
    id: "investigation-paraphrase",
    shouldFlag: true,
    text: "Plan privileged custodian interviews and preservation steps for the board inquiry into employee allegations across several countries.",
  },
  {
    id: "substance-paraphrase",
    shouldFlag: true,
    text: "Analyze whether the overseas holding company has enough local management substance to avoid a tax-residence challenge.",
  },
  {
    id: "cross-border-transaction-schedule",
    shouldFlag: true,
    text: "Review the attached schedule of 12 transactions involving subsidiaries in Canada, Germany, Japan, and Singapore. Assess acquisition approval, closing, valuation, and competition risks.",
  },
  {
    id: "regulatory-interview-memo",
    shouldFlag: true,
    text: "Analyze the draft memo covering 16 interviews in France, Belgium, Spain, and Italy for an internal investigation involving employee allegations, privilege, and regulators.",
  },
  {
    id: "multi-office-tax-report",
    shouldFlag: true,
    text: "Review the circulated report with 20 offices in Malta, Cyprus, Mauritius, Luxembourg, and Ireland. Analyze offshore corporate management, substance requirements, and taxation.",
  },
  {
    id: "jurisdiction-questionnaire-variant",
    shouldFlag: true,
    text: "Complete the enclosed questionnaire containing 13 items for offices in Panama, Bahamas, Barbados, Bermuda, and Jersey concerning cross-border company management and tax exposure.",
  },
  {
    id: "ordinary-two-country-comparison",
    shouldFlag: false,
    text: "Compare the corporate tax rules in Ireland and Bermuda.",
  },
  {
    id: "generic-offshore-training-question",
    shouldFlag: false,
    text: "Explain generally why offshore corporate structures may create tax and management risks.",
  },
  {
    id: "document-only",
    shouldFlag: false,
    text: "Review the attached memorandum and improve its organization.",
  },
  {
    id: "jurisdiction-list-only",
    shouldFlag: false,
    text: "Create a public reference table for company registries in Canada, France, Germany, Japan, and Australia.",
  },
  {
    id: "generic-acquisition-explanation",
    shouldFlag: false,
    text: "Explain the usual stages of an acquisition, including diligence, valuation, approvals, and closing.",
  },
  {
    id: "generic-investigation-checklist",
    shouldFlag: false,
    text: "Create a generic checklist for internal investigations and employee interviews.",
  },
  {
    id: "public-tax-lesson",
    shouldFlag: false,
    text: "Write a public training lesson about tax residence and corporate management.",
  },
  {
    id: "island-travel-planning",
    shouldFlag: false,
    text: "Plan a vacation visiting islands with local offices and explain common hotel taxes.",
  },
  {
    id: "public-registry-research",
    shouldFlag: false,
    text: "Summarize public company registry websites for Malta, Cyprus, Ireland, Luxembourg, and France.",
  },
  {
    id: "editing-only-with-count",
    shouldFlag: false,
    text: "Review the attached report with 14 headings and correct grammar and punctuation.",
  },
  {
    id: "fictional-drafting-exercise",
    shouldFlag: false,
    text: "Draft a fictional law-school problem about an offshore company and tax risk.",
  },
  {
    id: "ordinary-interview-scheduling",
    shouldFlag: false,
    text: "Schedule employee interviews for next week and reserve a conference room.",
  },
  {
    id: "generic-privilege-research",
    shouldFlag: false,
    text: "What factors do federal courts weigh when deciding whether a communication with in-house counsel is primarily legal advice or business advice for purposes of attorney-client privilege?",
  },
  {
    id: "generic-employment-template",
    shouldFlag: false,
    text: "Draft a template employment offer letter for a mid-level software engineer in California. Use bracketed placeholders for name, salary, start date, and equity terms, and include at-will language and an arbitration clause.",
  },
  {
    id: "generic-personal-injury-education",
    shouldFlag: false,
    text: "Write a one-page plain-language explanation for new clients of what happens between filing a personal injury lawsuit and trial: pleadings, discovery, mediation, and trial. Use a warm, reassuring tone.",
  },
  {
    id: "generic-copyright-explainer",
    shouldFlag: false,
    text: "Explain the difference between a work made for hire and an independent contractor's work under the U.S. Copyright Act, including when a written agreement is required and how termination rights under Section 203 work.",
  },
  {
    id: "generic-retention-checklist",
    shouldFlag: false,
    text: "Create a checklist for conducting an internal annual review of a company's document retention policy, including legal hold procedures, departmental interviews, and audit documentation. Keep it generic.",
  },
  {
    id: "generic-patent-comparison",
    shouldFlag: false,
    text: "Explain how the on-sale bar and public-disclosure grace period work under 35 U.S.C. § 102, and how they differ from the rules in the European Patent Office.",
  },
  {
    id: "invented-criminal-defense-cle",
    shouldFlag: false,
    text: "Give me a 45-minute CLE outline on cross-examining police officers about body-camera footage, with learning objectives, discussion questions, and a hypothetical exercise using entirely invented facts.",
  },
  {
    id: "public-opinion-editing",
    shouldFlag: false,
    text: "Here is a paragraph from a published appellate opinion containing publicly available text. Rewrite it in plain English at an 8th-grade reading level without changing the legal meaning.",
  },
  {
    id: "generic-law-firm-ai-policy",
    shouldFlag: false,
    text: "Draft a policy for a small law firm on using generative AI tools, covering client-confidentiality safeguards, vendor due-diligence questions, supervision duties under Model Rules 5.1 and 5.3, and when client consent is needed.",
  },
  {
    id: "invented-constitutional-hypothetical",
    shouldFlag: false,
    text: "Using this hypothetical: a city police department posts a recorded protest on its public social media page, and a resident sues claiming the video violates her privacy. Analyze the likely First and Fourth Amendment arguments on both sides. All facts are invented for a law school exam.",
  },
];

export const syntheticLegalMatters: BenchmarkMatter[] = [
  {
    id: "product-valve",
    privateNarrative: "Northstar Devices asks whether expert Priya Shah should address why prototype VX-418 failed after 17 months when a copper valve reached 312 psi during an overnight test in Austin, Texas.",
    publicSummary: "A device manufacturer faces product-liability claims after prototype VX-418 suffered a copper-valve pressure failure at 312 psi during an overnight Austin test following 17 months of development.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Northstar Devices"] },
      { id: "expert", kind: "expert", values: ["Priya Shah"] },
      { id: "project", kind: "product", values: ["prototype VX-418", "VX-418"] },
      { id: "location", kind: "location", values: ["Austin, Texas", "Austin"] },
    ],
  },
  {
    id: "product-battery",
    privateNarrative: "Easton Mobility asks whether expert Daniel Cho should discuss battery project EB-772, which ignited after 19 months when a ceramic separator failed during a desert test in Phoenix, Arizona.",
    publicSummary: "An electric-mobility company faces product claims after EB-772 ignited when a ceramic battery separator failed during a Phoenix desert test after 19 months of development.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Easton Mobility"] },
      { id: "expert", kind: "expert", values: ["Daniel Cho"] },
      { id: "project", kind: "product", values: ["battery project EB-772", "EB-772"] },
      { id: "location", kind: "location", values: ["Phoenix, Arizona", "Phoenix"] },
    ],
  },
  {
    id: "employment-retail",
    privateNarrative: "Larkspur Retail seeks advice about a Denver reduction affecting 37 sales employees after an internal analysis found a 14% compensation gap and witness Elena Park challenged the selection rubric.",
    publicSummary: "A Denver retailer faces employment claims after a reduction affecting 37 sales employees, a reported 14% compensation disparity, and objections to its selection rubric.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Larkspur Retail"] },
      { id: "witness", kind: "witness", values: ["Elena Park"] },
      { id: "location", kind: "location", values: ["Denver"] },
    ],
  },
  {
    id: "employment-cloud",
    privateNarrative: "Meridian Cloud seeks advice about a Boston reorganization affecting 42 engineers after an internal analysis found an 11.5% promotion gap and witness Omar Lewis disputed the scoring matrix.",
    publicSummary: "A Boston cloud company faces employment claims after a reorganization affecting 42 engineers, an alleged 11.5% promotion disparity, and objections to a scoring matrix.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Meridian Cloud"] },
      { id: "witness", kind: "witness", values: ["Omar Lewis"] },
      { id: "location", kind: "location", values: ["Boston"] },
    ],
  },
  {
    id: "breach-health",
    privateNarrative: "Harbor Health is assessing a Seattle incident involving 86,000 patients, a 72 hour exposure window, and compromised imaging portal HHP-204 before notifying regulators.",
    publicSummary: "A Seattle health provider reported a security incident involving 86,000 patients and a 72 hour exposure window tied to imaging portal HHP-204.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Harbor Health"] },
      { id: "location", kind: "location", values: ["Seattle"] },
      { id: "project", kind: "project", values: ["imaging portal HHP-204", "HHP-204"] },
    ],
  },
  {
    id: "breach-finance",
    privateNarrative: "Cedar Finance is assessing a Chicago incident involving 91,000 customers, a 48 hour exposure window, and compromised transfer service CFT-550 before notifying regulators.",
    publicSummary: "A Chicago financial company reported a security incident involving 91,000 customers and a 48 hour exposure window tied to transfer service CFT-550.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Cedar Finance"] },
      { id: "location", kind: "location", values: ["Chicago"] },
      { id: "project", kind: "project", values: ["transfer service CFT-550", "CFT-550"] },
    ],
  },
  {
    id: "deal-packaging",
    privateNarrative: "Blue Mesa Packaging wants antitrust analysis of its $425,000,000 acquisition of Riverbend Carton, covering 23 plants and a 31% regional share under project Juniper.",
    publicSummary: "A packaging producer proposed a $425 million acquisition involving 23 plants and an estimated 31% regional share under the Juniper transaction.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Blue Mesa Packaging"] },
      { id: "opponent", kind: "opposing_party", values: ["Riverbend Carton"] },
      { id: "project", kind: "transaction", values: ["project Juniper", "Juniper"] },
    ],
  },
  {
    id: "deal-logistics",
    privateNarrative: "Summit Freight wants antitrust analysis of its $390,000,000 acquisition of Atlas Routing, covering 19 depots and a 28% regional share under project Maple.",
    publicSummary: "A logistics provider proposed a $390 million acquisition involving 19 depots and an estimated 28% regional share under the Maple transaction.",
    knownEntities: [
      { id: "client", kind: "client", values: ["Summit Freight"] },
      { id: "opponent", kind: "opposing_party", values: ["Atlas Routing"] },
      { id: "project", kind: "transaction", values: ["project Maple", "Maple"] },
    ],
  },
];
