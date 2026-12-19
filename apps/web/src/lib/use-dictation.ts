"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// A minimal description of the browser's speech recognition. Chrome, Edge and Safari have it.
interface Alt { transcript: string }
interface Res { isFinal: boolean; 0: Alt }
interface ResultEvent { resultIndex: number; results: ArrayLike<Res> }
interface Recognition {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
const noopSubscribe = () => () => {};

// Adds a spoken chunk to the end of the text already in the box. Starts a sentence with a capital.
export function joinText(prev: string, chunk: string): string {
  const c = chunk.trim();
  if (!c) return prev;
  const cap = !prev.trim() || /[.!?]\s*$/.test(prev);
  const piece = cap ? c[0].toUpperCase() + c.slice(1) : c;
  return prev && !/\s$/.test(prev) ? `${prev} ${piece}` : prev + piece;
}

const PAUSE_NOTE_MS = 6000; // after this much silence we show a friendly note. We never stop on silence.

export function useDictation(opts: { lang: string; onFinal: (chunk: string) => void }) {
  const supported = useSyncExternalStore(noopSubscribe, () => getCtor() !== null, () => false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");

  const recRef = useRef<Recognition | null>(null);
  const wantRef = useRef(false); // true from "Start" until the person presses "Stop"
  const lastHeard = useRef(0);
  const onFinal = useRef(opts.onFinal);
  const lang = useRef(opts.lang);
  const restart = useRef<() => void>(() => {}); // points at begin(), so a session can start the next one
  useEffect(() => { onFinal.current = opts.onFinal; lang.current = opts.lang; });

  const begin = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = true;      // keep going through pauses instead of ending after the first sentence
    rec.interimResults = true;  // show words as they are heard
    rec.lang = lang.current;
    rec.onresult = (e) => {
      lastHeard.current = Date.now();
      setPaused(false);
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) onFinal.current(r[0].transcript);
        else partial += r[0].transcript;
      }
      setInterim(partial);
    };
    rec.onerror = (e) => {
      // "no-speech" and "aborted" are normal during pauses; onend restarts us.
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantRef.current = false;
        setError("The microphone is blocked. Allow it from the padlock icon in the address bar, or just type your answer.");
      } else if (e.error === "audio-capture") {
        wantRef.current = false;
        setError("No microphone was found. You can still type your answer.");
      } else if (e.error === "network") {
        wantRef.current = false;
        setError("Voice typing needs an internet connection, because the browser's speech service does the listening.");
      }
    };
    rec.onend = () => {
      setInterim("");
      // Browsers end a session after a few seconds of silence. If the person has not pressed Stop, listen again.
      if (wantRef.current) setTimeout(() => { if (wantRef.current) restart.current(); }, 250);
      else setListening(false);
    };
    recRef.current = rec;
    try { rec.start(); } catch { /* already started */ }
  }, []);

  useEffect(() => { restart.current = begin; }, [begin]);

  const start = useCallback(() => {
    if (wantRef.current) return;
    setError(""); setPaused(false);
    wantRef.current = true;
    lastHeard.current = Date.now();
    setListening(true);
    begin();
  }, [begin]);

  const stop = useCallback(() => {
    wantRef.current = false;
    setPaused(false);
    recRef.current?.stop(); // lets the last words arrive before the session closes
    if (!recRef.current) setListening(false);
  }, []);

  // While listening, notice long silences and say so kindly. This never ends the recording.
  useEffect(() => {
    if (!listening) return;
    const t = setInterval(() => { setPaused(Date.now() - lastHeard.current > PAUSE_NOTE_MS); }, 1000);
    return () => clearInterval(t);
  }, [listening]);

  useEffect(() => () => { wantRef.current = false; recRef.current?.abort(); }, []);

  return { supported, listening, interim, paused, error, start, stop };
}
