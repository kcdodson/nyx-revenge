import { randomBytes, pbkdf2, createCipheriv } from "node:crypto";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const derive = promisify(pbkdf2);

// A stable, public, site-specific salt lets remembered devices keep working
// across deployments. Every build still uses a fresh random AES-GCM IV.
// Changing the password changes the derived key, so saved keys stop working.
const SALT = Buffer.from("7a3d91e4c05b28f6d18e47a2b9360cf5", "hex");
const ITERATIONS = 600_000;

const allowed = ["apple-touch-icon.png", "favicon.png", "index.html"];

async function main() {
  // Never leave an earlier unencrypted build behind if this build fails.
  fs.rmSync(dist, { recursive: true, force: true });
  const password = process.env.NYX_TESTER_PASSWORD;
  if (!password) {
    throw new Error("NYX_TESTER_PASSWORD is required to build the encrypted site.");
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-protected-"));
  try {
    await build({
      root,
      mode: "protected",
      logLevel: "warn",
      publicDir: false,
      build: { outDir: temp, emptyOutDir: true, sourcemap: false },
    });

    const files = fs.readdirSync(temp);
    if (files.length !== 1 || files[0] !== "index.html") {
      throw new Error("Expected a single self-contained HTML build.");
    }

    let html = fs.readFileSync(path.join(temp, "index.html"), "utf8");
    const assetDir = path.join(root, "public", "assets");
    const assets = fs.readdirSync(assetDir).sort();
    for (const name of assets) {
      if (!name.endsWith(".webp")) throw new Error("Unsupported public game asset.");
      const reference = "./assets/" + name;
      if (!html.includes(reference)) {
        throw new Error("A game image was not found in the bundled build: " + name);
      }
      const data = fs.readFileSync(path.join(assetDir, name)).toString("base64");
      html = html.split(reference).join("data:image/webp;base64," + data);
    }

    if (/\.\/assets\/|sourceMappingURL|<script[^>]+\ssrc=|<link[^>]+rel=["']stylesheet/i.test(html)) {
      throw new Error("The bundled game still contains external resources or source maps.");
    }

    const key = await derive(password, SALT, ITERATIONS, 32, "sha256");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    const ciphertext = Buffer.concat([
      cipher.update(gzipSync(Buffer.from(html, "utf8"), { level: 9 })),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    key.fill(0);

    const payload = JSON.stringify({
      version: 1,
      salt: SALT.toString("base64"),
      iterations: ITERATIONS,
      iv: iv.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    });
    const template = fs.readFileSync(path.join(root, "scripts", "password-screen.html"), "utf8");
    if (template.split("__ENCRYPTED_PAYLOAD__").length !== 2) {
      throw new Error("Invalid password screen template.");
    }
    const output = template.replace("__ENCRYPTED_PAYLOAD__", () => payload);
    if (output.includes(password)) {
      throw new Error("Refusing to write output containing the password.");
    }

    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(path.join(dist, "index.html"), output);
    for (const icon of ["favicon.png", "apple-touch-icon.png"]) {
      fs.copyFileSync(path.join(root, "public", icon), path.join(dist, icon));
    }
    const deployed = fs.readdirSync(dist).sort();
    if (JSON.stringify(deployed) !== JSON.stringify(allowed)) {
      throw new Error("Unexpected files in the encrypted deployment.");
    }
    console.log("Built encrypted site: index.html and two site icons.");
  } catch (error) {
    fs.rmSync(dist, { recursive: true, force: true });
    throw error;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  let message = error instanceof Error ? error.message : "Unknown error";
  const password = process.env.NYX_TESTER_PASSWORD;
  if (password) message = message.split(password).join("[redacted]");
  console.error("Protected build failed: " + message);
  process.exitCode = 1;
});
