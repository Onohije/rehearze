"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { joinText, useDictation } from "@/lib/use-dictation";

const LANGS = [["en-GB", "English (UK)"], ["en-NG", "English (Nigeria)"], ["en-US", "English (US)"]] as const;
const MAX = 4000;

function Mic() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>; }
function Speaker() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zM17 8.5a5 5 0 0 1 0 7" /></svg>; }

export function Composer({ text, setText, sending, onSend, onSkip, question, questionKey }: {
  text: string; setText: (fn: (t: string) => string) => void; sending: boolean;
  onSend: () => void; onSkip: () => void; question: string; questionKey: number;
}) {
  const [lang, setLang] = useState("en-GB");
  const [autoRead, setAutoRead] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  const dict = useDictation({ lang, onFinal: (chunk) => setText((t) => joinText(t, chunk).slice(0, MAX)) });
  const { listening, stop: stopDictation } = dict;

  // Sending the answer, or a new question arriving, ends any recording.
  useEffect(() => { if (sending) stopDictation(); }, [sending, stopDictation]);
  useEffect(() => { stopDictation(); }, [questionKey, stopDictation]);

  const speak = useCallback((say: string) => {
    if (!canSpeak || !say) return;
    stopDictation(); // the microphone would otherwise hear the speaker
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(say);
    u.lang = lang; u.rate = 0.95;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  }, [canSpeak, lang, stopDictation]);
  const hush = useCallback(() => { if (canSpeak) window.speechSynthesis.cancel(); setSpeaking(false); }, [canSpeak]);

  // Read each new question aloud when "Read questions aloud" is on. Not on first load, because browsers block that.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (autoRead) speak(question);
  }, [questionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);

  return (
    <div className="composer">
      <label htmlFor="answer" className="label">Your answer</label>

      <div className="voicebar">
        {dict.supported ? (
          <button type="button" className={`btn${listening ? " rec" : ""}`} disabled={sending} aria-pressed={listening}
            onClick={() => (listening ? dict.stop() : dict.start())}>
            {listening ? <><span className="recdot" aria-hidden="true" />Stop talking</> : <><Mic />Talk your answer</>}
          </button>
        ) : null}
        {canSpeak && (
          <button type="button" className="btn" disabled={sending} onClick={() => (speaking ? hush() : speak(question))}>
            <Speaker />{speaking ? "Stop reading" : "Hear the question"}
          </button>
        )}
        {dict.supported && (
          <select aria-label="Speaking language" className="langsel" value={lang} disabled={listening} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
      </div>

      <textarea id="answer" rows={4} value={text} disabled={sending} maxLength={MAX}
        placeholder={dict.supported ? "Type, or press “Talk your answer” and speak. You can do both." : "Type your answer as you would say it."}
        onChange={(e) => setText(() => e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") onSend(); }} />

      <div className="voicestatus" aria-live="polite">
        {dict.error ? <span className="error">{dict.error}</span>
          : listening ? (dict.paused ? "Still listening. Take your time. Say more, or press Stop." : "Listening. Pauses are fine, it keeps going until you press Stop.")
          : !dict.supported ? "Talking to answer works in Chrome, Edge and Safari. You can still type." : ""}
        {listening && dict.interim && <span className="hearing"> Hearing: <i>{dict.interim}</i></span>}
      </div>

      <div className="acts">
        <button type="button" className="btn primary" disabled={sending || !text.trim()} onClick={onSend}>Send answer</button>
        <span className="grow" />
        <label className="autoread"><input type="checkbox" checked={autoRead} onChange={(e) => { setAutoRead(e.target.checked); if (!e.target.checked) hush(); }} /> Read questions aloud</label>
        <button type="button" className="btn" disabled={sending} onClick={onSkip}>Skip question</button>
      </div>
      <span className="fine">Edit the text before you send, to fix any words it misheard. Ctrl or Cmd + Enter sends. {dict.supported && "Your browser's speech service (Google in Chrome, Microsoft in Edge, Apple in Safari) turns your voice into text."}</span>
    </div>
  );
}
