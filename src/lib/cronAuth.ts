import { timingSafeEqual } from "node:crypto";

const MONTH_ID_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthId(value: unknown): value is string {
  return typeof value === "string" && MONTH_ID_PATTERN.test(value);
}

export function isCronAuthorized(request: Request): boolean {
  return isBearerAuthorized(request, process.env.CRON_SECRET);
}

/**
 * 檢查請求是否帶了正確的 `Authorization: Bearer <secret>`。
 * 沒有設定密鑰（undefined 或空字串）時一律回傳 false，避免「沒設定就等於不用驗證」。
 */
export function isBearerAuthorized(request: Request, secret: string | undefined): boolean {
  if (!secret) {
    return false;
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";

  return timingSafeStringEqual(token, secret);
}

/**
 * 跟 isBearerAuthorized 一樣，但 Authorization 標頭有沒有 "Bearer " 開頭都接受。
 * 有些 AI agent 平台只讓人填一個 token，送出時不一定會加前綴。
 */
export function isTokenAuthorized(request: Request, secret: string | undefined): boolean {
  if (!secret) {
    return false;
  }

  const authorization = (request.headers.get("authorization") ?? "").trim();
  const token = /^Bearer\s+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, "") : authorization;

  return timingSafeStringEqual(token, secret);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuffer = Buffer.from(a, "utf8");
  const bBuffer = Buffer.from(b, "utf8");

  if (aBuffer.length !== bBuffer.length) {
    // Still run a compare against a known-length buffer to keep timing closer to constant.
    timingSafeEqual(aBuffer, Buffer.alloc(aBuffer.length));
    return false;
  }

  return timingSafeEqual(aBuffer, bBuffer);
}
