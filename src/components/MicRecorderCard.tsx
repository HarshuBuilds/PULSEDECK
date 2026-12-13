import { useEffect, useRef, useState } from 'react';
import { Download, Mic, Square } from 'lucide-react';
import { downloadBlob } from '../audio/wavExporter';

export interface MicRecorderCardProps {
  accent: string;
}

type MicState = 'idle' | 'requesting' | 'recording' | 'denied' | 'unsupported' | 'error';

interface Take {
  id: string;
  url: string;
  blob: Blob;
  name: string;
}

function pickMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const check = (MediaRecorder as unknown as { isTypeSupported?: (type: string) => boolean })
    .isTypeSupported;
  for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    if (!check || check(mime)) return mime;
  }
  return '';
}

/**
 * v3.10 — record a microphone take to a local WebM file.
 *
 * This does not claim to place audio on a note track: PulseDeck songs are
 * note-based. It captures a real take for sampling, voice-over or practice,
 * and downloads it. Nothing leaves the browser.
 */
export function MicRecorderCard({ accent }: MicRecorderCardProps) {
  const [state, setState] = useState<MicState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState('Microphone takes stay in this browser.');
  const [takes, setTakes] = useState<Take[]>([]);
  const takesRef = useRef<Take[]>([]);
  takesRef.current = takes;
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      for (const take of takesRef.current) URL.revokeObjectURL(take.url);
    },
    [],
  );

  const start = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      setMessage('This browser has no microphone capture.');
      return;
    }
    const mime = pickMime();
    if (mime === null) {
      setState('unsupported');
      setMessage('This browser has no audio recorder.');
      return;
    }
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const type = recorder.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size > 0) {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const name = `pulsedeck-mic-${stamp}.${type.includes('ogg') ? 'ogg' : 'webm'}`;
          const take: Take = {
            id: `take-${Date.now().toString(36)}`,
            url: URL.createObjectURL(blob),
            blob,
            name,
          };
          setTakes((current) => {
            const next = [take, ...current].slice(0, 5);
            for (const dropped of current.slice(4)) URL.revokeObjectURL(dropped.url);
            return next;
          });
          setMessage('Take captured. Play it below or download it.');
        } else {
          setMessage('The recorder returned an empty take.');
        }
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setState('idle');
      };
      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
      setState('recording');
      setMessage('Recording. Press stop to save the take.');
    } catch (error) {
      const denied =
        typeof error === 'object' &&
        error !== null &&
        ((error as { name?: string }).name === 'NotAllowedError' ||
          (error as { name?: string }).name === 'SecurityError');
      setState(denied ? 'denied' : 'error');
      setMessage(denied ? 'Microphone permission was denied.' : 'The microphone could not start.');
    }
  };

  const stop = () => {
    recorderRef.current?.stop();
  };

  return (
    <section
      aria-label="Microphone recorder"
      className="deck-skin rounded-xl border border-white/[0.08] bg-deck-950/70 p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <Mic size={14} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">Mic take</h2>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {state === 'recording'
            ? `rec ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
            : 'WebM/Opus'}
        </span>
        <button
          type="button"
          onClick={() => void (state === 'recording' ? stop() : start())}
          disabled={state === 'requesting'}
          className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors disabled:opacity-40"
          style={{
            borderColor: state === 'recording' ? `${accent}88` : 'rgba(255,255,255,0.14)',
            backgroundColor: state === 'recording' ? `${accent}18` : 'rgba(255,255,255,0.03)',
            color: state === 'recording' ? accent : 'var(--color-ink)',
          }}
        >
          {state === 'recording' ? <Square size={11} /> : <Mic size={12} />}
          {state === 'recording' ? 'Stop & save' : 'Record'}
        </button>
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{message}</p>
      {takes.length > 0 ? (
        <ul aria-label="Recorded takes" className="mt-2.5 space-y-2">
          {takes.map((take, index) => (
            <li
              key={take.id}
              className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/[0.08] bg-deck-900/70 px-3 py-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-ink">
                  Take {takes.length - index}
                </span>
                <span className="block font-mono text-[10px] uppercase text-muted">
                  {(take.blob.size / 1024).toFixed(0)} KB · {take.blob.type.includes('ogg') ? 'OGG' : 'WEBM'}
                </span>
              </span>
              <audio
                controls
                preload="metadata"
                src={take.url}
                aria-label={`Play take ${takes.length - index}`}
                className="h-8 w-full max-w-[240px]"
              />
              <button
                type="button"
                onClick={() => downloadBlob(take.blob, take.name)}
                aria-label={`Download take ${takes.length - index}`}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] text-muted transition-colors hover:border-white/25 hover:text-ink"
              >
                <Download size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
