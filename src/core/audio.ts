import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { db } from '../db/database';
import type { AccentType, AudioMode } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let activeTimer: number | null = null;
let activeObjectUrl: string | null = null;
let activePlaybackId = 0;

export function base64ToAudioBlob(
  base64: string,
  mimeType = 'audio/mpeg'
): Blob {
  const cleaned = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function stopAudio(): void {
  activePlaybackId += 1;

  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }

  if (currentAudio) {
    // Detach all callbacks BEFORE clearing src so aborting never triggers fallback
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.onplaying = null;
    currentAudio.pause();
    currentAudio.removeAttribute('src');
    currentAudio.load();
    currentAudio = null;
  }

  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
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

function playBlobForPlayback(blob: Blob, playbackId: number): boolean {
  if (playbackId !== activePlaybackId) return false;
  try {
    const objUrl = URL.createObjectURL(blob);
    activeObjectUrl = objUrl;
    const audio = new Audio(objUrl);
    currentAudio = audio;

    audio.onended = () => {
      if (playbackId !== activePlaybackId) return;
      if (currentAudio === audio) {
        currentAudio = null;
      }
      if (activeObjectUrl === objUrl) {
        URL.revokeObjectURL(objUrl);
        activeObjectUrl = null;
      }
    };

    audio.onerror = () => {
      if (playbackId !== activePlaybackId) return;
      if (currentAudio === audio) {
        currentAudio = null;
      }
      if (activeObjectUrl === objUrl) {
        URL.revokeObjectURL(objUrl);
        activeObjectUrl = null;
      }
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay restriction or decode issue
      });
    }
    return true;
  } catch {
    return false;
  }
}

function playOnlineUrlWeb(
  url: string,
  fallbackText: string,
  accent: AccentType,
  mode: AudioMode,
  playbackId: number,
  timeoutMs: number
): void {
  if (playbackId !== activePlaybackId) return;

  const triggerFallback = () => {
    if (playbackId !== activePlaybackId) return;
    if (activeTimer !== null) {
      window.clearTimeout(activeTimer);
      activeTimer = null;
    }
    if (currentAudio) {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      currentAudio.onplaying = null;
      currentAudio.pause();
      currentAudio.removeAttribute('src');
      currentAudio = null;
    }
    if (mode === 'hybrid') {
      speakOfflineTTS(fallbackText, accent);
    }
  };

  try {
    const audio = new Audio(url);
    currentAudio = audio;

    activeTimer = window.setTimeout(() => {
      if (playbackId !== activePlaybackId) return;
      if (audio.readyState < 2) {
        triggerFallback();
      }
    }, timeoutMs);

    audio.onplaying = () => {
      if (playbackId !== activePlaybackId) return;
      if (activeTimer !== null) {
        window.clearTimeout(activeTimer);
        activeTimer = null;
      }
    };

    audio.onended = () => {
      if (playbackId !== activePlaybackId) return;
      if (activeTimer !== null) {
        window.clearTimeout(activeTimer);
        activeTimer = null;
      }
      if (currentAudio === audio) {
        currentAudio = null;
      }
    };

    audio.onerror = () => {
      triggerFallback();
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        triggerFallback();
      });
    }
  } catch {
    triggerFallback();
  }
}

async function fetchNativeAudioBlob(url: string): Promise<Blob | null> {
  try {
    const resp = await CapacitorHttp.get({
      url,
      responseType: 'blob',
      connectTimeout: 6000,
      readTimeout: 6000,
    });
    if (resp.status < 200 || resp.status >= 300) {
      return null;
    }
    const headers = resp.headers ?? {};
    const ctKey = Object.keys(headers).find(
      (k) => k.toLowerCase() === 'content-type'
    );
    const contentType = ctKey ? String(headers[ctKey]).toLowerCase() : '';
    if (
      contentType &&
      !contentType.includes('audio') &&
      !contentType.includes('octet-stream')
    ) {
      return null;
    }
    if (typeof resp.data !== 'string' || resp.data.length < 200) {
      return null;
    }
    return base64ToAudioBlob(resp.data, 'audio/mpeg');
  } catch {
    return null;
  }
}

async function playAudioPipeline(params: {
  cacheKey: string;
  onlineUrl: string;
  fallbackText: string;
  accent: AccentType;
  mode: AudioMode;
  timeoutMs: number;
}): Promise<void> {
  const { cacheKey, onlineUrl, fallbackText, accent, mode, timeoutMs } = params;
  stopAudio();
  const myId = activePlaybackId;

  if (mode === 'tts') {
    speakOfflineTTS(fallbackText, accent);
    return;
  }

  // 1. Try local IndexedDB audio cache first (0ms offline playback)
  try {
    const cached = await db.audioCache.get(cacheKey);
    if (myId !== activePlaybackId) return;
    if (cached?.blob && cached.blob.size > 0) {
      if (playBlobForPlayback(cached.blob, myId)) {
        return;
      }
    }
  } catch {
    // Continue to online/fallback if cache lookup fails
  }

  if (myId !== activePlaybackId) return;

  // 2. Offline check
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (mode === 'hybrid') {
      speakOfflineTTS(fallbackText, accent);
    }
    return;
  }

  // 3. On Native Android/iOS, fetch via CapacitorHttp (bypasses WebView Referer & CORS) and cache locally
  if (Capacitor.isNativePlatform()) {
    const blob = await fetchNativeAudioBlob(onlineUrl);
    if (myId !== activePlaybackId) return;
    if (blob && blob.size > 0) {
      void db.audioCache
        .put({
          key: cacheKey,
          blob,
          size: blob.size,
          createdAt: Date.now(),
        })
        .catch(() => {});
      if (playBlobForPlayback(blob, myId)) {
        return;
      }
    }
    if (myId === activePlaybackId && mode === 'hybrid') {
      speakOfflineTTS(fallbackText, accent);
    }
    return;
  }

  // 4. Web browser playback (uses <meta name="referrer" content="no-referrer" />)
  playOnlineUrlWeb(onlineUrl, fallbackText, accent, mode, myId, timeoutMs);
}

export function speakWord(
  word: string,
  accent: AccentType,
  mode: AudioMode
): void {
  const clean = word.trim();
  if (!clean) return;
  const type = accent === 'uk' ? 1 : 2;
  const onlineUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=${type}`;
  const cacheKey = `word:${accent}:${clean.toLowerCase()}`;

  void playAudioPipeline({
    cacheKey,
    onlineUrl,
    fallbackText: clean,
    accent,
    mode,
    timeoutMs: 3200,
  });
}

export function speakSentence(
  sentence: string,
  accent: AccentType,
  mode: AudioMode = 'hybrid'
): void {
  const clean = sentence.trim();
  if (!clean) return;
  const lan = accent === 'uk' ? 'uk' : 'en';
  const onlineUrl = `https://fanyi.baidu.com/gettts?lan=${lan}&text=${encodeURIComponent(clean)}&spd=3&source=web`;
  const cacheKey = `sentence:${accent}:${clean}`;

  void playAudioPipeline({
    cacheKey,
    onlineUrl,
    fallbackText: clean,
    accent,
    mode,
    timeoutMs: 4200,
  });
}
