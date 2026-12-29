import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";

// HTTP and WebSocket upgrades must enforce the same workspace boundary.
export function allowed(request) {
  const { origin, host, authorization } = request.headers;
  if (origin && origin !== "http://" + host && origin !== "https://" + host)
    return false;
  const password = process.env.DRAWDB_PASSWORD;
  if (!password) return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const expected = Buffer.from(
    "Basic " + Buffer.from("drawdb:" + password).toString("base64"),
  );
  const actual = Buffer.from(authorization || "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
