// Talk to the shop assistant in your terminal, without a Zalo account.
import { readFile } from "node:fs/promises"
import { createInterface } from "node:readline/promises"
import { turn } from "./shop.mjs"

const catalog = JSON.parse(await readFile("catalog.json", "utf8"))
const state = { customers: {}, sold: {}, seen: [] }
const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: "Bạn: " })
lines.prompt()
for await (const text of lines) {
  if (text.trim()) console.log(`Shop: ${(await turn(catalog, state, "terminal", text)).reply}`)
  lines.prompt()
}
