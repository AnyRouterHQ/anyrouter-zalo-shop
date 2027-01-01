// Zalo Official Account API: webhook signature, access token, send a text.
// https://docs.zaloplatforms.com/docs/OA
import { createHash, timingSafeEqual } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

/** X-ZEvent-Signature is "mac=" + sha256(appId + raw body + timestamp + OA secret key). */
export function verifySignature(header, rawBody, timestamp, { appId, oaSecret }) {
  if (!appId || !oaSecret) return false
  const expected = Buffer.from(`mac=${createHash("sha256").update(appId).update(rawBody).update(String(timestamp)).update(oaSecret).digest("hex")}`)
  const given = Buffer.from(String(header ?? ""))
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** The refresh token works once, so the new one is saved to disk before it is used. */
export function createZalo({ appId, appSecret, refreshToken, tokenFile = "data/zalo-token.json" }) {
  let refreshing
  async function refresh() {
    const saved = await readFile(tokenFile, "utf8").then(JSON.parse, (error) => {
      if (error.code === "ENOENT") return {}
      throw error
    })
    if (saved.access_token && saved.expires_at > Date.now() + 5 * 60_000) return saved.access_token
    const response = await fetch("https://oauth.zaloapp.com/v4/oa/access_token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", secret_key: appSecret },
      body: new URLSearchParams({ refresh_token: saved.refresh_token || refreshToken, app_id: appId, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15_000),
    })
    const data = await response.json()
    if (!data.access_token) throw new Error(`Zalo token refresh failed: ${JSON.stringify(data).slice(0, 200)}`)
    const next = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + Number(data.expires_in) * 1000 }
    await mkdir(dirname(tokenFile), { recursive: true })
    await writeFile(`${tokenFile}.tmp`, JSON.stringify(next), { mode: 0o600 })
    await rename(`${tokenFile}.tmp`, tokenFile)
    return next.access_token
  }
  const token = () => (refreshing ??= refresh().finally(() => (refreshing = undefined)))
  return {
    async send(userId, text) {
      const response = await fetch("https://openapi.zalo.me/v3.0/oa/message/cs", {
        method: "POST",
        headers: { "content-type": "application/json", access_token: await token() },
        body: JSON.stringify({ recipient: { user_id: userId }, message: { text: text.slice(0, 2000) } }),
        signal: AbortSignal.timeout(15_000),
      })
      const data = await response.json()
      if (data.error !== 0) throw new Error(`Zalo send failed: ${data.error} ${data.message}`)
    },
  }
}
