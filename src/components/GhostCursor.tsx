import { useEffect, useRef } from 'react';
import { MousePointer2 } from 'lucide-react';

export interface GhostCursorProps {
  /** `data-agent-target` of the control the agent is editing. */
  target: string | null;
  /** Short label pill shown beside the cursor. */
  label: string | null;
  accent: string;
}

/**
 * The Ghost Producer Cursor. A fixed full-screen overlay that glides to
 * whichever control carries the matching `data-agent-target`, so the user can
 * literally watch the agent reach for a pad, a knob or a section block.
 *
 * It has to read as *the agent's* hand, not the human's pointer: a ringed
 * reticle in the persona accent, a 1px frame drawn around the control it is
 * reaching for, and one label in the product's own type. No glow, no blur.
 *
 * Position is written straight to the DOM inside a rAF loop (no React state per
 * frame) and the glide itself is a 700 ms transform transition, which keeps the
 * animation smooth while the canvas is already rendering at 60fps.
 */
export function GhostCursor({ target, label, accent }: GhostCursorProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const frame = frameRef.current;
    if (!layer || !frame) return;

    if (!target) {
      layer.style.opacity = '0';
      frame.style.opacity = '0';
      return;
    }

    let raf = 0;
    let lastX = window.innerWidth * 0.5;
    let lastY = window.innerHeight * 0.32;
    let written = '';
    let lastRect = '';

    layer.style.opacity = '1';
    layer.style.transform = `translate3d(${lastX}px, ${lastY}px, 0)`;

    const track = () => {
      const node = document.querySelector<HTMLElement>(`[data-agent-target="${target}"]`);

      if (node) {
        const rect = node.getBoundingClientRect();
        const key = `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)}`;
        if (rect.width > 0 && rect.height > 0 && key !== lastRect) {
          lastRect = key;
          frame.style.transform = `translate3d(${Math.round(rect.left)}px, ${Math.round(rect.top)}px, 0)`;
          frame.style.width = `${Math.round(rect.width)}px`;
          frame.style.height = `${Math.round(rect.height)}px`;
          frame.style.opacity = '1';
        }
        if (rect.width > 0 || rect.height > 0) {
          const pad = 16;
          lastX = Math.min(window.innerWidth - pad, Math.max(pad, rect.left + rect.width / 2));
          lastY = Math.min(window.innerHeight - pad, Math.max(pad, rect.top + rect.height / 2));
        }
      } else {
        frame.style.opacity = '0';
        lastRect = '';
      }

      const next = `translate3d(${Math.round(lastX)}px, ${Math.round(lastY)}px, 0)`;
      if (next !== written) {
        written = next;
        layer.style.transform = next;
      }

      raf = requestAnimationFrame(track);
    };

    raf = requestAnimationFrame(track);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return (
    <div aria-hidden data-ghost-cursor="overlay" className="pointer-events-none fixed inset-0 z-40">
      {/* The control the agent is reaching for, framed rather than glowing. */}
      <div
        ref={frameRef}
        data-ghost-cursor="frame"
        className="absolute left-0 top-0 rounded-tag border opacity-0 motion-reduce:transition-none"
        style={{
          borderColor: `${accent}80`,
          transition:
            'transform 700ms var(--ease-settle), width 220ms var(--ease-standard), height 220ms var(--ease-standard), opacity 220ms var(--ease-standard)',
        }}
      />
      <div
        ref={layerRef}
        data-ghost-cursor="layer"
        className="absolute left-0 top-0 opacity-0 will-change-transform motion-reduce:transition-none"
        style={{
          transition: 'transform 700ms var(--ease-settle), opacity 450ms var(--ease-standard)',
        }}
      >
        <span
          className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full border"
          style={{ borderColor: accent, background: 'rgba(7,8,11,0.55)' }}
        />
        <span
          className="absolute -left-[3px] -top-[3px] h-1.5 w-1.5 rounded-full"
          style={{ background: accent }}
        />
        <MousePointer2
          size={14}
          strokeWidth={1.75}
          className="relative -translate-x-3 translate-y-1"
          style={{ color: accent }}
        />

        {label ? (
          <span
            className="pd-panel absolute left-4 top-3 flex items-center gap-1.5 whitespace-nowrap rounded-tag border border-hairline bg-surface-panel px-2 py-1 text-sm font-medium text-ink-1 shadow-[var(--shadow-float)]"
          >
            <span className="pd-lamp" style={{ background: accent }} />
            {label}
          </span>
        ) : null}
      </div>
    </div>
  );
}
