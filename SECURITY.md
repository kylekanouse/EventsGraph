# Security

## Reporting a vulnerability

Please report it privately through GitHub: on the repository's **Security** tab, choose **Report a vulnerability**.
Don't open a public issue. Say what an attacker could do, how to reproduce it, and the commit you tested.

Fixes are made on `master`. Older versions are not maintained.

## Running it safely

- **The viewer server has no login.** It listens on `127.0.0.1` unless `EVENTSGRAPH_HOST` says otherwise. With
  `0.0.0.0` or a LAN address, anyone who can reach it can open its feeds, join its rooms and use the model proxy if
  one is configured, over plain HTTP. Expose it only to people you trust.
- **A write carries no identity.** Everyone who can reach the server can agree to the writes the operator permits in
  `allowWrite`, and the source sees only its own caller's account. Permit them only where all those people may make
  them.
- **Operator controls** under `/api/operator` are off unless `EVENTSGRAPH_OPERATOR_TOKEN` is set, and then need that
  token.
- **Agent control** is off unless `EVENTSGRAPH_CONTROL_PORT` is set. It listens on loopback only; set
  `EVENTSGRAPH_CONTROL_TOKEN` as well, so that other programs on the computer need a token.
- **The page may fetch from any https origin and from localhost,** because viewers can add their own sources by URL.
  `EVENTSGRAPH_CSP_CONNECT_SRC` narrows that.
- **Keep tokens and model keys in `src/server/.env`,** which git ignores.
