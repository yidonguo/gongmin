import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import civicsData from "../src/data/civicsData.json" with { type: "json" };

const ROOT = process.cwd();
const AUDIO_ROOT = path.join(ROOT, "public", "audio");
const DEFAULT_MODEL = "gpt-4o-mini-tts";
const DEFAULT_VOICE = "alloy";
const DEFAULT_FORMAT = "mp3";

async function loadEnvFile(filePath) {
  const values = {};

  try {
    const raw = await fs.readFile(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) {
        continue;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, "");
      values[key] = value;
    }
  } catch {
    // Ignore missing env files.
  }

  return values;
}

function getArgValue(name, fallback) {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function padId(value) {
  return String(value).padStart(3, "0");
}

function padAnswerIndex(value) {
  return String(value + 1).padStart(2, "0");
}

function questionPath(itemId, language, extension) {
  return path.join(AUDIO_ROOT, "questions", language, `${padId(itemId)}.${extension}`);
}

function answerPath(itemId, answerIndex, language, extension) {
  return path.join(
    AUDIO_ROOT,
    "answers",
    language,
    `${padId(itemId)}-${padAnswerIndex(answerIndex)}.${extension}`,
  );
}

function buildJobs({ includeQuestions, includeAnswers, languages, format }) {
  const jobs = [];

  for (const item of civicsData) {
    if (includeQuestions) {
      if (languages.includes("en")) {
        jobs.push({
          text: item.question.en,
          outputPath: questionPath(item.id, "en", format),
        });
      }
      if (languages.includes("zh")) {
        jobs.push({
          text: item.question.zh,
          outputPath: questionPath(item.id, "zh", format),
        });
      }
    }

    if (includeAnswers) {
      item.answers.forEach((answer, answerIndex) => {
        if (languages.includes("en")) {
          jobs.push({
            text: answer.en,
            outputPath: answerPath(item.id, answerIndex, "en", format),
          });
        }
        if (languages.includes("zh")) {
          jobs.push({
            text: answer.zh,
            outputPath: answerPath(item.id, answerIndex, "zh", format),
          });
        }
      });
    }
  }

  return jobs;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function createSpeechFile({ apiKey, voice, format, instructions, text, outputPath, dryRun }) {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  if (dryRun) {
    console.log(`[dry-run] ${path.relative(ROOT, outputPath)} <= ${text.slice(0, 80)}`);
    return;
  }

  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: DEFAULT_MODEL,
      voice,
      input: text,
      instructions,
      response_format: format,
    }),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Speech request failed for ${outputPath}: ${response.status} ${message}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(arrayBuffer));
  console.log(`saved ${path.relative(ROOT, outputPath)}`);
}

async function main() {
  const envFromDotenv = {
    ...(await loadEnvFile(path.join(ROOT, ".env"))),
    ...(await loadEnvFile(path.join(ROOT, ".env.local"))),
  };

  const apiKey = envFromDotenv.OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  const voice =
    envFromDotenv.OPENAI_TTS_VOICE || process.env.OPENAI_TTS_VOICE || DEFAULT_VOICE;
  const format = getArgValue("format", DEFAULT_FORMAT);
  const includeQuestions = !hasFlag("answers-only");
  const includeAnswers = !hasFlag("questions-only");
  const dryRun = hasFlag("dry-run");
  const skipExisting = !hasFlag("overwrite");
  const languages = getArgValue("langs", "en,zh")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const concurrency = Math.max(1, Number(getArgValue("concurrency", "2")));

  if (!dryRun && !apiKey) {
    throw new Error("Missing OPENAI_API_KEY. Add it to .env or your shell before generating audio.");
  }

  if (
    envFromDotenv.OPENAI_API_KEY &&
    process.env.OPENAI_API_KEY &&
    envFromDotenv.OPENAI_API_KEY !== process.env.OPENAI_API_KEY
  ) {
    console.warn("Using OPENAI_API_KEY from .env/.env.local instead of the inherited shell environment.");
  }

  const instructions =
    getArgValue("instructions", "") ||
    "Speak clearly, naturally, and at a steady pace for civics test practice.";

  const jobs = buildJobs({ includeQuestions, includeAnswers, languages, format });
  const pendingJobs = [];

  for (const job of jobs) {
    if (skipExisting && (await fileExists(job.outputPath))) {
      continue;
    }
    pendingJobs.push(job);
  }

  console.log(
    `Preparing ${pendingJobs.length} audio files (${languages.join(", ")}) in ${path.relative(ROOT, AUDIO_ROOT)}.`,
  );

  let cursor = 0;
  async function worker() {
    while (cursor < pendingJobs.length) {
      const job = pendingJobs[cursor];
      cursor += 1;
      await createSpeechFile({
        apiKey,
        voice,
        format,
        instructions,
        text: job.text,
        outputPath: job.outputPath,
        dryRun,
      });
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
