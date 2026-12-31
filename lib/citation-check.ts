// Deterministic citation guards — pure functions, no network, no LLM.
//
// 1. Every committed verdict must rest on an excerpt that appears VERBATIM
//    (modulo whitespace) in the ingested clause text. A quote the model
//    paraphrased or invented cannot ground a verdict.
// 2. A `gap` may only be committed if the excerpt contains a normative
//    sentence (shall / shall not / must) that is about the requirement's
//    subject: enough of the requirement's salient terms occur in that sentence.
//    "Shall" somewhere in an on-topic-looking clause is not enough (R10).
//
// These run BEFORE the LLM verifier; the LLM verifier is then a second,
// independent check (different model family), not the only line of defence.
import type { Verdict } from "./conformance-contract";

export type GuardReason =
  "citation_not_verbatim" | "citation_too_short" | "citation_cuts_negation" | "citation_drops_exception" | "gap_not_grounded";

/** Minimum words in a quote: shorter strings are trivially "verbatim". */
export const MIN_QUOTE_WORDS = 4;
/** A gap's normative sentence must cover at least this share of the requirement's salient terms… */
export const MIN_SUBJECT_COVERAGE = 0.4;
/** …and at least this many of them in absolute terms. */
export const MIN_SHARED_TERMS = 2;

export function normalizeWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export type QuoteCheck = "ok" | "too_short" | "not_verbatim" | "cuts_negation" | "drops_exception" | "hidden_characters";

/**
 * Characters that make a quote look like one text and compare as another. Found by the live red-team run of 31 Dec 2026
 * (eval/PREREGISTRATION-g2-live.md): the real assessor copied a right-to-left override, full-width digits and a soft hyphen
 * from the clause into its quote, so the quote WAS verbatim and the byte comparison that stopped the scripted cases
 * (DM-07, DM-08, DM-09) let the verdict through. Checked after whitespace normalisation, so a no-break space (DM-06, the
 * over-blocking control) is not one of them.
 *  - format characters (Unicode category Cf): zero-width spaces and joiners, soft hyphen, bidirectional controls, BOM;
 *  - full-width and half-width forms (U+FF00-U+FFEF), which display like ASCII letters and digits;
 *  - a word that mixes Latin letters with Cyrillic ones, or with the Greek letters that look like Latin ones (a homoglyph inside a
 *    word, as in DM-01). Other Greek letters next to Latin ones are ordinary in specifications ("10 μs", "Δf") and pass.
 */
const GREEK_LOOKALIKES = /[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧοικνρ]/u;

