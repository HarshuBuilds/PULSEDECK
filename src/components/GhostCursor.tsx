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
 * Position is written straight to the DOM inside a rAF loop (no React state per
 * frame) and the glide itself is a 700 ms CSS transform transition, which keeps
 * the animation smooth while the canvas is already rendering at 60fps.
 */
export function GhostCursor({ target, label, accent }: GhostCursorProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    if (!target) {
      layer.style.opacity = '0';
      return;
    }

    let frame = 0;
    let lastX = window.innerWidth * 0.5;
    let lastY = window.innerHeight * 0.32;
    let written = '';

    layer.style.opacity = '1';
    layer.style.transform = `translate3d(${lastX}px, ${lastY}px, 0)`;

    const track = () => {
      const node = document.querySelector<HTMLElement>(
        `[data-agent-target="${target}"]`,
      );

      if (node) {
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          const pad = 16;
          lastX = Math.min(
            window.innerWidth - pad,
            Math.max(pad, rect.left + rect.width / 2),
          );
          lastY = Math.min(
            window.innerHeight - pad,
            Math.max(pad, rect.top + rect.height / 2),
          );
        }
      }

      const next = `translate3d(${Math.round(lastX)}px, ${Math.round(lastY)}px, 0)`;
      if (next !== written) {
        written = next;
        layer.style.transform = next;
      }

      frame = requestAnimationFrame(track);
    };

    frame = requestAnimationFrame(track);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return (
    <div aria-hidden data-ghost-cursor="overlay" className="pointer-events-none fixed inset-0 z-40">
      <div
        ref={layerRef}
        data-ghost-cursor="layer"
        className="absolute left-0 top-0 opacity-0 will-change-transform"
        style={{
          transition: 'transform 700ms cubic-bezier(.22,.8,.2,1), opacity 450ms ease',
        }}
      >
        <span
          className="absolute -left-7 -top-7 h-16 w-16 rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${accent}66, transparent 68%)` }}
        />
        <span
          className="absolute -left-8 -top-8 h-16 w-16 animate-ping rounded-full border"
          style={{ borderColor: `${accent}55` }}
        />

        <MousePointer2
          size={26}
          fill={accent}
          strokeWidth={1.4}
          className="relative -translate-x-1 -translate-y-1"
          style={{ color: accent, filter: `drop-shadow(0 0 10px ${accent})` }}
        />

        {label ? (
          <span
            className="absolute left-6 top-5 whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-100 backdrop-blur"
            style={{
              borderColor: `${accent}77`,
              background: 'rgba(7,8,11,0.88)',
              boxShadow: `0 0 24px -12px ${accent}`,
            }}
          >
            {label}
          </span>
        ) : null}
      </div>
    </div>
  );
}
