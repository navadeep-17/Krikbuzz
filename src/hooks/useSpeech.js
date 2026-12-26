import { useEffect, useRef, useState } from 'react';

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const REASONS = {
  'not-allowed':
    'Microphone access is blocked. Allow it in your browser settings, or type instead.',
  'service-not-allowed': 'Voice input is turned off on this device. Type your question instead.',
  'audio-capture': 'No microphone was found. Type your question instead.',
  network: 'Voice input needs a connection. Type your question instead.',
  'no-speech': 'Nothing was heard. Try again, or type your question.',
};

/** Voice in: the transcript lands in the text box for the fan to check, and is never auto-sent. */
export function useDictation(onText, onError) {
  const [listening, setListening] = useState(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  const start = () => {
    const recognition = new (Recognition())();
    active.current = recognition;
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.onresult = (event) =>
      onText(
        [...event.results]
          .map((result) => result[0].transcript)
          .join(' ')
          .slice(0, 300),
      );
    recognition.onerror = ({ error }) => {
      if (error !== 'aborted') onError(REASONS[error] || 'Voice input failed. Type instead.');
    };
    recognition.onend = () => setListening(false);
    try {
      recognition.start();
      setListening(true);
    } catch {
      onError('Voice input could not start. Type your question instead.');
    }
  };
  return {
    supported: Boolean(Recognition()),
    listening,
    toggle: () => (listening ? active.current?.stop() : start()),
  };
}

/** Voice out: reads one answer at a time, only when asked. */
export function useReader() {
  const [reading, setReading] = useState(null);
  const supported = 'speechSynthesis' in window;
  useEffect(() => () => supported && window.speechSynthesis.cancel(), [supported]);
  const toggle = (id, text) => {
    window.speechSynthesis.cancel();
    if (reading === id) return setReading(null);
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = 'en-IN';
    speech.onend = speech.onerror = () =>
      setReading((current) => (current === id ? null : current));
    setReading(id);
    window.speechSynthesis.speak(speech);
  };
  return { supported, reading, toggle };
}
