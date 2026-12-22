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

const EMPTY_MESSAGE = 'Nothing recorded yet. Press Record and the take lands here.';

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
export function MicRecorderCard(_props: MicRecorderCardProps) {
  const [state, setState] = useState<MicState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState(EMPTY_MESSAGE);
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
      setMessage(
        'This browser has no microphone capture. Open PulseDeck in Chrome or Edge to record a take.',
      );
      return;
    }
    const mime = pickMime();
    if (mime === null) {
      setState('unsupported');
      setMessage(
        'This browser has no audio recorder. Open PulseDeck in Chrome or Edge to record a take.',
      );
      return;
    }
    setState('requesting');
    setMessage('Waiting for the microphone — allow it in the browser prompt, then the take starts.');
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
          setMessage('Take captured. Play it below, or download it.');
        } else {
          setMessage('The recorder returned an empty take. Press Record and stop a moment later.');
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
      setMessage(
        denied
          ? 'Microphone permission was denied. Allow the microphone in your browser’s site settings, then press Record again.'
          : 'The microphone could not start. Check it is connected and not in use by another app, then press Record again.',
      );
    }
  };

  const stop = () => {
    recorderRef.current?.stop();
  };

  const recording = state === 'recording';
  const value = recording
    ? `rec ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    : takes.length > 0
      ? `${takes.length} ${takes.length === 1 ? 'take' : 'takes'}`
      : 'WebM · Opus';

  return (
    <section
      aria-label="Microphone recorder"
      className="deck-skin rounded-card border border-hairline bg-surface-panel p-md"
    >
      <div className="flex flex-wrap items-center gap-md">
        {recording ? <span className="pd-lamp pd-lamp-danger" aria-hidden /> : null}
        <h2 className="text-body font-semibold text-ink-1">Mic take</h2>
        <span className={`pd-num ${recording ? 'text-danger' : ''}`}>{value}</span>
        <p role="status" className="min-w-0 flex-1 text-sm leading-snug text-ink-2">
          {message}
        </p>
        <button
          type="button"
          onClick={() => void (recording ? stop() : start())}
          disabled={state === 'requesting'}
          className="pd-btn pd-btn-secondary"
        >
          {recording ? <Square size={12} /> : <Mic size={13} />}
          {recording ? 'Stop & save' : 'Record'}
        </button>
      </div>

      {takes.length > 0 ? (
        <ul aria-label="Recorded takes" className="mt-md space-y-xs">
          {takes.map((take, index) => (
            <li
              key={take.id}
              className="flex flex-wrap items-center gap-md rounded-control border border-hairline bg-surface-raised px-md py-sm"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-body text-ink-1">Take {takes.length - index}</span>
                <span className="pd-num block">
                  {(take.blob.size / 1024).toFixed(0)} KB ·{' '}
                  {take.blob.type.includes('ogg') ? 'OGG' : 'WEBM'}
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
                className="pd-btn pd-btn-ghost h-8 w-8 px-0"
              >
                <Download size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
