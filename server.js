
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);

const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "40mb" }));

app.use("/api/", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false
}));

app.get(["/", "/index.html"], (req, res) => {
  res.sendFile(path.join(root, "index.html"));
});

for (const file of [
  "styles.css",
  "app.js",
  "manifest.webmanifest",
  "icon.svg",
  "sw.js"
]) {
  app.get("/" + file, (req, res) => {
    res.sendFile(path.join(root, file));
  });
}

app.get("/api/status", (req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env.GROQ_API_KEY),
    provider: "Groq",
    model: MODEL
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const key = process.env.GROQ_API_KEY;

    if (!key) {
      return res.status(503).json({
        error: "کلید GROQ_API_KEY تنظیم نشده است."
      });
    }

    const incoming = req.body?.messages;

    if (!Array.isArray(incoming) || incoming.length === 0) {
      return res.status(400).json({
        error: "پیام خالی است."
      });
    }

    if (incoming.some(m =>
      Array.isArray(m.images) && m.images.length > 0
    )) {
      return res.status(400).json({
        error: "مدل فعلی فقط پیام متنی را پشتیبانی می‌کند."
      });
    }

    const messages = [
      {
        role: "system",
        content:
          "You are NEXORA, an intelligent and helpful assistant. Reply in Persian when the user writes Persian. Be accurate, friendly and detailed."
      },
      ...incoming.slice(-18).map(m => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.text || "").slice(0, 30000)
      }))
    ];

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${key}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          messages,
          max_completion_tokens: 3000
        }),
        signal: AbortSignal.timeout(90000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Groq error:", data);
      return res.status(502).json({
        error: data?.error?.message || "خطا در ارتباط با Groq"
      });
    }

    const answer = data.choices?.[0]?.message?.content;

    return res.json({
      answer: answer || "پاسخی دریافت نشد."
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "خطای داخلی سرور. دوباره تلاش کن."
    });
  }
});

app.use((req, res) => {
  res.status(404).send("Not found");
});

app.listen(port, () => {
  console.log("NEXORA running with Groq on port " + port);
});
