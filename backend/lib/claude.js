// Thin wrapper around the Anthropic Messages API.
// The API key NEVER goes to the browser — it lives only in this server
// process, read from .env. The frontend calls our own /api routes, and
// this module is the only thing that talks to api.anthropic.com.

const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";
const API_KEY = process.env.ANTHROPIC_API_KEY;

function stripFence(text) {
  return text.replace(/```json/gi, "").replace(/```/g, "").trim();
}

/**
 * Sends a prompt to Claude and returns the raw text response.
 * Throws if ANTHROPIC_API_KEY is not configured.
 */
async function askClaude(prompt, { maxTokens = 1200 } = {}) {
  if (!API_KEY) {
    const err = new Error(
      "ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key."
    );
    err.code = "NO_API_KEY";
    throw err;
  }

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const err = new Error(`Claude API error ${response.status}: ${body}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const text = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  return text;
}

/**
 * Sends a prompt and parses the response as JSON, stripping any markdown
 * code fences Claude might wrap the JSON in.
 */
async function askClaudeForJson(prompt, opts) {
  const raw = await askClaude(prompt, opts);
  const cleaned = stripFence(raw);
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    throw new Error(
      "Could not parse JSON from Claude's response: " + cleaned.slice(0, 300)
    );
  }
}

module.exports = { askClaude, askClaudeForJson };
