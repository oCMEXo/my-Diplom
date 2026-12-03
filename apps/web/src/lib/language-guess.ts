import { useEffect, useState } from "react";
import { detectLanguage, featureIndex, type LanguageGuess, type LanguageModel } from "@collab/shared";
import type { EditorController } from "../components/CollabEditor";

export const DEFAULT_SUGGEST_FROM = 0.8;
const WAIT_MS = 500;

interface LoadedModel {
  model: LanguageModel;
  index: Map<string, number>;
}

let loading: Promise<LoadedModel> | null = null;

export function loadLanguageModel(): Promise<LoadedModel> {
  loading ??= fetch(`${import.meta.env.BASE_URL}language-model.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`language model: ${response.status}`);
      return response.json() as Promise<LanguageModel>;
    })
    .then((model) => ({ model, index: featureIndex(model) }))
    .catch((error) => {
      loading = null;
      throw error;
    });
  return loading;
}

export function confidentGuess(model: LoadedModel, text: string): LanguageGuess | null {
  const guess = detectLanguage(model.model, text, model.index);
  return guess && guess.probability >= (model.model.suggestFrom ?? DEFAULT_SUGGEST_FROM) ? guess : null;
}

export function useLanguageGuess(controller: EditorController | null, enabled: boolean): LanguageGuess | null {
  const [guess, setGuess] = useState<LanguageGuess | null>(null);

  useEffect(() => {
    setGuess(null);
    if (!controller || !enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = (text: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        loadLanguageModel()
          .then((model) => {
            if (!cancelled) setGuess(confidentGuess(model, text));
          })
          .catch(() => undefined);
      }, WAIT_MS);
    };
    check(controller.getCode());
    const unsubscribe = controller.subscribe(check);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [controller, enabled]);

  return guess;
}
