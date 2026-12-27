# Example: a system you can fix from the scene

A small online shop's services, running as their own system beside Events Graph. One of them crashes, the services that
need it suffer, and you find the cause and restart it from the 3D scene. The shop is invented; everything between it and
the screen works the way it would for a system of yours.

## Try it

From the top of the repository:

```sh
npm install
npm run demo
```

It prints two addresses: Events Graph, and the shop's own page.

1. In Events Graph, choose *Open* on the *Start here* card. Eight services appear, with calls travelling between them.
2. A few seconds later `ledger` crashes. `payments`, `checkout` and `web` need it, directly or through each other, so
   they turn amber.
3. *Find the cause*, in the Overview, asks the shop what is behind it.
4. Select `ledger`, choose *Restart service*, and read the card. Nothing happens until you choose *Agree*.
5. The service starts and the others recover. Everyone watching sees it, and so does the shop's own page.

About 45 seconds after everything has recovered it breaks again, in a harder way: two services at once, where restarting
`payments` alone leaves it impaired. You can also crash services yourself on the shop's page.

With the [assistant](../../README.md#the-in-app-assistant) set up, ask it *Find what
crashed and restart it.* It can find the cause and propose the restart; only you can agree to it.

Ctrl+C stops all of it. If port 8050 is taken, use `npm run demo -- --port 8060`. The demo does not change your
`sources.json` or `.env`, and it listens on this computer only.

## How it works

```text
the shop  ── its own API ──  the oracle  ── source protocol ──  Events Graph  ──  everyone watching
system/                      oracle/                           sources.json
```

| Part | What it does |
| :-- | :-- |
| `system/` | The shop: its services, its rules, its API and its page. It knows nothing about Events Graph |
| `oracle/translate.mjs` | Says what the shop's words mean: which things are nodes, which states are healthy, what may be asked, what may be done |
| `oracle/server.mjs` | Carries those answers over HTTP and server-sent events, in the [source protocol](../../docs/CONNECTOR_SPEC.md) |
| `sources.json` | Tells Events Graph where the oracle is, which fields viewers may see, and which one write is permitted |

A restart takes this path:

1. Events Graph offers *Restart service* only on a crashed service, because the oracle's manifest says so.
2. It shows the manifest's own description of the change. The card can be used once, for one minute.
3. On *Agree*, it sends the request with an `Idempotency-Key`. The oracle passes the key on, and the shop restarts the
   service once however often the key arrives.
4. The answer says only that the restart was requested, or why it was not. What happened arrives on the feed.

If the service recovered while the card was open, the shop refuses and the card says why.

## Connect your own system

Copy the folder, delete `system/`, and keep `oracle/`:

1. In `translate.mjs`, describe your things: their kinds and fields, which field says how healthy they are and what each
   of its values means, how they are linked, and what happens to them. Leave the writes out to begin with.
2. In `oracle/server.mjs`, replace the calls to the shop with calls to your system. If it has no stream of changes, ask it
   every few seconds and send what differs.
3. Point `baseUrl` in `sources.json` at your oracle, and start Events Graph with `EVENTSGRAPH_SOURCES_FILE` naming that
   file.
4. Check it: `npm run check-source -- http://127.0.0.1:8172 --token-env SHOP_ORACLE_TOKEN`. It reports each thing Events
   Graph would refuse, with the reason, and never runs a write.

The oracle can be in any language. These files are plain JavaScript with no dependencies so that they are easy to read
and port.

### Before it can change something real

- [ ] The oracle's account in your system has only the rights its writes need. Everyone who can reach Events Graph shares
      that account.
- [ ] Your system, not the oracle, stops a repeated `Idempotency-Key` from acting twice.
- [ ] Your system checks again that the change still makes sense when the request arrives, and says why if it does not.
- [ ] Each write's `confirm` text says what will happen, to what, and what it will interrupt.
- [ ] `allowWrite` names each write you mean to permit, and nothing else.
- [ ] The oracle asks for a token, and the token is kept out of the repository. The example refuses
      requests from web pages either way; keep that check, and add your oracle's own address to it if it moves.
- [ ] Events Graph is reachable only by people who may make these changes. **It has no login and does not tell the oracle
      who agreed,** so your system's log will name the oracle's account, not a person.

## Settings

| Name | For | Default |
| :-- | :-- | :-- |
| `SHOP_INCIDENTS` | The shop: `off` stops services crashing by themselves | on |
| `SHOP_FIRST_MS`, `SHOP_NEXT_MS` | The shop: the wait before the first crash, once someone is watching, and between later ones | 5000, 45000 |
| `SHOP_START_MS` | The shop: how long a restart takes | 5000 |
| `SHOP_URL` | The oracle: the shop's address | `http://127.0.0.1:8171` |
| `SHOP_ORACLE_TOKEN` | The oracle: the bearer token its callers must send | none asked for |

To run the parts by hand, start `node system/server.mjs` and `node oracle/server.mjs` in this folder, then Events Graph
with `EVENTSGRAPH_SOURCES_FILE=examples/shop-operations/sources.json`. To have the oracle ask for a token, give it and
Events Graph the same `SHOP_ORACLE_TOKEN`.
