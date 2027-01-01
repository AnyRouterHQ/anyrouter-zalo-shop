import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { pathToFileURL } from "node:url"
import { rateLimiter, readBody, send } from "./http.mjs"
import { money, turn } from "./shop.mjs"
import { openStore } from "./store.mjs"
import { createZalo, verifySignature } from "./zalo.mjs"

async function notify(url, text) {
  if (!url) return
  try {
    await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") }), signal: AbortSignal.timeout(10_000) })
  } catch (error) {
    console.error(`notify: ${error.message}`)
  }
}

export function createApp({ catalog, store, zalo, keys, webhook, options }) {
  const allow = rateLimiter(15)
  let queue = Promise.resolve() // one message at a time, so stock is never sold twice

  async function handle(userId, text) {
    const result = await turn(catalog, store.state, userId, text, options)
    if (result.order) await store.logOrder(result.order)
    await store.save()
    if (result.order) await notify(webhook, `New order ${result.order.id}: ${result.order.items.map((i) => `${i.qty} x ${i.name} ${i.size}`).join(", ")}, ${money(result.order.total)}. ${result.order.phone}, ${result.order.address}`)
    if (result.handoff) await notify(webhook, `A Zalo customer needs a person (user ${userId}): ${text}`)
    await zalo.send(userId, result.reply)
  }

  const server = createServer(async (request, response) => {
    try {
      // Zalo verifies your domain with a file it gives you. Put it in the project folder.
      const verifier = request.method === "GET" && request.url.match(/^\/(zalo_verifier[\w-]+\.html)$/)
      if (verifier) return send(response, 200, await readFile(verifier[1]).catch(() => ""), "text/html")
      if (request.method !== "POST" || request.url !== "/zalo/webhook") return send(response, 404, { error: "not found" })
      const raw = await readBody(request)
      const event = JSON.parse(raw)
      if (!verifySignature(request.headers["x-zevent-signature"], raw, event.timestamp, keys)) return send(response, 401, { error: "bad signature" })
      send(response, 200, { ok: true }) // answer Zalo first; the model can take a while

      const { msg_id: id, text } = event.message ?? {}
      const userId = event.sender?.id
      if (event.event_name !== "user_send_text" || !userId || !text || store.state.seen.includes(id)) return
      store.state.seen = [...store.state.seen, id].slice(-500)
      if (!allow(userId)) return
      queue = queue.then(() => handle(userId, String(text).slice(0, 1000))).catch((error) => console.error(error.message))
    } catch (error) {
      console.error(error.message)
      if (!response.headersSent) send(response, error.status ?? 400, { error: "bad request" })
    }
  })
  server.idle = () => queue
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  for (const name of ["ZALO_APP_ID", "ZALO_APP_SECRET", "ZALO_OA_SECRET", "ZALO_REFRESH_TOKEN", "ANYROUTER_API_KEY"]) {
    if (!env[name]) throw new Error(`set ${name} (see .env.example), or try the bot without Zalo: npm run chat`)
  }
  const app = createApp({
    catalog: JSON.parse(await readFile("catalog.json", "utf8")),
    store: await openStore(),
    zalo: createZalo({ appId: env.ZALO_APP_ID, appSecret: env.ZALO_APP_SECRET, refreshToken: env.ZALO_REFRESH_TOKEN }),
    keys: { appId: env.ZALO_APP_ID, oaSecret: env.ZALO_OA_SECRET },
    webhook: env.ORDER_WEBHOOK_URL,
  })
  const port = Number(env.PORT || 3000)
  app.listen(port, () => console.log(`Zalo webhook: http://localhost:${port}/zalo/webhook`))
}
