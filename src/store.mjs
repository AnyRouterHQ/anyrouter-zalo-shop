import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

/** State in one JSON file, orders in an append-only log. Enough for one server and a small shop. */
export async function openStore(folder = "data") {
  await mkdir(folder, { recursive: true })
  const file = join(folder, "state.json")
  const state = await readFile(file, "utf8").then(JSON.parse, (error) => {
    if (error.code === "ENOENT") return { customers: {}, sold: {}, seen: [] }
    throw error
  })
  return {
    state,
    async save() {
      await writeFile(`${file}.tmp`, JSON.stringify(state))
      await rename(`${file}.tmp`, file)
    },
    logOrder: (order) => appendFile(join(folder, "orders.jsonl"), `${JSON.stringify(order)}\n`),
  }
}
