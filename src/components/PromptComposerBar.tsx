import { useState } from 'react';
import { Check, Sparkles, Wand2, X } from 'lucide-react';

interface PromptComposerBarProps {
  accent: string;
  /** True while the deck is rendering an export; composing waits. */
  busy?: boolean;
  onCompose: (prompt: string) => void;
  /**
   * v3.8 — return the diff an edit sentence would make, or null when the
   * sentence composes a new song. The bar then shows Plan → Diff → Apply.
   */
  onPreview?: (prompt: string) => string[] | null;
}

const EXAMPLES = [
  'dark phonk 140 bpm 24 bars F minor',
  'smoky jazz quartet 132 bpm 16 bars A dorian',
  'make it faster and darker',
  'swap lead to warm rhodes',
];

/**
 * v3.1 — the studio's plain-English brief bar.
 */
export function PromptComposerBar({
  busy = false,
  onCompose,
  onPreview,
}: PromptComposerBarProps) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<{ prompt: string; changes: string[] } | null>(null);

  const submit = () => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    const changes = onPreview?.(prompt) ?? null;
    if (changes && changes.length > 0) {
      setPending({ prompt, changes });
      return;
    }
    onCompose(prompt);
  };

  const apply = () => {
    if (!pending) return;
    onCompose(pending.prompt);
    setPending(null);
    setText('');
  };

  return (
    <section
      aria-label="Prompt composer"
      className="deck-skin pd-panel min-w-0 max-w-full overflow-hidden p-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <Wand2 size={14} className="text-accent-soft" aria-hidden />
        <h2 className="pd-head">Prompt composer</h2>
        <span className="pd-body text-ink-2">Plain English in, a whole arrangement out.</span>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          placeholder="dark phonk 140 bpm 24 bars F minor with trumpet lead"
          aria-label="Song brief"
          className="h-10 min-h-10 w-full min-w-0 rounded-control border border-hairline bg-surface-well px-3 text-body text-ink-1 shadow-well outline-none transition-colors placeholder:text-ink-3 focus:border-accent sm:flex-1"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || text.trim() === ''}
          className="pd-btn pd-btn-primary h-10 shrink-0"
          title="Compose this brief into the open project (undo restores the previous song)"
        >
          <Sparkles size={14} aria-hidden />
          Compose
        </button>
      </div>

      {pending ? (
        <div className="pd-well mt-3 p-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            <span className="text-body font-semibold text-ink-1">Plan</span>
            <span className="pd-num">{pending.changes.length}</span>
            <span className="pd-hint">
              change{pending.changes.length === 1 ? '' : 's'}
            </span>
            <span className="ml-auto flex items-center gap-2">
              <button type="button" onClick={apply} className="pd-btn pd-btn-secondary">
                <Check size={14} aria-hidden />
                Apply
              </button>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="pd-btn pd-btn-ghost"
              >
                <X size={14} aria-hidden />
                Cancel
              </button>
            </span>
          </div>
          <ul className="mt-2 divide-y divide-hairline">
            {pending.changes.map((change) => (
              <li key={change} className="py-1.5 text-body text-ink-2">
                {change}
              </li>
            ))}
          </ul>
          <p className="pd-hint mt-2">Undo restores the previous song after Apply.</p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="pd-hint">Try</span>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => setText(example)}
            className="min-h-8 max-w-full py-1 text-left text-sm text-ink-2 underline decoration-hairline underline-offset-4 transition-colors hover:text-accent-soft hover:decoration-accent-soft [overflow-wrap:anywhere]"
          >
            {example}
          </button>
        ))}
      </div>
    </section>
  );
}
