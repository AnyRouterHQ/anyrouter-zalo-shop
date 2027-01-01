import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { createApp } from "../src/server.mjs"
import { turn } from "../src/shop.mjs"
import { openStore } from "../src/store.mjs"
import { createZalo } from "../src/zalo.mjs"

const catalog = JSON.parse(await readFile(new URL("../catalog.json", import.meta.url), "utf8"))
const order = { items: [{ id: "ao-thun", size: "m", qty: 2 }], phone: "0900000000", address: "1 Đường Mẫu, Quận 1" }
const answer = (body) => async () => Response.json({ choices: [{ message: { content: JSON.stringify(body) } }] })
const fresh = () => ({ customers: {}, sold: {}, seen: [] })

test("an order needs a yes, and code sets the price and stock", async (t) => {
  const state = fresh()
  t.mock.method(globalThis, "fetch", answer({ reply: "Đã đặt!", order }))
  const first = await turn(catalog, state, "u1", "lấy 2 áo M", { apiKey: "k" })
  assert.match(first.reply, /330\.000đ/)
  assert.equal(first.order, undefined)
  const second = await turn(catalog, state, "u1", "Có ạ", { apiKey: "k" })
  assert.equal(second.order.total, 330000)
  assert.equal(state.sold["ao-thun/M"], 2)
  assert.equal(state.customers.u1.profile.address, order.address)
  assert.deepEqual(state.customers.u1.history, [])
})

test("a question that starts with có is not a yes, and không cancels", async (t) => {
  const state = fresh()
  let reply = { reply: "x", order }
  t.mock.method(globalThis, "fetch", async () => answer(reply)())
  await turn(catalog, state, "u1", "lấy 2 áo M", { apiKey: "k" })
  reply = { reply: "Dạ còn ạ.", order: null }
  assert.equal((await turn(catalog, state, "u1", "có size L không shop?", { apiKey: "k" })).order, undefined)
  await turn(catalog, state, "u1", "không", { apiKey: "k" })
  assert.equal(state.customers.u1.pending, null)
})

test("cannot order more than the stock", async (t) => {
  t.mock.method(globalThis, "fetch", answer({ reply: "ok", order: { ...order, items: [{ id: "ao-thun", size: "XL", qty: 1 }] } }))
  assert.match((await turn(catalog, fresh(), "u1", "1 áo XL", { apiKey: "k" })).reply, /chỉ còn 0/)
})

test("the webhook checks the signature and answers each message once", async (t) => {
  const real = globalThis.fetch
  t.mock.method(globalThis, "fetch", answer({ reply: "Dạ còn ạ.", order: null }))
  const sent = []
  const store = await openStore(await mkdtemp(join(tmpdir(), "zalo-")))
  const app = createApp({ catalog, store, zalo: { send: async (...args) => sent.push(args) }, keys: { appId: "1", oaSecret: "s" }, options: { apiKey: "k" } })
  await new Promise((done) => app.listen(0, "127.0.0.1", done))
  t.after(() => app.close())
  const body = JSON.stringify({ event_name: "user_send_text", sender: { id: "u9" }, message: { text: "Shop còn size M không ạ?", msg_id: "m1" }, timestamp: "123" })
  const mac = createHash("sha256").update(`1${body}123s`).digest("hex")
  const post = (signature) => real(`http://127.0.0.1:${app.address().port}/zalo/webhook`, { method: "POST", headers: { "x-zevent-signature": signature }, body })
  assert.equal((await post("mac=bad")).status, 401)
  assert.equal((await post(`mac=${mac}`)).status, 200)
  await post(`mac=${mac}`)
  await app.idle()
  assert.deepEqual(sent, [["u9", "Dạ còn ạ."]])
})

test("the single-use refresh token is replaced on disk", async (t) => {
  const tokenFile = join(await mkdtemp(join(tmpdir(), "zalo-")), "token.json")
  const calls = []
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(url)
    if (url.includes("oauth")) {
      assert.equal(init.body.get("refresh_token"), "first")
      return Response.json({ access_token: "a", refresh_token: "second", expires_in: "90000" })
    }
    return Response.json({ error: 0 })
  })
  const zalo = createZalo({ appId: "1", appSecret: "s", refreshToken: "first", tokenFile })
  await Promise.all([zalo.send("u", "hi"), zalo.send("u", "hi")])
  assert.equal(calls.filter((url) => url.includes("oauth")).length, 1)
  assert.equal(JSON.parse(await readFile(tokenFile, "utf8")).refresh_token, "second")
})
