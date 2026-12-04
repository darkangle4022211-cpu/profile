/* ==========================================================================
   AURA PITCHER CHATBOT — GROQ-POWERED PROJECT STRATEGIST
   Reads live knowledge from window.AURA_CONFIG and routes inference through a
   Cloudflare Worker proxy (or an optional session-only test key).
   ========================================================================== */

(function initAuraPitcherChatbot() {
  "use strict";

  const cfg = window.AURA_CONFIG || {};
  const chatCfg = cfg.CHATBOT || {};
  if (chatCfg.ENABLED === false) return;

  const toggleBtn = document.getElementById("aura-chat-toggle");
  const panelEl = document.getElementById("aura-chat-panel");
  const closeBtn = document.getElementById("aura-chat-close");
  const resetBtn = document.getElementById("aura-chat-reset-btn");
  const titleEl = document.getElementById("aura-chat-title");
  const subtitleEl = document.getElementById("aura-chat-subtitle");
  const messagesEl = document.getElementById("aura-chat-messages");
  const promptsEl = document.getElementById("aura-chat-prompts");
  const formEl = document.getElementById("aura-chat-form");
  const inputEl = document.getElementById("aura-chat-input");
  const sendBtn = document.getElementById("aura-chat-send");
  const waCtaEl = document.getElementById("aura-chat-wa-cta");
  const mailCtaEl = document.getElementById("aura-chat-mail-cta");

  if (!toggleBtn || !panelEl || !messagesEl || !formEl || !inputEl || !sendBtn) return;

  const STORAGE_HISTORY_KEY = "aura_pitcher_history_v1";
  const DEFAULT_MODEL = chatCfg.MODEL || "qwen/qwen3.8-27b";
  const ALLOWED_LINK_PREFIXES = [
    "https://wa.me/923228081409",
    "mailto:hamza.zafar4022211@gmail.com",
    "https://github.com/darkangle4022211-cpu",
    "https://darkangle4022211-cpu.github.io/",
    "https://hamzazafar.is-a.dev"
  ];

  const welcomeMessage =
    chatCfg.WELCOME_MESSAGE ||
    "Hi! I'm Muhammad Hamza Zafar's AI Strategist at Axovion.io. Tell me what you're looking to build, automate, or ship — and I'll show you why Hamza is the fastest unfair advantage for your project.";

  if (titleEl && chatCfg.TITLE) titleEl.textContent = chatCfg.TITLE;
  if (subtitleEl && chatCfg.SUBTITLE) subtitleEl.textContent = chatCfg.SUBTITLE;

  let history = loadHistory();
  let isStreaming = false;
  let activeController = null;

  function loadHistory() {
    try {
      const raw = sessionStorage.getItem(STORAGE_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string"
      );
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      sessionStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history.slice(-16)));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getProxyUrl() {
    return typeof chatCfg.PROXY_URL === "string" ? chatCfg.PROXY_URL.trim() : "";
  }

  function isSafeHref(href) {
    return ALLOWED_LINK_PREFIXES.some((prefix) => href.startsWith(prefix));
  }

  function appendInlineSegments(parent, text) {
    // Parse **bold** and whitelisted URLs safely without innerHTML
    const tokenRe = /(\*\*[^*]+\*\*|https?:\/\/[^\s)]+|mailto:[^\s)]+)/g;
    let cursor = 0;
    let match;

    while ((match = tokenRe.exec(text)) !== null) {
      if (match.index > cursor) {
        parent.appendChild(document.createTextNode(text.slice(cursor, match.index)));
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else {
        const cleanedUrl = token.replace(/[.,;!?]+$/, "");
        const trailing = token.slice(cleanedUrl.length);
        if (isSafeHref(cleanedUrl)) {
          const a = document.createElement("a");
          a.href = cleanedUrl;
          a.className = "chat-msg-link";
          if (!cleanedUrl.startsWith("mailto:")) {
            a.target = "_blank";
            a.rel = "noopener noreferrer";
          }
          a.textContent = cleanedUrl;
          parent.appendChild(a);
          if (trailing) parent.appendChild(document.createTextNode(trailing));
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      }
      cursor = match.index + token.length;
    }

    if (cursor < text.length) {
      parent.appendChild(document.createTextNode(text.slice(cursor)));
    }
  }

  function renderFormattedText(container, text) {
    container.textContent = "";
    const lines = String(text || "").split(/\r?\n/);
    let currentList = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        currentList = null;
        continue;
      }
      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        if (!currentList) {
          currentList = document.createElement("ul");
          container.appendChild(currentList);
        }
        const li = document.createElement("li");
        appendInlineSegments(li, bulletMatch[1]);
        currentList.appendChild(li);
      } else {
        currentList = null;
        const p = document.createElement("p");
        appendInlineSegments(p, line);
        container.appendChild(p);
      }
    }

    if (!container.firstChild) {
      container.textContent = text;
    }
  }

  function createMessageNode(role, text, isTypingPlaceholder) {
    const wrapper = document.createElement("article");
    wrapper.className = `chat-msg chat-msg-${role}`;

    const roleLabel = document.createElement("div");
    roleLabel.className = "chat-msg-role";
    roleLabel.textContent = role === "user" ? "YOU" : "HAMZA ZAFAR // AI";

    const bubble = document.createElement("div");
    bubble.className = "chat-msg-bubble";

    if (isTypingPlaceholder) {
      const dots = document.createElement("div");
      dots.className = "chat-typing-dots";
      dots.setAttribute("aria-label", "Thinking");
      dots.append(
        document.createElement("span"),
        document.createElement("span"),
        document.createElement("span")
      );
      bubble.appendChild(dots);
    } else {
      renderFormattedText(bubble, text);
    }

    wrapper.append(roleLabel, bubble);
    return { wrapper, bubble };
  }

  function scrollMessagesToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function updateCtaLinks() {
    const contact = cfg.CONTACT || {};
    const waDigits = String(contact.value || "+923228081409").replace(/[^0-9]/g, "");
    const email = contact.email || "hamza.zafar4022211@gmail.com";

    const userPrompts = history
      .filter((m) => m.role === "user")
      .slice(-3)
      .map((m) => m.content.trim())
      .join(" | ");

    const briefText = userPrompts
      ? `Hi Muhammad Hamza Zafar, I just spoke with your AI Strategist and want to discuss a project: ${userPrompts.slice(0, 320)}`
      : "Hi Muhammad Hamza Zafar, I visited hamzazafar.is-a.dev and would love to pitch you a project.";

    if (waCtaEl) {
      waCtaEl.href = `https://wa.me/${waDigits}?text=${encodeURIComponent(briefText)}`;
    }
    if (mailCtaEl) {
      mailCtaEl.href = `mailto:${email}?subject=${encodeURIComponent("Project Brief for Muhammad Hamza Zafar")}&body=${encodeURIComponent(briefText)}`;
    }
  }

  function renderQuickPrompts() {
    if (!promptsEl) return;
    promptsEl.textContent = "";
    if (history.length > 0) {
      promptsEl.hidden = true;
      return;
    }
    promptsEl.hidden = false;
    const prompts = Array.isArray(chatCfg.QUICK_PROMPTS) && chatCfg.QUICK_PROMPTS.length
      ? chatCfg.QUICK_PROMPTS
      : [
          "I have a project to build",
          "What makes Hamza different?",
          "Show me his AI work",
          "How fast can we launch?"
        ];

    for (const label of prompts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-prompt-chip";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        sendMessage(label);
      });
      promptsEl.appendChild(btn);
    }
  }

  function renderAllMessages() {
    messagesEl.textContent = "";
    const intro = createMessageNode("assistant", welcomeMessage, false);
    messagesEl.appendChild(intro.wrapper);

    for (const msg of history) {
      const node = createMessageNode(msg.role, msg.content, false);
      messagesEl.appendChild(node.wrapper);
    }
    renderQuickPrompts();
    updateCtaLinks();
    scrollMessagesToBottom();
  }

  function buildPitchFallbackReply(userText) {
    const q = userText.toLowerCase();
    const email = (cfg.CONTACT && cfg.CONTACT.email) || "hamza.zafar4022211@gmail.com";
    let angle =
      "Hamza combines founder-level AI engineering at **Axovion.io** with 4 years of international B2B/B2C sales strategy — meaning your build ships fast AND converts real customers.";

    if (/\b(ai|bot|auto|automation|groq|llm|agent)\b/.test(q)) {
      angle =
        "Hamza already ships production Groq + FFmpeg AI pipelines like **AI Reel Clipper Studio** and custom multi-modal agentic workflows at **Axovion.io**.";
    } else if (/\b(web|site|design|frontend|portfolio|ui|ux)\b/.test(q)) {
      angle =
        "You're looking at Hamza's craft right now — **AURA** runs a 60FPS scroll-scrubbed canvas choreography, 3D archive ring, and WebGL smoke shaders with zero bloat.";
    } else if (/\b(mobile|app|desktop|enterprise)\b/.test(q)) {
      angle =
        "From **Hyperdrain** (Go + Electron multi-stream engine) to **EstateRadar Enterprise** (Capacitor offline spatial telemetry), Hamza builds across web, desktop, and mobile.";
    }

    return (
      `${angle}\n\n` +
      `Ready to kick off a build? Tap **Send Brief via WhatsApp** below or email **${email}** directly.`
    );
  }

  async function requestGroqCompletion(messagesForApi, onToken, signal) {
    const proxyUrl = getProxyUrl();
    if (!proxyUrl) {
      return { unconfigured: true, text: buildPitchFallbackReply(messagesForApi[messagesForApi.length - 1]?.content || "") };
    }

    const payload = {
      model: DEFAULT_MODEL,
      messages: messagesForApi.slice(-14),
      stream: true
    };

    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await fetch(proxyUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal
        });
        break;
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        if (attempt === 1) throw err;
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    if (!res.ok) {
      const errDetail = await res.text().catch(() => "");
      throw new Error(`Groq request failed (${res.status})${errDetail ? `: ${errDetail.slice(0, 140)}` : ""}`);
    }

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("text/event-stream") || !res.body) {
      const json = await res.json();
      const fullText = json?.choices?.[0]?.message?.content || "";
      if (fullText) onToken(fullText);
      return { unconfigured: false, text: fullText };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") {
          return { unconfigured: false, text: fullText };
        }
        try {
          const parsed = JSON.parse(dataStr);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta.length > 0) {
            fullText += delta;
            onToken(fullText);
          }
        } catch {
          // Ignore partial SSE lines until buffer completes
        }
      }
    }

    return { unconfigured: false, text: fullText };
  }

  async function sendMessage(rawText) {
    const text = String(rawText || "").trim();
    if (!text || isStreaming) return;

    history.push({ role: "user", content: text });
    saveHistory();
    inputEl.value = "";
    autoResizeTextarea();
    renderQuickPrompts();
    updateCtaLinks();

    const userNode = createMessageNode("user", text, false);
    messagesEl.appendChild(userNode.wrapper);

    const assistantNode = createMessageNode("assistant", "", true);
    messagesEl.appendChild(assistantNode.wrapper);
    scrollMessagesToBottom();

    isStreaming = true;
    sendBtn.disabled = true;
    panelEl.setAttribute("aria-busy", "true");
    activeController = typeof AbortController === "function" ? new AbortController() : null;

    let finalReply = "";
    try {
      const result = await requestGroqCompletion(
        history,
        (partialText) => {
          finalReply = partialText;
          renderFormattedText(assistantNode.bubble, partialText);
          scrollMessagesToBottom();
        },
        activeController ? activeController.signal : undefined
      );
      finalReply = (result && result.text) || finalReply || "Tell me a bit about what you want to build so I can scope it with Hamza.";
      renderFormattedText(assistantNode.bubble, finalReply);
      history.push({ role: "assistant", content: finalReply });
      saveHistory();
      updateCtaLinks();
    } catch (err) {
      if (err && err.name === "AbortError") {
        assistantNode.wrapper.remove();
      } else {
        const msg =
          "Connection dipped momentarily. Please retry in a second, or tap **Send Brief via WhatsApp** below to message Muhammad Hamza Zafar directly.";
        renderFormattedText(assistantNode.bubble, msg);
      }
    } finally {
      activeController = null;
      isStreaming = false;
      sendBtn.disabled = false;
      panelEl.removeAttribute("aria-busy");
      scrollMessagesToBottom();
    }
  }

  function autoResizeTextarea() {
    inputEl.style.height = "auto";
    const nextH = Math.min(inputEl.scrollHeight, 104);
    inputEl.style.height = `${nextH}px`;
    inputEl.style.overflowY = inputEl.scrollHeight > 104 ? "auto" : "hidden";
  }

  function isMobileViewport() {
    return window.innerWidth <= 640;
  }

  function syncMobileViewport() {
    if (panelEl.hidden || !isMobileViewport() || !window.visualViewport) {
      panelEl.style.height = "";
      panelEl.style.top = "";
      return;
    }
    const vv = window.visualViewport;
    panelEl.style.height = `${Math.round(vv.height)}px`;
    panelEl.style.top = `${Math.round(vv.offsetTop)}px`;
    scrollMessagesToBottom();
  }

  function openPanel() {
    panelEl.hidden = false;
    toggleBtn.setAttribute("aria-expanded", "true");
    document.body.classList.toggle("chat-sheet-open", isMobileViewport());
    syncMobileViewport();
    scrollMessagesToBottom();
    requestAnimationFrame(() => inputEl.focus());
  }

  function closePanel() {
    panelEl.hidden = true;
    toggleBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("chat-sheet-open");
    panelEl.style.height = "";
    panelEl.style.top = "";
    toggleBtn.focus();
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncMobileViewport, { passive: true });
    window.visualViewport.addEventListener("scroll", syncMobileViewport, { passive: true });
  }
  window.addEventListener("resize", () => {
    if (!panelEl.hidden) {
      document.body.classList.toggle("chat-sheet-open", isMobileViewport());
      syncMobileViewport();
    }
  }, { passive: true });

  toggleBtn.addEventListener("click", () => {
    if (panelEl.hidden) openPanel();
    else closePanel();
  });

  if (closeBtn) {
    closeBtn.addEventListener("click", closePanel);
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (activeController) activeController.abort();
      history = [];
      saveHistory();
      renderAllMessages();
      inputEl.focus();
    });
  }

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage(inputEl.value);
  });

  inputEl.addEventListener("input", autoResizeTextarea);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputEl.value);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panelEl.hidden) {
      closePanel();
    }
  });

  // Expose minimal read-only debug hook consistent with site architecture
  window.__AURA_CHATBOT__ = {
    open: openPanel,
    close: closePanel,
    isConfigured: () => Boolean(getProxyUrl())
  };

  renderAllMessages();
})();
