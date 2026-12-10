import { GoogleGenAI } from "@google/genai";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (!apiKey) {
  console.error("Missing GEMINI_API_KEY.");
  process.exit(1);
}

const SCRIPT = [
  "AI isn't just a tool anymore — it's your co-pilot.",
  "Writing code in seconds. Unlocking new cures in days.",
  "Turning raw ideas into reality at planetary scale.",
  "AI won't replace us. The future is what we build together."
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

function extractFirstContent(interaction, type) {
  for (const step of interaction.steps || []) {
    if (step.type === "model_output") {
      for (const content of step.content || []) {
        if (content.type === type && content.data) {
          return content;
        }
      }
    }
  }
  return null;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    )
  ]);
}

async function generateVoiceover(ai) {
  const interaction = await withTimeout(
    ai.interactions.create({
      model: "gemini-3.8-flash-tts",
      input: `Speak with high energy, crisp cinematic trailer pacing (about 17-19 seconds total): ${SCRIPT}`,
      response_modalities: ["audio"],
      generation_config: {
        speech_config: [{ voice: "Kore", language: "en-US" }]
      }
    }),
    35000,
    "gemini-3.8-flash-tts"
  );

  const audio = extractFirstContent(interaction, "audio");
  if (!audio) throw new Error("Gemini TTS returned no audio data");

  const raw = Buffer.from(audio.data, "base64");
  const isWav = raw.slice(0, 4).toString("ascii") === "RIFF";
  const out = isWav ? raw : wrapPcmAsWav(raw, 24000, 1, 16);
  fs.writeFileSync(path.resolve("assets/voiceover.wav"), out);
  console.log(`Wrote assets/voiceover.wav (${out.length} bytes)`);
}

async function generateMusic(ai) {
  const outPath = path.resolve("assets/music.wav");
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: "lyria-3.5",
        input:
          "Driving futuristic electronic synthwave pulse, deep sub bass, inspiring cinematic tech trailer music, 128 BPM, instrumental only, no vocals",
        response_modalities: ["audio"]
      }),
      30000,
      "lyria-3.5"
    );
    const audio = extractFirstContent(interaction, "audio");
    if (audio) {
      const raw = Buffer.from(audio.data, "base64");
      const isWav = raw.slice(0, 4).toString("ascii") === "RIFF";
      const out = isWav ? raw : wrapPcmAsWav(raw, 48000, 2, 16);
      fs.writeFileSync(outPath, out);
      console.log(`Wrote Lyria music -> assets/music.wav (${out.length} bytes)`);
      return;
    }
  } catch (err) {
    console.warn("Lyria 3.5 unavailable, synthesizing FFmpeg electronic pulse bed:", err.message);
  }

  // Fallback: crisp 20s futuristic sub-bass + pulse bed via FFmpeg
  execSync(
    `ffmpeg -y -f lavfi -i "sine=frequency=55:duration=20" -f lavfi -i "sine=frequency=110:duration=20" -filter_complex "[0:a]volume=0.35,tremolo=f=2.133:d=0.65[a0];[1:a]volume=0.18,tremolo=f=4.266:d=0.8[a1];[a0][a1]amix=inputs=2,lowpass=f=420,afade=t=in:d=0.6,afade=t=out:st=18.2:d=1.8" "${outPath}"`,
    { stdio: "inherit" }
  );
  console.log("Wrote synthesized assets/music.wav");
}

function generateSfx() {
  // Whip-pan whoosh (0.35s filtered noise sweep)
  execSync(
    `ffmpeg -y -f lavfi -i "anoisesrc=d=0.35:c=pink:a=0.6" -af "bandpass=f=900:w=600,afade=t=in:d=0.08,afade=t=out:st=0.12:d=0.23,volume=0.65" "${path.resolve("assets/sfx-whoosh.wav")}"`,
    { stdio: "inherit" }
  );
  // Cinematic sub-bass impact (0.55s)
  execSync(
    `ffmpeg -y -f lavfi -i "sine=frequency=90:duration=0.55" -af "asetrate=44100*0.65,aresample=44100,afade=t=out:st=0.05:d=0.5,volume=0.85" "${path.resolve("assets/sfx-impact.wav")}"`,
    { stdio: "inherit" }
  );
  console.log("Wrote assets/sfx-whoosh.wav and assets/sfx-impact.wav");
}

async function generatePlates(ai) {
  const prompts = [
    "Cinematic ultra-wide 16:9 dark sci-fi neural core glowing electric cyan and violet in deep obsidian space, anamorphic lens flare, shallow depth of field, photorealistic, no text",
    "Cinematic 16:9 macro shot of glowing holographic code streams and futuristic glass circuit architecture in a dark studio, cyan and indigo rim lighting, no text",
    "Cinematic 16:9 futuristic biotechnology laboratory hologram showing glowing translucent DNA helix and molecular particles in dark space, cyan and magenta lighting, no text",
    "Cinematic 16:9 view of planet Earth from orbit at night with glowing golden and cyan AI data networks spanning continents, dramatic atmosphere, no text",
    "Cinematic 16:9 silhouette of a human creator standing before a radiant luminous AI light sphere with volumetric god rays, inspiring epic atmosphere, no text"
  ];

  await Promise.all(
    prompts.map(async (prompt, i) => {
      const outPath = path.resolve(`assets/plate-${i + 1}.jpg`);
      let saved = false;
      for (const model of ["gemini-3.1-flash-image", "gemini-2.5-flash-image"]) {
        try {
          const interaction = await withTimeout(
            ai.interactions.create({
              model,
              input: prompt,
              response_modalities: ["image"],
              generation_config: {
                image_config: { aspect_ratio: "16:9" }
              }
            }),
            30000,
            `${model} plate-${i + 1}`
          );
          const img = extractFirstContent(interaction, "image");
          if (img) {
            fs.writeFileSync(outPath, Buffer.from(img.data, "base64"));
            console.log(`Wrote ${outPath} via ${model}`);
            saved = true;
            break;
          }
        } catch (err) {
          console.warn(`Plate ${i + 1} with ${model} failed:`, err.message);
        }
      }
      if (!saved) {
        const colors = ["#0c2d48", "#1a1446", "#2a123f", "#0b3b3c", "#1e1b4b"];
        execSync(
          `ffmpeg -y -f lavfi -i "color=c=${colors[i]}:s=1920x1080:d=1" -frames:v 1 "${outPath}"`,
          { stdio: "inherit" }
        );
        console.log(`Wrote fallback ${outPath}`);
      }
    })
  );
}

async function main() {
  fs.mkdirSync(path.resolve("assets"), { recursive: true });
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });

  await generateVoiceover(ai);
  await generateMusic(ai);
  generateSfx();
  await generatePlates(ai);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
