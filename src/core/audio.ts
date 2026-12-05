import type { AccentType, AudioMode } from '../types';

let currentAudio: HTMLAudioElement | null = null;

export function stopAudio(): void {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function pickVoiceForAccent(accent: AccentType): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  const targetPrefix = accent === 'uk' ? 'en-gb' : 'en-us';
  const normalizedMatch = voices.find((v) =>
    v.lang.toLowerCase().replace('_', '-').startsWith(targetPrefix)
  );
  if (normalizedMatch) return normalizedMatch;
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? null;
}

export function speakViaTTS(text: string, accent: AccentType): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
  const voice = pickVoiceForAccent(accent);
  if (voice) {
    utter.voice = voice;
  }
  utter.rate = 0.95;
  window.speechSynthesis.speak(utter);
}

export function speakWord(
  word: string,
  accent: AccentType,
  mode: AudioMode
): void {
  const clean = word.trim();
  if (!clean) return;
  stopAudio();

  if (mode === 'tts' || typeof navigator !== 'undefined' && !navigator.onLine) {
    speakViaTTS(clean, accent);
    return;
  }

  const type = accent === 'uk' ? 1 : 2;
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=${type}`;

  try {
    const audio = new Audio(url);
    currentAudio = audio;
    let settled = false;

    const fallback = () => {
      if (settled) return;
      settled = true;
      if (currentAudio === audio) {
        currentAudio = null;
      }
      speakViaTTS(clean, accent);
    };

    const timer = window.setTimeout(() => {
      if (!settled && audio.readyState < 2) {
        audio.pause();
        fallback();
      }
    }, 2200);

    audio.onended = () => {
      settled = true;
      window.clearTimeout(timer);
      if (currentAudio === audio) {
        currentAudio = null;
      }
    };

    audio.onerror = () => {
      window.clearTimeout(timer);
      fallback();
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        window.clearTimeout(timer);
        fallback();
      });
    }
  } catch {
    speakViaTTS(clean, accent);
  }
}

export function speakSentence(sentence: string, accent: AccentType): void {
  const clean = sentence.trim();
  if (!clean) return;
  stopAudio();
  speakViaTTS(clean, accent);
}
