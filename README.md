<div align="center">
    <img width="64" alt="drawDB logo" src="./src/assets/icon-dark.png">
    <h1>drawDB Collaborative</h1>
</div>

<h3 align="center">A self-hosted, real-time collaborative database schema editor.</h3>

<div align="center" style="margin-bottom:12px;">
    <a href="https://github.com/matsantiago/drawdb" style="display: flex; align-items: center;">
        <img src="https://img.shields.io/badge/Source-GitHub-grey?logo=github" alt="Source code"/>
    </a>
    <a href="./LICENSE" style="display: flex; align-items: center;">
        <img src="https://img.shields.io/badge/License-AGPL--3.0-blue" alt="AGPL-3.0 license"/>
    </a>
</div>

<h3 align="center"><img width="700" style="border-radius:5px;" alt="drawDB screenshot demo" src="drawdb.png"></h3>

drawDB Collaborative is an unofficial fork of
[drawDB](https://github.com/drawdb-io/drawdb). It adds centralized SQLite
storage and real-time WebSocket collaboration while retaining drawDB's
browser-based ERD editing and SQL import/export features.

This fork is independently maintained and is not affiliated with or endorsed
by the original drawDB maintainers.

Key additions include:

- Centralized diagram storage backed by SQLite
- Real-time table movement and editing between participants
- Participant presence and viewport-aware collaborative cursors
- Optimistic version checks that prevent stale clients from overwriting changes
- A single-container setup for the frontend, API, WebSocket server, and storage

## Getting Started

### Local Development

```bash
git clone https://github.com/matsantiago/drawdb.git
cd drawdb
npm install
npm run dev
```

This starts both the Vite frontend on port `5173` and the API/WebSocket server
on port `3000`. Use `npm run dev:client` or `npm run dev:server` when only one
side is needed.

### Build

```bash
git clone https://github.com/matsantiago/drawdb.git
cd drawdb
npm install
npm run build
```

### Docker Build

```bash
docker compose up --build
```

Open `http://localhost:3000`. The single application container serves the
frontend, diagram API, WebSocket collaboration endpoint, and SQLite storage.
The Compose configuration persists the database in the `drawdb-data` volume.

### Collaborative self-hosting

Diagrams are stored centrally in SQLite; IndexedDB is not used for diagram
storage. `DATABASE_PATH` controls the database location and defaults to
`./data/drawdb.sqlite` outside the container. Diagram URLs use
`/diagrams/:diagramId`, and everyone opening the same URL joins the same live
session automatically.

The application exposes:

- `GET|POST /api/diagrams`
- `GET|PUT|DELETE /api/diagrams/:diagramId`
- `/ws/diagrams/:diagramId` (WebSocket)

Snapshot saves are debounced and guarded by an optimistic version. Stale
clients receive the current snapshot instead of silently overwriting it.
Reconnects send the last known version and converge on the server snapshot.

When running behind a reverse proxy, forward `X-Forwarded-For` and
`X-Forwarded-Proto`, and allow WebSocket `Upgrade`/`Connection` headers on the
`/ws` path. The browser derives `ws://` or `wss://` from the current origin, so
no public hostname or `localhost` value is required in production.

### Workspace access and backups

The default Node listener binds to 127.0.0.1. Compose publishes only on
127.0.0.1:3000. For a shared installation, set a long random DRAWDB_PASSWORD
in the private Compose environment, rebuild the local image, and use an HTTPS
reverse proxy on the same server. Preserve Host including any nonstandard port,
Origin, Authorization and WebSocket upgrade headers. The shared username is
drawdb. Open a saved diagram and share its URL through the proxy. All users
with this password can read, edit and delete every diagram in this instance.
Use a separate instance per trust group. Run one server per SQLite volume.
Do not expose the container port directly to the Internet.

Wait for the saved indicator before closing. Concurrent updates use optimistic
snapshot versions, not character-level merging. When two saves race, the
server rejects the stale one and resyncs that editor. Export periodic copies
or use SQLite's online backup API. Keep the volume when replacing containers.

### Local MCP for Codex

With the API running, register the stdio server from the checkout:

```sh
codex mcp add drawdb --env DRAWDB_URL=http://127.0.0.1:3000 -- node "$PWD/server/mcp.js"
```

The installed macOS service uses port 4180, the MCP default. For a remote
workspace configure DRAWDB_URL with the HTTPS origin and supply DRAWDB_PASSWORD
through the MCP client's private environment. The MCP process never listens on
a network port. Use list_diagrams and get_diagram before edits. Pass the
current version with add_table, add_field, update_table or add_relationship.
A conflict requires a fresh read. create_diagram accepts a name and database.
Run npm run test:server to exercise the storage, WebSocket and MCP paths.

### Integration notes

The baseline is drawDB. SQLite, version checks, cursor presence and edit leases
were merged from [DrawDB Collaborative](https://github.com/yms2772/drawdb-collaborative). The MCP tool design
follows [DrawDB MCP](https://github.com/anatoly-lab/drawdb-mcp) at 3d686da.
This implementation uses the official JavaScript SDK over stdio and writes
through the same versioned API as the browser. It avoids a second diagram
store and the need for a browser tab.

## Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## License and source availability

This project is distributed under the
[GNU Affero General Public License v3.0](LICENSE). It is based on
[drawDB](https://github.com/drawdb-io/drawdb), which is also distributed under
the GNU AGPL v3.0.

If you interact with a deployed, modified version of this application over a
network, you are entitled to receive the Corresponding Source for that version
under section 13 of the GNU AGPL. The source for this version is available at:

https://github.com/matsantiago/drawdb

Copyright and attribution notices from the original project are retained. See
the repository history for changes made by this fork.

## Upstream project

- Original source: [drawdb-io/drawdb](https://github.com/drawdb-io/drawdb)
- Original project website: [drawdb.app](https://drawdb.app/)
- Upstream community: [Discord](https://discord.gg/BrjZgNrmR6)
