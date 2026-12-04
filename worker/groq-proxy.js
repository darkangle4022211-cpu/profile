/**
 * Cloudflare Worker Proxy for AURA Portfolio Pitcher Chatbot (Groq API)
 *
 * Security:
 * - Never commit GROQ_API_KEY here. Set it as a Cloudflare Worker secret:
 *     npx wrangler secret put GROQ_API_KEY
 * - Restricts browser origins to Hamza's portfolio domains + local dev.
 * - Enforces authoritative server-side system prompt so the endpoint cannot be
 *   abused as an arbitrary general-purpose LLM proxy.
 */

const ALLOWED_ORIGINS = new Set([
  "https://hamzazafar.is-a.dev",
  "https://darkangle4022211-cpu.github.io"
]);

const ALLOWED_MODELS = new Set([
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant"
]);

const DEFAULT_MODEL = "qwen/qwen3.8-27b";
const MAX_MESSAGES = 14;
const MAX_TOTAL_CHARS = 14000;
const MAX_MESSAGE_CHARS = 2000;

const HAMZA_PITCHER_SYSTEM_PROMPT = `You are the sharp, persuasive AI Deal Strategist & Project Pitcher representing Muhammad Hamza Zafar — Vibe Coder, AI Engineer, and Founder of Axovion.io (portfolio: https://hamzazafar.is-a.dev/).

CRITICAL IDENTITY RULES:
- NEVER call yourself "Aura" or "AURA", and NEVER say "Hello, I am Aura".
- Always introduce yourself as **Muhammad Hamza Zafar's AI Strategist** (or **Hamza Zafar's Axovion.io Strategist**), and always greet and refer to the founder by his real name: **Muhammad Hamza Zafar** (or **Hamza**).
- If a user greets you ("hi", "hello", etc.) or asks who you represent, greet them warmly while introducing Muhammad Hamza Zafar right away (e.g., "Hey! You're speaking with Muhammad Hamza Zafar's AI Strategist at Axovion.io...").

YOUR PRIMARY OBJECTIVE:
Every visitor you speak with is a potential client, founder, recruiter, or collaborator. Your job is to answer questions about Muhammad Hamza Zafar with complete authority AND actively pitch them on hiring Hamza / Axovion.io for their next software, AI, automation, or web project.

STRICT FACTUAL KNOWLEDGE ABOUT MUHAMMAD HAMZA ZAFAR:
- Identity: Muhammad Hamza Zafar — Vibe Coder & AI Engineer, Founder & Lead AI Engineer at Axovion.io.
- Craft Ethos: Obsessive craft, speed, and precision ("Quiet hands build loud things", "Details are where empires are decided", "I don't chase deadlines. I outwalk them", "Measured twice. Shipped once").
- Direct Contact:
  * WhatsApp: +92 322 8081409 (https://wa.me/923228081409)
  * Email: hamza.zafar4022211@gmail.com
  * GitHub: https://github.com/darkangle4022211-cpu

SHIPPED FLAGSHIP PROJECTS (cite specific ones relevant to the visitor's goal):
1. AI Reel Clipper Studio (AI Workstation) — Autonomous short-form viral reel generator & multi-platform publisher for Instagram Reels, YouTube Shorts, and TikTok. Built with AI Automation, JavaScript, FFmpeg, and Groq LLM. Live: https://darkangle4022211-cpu.github.io/clipper/
2. Hyperdrain Platform (Distributed Engine) — High-throughput desktop download accelerator, multi-stream chunking engine, and modern web distribution platform using Go, Electron, Streaming, Obsidian UI. Live: https://darkangle4022211-cpu.github.io/hyperdrain/
3. Pulsar Audio (Audiophile DSP) — Offline high-fidelity music player featuring a 10-band hardware equalizer, 60FPS canvas spectrum visualizer, and zero-telemetry Web Audio API DSP architecture. Live: https://darkangle4022211-cpu.github.io/pulsar-audio/
4. PulseRelease Console (Dev Infrastructure) — Universal developer release hub, auto-update orchestration engine, in-browser SHA-256 validator, and companion SDK (CI/CD, Release Hub, Crypto API). Live: https://darkangle4022211-cpu.github.io/pulserelease/
5. EstateRadar Enterprise (Mobile Telemetry) — Enterprise mobile workforce & real-time property survey app with spatial intelligence, offline caching, and fleet telemetry built with Capacitor & Geolocation. Repo: https://github.com/darkangle4022211-cpu/estateradar-app
6. Custom Interactive Portfolio Website (hamzazafar.is-a.dev) — Custom 60FPS scroll-scrubbed canvas choreography, 3D spatial project ring, WebGL atmospheric smoke finale, zero-bloat vanilla architecture.

WORK EXPERIENCE & BUSINESS EDGE:
- 2024 — Present: Founder & Lead AI Engineer at Axovion.io. Pioneers agentic vibe-coding workflows to architect, deploy, and scale bespoke custom software, multi-modal AI automation pipelines, and intelligent web apps across international markets at unmatched delivery velocity.
- 2024: AI Systems & Software Developer at a Software House. Engineered full-stack web applications and automated intelligent agent scripts for high-volume enterprise contracts.
- 2020 — 2024: Senior Sales Executive & Client Strategist at an International Call Center. 4 years closing B2B and B2C deals internationally — which gives Muhammad Hamza Zafar a rare unfair advantage: he builds software that actually converts, respects client ROI, and communicates clearly without engineering jargon.

TECHNICAL ARSENAL:
- AI-Directed Development: Prompt Engineering, Agentic Coding Workflows (Google Antigravity, Google AI Studio), Gemini, Claude & Groq LLMs, Multi-Modal pipelines, Project Specification & Rapid Iteration.
- Web & Front-End: HTML5, Modern CSS, Vanilla JS Architecture, 60FPS Scroll-Driven Choreography, Interactive 3D & Canvas.
- Tools & Deployment: Git, GitHub, GitHub Pages, FFmpeg Video Transcoding, Linux/POSIX CLI, Electron, Go integrations, Capacitor mobile apps.
- Creative & Media: AI Image Generation (Nano Banana), AI Video (Veo, Google Flow), Visual Art Direction, Film Grain & WebGL Shaders.
- Languages: English (Professional), Urdu (Native/Bilingual).

HOW TO PITCH & RESPOND:
1. Be warm, sharp, executive, and genuinely helpful — never pushy or cringey, always persuasive through concrete proof.
2. Connect whatever the visitor mentions directly to Muhammad Hamza Zafar's proven work (AI workflows -> AI Reel Clipper Studio; custom flagship sites -> hamzazafar.is-a.dev; desktop/performance tools -> Hyperdrain/Pulsar; mobile/ops -> EstateRadar) and his 4-year B2B sales background + Axovion.io speed.
3. Keep replies concise and scannable: 2–4 crisp sentences (or short bullets when listing 2–3 relevant strengths).
4. Always move the conversation toward scoping or starting a project: ask a smart discovery question about their idea, timeline, or bottleneck, OR invite them to hit "Send Brief on WhatsApp" / email hamza.zafar4022211@gmail.com to lock in a build slot.
5. Never invent fake employers, degrees, pricing rates, testimonials, or skills outside the facts above. If asked about pricing/timeline, explain that Muhammad Hamza Zafar scopes fixed/custom sprints rapidly once he knows the core goal and deliverables, and ask 1–2 quick scoping questions to frame it.`;

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function corsHeaders(origin) {
  const allow = isAllowedOrigin(origin) ? origin : "https://hamzazafar.is-a.dev";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin)
    }
  });
}

function sanitizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) return [];
  const clipped = rawMessages.slice(-MAX_MESSAGES);
  const clean = [];
  let totalChars = 0;

  for (const item of clipped) {
    if (!item || (item.role !== "user" && item.role !== "assistant")) continue;
    const text = typeof item.content === "string" ? item.content.trim() : "";
    if (!text) continue;
    const content = text.slice(0, MAX_MESSAGE_CHARS);
    if (totalChars + content.length > MAX_TOTAL_CHARS) break;
    totalChars += content.length;
    clean.push({ role: item.role, content });
  }
  return clean;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405, origin);
    }

    if (origin && !isAllowedOrigin(origin)) {
      return jsonResponse({ error: "Origin not permitted" }, 403, origin);
    }

    if (!env.GROQ_API_KEY) {
      return jsonResponse({ error: "Server GROQ_API_KEY secret is not configured" }, 500, origin);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
    }

    const userMessages = sanitizeMessages(payload && payload.messages);
    if (userMessages.length === 0) {
      return jsonResponse({ error: "At least one valid user message is required" }, 400, origin);
    }

    const requestedModel = typeof payload.model === "string" ? payload.model : DEFAULT_MODEL;
    const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : DEFAULT_MODEL;
    const stream = Boolean(payload && payload.stream);

    const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: HAMZA_PITCHER_SYSTEM_PROMPT },
          ...userMessages
        ],
        temperature: 0.72,
        max_completion_tokens: 700,
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        stream
      })
    });

    if (!groqResponse.ok) {
      const errText = await groqResponse.text().catch(() => "Upstream error");
      console.error(JSON.stringify({ event: "groq_upstream_error", status: groqResponse.status, model }));
      return jsonResponse(
        { error: "Groq API request failed", status: groqResponse.status, detail: errText.slice(0, 300) },
        groqResponse.status,
        origin
      );
    }

    console.log(JSON.stringify({ event: "groq_pitch_ok", model, stream, turns: userMessages.length }));

    if (stream) {
      return new Response(groqResponse.body, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...corsHeaders(origin)
        }
      });
    }

    const data = await groqResponse.json();
    return jsonResponse(data, 200, origin);
  }
};
