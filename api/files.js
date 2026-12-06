// Vercel serverless function: gives the browser short-lived links to Cloudflare R2.
// R2 keys live only in Vercel environment variables, never in the page.
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const SB_URL = "https://wqljcztreeapiddakcan.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxbGpjenRyZWVhcGlkZGFrY2FuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NjI3NjQsImV4cCI6MjExMjEzODc2NH0.c8MoTbIOUZrUtoqizIkkPcgM2hL1cKHAeudFd1MUV0g";

// R2_ACCOUNT_ID should be the 32-character id, but a pasted URL (with https://) is cleaned up too.
// An ".eu." or ".fedramp." inside the pasted value selects that jurisdiction automatically.
function r2Endpoint() {
  const override = String(process.env.R2_ENDPOINT || "").trim();
  if (override) {
    try { return new URL(override).origin; } catch (e) {}
  }
  const raw = String(process.env.R2_ACCOUNT_ID || "").trim();
  const idMatch = raw.match(/[0-9a-f]{32}/i);
  const accountId = idMatch ? idMatch[0] : raw;
  const jur = /\.(eu|fedramp)\./i.exec(raw);
  return "https://" + accountId + (jur ? "." + jur[1].toLowerCase() : "") + ".r2.cloudflarestorage.com";
}

const s3 = new S3Client({
  region: "auto",
  endpoint: r2Endpoint(),
  credentials: {
    accessKeyId: String(process.env.R2_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: String(process.env.R2_SECRET_ACCESS_KEY || "").trim()
  },
  // Newer SDK versions add checksum headers that R2 links don't expect.
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED"
});

async function rpc(name, args) {
  const res = await fetch(SB_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + SB_KEY },
    body: JSON.stringify(args)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) {}
  if (!res.ok) throw new Error((data && data.message) || "Database error");
  return data;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const missing = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]
    .filter((k) => !process.env[k]);
  if (missing.length) return res.status(500).json({ error: "Missing Vercel settings: " + missing.join(", ") });
  const idLen = String(process.env.R2_ACCESS_KEY_ID).trim().length;
  if (idLen !== 32) {
    return res.status(500).json({
      error: "R2_ACCESS_KEY_ID in Vercel is " + idLen + " characters long but must be 32. " +
        "Use the Access Key ID from Cloudflare, not the Token value."
    });
  }

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const { action, token } = body;
  const Bucket = process.env.R2_BUCKET;

  try {
    if (action === "upload-url") {
      const f = await rpc("create_file", {
        p_token: token,
        p_folder_id: body.folder_id,
        p_name: body.name,
        p_size: body.size,
        p_mime: body.type || "application/octet-stream"
      });
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket, Key: f.storage_key, ContentType: f.mime }),
        { expiresIn: 600 }
      );
      return res.json({ file_id: f.id, url, contentType: f.mime });
    }

    if (action === "view-url") {
      const f = await rpc("get_file", { p_token: token, p_file_id: body.file_id });
      const kind = body.download ? "attachment" : "inline";
      const url = await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket,
          Key: f.storage_key,
          ResponseContentType: f.mime,
          ResponseContentDisposition: kind + "; filename*=UTF-8''" + encodeURIComponent(f.name)
        }),
        { expiresIn: 600 }
      );
      return res.json({ url, name: f.name, mime: f.mime });
    }

    if (action === "char-upload-url") {
      // Character pictures: same private bucket, stored under <account>/characters/
      const c = await rpc("create_character", {
        p_token: token,
        p_name: body.name,
        p_size: body.size,
        p_mime: body.type
      });
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket, Key: c.storage_key, ContentType: c.mime }),
        { expiresIn: 600 }
      );
      return res.json({ id: c.id, url, contentType: c.mime });
    }

    if (action === "char-list") {
      // Returns every character with a link that works for 6 hours (the page refreshes it).
      const list = (await rpc("list_characters", { p_token: token })) || [];
      const out = await Promise.all(list.map(async (c) => ({
        id: c.id,
        name: c.name,
        mime: c.mime,
        url: await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: c.storage_key }), { expiresIn: 21600 })
      })));
      return res.json({ characters: out });
    }

    if (action === "purge") {
      // Removes R2 objects for files that were deleted (or lived in a deleted folder).
      const keys = (await rpc("list_pending_deletes", { p_token: token })) || [];
      if (keys.length) {
        await Promise.all(keys.map((Key) => s3.send(new DeleteObjectCommand({ Bucket, Key }))));
        await rpc("clear_pending_deletes", { p_token: token, p_keys: keys });
      }
      return res.json({ purged: keys.length });
    }

    return res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Something went wrong" });
  }
};
