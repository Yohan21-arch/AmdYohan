import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { local } from "./local.mjs";

// Service integration test, always on the Supabase CLI loopback URL.
const base = "http://127.0.0.1:54321";
const { LOCAL_ANON_KEY: anon, LOCAL_SERVICE_KEY: service } = process.env;
if (!anon || !service)
  throw Error("Set the two local gateway keys from the local CLI status.");
const email = "fixture-" + randomUUID() + "@example.invalid";
const password = randomBytes(32).toString("base64url");
async function request(path, method, key, token, body) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(base + path, {
    method,
    redirect: "error",
    headers: {
      apikey: key,
      Authorization: "Bearer " + token,
      "Content-Type": binary ? "image/png" : "application/json",
    },
    body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
  });
  return response;
}
async function json(response) {
  if (!response.ok)
    throw Error("Local operation failed: HTTP " + response.status);
  return response.json();
}
function totp(secret) {
  let bits = "";
  for (const c of secret.toUpperCase().replace(/=+$/, "")) {
    const i = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
    assert(i >= 0);
    bits += i.toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest(),
    offset = mac.at(-1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
await local(async (db) => {
  let uid, path;
  try {
    const signup = await request("/auth/v1/signup", "POST", anon, anon, {
      email,
      password,
    });
    if (signup.ok) {
      uid = (await signup.json()).id;
      throw Error("Public signup unexpectedly enabled");
    }
    const user = await json(
      await request("/auth/v1/admin/users", "POST", service, service, {
        email,
        password,
        email_confirm: true,
      }),
    );
    uid = user.id;
    const session = await json(
      await request("/auth/v1/token?grant_type=password", "POST", anon, anon, {
        email,
        password,
      }),
    );
    const token = session.access_token;
    path = "uploads/" + uid + "/" + randomBytes(32).toString("hex") + ".png";
    const upload = "/storage/v1/object/portfolio-private/" + path;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hFUAAAAASUVORK5CYII=",
      "base64",
    );
    assert(!(await request(upload, "POST", anon, token, png)).ok);
    await db.query("insert into private.admins(id) values ($1)", [uid]);
    assert(!(await request(upload, "POST", anon, token, png)).ok);
    const factor = await json(
      await request("/auth/v1/factors", "POST", anon, token, {
        factor_type: "totp",
        friendly_name: "Disposable local factor",
      }),
    );
    const prefix = "/auth/v1/factors/" + factor.id;
    const challenge = await json(
      await request(prefix + "/challenge", "POST", anon, token, {}),
    );
    const elevated = await json(
      await request(prefix + "/verify", "POST", anon, token, {
        challenge_id: challenge.id,
        code: totp(factor.totp.secret),
      }),
    );
    const mfa = elevated.access_token;
    assert(mfa);
    assert((await request(upload, "POST", anon, mfa, png)).ok);
    assert(!(await request(upload, "POST", anon, mfa, png)).ok);
    assert((await request(upload, "GET", anon, mfa)).ok);
    assert(!(await request(upload, "GET", anon, anon)).ok);
    assert(
      !(
        await request(
          upload.replace("portfolio-private", "portfolio-public"),
          "POST",
          anon,
          mfa,
          png,
        )
      ).ok,
    );
    await db.query("update private.admins set enabled=false where id=$1", [
      uid,
    ]);
    assert(!(await request(upload, "GET", anon, mfa)).ok);
    console.log(
      "PASS: local password login, TOTP elevation, quarantine and membership revocation",
    );
  } finally {
    if (path)
      await request(
        "/storage/v1/object/portfolio-private",
        "DELETE",
        service,
        service,
        { prefixes: [path] },
      );
    if (uid) {
      const removed = await request(
        "/auth/v1/admin/users/" + uid,
        "DELETE",
        service,
        service,
      );
      assert(removed.ok, "Local fixture cleanup failed");
    }
  }
});
