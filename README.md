# Zalo shop assistant

> Takes orders in Vietnamese, where your customers already chat.

A bot for your Zalo Official Account. Customers ask about sizes and order in
Vietnamese; it answers through [AnyRouter](https://anyrouter.dev/?utm_source=github&utm_medium=readme&utm_campaign=anyrouter-zalo-shop).

```
Shop còn size M không ạ?
Dạ còn ạ. Mình giao về địa chỉ cũ nhé?
```

The model handles the chat. Code handles the money: prices and stock come from
`catalog.json`, and an order is placed only after the customer replies "có" to a
written summary.

## Try it without Zalo

Needs Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env      # add your AnyRouter key
npm run chat
```

## Connect Zalo

1. Create an Official Account, and an app at <https://developers.zalo.me>. Link the OA to the app with permission to send messages.
2. Verify your domain. Put the `zalo_verifier….html` file Zalo gives you in this folder.
3. Set the webhook to `https://your-domain/zalo/webhook` and enable the event "người dùng gửi tin nhắn văn bản".
4. Fill `.env` with the app id, app secret, OA secret key and an OA refresh token.
5. `npm start` behind HTTPS.

The access token is renewed automatically and kept in `data/zalo-token.json`.
Keep that folder: each refresh token works only once.

Edit `catalog.json` for your products. Orders are appended to `data/orders.jsonl`.

## Limits

- Zalo sets which OAs may use the API and when a bot may message a customer (consultation messages are tied to a recent customer message). Check your OA's plan and permissions before relying on it.
- Text only: images and voice messages are ignored. No online payment.
- Run one copy only. State is a JSON file.
- You collect names, phone numbers and addresses, and messages go to the model provider AnyRouter routes to. Vietnam's personal data protection law applies: tell customers and delete what you no longer need.

## Model

The default is `z-ai/glm-4.6v-flash`, a free model on AnyRouter. Set `ANYROUTER_MODEL` to use another. Free models have daily limits and may keep what you send.

## Test

```bash
npm test
```

MIT license.
