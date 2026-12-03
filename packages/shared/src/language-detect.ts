export interface LanguageModel {
  version: number;
  languages: string[];
  features: string[];
  temperature?: number;
  lengthPower?: number;
  suggestFrom?: number;
  logPriors: number[];
  logLikelihoods: number[][];
}

export interface LanguageGuess {
  language: string;
  probability: number;
  ranking: { language: string; probability: number }[];
}

export const DETECT_MAX_CHARS = 6000;
export const DETECT_MIN_CHARS = 40;

const SPACE = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff";
const TOKEN = new RegExp(`[A-Za-z_$][A-Za-z0-9_$]*|[0-9]+|[^${SPACE}A-Za-z0-9_$]{1,2}`, "gu");
const NOT_SPACE = new RegExp(`[^${SPACE}]`, "gu");

function head(text: string): string {
  return Array.from(text.slice(0, DETECT_MAX_CHARS * 2)).slice(0, DETECT_MAX_CHARS).join("");
}

export function codeTokens(text: string): string[] {
  return head(text).match(TOKEN) ?? [];
}

export function longEnough(text: string): boolean {
  const matches = text.matchAll(NOT_SPACE);
  for (let found = 0; found < DETECT_MIN_CHARS; found++) {
    if (matches.next().done) return false;
  }
  return true;
}

export function codeFeatures(text: string): string[] {
  const features: string[] = [];
  for (const line of head(text).split("\n")) {
    const tokens = line.match(TOKEN) ?? [];
    if (tokens.length === 0) continue;
    features.push(`s:${tokens[0]}`);
    for (let i = 0; i < tokens.length; i++) {
      features.push(`w:${tokens[i]}`);
      if (i > 0) features.push(`b:${tokens[i - 1]} ${tokens[i]}`);
    }
  }
  return features;
}

export function countFeatures(features: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const feature of features) counts.set(feature, (counts.get(feature) ?? 0) + 1);
  return counts;
}

export function featureIndex(model: LanguageModel): Map<string, number> {
  return new Map(model.features.map((feature, index) => [feature, index]));
}

export function detectLanguage(
  model: LanguageModel,
  text: string,
  index: Map<string, number> = featureIndex(model),
): LanguageGuess | null {
  if (!longEnough(text)) return null;
  const scores = [...model.logPriors];
  let known = 0;
  for (const [feature, count] of countFeatures(codeFeatures(text))) {
    const column = index.get(feature);
    if (column === undefined) continue;
    known += count;
    for (let language = 0; language < scores.length; language++) {
      scores[language] += count * model.logLikelihoods[language][column];
    }
  }
  if (known === 0) return null;
  const scale = (model.temperature ?? 1) * Math.max(known, 1) ** (model.lengthPower ?? 0);
  const best = Math.max(...scores);
  const weights = scores.map((score) => Math.exp((score - best) / scale));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const ranking = model.languages
    .map((language, i) => ({ language, probability: weights[i] / total }))
    .sort((a, b) => b.probability - a.probability);
  return { language: ranking[0].language, probability: ranking[0].probability, ranking };
}
