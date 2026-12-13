const ARCHITECTURE_ID = 'p22c7-architecture-notes-1'

const OPTIONS = [
  {
    id: 1,
    name: 'Existing single-generation architecture',
    implementNow: false,
    latency: 'Baseline (one stream).',
    cost: 'Baseline tokens.',
    reliability:
      'C4/C5 show ACKNOWLEDGE is unstable without extra conditioning (R emotion-shift 4/5; R coworker activity fork). Still the live production/dev path.',
    streaming: 'Compatible today.',
    complexity: 'Lowest. No selector, no extra failure modes.',
  },
  {
    id: 2,
    name: 'Single-call strategy conditioning (hidden strategy + reply)',
    implementNow: false,
    latency: 'One call; possibly longer completion if a preamble is generated.',
    cost: 'Slightly more output tokens if strategy is emitted then stripped.',
    reliability:
      'Oracle S was 19/19 after C6 adjudication when the strategy was supplied correctly. Unverified if the model must invent the strategy itself in the same call.',
    streaming: 'Risk of leaking internal strategy metadata into SSE unless buffered or protocol-separated. Not tested.',
    complexity: 'Medium. Conflicts with current token stream unless leakage is solved.',
  },
  {
    id: 3,
    name: 'Separate strategy-selection call then generation',
    implementNow: false,
    latency: 'Added round-trip before the user hears audio/text. Guest and authed both pay it unless short-circuited.',
    cost: 'Second prompt+completion on every eligible turn.',
    reliability:
      'Oracle success does not measure selector accuracy. Misclassification could recreate extractive questions or unsolicited plans. Timeouts need a fallback (likely option 1).',
    streaming: 'Selector must finish (or time out) before streaming the reply, or stream a delayed start.',
    complexity:
      'Highest: safety ordering first, history parity, hidden-think compatibility, failure handling, guest/authed routes.',
  },
  {
    id: 4,
    name: 'High-confidence deterministic rules with model fallback',
    implementNow: false,
    latency: 'Near-zero when a rule fires; otherwise option 1 or later option 3.',
    cost: 'No extra model call on explicit constraints.',
    reliability:
      'Appropriate for stop-advising, stop-questioning, explicit “what should I do”, and crisis bypass. Not for keyword emotion classification.',
    streaming: 'Compatible. Rules run before generate.',
    complexity: 'Low–medium if kept to explicit user instructions only.',
  },
]

const RECOMMENDATION = {
  doNotImplementSelector: true,
  smallestNextExperiment:
    'If later authorized: run the frozen holdout through a selector prototype in eval-only code, score with methodology-1, spend cap separate. Do not start automatically from C7.',
  nearTermProduct: 'Keep production p21-p2.1.0 and development p22a-0.2. Option 4 rules are the only low-risk increment if a later task authorizes runtime work — still not this task.',
}

module.exports = { ARCHITECTURE_ID, OPTIONS, RECOMMENDATION }
