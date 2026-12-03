import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { languageName } from "@collab/shared";
import type { EditorController } from "./CollabEditor";
import { ApiError } from "../lib/api";
import { useLanguageGuess } from "../lib/language-guess";
import { filesService } from "../services/files.service";

export function LanguageSuggestion({
  projectId,
  fileId,
  controller,
  enabled,
}: {
  projectId: string;
  fileId: string;
  controller: EditorController | null;
  enabled: boolean;
}) {
  const queryClient = useQueryClient();
  const guess = useLanguageGuess(controller, enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!guess) return null;

  const name = languageName(guess.language);
  async function apply(language: string) {
    setSaving(true);
    setError(null);
    try {
      await filesService.setLanguage(projectId, fileId, language);
      await queryClient.invalidateQueries({ queryKey: ["files", projectId] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not set the language");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        onClick={() => apply(guess.language)}
        disabled={saving}
        title={`The model is ${Math.round(guess.probability * 100)}% sure. Click to highlight and run it as ${name}.`}
        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent-ink transition hover:bg-accent/25 disabled:opacity-50"
      >
        <Sparkles size={12} />
        {error ? `Set ${name} again` : `Looks like ${name}`}
      </button>
      {error && (
        <span role="status" className="shrink-0 text-xs text-bad">
          {error}
        </span>
      )}
    </>
  );
}
