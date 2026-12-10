import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (!apiKey) {
  console.error(
    "Missing GEMINI_API_KEY. Add GEMINI_API_KEY to GitHub Repository Secrets (Settings -> Secrets and variables -> Actions) and re-run."
  );
  process.exit(1);
}

const SCRIPT = [
  "AI is no longer just a tool — it's becoming our co-pilot.",
  "From writing software to discovering new medicines and designing media, ideas now turn into reality in seconds.",
  "With personalized tutors, clean-energy modeling, and open science, breakthroughs happen at planetary scale.",
  "The future isn't AI replacing us. It's what we build together."
].join(" ");

function wrapPcmAsWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

async function main() {
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const interaction = await ai.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: `Read in a clear, inspiring, confident documentary voiceover pace (around 18-19 seconds total): ${SCRIPT}`,
    response_modalities: ["audio"],
    generation_config: {
      speech_config: [{ voice: "Kore", language: "en-US" }]
    }
  });

  let audioBase64 = null;
  let mimeType = "";

  for (const step of interaction.steps || []) {
    if (step.type === "model_output") {
      for (const content of step.content || []) {
        if (content.type === "audio" && content.data) {
          audioBase64 = content.data;
          mimeType = content.mime_type || "";
          break;
        }
      }
    }
    if (audioBase64) break;
  }

  if (!audioBase64) {
    console.error("Gemini TTS returned no audio data:", JSON.stringify(interaction, null, 2));
    process.exit(1);
  }

  const raw = Buffer.from(audioBase64, "base64");
  const isWav = raw.slice(0, 4).toString("ascii") === "RIFF";
  const outputBuffer = isWav ? raw : wrapPcmAsWav(raw, 24000, 1, 16);

  const outPath = path.resolve("assets/voiceover.wav");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, outputBuffer);
  console.log(`Wrote Gemini TTS audio (${mimeType || "audio/wav"}, ${outputBuffer.length} bytes) -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
