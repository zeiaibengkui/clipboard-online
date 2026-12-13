import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import express from "express";

const serverDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(serverDir, "..");
const frontendDir = resolve(projectRoot, "frontend");
const layuiDir = resolve(projectRoot, "node_modules/layui/dist");
const dataDir =
  process.env.PGLITE_DATA_DIR ?? resolve(projectRoot, ".data/pglite");
const port = Number(process.env.PORT ?? 3000);
const adminPassword = process.env.ADMIN_PASSWORD;

const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const MAX_NAME_LENGTH = 120;
const MAX_CONTENT_BYTES = 1024 * 1024;
const CLEANUP_INTERVAL_MS = 60_000;

mkdirSync(dirname(dataDir), { recursive: true });
const db = new PGlite(dataDir);
await db.waitReady;
await db.exec(`
  CREATE TABLE IF NOT EXISTS clips (
    name TEXT PRIMARY KEY,
    content TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ
  );

  CREATE TABLE IF NOT EXISTS clip_snapshots (
    content_hash TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ
  );

  ALTER TABLE clips ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
  ALTER TABLE clip_snapshots ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

  UPDATE clips
  SET expires_at = updated_at + (
    LEAST(
      30.0,
      GREATEST(
        7.0,
        CASE
          WHEN OCTET_LENGTH(content) = 0 THEN 30.0
          ELSE 1.0 / (OCTET_LENGTH(content) / 1024.0)
        END
      )
    ) * INTERVAL '1 day'
  )
  WHERE expires_at IS NULL;

  UPDATE clip_snapshots
  SET expires_at = created_at + (
    LEAST(
      30.0,
      GREATEST(
        7.0,
        CASE
          WHEN OCTET_LENGTH(content) = 0 THEN 30.0
          ELSE 1.0 / (OCTET_LENGTH(content) / 1024.0)
        END
      )
    ) * INTERVAL '1 day'
  )
  WHERE expires_at IS NULL;
`);

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

function contentHash(content) {
  return createHash("sha256").update(content).digest("hex");
}

function expiryDays(content) {
  const kilobytes = Buffer.byteLength(content, "utf8") / 1024;
  const proposedDays = kilobytes === 0 ? 30 : 1 / kilobytes;
  return Math.min(30, Math.max(7, proposedDays));
}

function expiryTimestamp(content) {
  return new Date(Date.now() + expiryDays(content) * 24 * 60 * 60 * 1000);
}

async function cleanupExpired() {
  await db.transaction(async (transaction) => {
    await transaction.query(
      "DELETE FROM clips WHERE expires_at IS NOT NULL AND expires_at <= NOW()",
    );
    await transaction.query(
      "DELETE FROM clip_snapshots WHERE expires_at IS NOT NULL AND expires_at <= NOW()",
    );
  });
}

