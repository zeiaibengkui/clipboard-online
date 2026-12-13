# Clipboard Online

A small, autosaving text clipboard backed by PGlite.

## Routes

- `/<name>` — editable clipboard; changes save automatically.
- `/<sha256>` — immutable, read-only snapshot.
- `/` — creates a fresh four-character alphanumeric clipboard name.
- `/admin` — Layui administration panel for searching and managing clips.

Every save stores a SHA-256 snapshot, so a read-only link keeps the exact text it
was created from even after the named clipboard changes.

Clipboards and snapshots expire after
`clamp(7, 1 / content-size-in-KB, 30)` days. The value is recalculated on each
save. Expired records are cleaned up at startup and once per minute.

## Run

```sh
pnpm install
pnpm start
```

Open `http://localhost:3000`. Data is stored in `.data/pglite` by default.
Set `PORT` or `PGLITE_DATA_DIR` to override the defaults.

Set `ADMIN_PASSWORD` to protect `/admin` and its API with HTTP Basic auth. The
username is `admin`.

## Automatic deployment

Pushes to `main` can deploy through the workflow in
`.github/workflows/deploy.yml`. Production deployment files for the Ubuntu
server are in `deploy/remote/`.
