import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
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
  if (Capacitor.isNativePlatform()) {
    void TextToSpeech.stop().catch(() => {});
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

export function speakViaWebSpeech(text: string, accent: AccentType): void {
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

export function speakOfflineTTS(text: string, accent: AccentType): void {
  const lang = accent === 'uk' ? 'en-GB' : 'en-US';
  if (Capacitor.isNativePlatform()) {
    void TextToSpeech.speak({
      text,
      lang,
      rate: 0.95,
      pitch: 1.0,
      volume: 1.0,
    }).catch(() => {
      speakViaWebSpeech(text, accent);
    });
    return;
  }
  speakViaWebSpeech(text, accent);
}

function playOnlineAudioWithFallback(
  url: string,
  fallbackText: string,
  accent: AccentType,
  timeoutMs = 2400
): void {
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
      speakOfflineTTS(fallbackText, accent);
    };

    const timer = window.setTimeout(() => {
      if (!settled && audio.readyState < 2) {
        audio.pause();
        fallback();
      }
    }, timeoutMs);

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
    speakOfflineTTS(fallbackText, accent);
  }
}

export function speakWord(
  word: string,
  accent: AccentType,
  mode: AudioMode
): void {
  const clean = word.trim();
  if (!clean) return;
  stopAudio();

  if (mode === 'tts' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    speakOfflineTTS(clean, accent);
    return;
  }

  const type = accent === 'uk' ? 1 : 2;
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=${type}`;
  playOnlineAudioWithFallback(url, clean, accent, 2200);
}

export function speakSentence(
  sentence: string,
  accent: AccentType,
  mode: AudioMode = 'hybrid'
): void {
  const clean = sentence.trim();
  if (!clean) return;
  stopAudio();

  if (mode === 'tts' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    speakOfflineTTS(clean, accent);
    return;
  }

  const lan = accent === 'uk' ? 'uk' : 'en';
  const url = `https://fanyi.baidu.com/gettts?lan=${lan}&text=${encodeURIComponent(clean)}&spd=3&source=web`;
  playOnlineAudioWithFallback(url, clean, accent, 3200);
}
