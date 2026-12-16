import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "40mb" }));
app.use("/api/", rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "تعداد درخواست‌ها زیاد است. چند دقیقه دیگر دوباره امتحان کن." } }));
const publicFiles = ["styles.css", "app.js", "manifest.webmanifest", "icon.svg", "sw.js"];
app.get(["/", "/index.html"], (_req, res) => res.sendFile(path.join(root, "index.html")));
for (const file of publicFiles) app.get(`/${file}`, (_req, res) => res.sendFile(path.join(root, file)));

app.get("/api/status", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ok: true, configured: Boolean(process.env.OPENAI_API_KEY), model });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "کلید API روی سرور تنظیم نشده است. در Environment متغیر OPENAI_API_KEY را اضافه کن." });
    const messages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-18) : [];
    if (!messages.length) return res.status(400).json({ error: "پیامی برای پردازش ارسال نشده است." });
    const input = messages.map((m) => {
      const content = [];
      if (typeof m.text === "string" && m.text.trim()) content.push({ type: "input_text", text: m.text.slice(0, 30000) });
      if (Array.isArray(m.images)) {
        for (const image of m.images.slice(0, 3)) {
          if (typeof image === "string" && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(image)) {
            content.push({ type: "input_image", image_url: image, detail: "auto" });
          }
        }
      }
      return { role: m.role === "assistant" ? "assistant" : "user", content: content.length ? content : [{ type: "input_text", text: "(پیام بدون متن)" }] };
    });
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        instructions: "You are NEXORA, a thoughtful, capable, friendly AI assistant. Reply in the user's language, defaulting to Persian. Be accurate, structured and practical. If uncertain, say so. Use Markdown where useful.",
        input,
        max_output_tokens: 3000
      }),
      signal: AbortSignal.timeout(90000)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = data?.error?.message || `خطای سرویس مدل (${upstream.status})`;
      console.error("AI provider error:", upstream.status, detail);
      return res.status(502).json({ error: detail });
    }
    const answer = (data.output || [])
      .filter(item => item.type === "message")
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");
    return res.json({ answer: answer || "پاسخی از موتور هوش مصنوعی دریافت نشد." });
  } catch (error) {
    console.error("Chat route error:", error);
    return res.status(500).json({ error: error.name === "TimeoutError" ? "زمان پاسخ‌گویی تمام شد؛ دوباره تلاش کن." : "خطای داخلی سرور رخ داد." });
  }
});

app.use((_req, res) => res.status(404).send("Not found"));
app.listen(port, () => console.log(`NEXORA Ultimate running on port ${port}`));
