# whatsapp-analyzer

A website that turns a WhatsApp group into a guessing game: who talks the most, who is up after midnight, who laughs at everything. Guess first, then see the answer, then send the group a link.

## How it works

1. Someone adds the group's export. It is read in their browser and never uploaded.
2. They check the names, which come from their phone's contacts, and pick a year or everything.
3. They play, then share a link. Everyone else opens it on their phone, with no export needed.

The link itself carries the recap, after the `#`, which browsers don't send to servers. It holds names, scores and emojis, never message text. There is no database.

## Files it reads

- **WhatsApp's own "Export chat"**, from iPhone or Android, with or without media. No reactions.
- **`chat-recap.json`** from [full-chat-export](https://github.com/tainmar/full-chat-export), our experimental Chrome extension. Adds reactions and who replies to whom.

## Privacy

`Caddyfile` sends the rule `connect-src 'none'`, so the browser blocks the page from sending data. Keep it that way: no analytics, no outside fonts or scripts.

## Files

| | |
|---|---|
| `site/read.js` | Reads the export |
| `site/recap.js` | Works out the scores, makes and checks links |
| `site/app.js` | The screens |
| `site/example.js` | The invented group |
| `Caddyfile`, `Dockerfile` | How Railway serves it |

## Test and run

`node test/run.js` runs the tests. It needs Playwright with Chromium.

`python3 -m http.server -d site` shows the page on your computer.

Never commit a real chat. Tests and examples use invented people.

The font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the licence in `site/font-licence.txt`.
