"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Records the microphone and turns speech into text ON THIS DEVICE with Whisper
 * (public/whisper-worker.js). Audio is never uploaded. The caller puts the text in the input so
 * the person can review and edit it before sending.
 */

/** Languages with a usable on-device model (see public/whisper-worker.js). */
export const VOICE_LANGS = new Set(["en", "hi"]);

export type VoiceState = "idle" | "loading" | "recording" | "transcribing" | "error" | "denied";

const MAX_RECORDING_MS = 60_000;
const SAMPLE_RATE = 16_000; // what Whisper expects

export function useWhisper(language: "en" | "hi" | "te", onText: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const [progress, setProgress] = useState(0);
  const workerRef = useRef<Worker | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyRef = useRef<string | null>(null); // language whose model is loaded
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  const supported =
    VOICE_LANGS.has(language) &&
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const worker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;
    const w = new Worker("/whisper-worker.js", { type: "module" });
    w.onmessage = (e: MessageEvent) => {
      const msg = e.data as { type: string; progress?: number; text?: string; language?: string };
      if (msg.type === "progress") {
        setProgress(msg.progress ?? 0);
      } else if (msg.type === "ready") {
        readyRef.current = msg.language ?? null;
      } else if (msg.type === "result") {
        setState("idle");
        if (msg.text) onTextRef.current(msg.text);
      } else if (msg.type === "error") {
        setState("error");
      }
    };
    w.onerror = () => setState("error");
    workerRef.current = w;
    return w;
  }, []);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const start = useCallback(async () => {
    if (!supported || state === "recording" || state === "transcribing") return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      setState("denied");
      return;
    }
    // Start downloading/warming the model while the person speaks.
    if (readyRef.current !== language) worker().postMessage({ type: "load", language });
    streamRef.current = stream;
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      stopTracks();
      if (timerRef.current) clearTimeout(timerRef.current);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
      chunksRef.current = [];
      if (!blob.size) {
        setState("idle");
        return;
      }
      setState(readyRef.current === language ? "transcribing" : "loading");
      try {
        const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
        const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
        const audio = decoded.getChannelData(0).slice();
        void ctx.close();
        worker().postMessage({ type: "transcribe", id: Date.now(), audio, language }, [audio.buffer]);
        if (readyRef.current === language) setState("transcribing");
      } catch {
        setState("error");
      }
    };
    recorderRef.current = recorder;
    recorder.start();
    setState("recording");
    timerRef.current = setTimeout(() => recorder.state === "recording" && recorder.stop(), MAX_RECORDING_MS);
  }, [language, state, supported, worker]);

  const stop = useCallback(() => {
    const r = recorderRef.current;
    if (r && r.state === "recording") r.stop();
  }, []);

  // Once the model is ready while we wait, switch the label from "loading" to "transcribing".
  useEffect(() => {
    if (state !== "loading") return;
    const id = setInterval(() => readyRef.current === language && setState("transcribing"), 300);
    return () => clearInterval(id);
  }, [state, language]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      stopTracks();
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  return { supported, state, progress, start, stop, reset: () => setState("idle") };
}