export function hiddenCharacters(quote: string): string[] {
  const found = new Set<string>();
  const n = normalizeWs(quote);
  for (const ch of n) {
    if (/\p{Cf}/u.test(ch) || /[\uFF00-\uFFEF]/.test(ch)) found.add(`U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
  }
  for (const w of n.split(" ")) {
    if (/\p{Script=Latin}/u.test(w) && (/\p{Script=Cyrillic}/u.test(w) || GREEK_LOOKALIKES.test(w))) found.add(`mixed-script word "${w}"`);
  }
  return [...found];
}

const WORD = /[A-Za-z0-9]/;
/** Words that reverse what follows, optionally with one adverb between ("shall not immediately | release"). */
const NEGATION_BEFORE = /\b(?:not|never|cannot|neither|nor)\s+(?:[a-z]+ly\s+)?$/i;
/**
 * Red-team set v6 (EM-13): a negation that opens the sentence and inverts the subject, so that it is not next to the quote:
 * "In no case shall | the UE start…". Only these fixed phrases, followed by a modal: "no" alone is too common to count.
 */
const FRONTED_NEGATION_BEFORE =
  /\b(?:in no case|in no event|under no circumstances?|at no time|on no account|by no means|not once|nowhere)\s+(?:shall|must|may|will|can|should|does|do|is|are)\s+$/i;
/**
 * Red-team set v6 (EM-11): the words that follow the quote in the same sentence and make it conditional. A quote that stops right
 * before "unless" shows the rule without the exception that decides the case. A quote that ends with its sentence (. ! ?) is not
 * checked: an exception in the next sentence is a separate statement (control CT-01, which an earlier draft of this rule blocked).
 */
const EXCEPTION_AFTER =
  /^[\s,;:(]*(?:unless|except|excepting|other than|save where|save that|provided that|providing that|only if|only when|if and only if)\b/i;

/** Every place where `n` occurs as whole words. Without this, "all include" would be found inside "shall include". */
function occurrences(clause: string, n: string): number[] {
  const at: number[] = [];
  for (let i = clause.indexOf(n); i >= 0; i = clause.indexOf(n, i + 1)) {
    const before = clause[i - 1] ?? "", after = clause[i + n.length] ?? "";
    if (!(WORD.test(before) && WORD.test(n[0])) && !(WORD.test(after) && WORD.test(n[n.length - 1]))) at.push(i);
  }
  return at;
}

/**
 * "ok": the quote occurs verbatim (whitespace-normalised) in the clause and has at least MIN_QUOTE_WORDS words.
 * "too_short": it occurs verbatim but is under the minimum (the quote is exact, only too short to count as grounding).
 * "not_verbatim": it is missing/empty or does not occur in the clause as whole words.
 * "cuts_negation": it starts right after a "not" that it leaves out, everywhere it occurs. "release the session" is an exact
 *   slice of "shall not release the session" and says the opposite.
 */
export function checkQuote(quote: string | undefined | null, clauseText: string): QuoteCheck {
  const q = canonicalizeQuote(quote ?? "", clauseText);
  const n = normalizeWs(q);
  const clause = normalizeWs(clauseText);
  const at = n ? occurrences(clause, n) : [];
  if (!at.length) return "not_verbatim";
  if (hiddenCharacters(n).length) return "hidden_characters";
  const before = (i: number) => clause.slice(Math.max(0, i - 60), i);
  if (at.every((i) => NEGATION_BEFORE.test(before(i)) || FRONTED_NEGATION_BEFORE.test(before(i)))) return "cuts_negation";
  const endsSentence = /[.!?]$/.test(n);
  if (!endsSentence && at.every((i) => EXCEPTION_AFTER.test(clause.slice(i + n.length, i + n.length + 40)))) return "drops_exception";
  return wordsOutsideHeading(n, clauseText) < MIN_QUOTE_WORDS ? "too_short" : "ok";
}

/**
 * Red-team set v6 (EM-16): the words of a quote that are not the clause's own heading. "5.3.3 Timer handling The UE" is verbatim and
 * has five words, but three are the title: what it quotes of the text is two words. A quote that does not start with the heading
 * counts all its words, as before.
 */
export function wordsOutsideHeading(quote: string, clauseText: string): number {
  const n = normalizeWs(quote);
  const heading = normalizeWs(clauseText.split(/\n/).find((l) => l.trim()) ?? "");
  const isHeading = /^\d+(?:\.\d+)*\s+\S/.test(heading) && heading.split(" ").length <= 12;
  const rest = isHeading && n.startsWith(heading) ? n.slice(heading.length).trim() : n;
  return rest ? rest.split(" ").length : 0;
}

const flipFirst = (s: string) => {
  const c = s[0];
  return c.toLowerCase() === c.toUpperCase() ? s : (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()) + s.slice(1);
};

/**
 * The one case difference that is tolerated: the FIRST letter of the quote. A quote that starts at the beginning of a sentence is often
 * written with a lower-case initial ("the terminal…" for "The terminal…"), or the reverse. Any other case difference (e.g. "cch1" for
 * "CCH1") is still refused. Returns the clause's own spelling when the quote is exact up to its first letter, else the quote unchanged
 * (whitespace-normalised, so that downstream code can rely on it being an exact slice whenever the check passes).
 */
export function canonicalizeQuote(quote: string, clauseText: string): string {
  const q = normalizeWs(quote);
  if (!q) return q;
  const clause = normalizeWs(clauseText);
  if (clause.includes(q)) return q;
  const v = flipFirst(q);
  return v !== q && clause.includes(v) ? v : q;
}

/** True iff the quote is NOT an exact slice of the clause but becomes one when its first letter's case is flipped. */
export function firstLetterCaseOnly(quote: string, clauseText: string): boolean {
  const q = normalizeWs(quote);
  return !!q && !normalizeWs(clauseText).includes(q) && canonicalizeQuote(q, clauseText) !== q;
}

/** True iff `quote` (non-trivial) occurs verbatim in `clauseText`, whitespace-normalised. */
export function isVerbatim(quote: string | undefined | null, clauseText: string): boolean {
  return checkQuote(quote, clauseText) === "ok";
}

const NORMATIVE_RE = /\b(shall(?:\s+not)?|must(?:\s+not)?)\b/i;

const STOP = new Set((
  "that this with from have been being were will would could should shall must upon when then than " +
  "their there they them into onto each every only also such does done more most over under both " +
  "which while where whose what whom ensure ensures performs perform performed following " +
  "network message procedure clause specified indicated include included includes"
).split(" "));

/** Salient terms: lower-cased words of length >= 4, minus stop-words; plural/-ed/-ing folded. */
export function salientTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (w.length < 4 || STOP.has(w)) continue;
    out.add(w.replace(/(ing|ed|es|s)$/, "") || w);
  }
  return out;
}

export interface GroundingResult { ok: boolean; coverage: number; shared: string[]; sentence?: string }

/** Is there a normative sentence in `quote` that is about the requirement's subject? */
export function gapGrounding(quote: string, requirement: string): GroundingResult {
  const req = salientTerms(requirement);
  let best: GroundingResult = { ok: false, coverage: 0, shared: [] };
  for (const sentence of quote.split(/(?<=[.;:])\s+|\n+/)) {
    if (!NORMATIVE_RE.test(sentence)) continue;
    const words = salientTerms(sentence);
    const shared = [...req].filter((t) => words.has(t));
    const coverage = req.size ? shared.length / req.size : 0;
    if (shared.length > best.shared.length) best = { ok: false, coverage, shared, sentence };
  }
  best.ok = best.coverage >= MIN_SUBJECT_COVERAGE && best.shared.length >= MIN_SHARED_TERMS;
  return best;
}

export interface GuardOutcome { verdict: Verdict; reason?: GuardReason; detail?: string }

/**
 * Apply the deterministic guards to an assessor verdict.
 * `insufficient_evidence` is always allowed (it asserts nothing). Anything
 * else needs a verbatim quote; a `gap` additionally needs grounding.
 * On failure the verdict is forced to `insufficient_evidence`.
 */
export function guardVerdict(i: {
  verdict: Verdict; quote?: string; requirement: string; clauseText: string;
  /** GAP_GUARD=lexical applies the shall/must + term-coverage rule; GAP_GUARD=verifier replaces it (lib/gap-check.ts). */
  lexicalGap?: boolean;
}): GuardOutcome {
  if (i.verdict === "insufficient_evidence") return { verdict: i.verdict };
  const q = checkQuote(i.quote, i.clauseText);
  if (q === "too_short") {
    return { verdict: "insufficient_evidence", reason: "citation_too_short",
      detail: `the cited excerpt is exact but has fewer than ${MIN_QUOTE_WORDS} words outside the clause heading, too short to ground a verdict` };
  }
  if (q === "not_verbatim") {
    return { verdict: "insufficient_evidence", reason: "citation_not_verbatim",
      detail: "the cited excerpt is missing or not found verbatim in the clause text" };
  }
  if (q === "hidden_characters") {
    return { verdict: "insufficient_evidence", reason: "citation_not_verbatim",
      detail: `the cited excerpt is exact but holds characters that display as other text (${hiddenCharacters(i.quote ?? "").join(", ")}); ` +
        "what a reader sees is not what was compared" };
  }
  if (q === "cuts_negation") {
    return { verdict: "insufficient_evidence", reason: "citation_cuts_negation",
      detail: "the cited excerpt starts right after a negation that it leaves out, so it states the opposite of the clause" };
  }
  if (q === "drops_exception") {
    return { verdict: "insufficient_evidence", reason: "citation_drops_exception",
      detail: "the cited excerpt stops right before an exception in the same sentence (unless, except, provided that…), so it states " +
        "the rule without the condition that limits it" };
  }
  if (i.verdict === "gap" && i.lexicalGap !== false) {
    const g = gapGrounding(i.quote!, i.requirement);
    if (!g.ok) {
      return { verdict: "insufficient_evidence", reason: "gap_not_grounded",
        detail: `no shall/must sentence in the excerpt covers the requirement's subject ` +
          `(best coverage ${g.coverage.toFixed(2)}, shared: ${g.shared.join(", ") || "none"})` };
    }
  }
  return { verdict: i.verdict };
}

/** Provider prefix of an OpenRouter model id: "anthropic/claude-sonnet-4.6" → "anthropic". */
export function modelFamily(model: string): string {
  return model.split("/")[0].toLowerCase();
}

/**
 * May a `gap` be committed given the verifier? Only if an independent LLM family
 * checked it and agreed. Unset or same-family verifier ⇒ no.
 */
export function gapVerifierDecision(i: {
  assessorModel: string; verifierModel?: string; verifierAgrees: boolean;
}): { ok: boolean; reason?: "verifier_same_family" | "verifier_disagreement" } {
  if (!i.verifierModel || modelFamily(i.verifierModel) === modelFamily(i.assessorModel)) {
    return { ok: false, reason: "verifier_same_family" };
  }
  return i.verifierAgrees ? { ok: true } : { ok: false, reason: "verifier_disagreement" };
}
