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
  accent,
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
      className="deck-skin deck-panel min-w-0 max-w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Wand2 size={14} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Prompt composer</h2>
        <span className="text-[11px] text-muted">Plain English → full arrangement</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          placeholder="dark phonk 140 bpm 24 bars F minor with trumpet lead"
          aria-label="Song brief"
          className="h-10 min-w-0 flex-1 rounded-xl border border-white/12 bg-deck-950/75 px-3 text-[13px] text-ink outline-none transition-colors placeholder:text-zinc-500 focus:border-white/30"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || text.trim() === ''}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-4 text-[12px] font-semibold transition-colors disabled:opacity-40"
          style={{
            borderColor: `${accent}77`,
            background: `${accent}1c`,
            color: '#ffffff',
          }}
          title="Compose this brief into the open project (undo restores the previous song)"
        >
          <Sparkles size={13} style={{ color: accent }} />
          Compose
        </button>
      </div>

      {pending ? (
        <div className="mt-3 rounded-xl border border-white/12 bg-deck-950/75 p-3">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold" style={{ color: accent }}>
              Plan · {pending.changes.length} change{pending.changes.length === 1 ? '' : 's'}
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={apply}
                className="flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold"
                style={{ borderColor: `${accent}77`, background: `${accent}18`, color: accent }}
              >
                <Check size={12} /> Apply
              </button>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="flex h-7 items-center gap-1 rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-muted hover:border-white/25 hover:text-ink"
              >
                <X size={12} /> Cancel
              </button>
            </span>
          </div>
          <ul className="mt-2 space-y-1">
            {pending.changes.map((change) => (
              <li key={change} className="font-mono text-[12px] text-ink">
                → {change}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-muted">
            Undo restores the previous song after Apply.
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-medium text-muted">Try</span>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => setText(example)}
            className="max-w-full rounded-lg border border-white/[0.09] bg-white/[0.02] px-2.5 py-1 text-left text-[11px] text-muted transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-ink [overflow-wrap:anywhere]"
          >
            {example}
          </button>
        ))}
      </div>
    </section>
  );
}
