// Shared fixtures for the deploy script tests.

export function fakeJwt(payload) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.signature`;
}

export const SUPABASE_URL = "https://abcdefghijkl.supabase.co";
export const ANON_KEY = fakeJwt({ iss: "supabase", ref: "abcdefghijkl", role: "anon" });
export const SERVICE_ROLE_KEY = fakeJwt({ iss: "supabase", ref: "abcdefghijkl", role: "service_role" });
