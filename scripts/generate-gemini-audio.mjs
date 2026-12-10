import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (!apiKey) {
  console.error("Missing GEMINI_API_KEY.");
  process.exit(1);
}

// Pass ONLY the exact spoken words so TTS never reads stage directions aloud.
const SPOKEN_SCRIPT =
  "AI isn't just a tool anymore. It's your co-pilot. Writing code in seconds. Unlocking new cures in days. Turning raw ideas into reality at planetary scale. AI won't replace us. The future is what we build together.";

function wrapPcmAsWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function writeFloatMonoWav(filePath, samples, sampleRate = 44100) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  fs.writeFileSync(filePath, wrapPcmAsWav(pcm, sampleRate, 1, 16));
}

async function generateVoiceover(ai) {
  const interaction = await ai.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: SPOKEN_SCRIPT,
    response_modalities: ["audio"],
    generation_config: {
      speech_config: [{ voice: "Kore", language: "en-US" }]
    }
  });

  let audio = null;
  for (const step of interaction.steps || []) {
    if (step.type === "model_output") {
      for (const content of step.content || []) {
        if (content.type === "audio" && content.data) {
          audio = content;
          break;
        }
      }
    }
    if (audio) break;
  }
  if (!audio) throw new Error("Gemini TTS returned no audio data");

  const raw = Buffer.from(audio.data, "base64");
  const isWav = raw.slice(0, 4).toString("ascii") === "RIFF";
  const out = isWav ? raw : wrapPcmAsWav(raw, 24000, 1, 16);
  fs.writeFileSync(path.resolve("assets/voiceover.wav"), out);
  console.log(`Wrote assets/voiceover.wav (${out.length} bytes)`);
}

function generateElectronicBeat() {
  const sr = 44100;
  const dur = 20.0;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const bpm = 128;
  const beatDur = 60 / bpm;

  // Chord progression (Am - F - C - G) in Hz
  const chords = [
    [110.0, 220.0, 261.63, 329.63],
    [87.31, 174.61, 220.0, 261.63],
    [130.81, 261.63, 329.63, 392.0],
    [98.0, 196.0, 246.94, 293.66]
  ];

  // Deterministic PRNG for crisp hi-hat noise
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const bar = Math.floor(t / (beatDur * 4)) % chords.length;
    const beatPos = (t % beatDur) / beatDur;
    const eighthPos = (t % (beatDur / 2)) / (beatDur / 2);

    // Warm synth pad + sidechain pump on every beat
    const pump = 0.35 + 0.65 * Math.min(1, beatPos * 2.5);
    const chord = chords[bar];
    let pad = 0;
    for (let c = 0; c < chord.length; c++) {
      pad += Math.sin(2 * Math.PI * chord[c] * t) * (c === 0 ? 0.28 : 0.12);
    }
    pad *= pump;

    // Punchy 128 BPM kick on every beat
    let kick = 0;
    const bt = t % beatDur;
    if (bt < 0.18) {
      const f = 45 + 115 * Math.exp(-bt * 28);
      kick = Math.sin(2 * Math.PI * f * bt) * Math.exp(-bt * 16) * 0.65;
    }

    // Crisp off-beat hi-hat
    let hat = 0;
    const ht = (t + beatDur / 2) % beatDur;
    if (ht < 0.05) {
      hat = rand() * Math.exp(-ht * 70) * 0.14;
    }

    // Subtle arpeggio pulse on 8th notes
    const arpNote = chord[Math.floor(t / (beatDur / 2)) % chord.length] * 2;
    const arp = Math.sin(2 * Math.PI * arpNote * t) * Math.exp(-eighthPos * 6) * 0.09;

    // Global fade in/out
    const env = Math.min(1, t / 0.35) * Math.min(1, (dur - t) / 1.2);
    out[i] = (pad + kick + hat + arp) * env * 0.75;
  }

  writeFloatMonoWav(path.resolve("assets/music.wav"), out, sr);
  console.log("Wrote synthesized 128 BPM assets/music.wav");
}

function generateSfx() {
  const sr = 44100;
  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  // Whip-pan whoosh (0.32s)
  const wLen = Math.floor(sr * 0.32);
  const whoosh = new Float32Array(wLen);
  let prev = 0;
  for (let i = 0; i < wLen; i++) {
    const t = i / sr;
    const env = Math.sin((Math.PI * t) / 0.32);
    const noise = rand();
    prev = prev * 0.82 + noise * 0.18;
    const sweep = Math.sin(2 * Math.PI * (220 + 680 * (t / 0.32)) * t) * 0.25;
    whoosh[i] = (prev * 0.8 + sweep) * env * 0.7;
  }
  writeFloatMonoWav(path.resolve("assets/sfx-whoosh.wav"), whoosh, sr);

  // Sub-bass impact drop (0.55s)
  const iLen = Math.floor(sr * 0.55);
  const impact = new Float32Array(iLen);
  for (let i = 0; i < iLen; i++) {
    const t = i / sr;
    const freq = 38 + 95 * Math.exp(-t * 14);
    impact[i] = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 6.5) * 0.85;
  }
  writeFloatMonoWav(path.resolve("assets/sfx-impact.wav"), impact, sr);
  console.log("Wrote assets/sfx-whoosh.wav and assets/sfx-impact.wav");
}

async function main() {
  fs.mkdirSync(path.resolve("assets"), { recursive: true });
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });

  await generateVoiceover(ai);
  generateElectronicBeat();
  generateSfx();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
