# whatsapp-analyzer

A website that turns a WhatsApp group into a yearly recap: who reacts to whom, who replies to whom, and the rest.

## Status

Not built yet.

## Where the data comes from

- [full-chat-export](https://github.com/tainmar/full-chat-export), our Chrome extension, saves a group to `chat-recap.json`. It includes reactions, replies and poll votes. The file format is described in that repository.
- WhatsApp's own "Export chat" file is the fallback. It has the messages but no reactions.

## Rules

- The page reads the file inside the visitor's browser. Chats are not uploaded to a server.
- Real chats are never committed. Use invented people in tests and examples.
