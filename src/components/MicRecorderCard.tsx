import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { downloadBlob } from '../audio/wavExporter';

export interface MicRecorderCardProps {
  accent: string;
}

type MicState = 'idle' | 'requesting' | 'recording' | 'denied' | 'unsupported' | 'error';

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
          downloadBlob(blob, `pulsedeck-mic-${stamp}.${type.includes('ogg') ? 'ogg' : 'webm'}`);
          setMessage('Take saved to your downloads.');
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
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Mic size={12} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">Mic take</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted">
          {state === 'recording' ? `rec ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'WebM/Opus'}
        </span>
        <button
          type="button"
          onClick={() => void (state === 'recording' ? stop() : start())}
          disabled={state === 'requesting'}
          className="ml-auto flex items-center gap-1 rounded border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.08em] disabled:opacity-40"
          style={{
            borderColor: state === 'recording' ? `${accent}88` : 'rgba(255,255,255,0.12)',
            color: state === 'recording' ? accent : '#a1a1aa',
          }}
        >
          {state === 'recording' ? <Square size={9} /> : <Mic size={9} />}
          {state === 'recording' ? 'Stop & save' : 'Record'}
        </button>
      </div>
      <p className="mt-1 font-mono text-[8px] leading-relaxed tracking-[0.03em] text-muted">
        {message}
      </p>
    </section>
  );
}
