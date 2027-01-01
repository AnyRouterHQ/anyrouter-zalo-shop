// One small client for AnyRouter's OpenAI-compatible Chat Completions API.
export const BASE_URL = "https://anyrouter.dev/api/v1"
// A free model that answers with clean JSON and can read images. Change it with ANYROUTER_MODEL.
export const DEFAULT_MODEL = "z-ai/glm-4.6v-flash"

export async function chat({ messages, model, apiKey = process.env.ANYROUTER_API_KEY, temperature = 0.2, maxTokens = 4000, timeoutMs = 60_000 }) {
  if (!apiKey) throw new Error("Set ANYROUTER_API_KEY. Create a key at https://anyrouter.dev/dashboard/keys")
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: model || process.env.ANYROUTER_MODEL || DEFAULT_MODEL, messages, temperature, max_tokens: maxTokens, stream: false }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`AnyRouter request failed: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`)
  const text = (await response.json())?.choices?.[0]?.message?.content
  if (typeof text !== "string" || !text.trim()) throw new Error("AnyRouter returned an empty answer")
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
}

/** The last JSON object in a reply. Some models think out loud or add code fences before it. */
export function parseJson(text) {
  for (let end = text.lastIndexOf("}"); end >= 0; end = text.lastIndexOf("}", end - 1)) {
    let found
    for (let start = text.lastIndexOf("{", end); start >= 0; start = text.lastIndexOf("{", start - 1)) {
      try {
        found = JSON.parse(text.slice(start, end + 1)) // keep going: an outer object may also parse
      } catch {}
      if (start === 0) break
    }
    if (found) return found
    if (end === 0) break
  }
  throw new Error("the model did not return JSON")
}

/** chat() that must answer with a JSON object. Asks once more if it does not. */
export async function chatJson(options) {
  const first = await chat(options)
  try {
    return parseJson(first)
  } catch {
    const messages = [...options.messages, { role: "assistant", content: first }, { role: "user", content: "Reply again with the JSON object only." }]
    return parseJson(await chat({ ...options, messages }))
  }
}
