// Built-in sample exam. Used when the AI is offline, and as the stand's ready-made demo exam.

export const SAMPLE_TOPIC = {
  subject: "Business Statistics",
  topic: "Percentage change and base effects; mean versus median with skewed data; correlation versus causation.",
  level: "MBA, semester 1",
};

export const SAMPLE_BANK = {
  concepts: [
    { id: "pct", name: "Percentage change", description: "Computes change relative to the starting value." },
    { id: "base", name: "Base effects", description: "Explains why a rise and an equal fall give different percentages." },
    { id: "skew", name: "Outliers and skew", description: "Sees how one extreme value pulls the mean." },
    { id: "measure", name: "Choosing a measure", description: "Picks mean or median for the purpose, and says why." },
    { id: "causal", name: "Correlation and causation", description: "Separates association from cause." },
    { id: "confound", name: "Confounders and tests", description: "Names a hidden factor and a fair test." },
  ],
  questions: [
    {
      id: "q1", title: "Rise and fall", conceptIds: ["pct", "base"], marks: 10,
      rubric: {
        full: ["Rise = change / starting value, here 25%", "Fall = change / new starting value, here 20%", "Explains the bases differ, so equal rupee changes give unequal percentages"],
        partial: ["Gets both percentages but cannot explain why", "Explains the idea but miscalculates one figure"],
        misconceptions: ["Says the fall is also 25%", "Divides by the final value for the rise"],
      },
      keywords: { pct: ["25", "20", "divide", "original", "starting", "initial", "/"], base: ["base", "bigger", "larger", "different", "starting point", "denominator", "50,000", "50000"] },
      variants: [
        { id: "a", text: "A store's monthly sales rose from ₹40,000 to ₹50,000, then fell back to ₹40,000 the next month. What was the percentage increase, and what was the percentage fall? Explain why the two percentages are different." },
        { id: "b", text: "A coaching centre's enrolment rose from 200 to 260 students, then fell back to 200 the next term. Work out the percentage rise and the percentage fall, and explain why they are not the same number." },
        { id: "c", text: "A share fell from ₹500 to ₹400 and later recovered to ₹500. What was the percentage fall, and what percentage gain was needed to recover? Explain why the recovery needs a bigger percentage." },
      ],
    },
    {
      id: "q2", title: "The typical salary", conceptIds: ["skew", "measure"], marks: 10,
      rubric: {
        full: ["Notes that one extreme value pulls the mean up", "Recommends the median for a typical value", "Says when the mean would still be the right choice, such as total payroll"],
        partial: ["Picks the median without explaining the outlier", "Explains skew but does not commit to a measure"],
        misconceptions: ["Says the mean is always the better average", "Removes the outlier without saying why"],
      },
      keywords: { skew: ["outlier", "extreme", "pull", "skew", "founder", "one person", "inflate"], measure: ["median", "typical", "middle", "purpose", "payroll", "total"] },
      variants: [
        { id: "a", text: "At a 10-person startup, nine employees earn between ₹6 lakh and ₹9 lakh a year and the founder earns ₹60 lakh. A job ad says the average salary is ₹12.7 lakh. Is that a fair description of a typical salary? Which average would you use, and why?" },
        { id: "b", text: "On one street, nine flats sold for ₹70 lakh to ₹90 lakh and one bungalow sold for ₹9 crore. An agent advertises the average price on the street as ₹1.6 crore. Is that a fair summary for a flat buyer? Which average should they look at, and why?" },
        { id: "c", text: "A delivery app's ten orders took 18 to 30 minutes, except one that took 4 hours because of a flood. The app reports an average delivery time of 45 minutes. Is that a fair figure for a customer? Which average would you report, and why?" },
      ],
    },
    {
      id: "q3", title: "Coffee and incomes", conceptIds: ["causal", "confound"], marks: 10,
      rubric: {
        full: ["States that correlation does not show cause", "Names a plausible confounder, such as city wealth or urbanisation", "Proposes a fairer test, such as comparing similar areas before and after"],
        partial: ["Says correlation is not causation without an example", "Names a confounder but no way to test it"],
        misconceptions: ["Accepts the causal claim", "Says a high correlation proves cause"],
      },
      keywords: { causal: ["correlation", "cause", "causation", "association", "does not mean", "doesn't mean", "not prove"], confound: ["confound", "third", "wealth", "income", "urban", "both", "experiment", "control", "compare", "before and after"] },
      variants: [
        { id: "a", text: "Across Indian cities, the number of coffee shops per lakh people has a correlation of 0.8 with average household income. A consultant tells a state government that opening more coffee shops will raise incomes. Evaluate the advice." },
        { id: "b", text: "In a school, students who use a paid tutoring app score lower on average than students who do not. The principal concludes the app harms learning and wants to ban it. Evaluate that conclusion." },
        { id: "c", text: "Districts with more hospitals have higher death rates. A newspaper column argues that hospitals are making people sicker. Evaluate the argument." },
      ],
    },
  ],
};

// Pre-written follow-ups for offline demo mode, by concept.
export const OFFLINE_FOLLOWUPS = {
  pct: ["Walk me through the exact division you used for the rise. Which number went on the bottom, and why that one?", "If the figure had gone up by the same amount again, would the second rise be the same percentage? Show the working."],
  base: ["The rupee change is identical both ways. In one sentence, why is the percentage not identical?", "A manager says the business is back where it started, so nothing happened. What would you tell them about the percentages?"],
  skew: ["Remove the extreme value for a moment. What happens to the mean, and what does that tell you?", "Name one more situation in business where a single extreme value would mislead a reader of the mean."],
  measure: ["Is there any purpose for which the mean would be the right figure here? Commit to one and say why.", "A recruiter insists on quoting the mean. What single extra number would you ask them to publish alongside it?"],
  causal: ["The correlation is strong. Why is that still not proof of cause? Use this example, not a textbook line.", "What would you need to see before you believed the causal claim?"],
  confound: ["Name one hidden factor that could drive both numbers, and explain how it would create the pattern.", "Design a fairer comparison in two sentences. What would you compare, and over what period?"],
};
export const CONSISTENCY_PROMPT = "Earlier you said: “{quote}”. Restate your main conclusion in one sentence, in different words, and name the number that matters most.";
