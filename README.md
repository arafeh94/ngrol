# ngrol

A small, self-hosted service like ngrok, built on [frp](https://github.com/fatedier/frp). `ngrol 3000` gives a program on your computer its own https address, such as `https://sara.frp.ngrol.de`, for as long as the command runs. Every address also works on the second domain, as `https://sara.frp.ngroq.de`.

People are invited by the owner of the server. Everyone has their own account, token, address and limits: traffic, speed, web requests, addresses, computers and TCP connections.

```
ngrol login <token>       sign in on this computer (once)
ngrol 3000                public https address for localhost:3000
ngrol tcp 22              public TCP address for port 22
ngrol 3000 --password     ask visitors for a password
```

| Folder | What |
|---|---|
| `client` | the `ngrol` command and its installers, for Windows and Linux |
| `server` | accounts, limits and the website (Node 24, no dependencies); frp and Caddy ask it before they let anything through |
| `deploy` | sets up frp, Caddy and the service on the server, and tests the whole way |
| `windows`, `store` | the Windows app |
| `tools` | the website on your own computer, with sample people |

Tests: `cd server && node --test`

Uses frp (Apache 2.0) and the Inter font (SIL Open Font License, `server/site/inter-LICENSE.txt`).