await cleanupExpired();
const cleanupTimer = setInterval(() => {
  cleanupExpired().catch((error) => {
    console.error("Expired clipboard cleanup failed:", error);
  });
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

function isValidName(name) {
  return (
    name.length > 0 &&
    name.length <= MAX_NAME_LENGTH &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !HASH_PATTERN.test(name)
  );
}

function apiError(response, status, message) {
  response.status(status).json({ error: message });
}

function requireAdmin(request, response, next) {
  if (!adminPassword) {
    return next();
  }

  const authorization = request.headers.authorization ?? "";
  const [scheme, credentials] = authorization.split(" ");

  if (scheme === "Basic" && credentials) {
    const decoded = Buffer.from(credentials, "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    const username = decoded.slice(0, separator);
    const password = decoded.slice(separator + 1);
    const supplied = Buffer.from(password);
    const expected = Buffer.from(adminPassword);

    if (
      username === "admin" &&
      supplied.length === expected.length &&
      timingSafeEqual(supplied, expected)
    ) {
      return next();
    }
  }

  response
    .set("WWW-Authenticate", 'Basic realm="Clipboard Admin", charset="UTF-8"')
    .status(401)
    .send("Authentication required");
}

app.get("/api/health", async (_request, response, next) => {
  try {
    await db.query("SELECT 1");
    response.set("Cache-Control", "no-store").json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/clips/:key", async (request, response, next) => {
  const { key } = request.params;

  try {
    if (HASH_PATTERN.test(key)) {
      const result = await db.query(
        `SELECT content, content_hash, created_at, expires_at
         FROM clip_snapshots
         WHERE content_hash = $1
           AND (expires_at IS NULL OR expires_at > NOW())`,
        [key.toLowerCase()],
      );
      const snapshot = result.rows[0];

      if (!snapshot) {
        return apiError(response, 404, "Snapshot not found");
      }

      return response.json({
        content: snapshot.content,
        hash: snapshot.content_hash,
        readonly: true,
        updatedAt: snapshot.created_at,
        expiresAt: snapshot.expires_at,
      });
    }

    if (!isValidName(key)) {
      return apiError(response, 400, "Invalid clipboard name");
    }

    const result = await db.query(
      `SELECT content, content_hash, updated_at, expires_at
       FROM clips
       WHERE name = $1
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [key],
    );
    const clip = result.rows[0];

    return response.json({
      name: key,
      content: clip?.content ?? "",
      hash: clip?.content_hash ?? contentHash(""),
      readonly: false,
      updatedAt: clip?.updated_at ?? null,
      expiresAt: clip?.expires_at ?? null,
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/clips/:name", async (request, response, next) => {
  const { name } = request.params;
  const { content } = request.body ?? {};

  if (!isValidName(name)) {
    return apiError(response, 400, "Invalid clipboard name");
  }

  if (
    typeof content !== "string" ||
    Buffer.byteLength(content, "utf8") > MAX_CONTENT_BYTES
  ) {
    return apiError(response, 413, "Clipboard must be text under 1 MB");
  }

  const hash = contentHash(content);
  const expiresAt = expiryTimestamp(content);

  try {
    await db.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO clip_snapshots (content_hash, content, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (content_hash) DO UPDATE SET
           expires_at = GREATEST(clip_snapshots.expires_at, EXCLUDED.expires_at)`,
        [hash, content, expiresAt],
      );
      await transaction.query(
        `INSERT INTO clips (name, content, content_hash, updated_at, expires_at)
         VALUES ($1, $2, $3, NOW(), $4)
         ON CONFLICT (name) DO UPDATE SET
           content = EXCLUDED.content,
           content_hash = EXCLUDED.content_hash,
           updated_at = NOW(),
           expires_at = EXCLUDED.expires_at`,
        [name, content, hash, expiresAt],
      );
    });

    return response.json({
      name,
      content,
      hash,
      readonly: false,
      updatedAt: new Date().toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

app.use("/api/admin", requireAdmin);

app.get("/api/admin/clips", async (request, response, next) => {
  const search = String(request.query.search ?? "").trim();

  try {
    const clips = await db.query(
      `SELECT
         name,
         LEFT(content, 180) AS preview,
         content_hash,
         updated_at,
         expires_at,
         OCTET_LENGTH(content) AS size
       FROM clips
       WHERE (expires_at IS NULL OR expires_at > NOW())
         AND ($1 = '' OR name ILIKE '%' || $1 || '%')
       ORDER BY updated_at DESC`,
      [search],
    );
    const stats = await db.query(`
      SELECT
        (
          SELECT COUNT(*) FROM clips
          WHERE expires_at IS NULL OR expires_at > NOW()
        ) AS clip_count,
        (
          SELECT COUNT(*) FROM clip_snapshots
          WHERE expires_at IS NULL OR expires_at > NOW()
        ) AS snapshot_count,
        (
          SELECT COALESCE(SUM(OCTET_LENGTH(content)), 0) FROM clips
          WHERE expires_at IS NULL OR expires_at > NOW()
        ) AS stored_bytes
    `);

    response.json({
      clips: clips.rows,
      stats: stats.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/admin/clips/:name", async (request, response, next) => {
  const { name } = request.params;

  if (!isValidName(name)) {
    return apiError(response, 400, "Invalid clipboard name");
  }

  try {
    const result = await db.query(
      "DELETE FROM clips WHERE name = $1 RETURNING name",
      [name],
    );

    if (result.rows.length === 0) {
      return apiError(response, 404, "Clipboard not found");
    }

    return response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use("/vendor/layui", express.static(layuiDir));
app.use(express.static(frontendDir, { index: false }));

function sendEditor(_request, response) {
  response.sendFile(resolve(frontendDir, "index.html"));
}

function sendAdmin(_request, response) {
  response.sendFile(resolve(frontendDir, "admin.html"));
}

app.get("/", sendEditor);
app.get("/admin", requireAdmin, sendAdmin);
app.get("/:name", sendEditor);

app.use((error, _request, response, _next) => {
  console.error(error);
  apiError(response, 500, "Something went wrong");
});

const server = app.listen(port, () => {
  console.log(`Clipboard online: http://localhost:${port}`);
  console.log(`PGlite data: ${dataDir}`);
});

let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);

  try {
    await new Promise((resolveClose) => server.close(resolveClose));
    await db.close();
    process.exit(0);
  } catch (error) {
    console.error("Shutdown failed:", error);
    process.exit(1);
  }
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
