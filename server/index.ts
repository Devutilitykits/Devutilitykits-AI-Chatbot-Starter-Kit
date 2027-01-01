import express from "express";
import cors from "cors";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
const dbPath = process.env.DATABASE_PATH || "./data/chat.db";
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
const db = new Database(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(conversation_id) REFERENCES conversations(id));
`);
const now = () => new Date().toISOString();
const providers = ["openai", "anthropic", "gemini", "ollama"];
app.get("/api/health", (_req, res) => res.json({ ok: true, providers }));
app.get("/api/conversations", (_req, res) => {
  res.json(db.prepare("SELECT * FROM conversations ORDER BY updated_at DESC").all());
});
app.post("/api/conversations", (req, res) => {
  const id = randomUUID(), title = (req.body.title || "New conversation").slice(0, 100);
  const provider = providers.includes(req.body.provider) ? req.body.provider : "openai";
  const model = req.body.model || "gpt-4o-mini";
  db.prepare("INSERT INTO conversations VALUES (?, ?, ?, ?, ?, ?)").run(id, title, provider, model, now(), now());
  res.json({ id, title, provider, model });
});
app.get("/api/conversations/:id/messages", (req, res) => {
  res.json(db.prepare("SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at").all(req.params.id));
});
app.patch("/api/conversations/:id", (req, res) => {
  db.prepare("UPDATE conversations SET title=?, updated_at=? WHERE id=?").run(String(req.body.title || "New conversation").slice(0,100), now(), req.params.id);
  res.json({ ok: true });
});
app.delete("/api/conversations/:id", (req, res) => {
  db.prepare("DELETE FROM messages WHERE conversation_id=?").run(req.params.id);
  db.prepare("DELETE FROM conversations WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});
app.post("/api/chat/stream", async (req, res) => {
  const { conversationId, messages, provider = "openai", model = "gpt-4o-mini", temperature = 0.7 } = req.body;
  if (!conversationId || !Array.isArray(messages) || !messages.length) return res.status(400).json({ error: "conversationId and messages are required" });
  if (!providers.includes(provider)) return res.status(400).json({ error: "Unsupported provider" });
  const userMessage = messages[messages.length - 1];
  if (userMessage?.role !== "user" || typeof userMessage.content !== "string") return res.status(400).json({ error: "Last message must be a user message" });
  const conversation = db.prepare("SELECT id FROM conversations WHERE id=?").get(conversationId);
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  const saved = db.prepare("SELECT id FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 1").get(conversationId);
  // Persist this user turn before streaming; frontend sends only current unsaved user turn.
  db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?)").run(randomUUID(), conversationId, "user", userMessage.content, now());
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let full = "";
  try {
    const history = db.prepare("SELECT role, content FROM messages WHERE conversation_id=? ORDER BY created_at").all(conversationId) as {role:string;content:string}[];
    if (provider === "openai") {
      if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured on the server.");
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const stream = await client.chat.completions.create({ model, temperature, stream: true, messages: history as OpenAI.Chat.Completions.ChatCompletionMessageParam[] });
      for await (const chunk of stream) { const token = chunk.choices[0]?.delta?.content || ""; if (token) { full += token; send("token", { token }); } }
    } else if (provider === "anthropic") {
      if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured on the server.");
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const stream = client.messages.stream({ model, max_tokens: 4096, temperature, messages: history.filter(m=>m.role!=="system").map(m=>({role:m.role as "user"|"assistant",content:m.content})) });
      for await (const event of stream) if (event.type === "content_block_delta" && event.delta.type === "text_delta") { full += event.delta.text; send("token", { token: event.delta.text }); }
    } else if (provider === "gemini") {
      if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured on the server.");
      const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const genModel = client.getGenerativeModel({ model, generationConfig: { temperature } });
      const chat = genModel.startChat({ history: history.slice(0,-1).map(m=>({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })) });
      const result = await chat.sendMessageStream(userMessage.content);
      for await (const chunk of result.stream) { const token = chunk.text(); full += token; send("token", { token }); }
    } else {
      const endpoint = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
      const response = await fetch(`${endpoint}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: history, stream: true, options: { temperature } }) });
      if (!response.ok || !response.body) throw new Error(`Ollama returned ${response.status}. Check that Ollama is running and the model is installed.`);
      const reader = response.body.getReader(), decoder = new TextDecoder();
      while (true) { const { done, value } = await reader.read(); if (done) break; for (const line of decoder.decode(value, { stream: true }).split("\n").filter(Boolean)) { const part = JSON.parse(line); const token = part.message?.content || ""; if (token) { full += token; send("token", { token }); } } }
    }
    db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?)").run(randomUUID(), conversationId, "assistant", full, now());
    db.prepare("UPDATE conversations SET updated_at=?, title=CASE WHEN title='New conversation' THEN ? ELSE title END WHERE id=?").run(now(), userMessage.content.slice(0,48), conversationId);
    send("done", { ok: true });
  } catch (error) {
    send("error", { message: error instanceof Error ? error.message : "AI provider request failed" });
  } finally { res.end(); }
});
const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`AI Chat API running at http://localhost:${port}`));
