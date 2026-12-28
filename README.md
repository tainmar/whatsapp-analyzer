# WhatsApp Wrapped

**Use it here: https://whatswrapped.procrastination.land**

A website that turns a WhatsApp group into a guessing game: who talks the most, who is up after midnight, who laughs at everything. Guess first, then see the answer, then send the group a link.

Unofficial: not made by, or affiliated with, WhatsApp, Meta or Spotify.

## How it works

1. Someone chooses an export, follows the steps for it, one full page each with a picture, and adds the file. We recommend our Chrome extension, [Group Chat Exporter](https://github.com/tainmar/group-chat-exporter), because WhatsApp's own export leaves out reactions and replies. The file is read in their browser and never uploaded. If the other export would add something, the page says so, and they can add it too.
2. They check the names, which come from their phone's contacts, and pick a year or everything. Phone numbers are hidden, and anyone with one or two messages is left out until you add them, because it can be a WhatsApp notice instead of a person.
3. They play, then share a link. Everyone else opens it on their phone, with no export needed.

The link itself carries the recap, after the `#`, which browsers don't send to servers. It holds the group's name, people's names, scores, emojis and a few dates, never message text. There is no database and no server of ours.

## Files it reads

- **WhatsApp's own "Export chat"**, from iPhone or Android, with or without media. No reactions.
- **`group-chat-export.json`** from [Group Chat Exporter](https://github.com/tainmar/group-chat-exporter), our experimental Chrome extension. Adds reactions and who replies to whom.
- **Both, for the same group.** WhatsApp Web often holds only the recent months, and the phone's export has no reactions. Add the two files together or one after the other, in any order. Messages are matched by time, sender and text, so each one counts once, and people named differently in the two files are recognised by what they wrote. Cards about reactions say since when they are known. Files that don't look like the same group are not joined.

## Is it safe?

**Your chat stays on your device.** The page reads the file in your browser. It has no account, no database, no cookies, no analytics and no outside scripts. Don't take our word for it:

- Open the page, turn off your internet connection, then add your export. It still works.
- The page carries the rule `connect-src 'none'`, so the browser itself blocks it from sending data in the background. The rule is in `site/index.html` and again in `site/_headers`.
- Compare the live site with this code: `for f in index.html app.js read.js combine.js recap.js example.js style.css; do curl -s "$SITE/$f" | cmp - "site/$f" && echo "same: $f"; done`, with `SITE` set to the address you want to check.

**What to be careful with**

- A shared link holds the group's name, people's names, their scores and emojis, and a few dates, never messages. Anyone who has it can open it, and it can't be withdrawn.
- An export holds the messages of everyone in the group. Tell them before you share a recap, and clear the name of anyone who wants to be left out.
- The Chrome extension reads WhatsApp Web in a way WhatsApp doesn't support. That may break its terms, and WhatsApp could restrict your account. The normal export doesn't need it.
- The site never asks for a phone number, a login code or a QR scan. A page that does is a fake.
- The site is hosted by Railway as plain files. Like any website, the host can see that your device opened the page. It can't see the chat or what is in a shared link.

The site's **Copy the message** button gives people a message for their own AI agent, asking it to audit this code and the extension's.

Found a problem? Open an issue, but never attach a real chat.

**If you change the code:** keep `connect-src 'none'`, and add no analytics, outside fonts or scripts.

## Files

| | |
|---|---|
| `src/read.ts` | Reads the export |
| `src/combine.ts` | Joins the two files of one group |
| `src/recap.ts` | Works out the scores, makes and checks links |
| `src/app.ts` | The screens |
| `src/example.ts` | The invented group |
| `site/*.js` | Plain JavaScript compiled from `src/` by `npm run build`, kept in the repo so the live files can be checked directly |
| `site/_headers` | Security rules the host sends with every file |

## Publish

Railway serves the `site` folder as a static website, with nothing to build and nothing running. Run `npm run build` after changing `src/` and commit the updated `site/*.js` files. Every change on `main` goes live by itself.

## Test and run

GitHub checks types, confirms `site/` matches `src/`, and runs the tests when a pull request is marked as ready, and again on each change to it. To run them yourself: `npm ci`, `npx playwright install chromium`, then `npm run typecheck` and `npm test`.

`python3 -m http.server -d site` shows the page on your computer.

Never commit a real chat. Tests and examples use invented people.

The font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the licence in `site/font-licence.txt`.
