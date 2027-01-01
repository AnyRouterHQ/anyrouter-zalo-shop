// Tiny helpers for node:http servers.
export async function readBody(request, limit = 64 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error("request body too large"), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export function send(response, status, body, type = "application/json; charset=utf-8", headers = {}) {
  response.writeHead(status, { "content-type": type, "x-content-type-options": "nosniff", ...headers })
  response.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

/** Allow `max` calls per key in each window. Kept in memory, so it resets on restart. */
export function rateLimiter(max = 20, windowMs = 60_000) {
  const hits = new Map()
  return (key, now = Date.now()) => {
    if (hits.size > 10_000) hits.clear()
    const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs)
    if (recent.length >= max) return false
    hits.set(key, [...recent, now])
    return true
  }
}
