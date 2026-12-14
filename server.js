import express from "express";
import cors from "cors";
import { configDotenv } from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

configDotenv();

const app = express();
app.use(cors());
app.use(express.json({ limit: "20kb" }));
app.use(express.static("public")); // put your HTML at public/index.html

if (!process.env.GEMINI_API_KEY) {
  console.error("Missing GEMINI_API_KEY in .env");
  process.exit(1);
}

const genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY,apiVersion: "v1beta" });

const MODELS = [
  process.env.GEMINI_MODEL || "gemini-2.5-flash-lite",
  "gemini-2.5-flash" // fallback if the first model is overloaded
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function generate(prompt, json) {
  const rule = json
    ? "Reply with valid JSON only. No markdown, no commentary.\n\n"
    : "Reply in plain text only. No markdown.\n\n";

  let lastErr;
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await genai.models.generateContent({
          model,
          contents: rule + prompt,
          config: {
            maxOutputTokens: 4096,
            ...(json ? { responseMimeType: "application/json" } : {})
          }
        });
        return r.text;
      } catch (e) {
        lastErr = e;
        const retryable = [429, 500, 503, 504].includes(e.status);
        if (!retryable) throw e; // bad key, bad request, etc.
        await sleep(1000 * 2 ** attempt); // wait 1s, 2s, 4s
      }
    }
  }
  throw lastErr;
}
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.post("/api/ai", async (req, res) => {
  const { prompt, json } = req.body || {};
  if (typeof prompt !== "string" || prompt.length > 4000) {
    return res.status(400).json({ error: "bad prompt" });
  }
  try {
    const text = await generate(prompt, json);
    res.json({ text });
  } catch (e) {
    console.error("Gemini error:", e.status, e.message);
    res.status(e.status === 429 ? 429 : 503).json({ error: "AI is busy, try again" });
  }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, (err) => {
  if (err) {
    console.error("Failed to start:", err.message);
    process.exit(1);
  }
  console.log(`Running on http://localhost:${PORT}`);
});
