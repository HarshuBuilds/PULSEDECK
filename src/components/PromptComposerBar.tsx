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
 * v3.1 — the studio's plain-English brief bar. A sentence compiles straight into
 * the open project through the same composer the CLI and MCP server use, so the
 * browser is no longer a separate composition path.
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
    // An edit shows its diff first; a fresh brief composes immediately.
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
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Wand2 size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">
          Prompt composer
        </h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          plain English → full arrangement
        </span>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          placeholder="dark phonk 140 bpm 24 bars F minor with trumpet lead"
          aria-label="Song brief"
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2 py-1.5 font-mono text-[10px] text-ink outline-none placeholder:text-zinc-600 focus:border-white/30"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || text.trim() === ''}
          className="flex shrink-0 items-center gap-1 rounded-md border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] transition-colors disabled:opacity-40"
          style={{ borderColor: `${accent}66`, color: accent }}
          title="Compose this brief into the open project (undo restores the previous song)"
        >
          <Sparkles size={10} />
          Compose
        </button>
      </div>

      {pending ? (
        <div className="mt-2 rounded-md border border-white/10 bg-black/30 p-2">
          <div className="flex items-center gap-1">
            <span className="font-mono text-[7px] uppercase tracking-[0.16em]" style={{ color: accent }}>
              Plan · {pending.changes.length} change{pending.changes.length === 1 ? '' : 's'}
            </span>
            <span className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={apply}
                className="flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em]"
                style={{ borderColor: `${accent}66`, color: accent }}
              >
                <Check size={8} /> Apply
              </button>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em] text-muted hover:border-white/25"
              >
                <X size={8} /> Cancel
              </button>
            </span>
          </div>
          <ul className="mt-1 space-y-0.5">
            {pending.changes.map((change) => (
              <li key={change} className="font-mono text-[8px] text-ink">
                → {change}
              </li>
            ))}
          </ul>
          <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
            Undo restores the previous song after Apply.
          </p>
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <span className="mr-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">Try</span>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => setText(example)}
            className="rounded border border-white/[0.08] px-1.5 py-0.5 font-mono text-[7px] text-zinc-400 transition-colors hover:border-white/25 hover:text-ink"
          >
            {example}
          </button>
        ))}
      </div>
    </section>
  );
}
