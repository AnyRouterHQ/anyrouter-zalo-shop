// The model chats and reads the customer's wishes. Code checks stock, totals and confirms orders.
import { chatJson } from "./anyrouter.mjs"

const PENDING_MS = 30 * 60_000
const YES = /^(dạ|vâng|có|co|ok|oke|okie|okay|ừ|uh|được|đúng|đúng rồi|xác nhận|đồng ý|chốt|yes)([\s,]+(ạ|nhé|nha|shop|em|luôn|rồi|được|đúng|chốt|đi))*[\s.!]*$/iu
const NO = /^(dạ[\s,]+)?(không|khong|ko|k|thôi|hủy|huỷ|huy|no)([\s,]+(ạ|nhé|nha|đâu|shop|đặt|nữa))*[\s.!]*$/iu
export const money = (n) => `${n.toLocaleString("vi-VN")}đ`

export function stockOf(catalog, state) {
  return catalog.products.map((p) => ({
    ...p,
    stock: Object.fromEntries(Object.entries(p.stock).map(([size, n]) => [size, n - (state.sold[`${p.id}/${size}`] ?? 0)])),
  }))
}

/** Returns { order } with prices from the catalog, or { problem } to tell the customer. */
export function buildOrder(catalog, state, draft) {
  const products = stockOf(catalog, state)
  const wanted = new Map()
  for (const item of draft.items) {
    const key = `${item.id}/${String(item.size ?? "").toUpperCase()}`
    wanted.set(key, (wanted.get(key) ?? 0) + Number(item.qty ?? 1))
  }
  const items = []
  for (const [key, qty] of wanted) {
    const [id, size] = key.split("/")
    const product = products.find((p) => p.id === id)
    if (!product || !Object.hasOwn(product.stock, size)) return { problem: "Dạ shop chưa rõ mẫu hoặc size, anh/chị nói lại giúp shop ạ." }
    if (!Number.isInteger(qty) || qty < 1) return { problem: "Dạ anh/chị muốn lấy mấy cái ạ?" }
    if (product.stock[size] < qty) return { problem: `Dạ ${product.name} size ${size} chỉ còn ${Math.max(product.stock[size], 0)} cái ạ.` }
    items.push({ id, size, qty, name: product.name, price: product.price })
  }
  const total = items.reduce((sum, i) => sum + i.price * i.qty, 0) + catalog.shipping_fee
  return { order: { items, shipping_fee: catalog.shipping_fee, total } }
}

export function summary(order) {
  const lines = order.items.map((i) => `- ${i.qty} x ${i.name} size ${i.size}: ${money(i.price * i.qty)}`)
  return [...lines, `- Phí giao: ${money(order.shipping_fee)}`, `Tổng: ${money(order.total)}`, `Giao đến: ${order.address}`, `SĐT: ${order.phone}`, "Anh/chị xác nhận đặt hàng không ạ? (có / không)"].join("\n")
}

/**
 * One customer message in, one reply out. `state` is changed in place.
 * Returns { reply, order?, handoff? }.
 */
export async function turn(catalog, state, userId, text, { now = Date.now(), ...options } = {}) {
  const customer = (state.customers[userId] ??= { history: [], profile: {}, pending: null })
  const remember = (result) => {
    customer.history.push({ role: "user", content: text }, { role: "assistant", content: result.reply })
    customer.history = customer.history.slice(-12)
    return result
  }
  if (customer.pending && now - customer.pending.at > PENDING_MS) customer.pending = null

  const message = text.normalize("NFC").trim()
  if (customer.pending && YES.test(message)) {
    const { order: draft } = customer.pending
    const { order, problem } = buildOrder(catalog, state, draft)
    customer.pending = null
    if (problem) return remember({ reply: problem })
    // A price change since the summary needs a fresh yes.
    if (order.total !== draft.total) {
      const next = { ...draft, ...order }
      customer.pending = { at: now, order: next }
      return remember({ reply: `Dạ giá vừa thay đổi, shop gửi lại đơn ạ:\n${summary(next)}` })
    }
    for (const item of order.items) state.sold[`${item.id}/${item.size}`] = (state.sold[`${item.id}/${item.size}`] ?? 0) + item.qty
    const placed = { id: `DH${now.toString(36).toUpperCase()}`, userId, at: new Date(now).toISOString(), ...draft }
    customer.profile = { name: draft.name, phone: draft.phone, address: draft.address }
    // A placed order leaves the chat, so the model cannot put its items into the next one.
    customer.history = []
    return { reply: `Dạ shop đã nhận đơn ${placed.id}, tổng ${money(placed.total)}. Cảm ơn anh/chị ạ!`, order: placed }
  }
  if (customer.pending && NO.test(message)) {
    customer.pending = null
    return remember({ reply: "Dạ shop chưa đặt đơn nào. Anh/chị cần đổi gì cứ nhắn shop ạ." })
  }

  let out
  try {
    out = await chatJson({
      ...options,
      messages: [
        {
          role: "system",
          content: `Bạn là trợ lý bán hàng của ${catalog.shop} trên Zalo. Trả lời ngắn, lễ phép, bằng tiếng Việt. Chỉ dùng thông tin trong danh mục; không tự giảm giá, không hứa ngày giao.
Danh mục và tồn kho: ${JSON.stringify(stockOf(catalog, state))}
Phí giao: ${catalog.shipping_fee}
Khách cũ (nếu có): ${JSON.stringify(customer.profile)}. Nếu khách có địa chỉ cũ và muốn mua, hỏi có giao về địa chỉ cũ không.
Đơn đang chờ xác nhận: ${JSON.stringify(customer.pending?.order ?? null)}
Không bao giờ nói đơn đã được đặt; hệ thống sẽ làm việc đó. Không tự tính hay ghi tổng tiền; hệ thống sẽ gửi tổng.
Trả về JSON: {"reply": string, "handoff": boolean, "order": null hoặc {"items":[{"id":string,"size":string,"qty":number}], "name": string|null, "phone": string|null, "address": string|null}}.
Chỉ điền "order" khi khách muốn đặt mua. Chỉ điền địa chỉ, số điện thoại khách đã nói hoặc đã đồng ý dùng lại. "handoff" là true khi khách khiếu nại, đòi gặp người, hoặc hỏi ngoài khả năng.`,
        },
        ...customer.history,
        { role: "user", content: message },
      ],
    })
  } catch (error) {
    console.error(error.message)
    return remember({ reply: "Dạ shop sẽ trả lời anh/chị ngay khi có người trực ạ.", handoff: true })
  }

  const draft = out.order
  if (Array.isArray(draft?.items) && draft.items.length) {
    const { order, problem } = buildOrder(catalog, state, draft)
    customer.pending = null
    if (problem) return remember({ reply: problem })
    const full = { ...order, name: draft.name || customer.profile.name || null, phone: draft.phone, address: draft.address }
    if (full.phone && full.address) {
      customer.pending = { at: now, order: full }
      return remember({ reply: summary(full) })
    }
  }
  return remember({ reply: String(out.reply || "Dạ anh/chị cần shop hỗ trợ gì ạ?"), handoff: out.handoff === true })
}
