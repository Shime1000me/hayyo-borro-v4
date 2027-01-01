const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const recBtn = document.getElementById("recBtn");
const timerEl = document.getElementById("timer");
const resultEl = document.getElementById("result");
const copyBtn = document.getElementById("copyBtn");
const statusEl = document.getElementById("status");

let mediaRecorder = null;
let audioChunks = [];
let recording = false;
let recTimeout = null;
let timerInterval = null;
let seconds = 0;

const worker = new Worker("worker.js?v=4", { type: "module" });
worker.postMessage({ type: "load" });

worker.onmessage = (e) => {
  const { type, text, raw, error, device } = e.data;

  if (type === "ready") {
    statusEl.textContent = "Ready (" + (device || "wasm") + ")";
    recBtn.disabled = false;
  }

  if (type === "result") {
    if (!text) {
      statusEl.textContent = "No speech detected — please record again.";
      return;
    }
    resultEl.value = text;
    resultEl.style.display = "block";
    copyBtn.style.display = "block";
    recBtn.disabled = false;
    statusEl.textContent = "Done. Edit and copy.";
    console.log("RAW:", JSON.stringify(raw));
  }

  if (type === "error") {
    statusEl.textContent = "Error: " + error;
    recBtn.disabled = false;
  }
};

function resetTimer() {
  seconds = 0;
  timerEl.textContent = "";
  clearInterval(timerInterval);
}

function startTimer() {
  seconds = 0;
  timerEl.textContent = "00:00";
  timerInterval = setInterval(() => {
    seconds++;
    const m = String(Math.floor(seconds / 60)).padStart(2, "0");
    const s = String(seconds % 60).padStart(2, "0");
    timerEl.textContent = `${m}:${s} / 01:00`;
  }, 1000);
}

async function decodeTo16kMono(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const tmpCtx = new AudioCtx();

  const decoded = await tmpCtx.decodeAudioData(arrayBuffer);
  try { await tmpCtx.close(); } catch {}

  const targetRate = 16000;
  const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, length, targetRate);

  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);

  const rendered = await offline.startRendering();
  const audio = new Float32Array(rendered.getChannelData(0));

  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    const v = Math.abs(audio[i]);
    if (v > peak) peak = v;
  }
  if (peak > 0) {
    const gain = 0.95 / peak;
    for (let i = 0; i < audio.length; i++) audio[i] *= gain;
  }
  return audio;
}

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    let mimeType = "";
    if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
      mimeType = "audio/webm;codecs=opus";
    } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
      mimeType = "audio/mp4";
    }

    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    audioChunks = [];

    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) audioChunks.push(ev.data);
    };

    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearTimeout(recTimeout);
      resetTimer();

      try {
        const blob = new Blob(audioChunks, {
          type: mediaRecorder.mimeType || "audio/webm"
        });
        audioChunks = [];

        const audio = await decodeTo16kMono(blob);

        statusEl.textContent = "Transcribing on-device…";
        recBtn.disabled = true;
        worker.postMessage({ type: "transcribe", audio }, [audio.buffer]);
      } catch (err) {
        statusEl.textContent = "Audio error: " + (err?.message || err);
        recBtn.disabled = false;
      }
    };

    mediaRecorder.start();
    recording = true;
    recBtn.classList.add("recording");
    recBtn.textContent = "■ Stop";
    statusEl.textContent = "";
    startTimer();

    recTimeout = setTimeout(() => {
      if (recording) stopRecording();
    }, 60000);
  } catch (err) {
    statusEl.textContent = "Mic error: " + (err?.message || err);
  }
}

function stopRecording() {
  if (!mediaRecorder || !recording) return;
  recording = false;
  recBtn.classList.remove("recording");
  recBtn.textContent = "● REC (max 60s)";
  recBtn.disabled = true;
  mediaRecorder.stop();
}

recBtn.addEventListener("click", () => {
  if (recording) stopRecording();
  else startRecording();
});

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(resultEl.value);
    statusEl.textContent = "Copied!";
    if (tg) tg.close();
  } catch {
    resultEl.select();
    document.execCommand("copy");
    statusEl.textContent = "Copied!";
  }
});
