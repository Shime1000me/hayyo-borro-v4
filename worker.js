import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.0';

env.allowRemoteModels = true;
env.allowLocalModels = false;

const HF_REPO = "Shime1000me/hayyo-borro-onnx-v4";
const REVISION = "83f041d";

let transcriber = null;

function hasSpeech(audio, sr = 16000) {
  if (!audio || audio.length < sr * 0.4) return false;
  let energy = 0;
  for (let i = 0; i < audio.length; i++) energy += audio[i] * audio[i];
  const rms = Math.sqrt(energy / audio.length);
  return rms > 0.008;
}

async function loadPipeline() {
  const devices = ["wasm", "webgpu"];
  let lastErr = null;

  for (const device of devices) {
    try {
      const p = await pipeline(
        "automatic-speech-recognition",
        HF_REPO,
        {
          device,
          dtype: "q8",
          subfolder: "",
          revision: REVISION
        }
      );
      return { pipeline: p, device };
    } catch (err) {
      lastErr = err;
      console.warn("Failed device:", device, err);
    }
  }
  throw lastErr || new Error("Failed to load v4 Whisper Tiny Sidaama model");
}

self.onmessage = async (e) => {
  const { type, audio } = e.data;

  try {
    if (type === "load") {
      const { pipeline: p, device } = await loadPipeline();
      transcriber = p;
      self.postMessage({ type: "ready", device });
    }

    if (type === "transcribe" && transcriber) {
      if (!hasSpeech(audio, 16000)) {
        self.postMessage({ type: "result", text: "", raw: "" });
        return;
      }

      const out = await transcriber(audio, {
        task: "transcribe"
      });

      const raw = out.text || "";
      const text = raw.replace(/\s+/g, " ").trim();

      self.postMessage({ type: "result", text, raw });
    }
  } catch (err) {
    self.postMessage({ type: "error", error: err?.message || String(err) });
  }
};
