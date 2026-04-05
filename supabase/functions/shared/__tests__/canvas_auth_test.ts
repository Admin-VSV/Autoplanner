import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

import { mapTokenFields, needsTokenRefresh } from "../canvas-auth.ts";

Deno.test("needsTokenRefresh returns true for nearly expired token", () => {
  const soon = new Date(Date.now() + (60 * 1000)).toISOString();
  assertEquals(needsTokenRefresh(soon), true);
});

Deno.test("needsTokenRefresh returns false when expiry is far away", () => {
  const later = new Date(Date.now() + (60 * 60 * 1000)).toISOString();
  assertEquals(needsTokenRefresh(later), false);
});

Deno.test("mapTokenFields converts expires_in to token_expires_at", () => {
  const mapped = mapTokenFields({
    access_token: "access",
    refresh_token: "refresh",
    expires_in: 3600,
    user: { id: 42 },
  });

  assertEquals(mapped.access_token, "access");
  assertEquals(mapped.refresh_token, "refresh");
  assertEquals(mapped.canvas_user_id, 42);
  assertEquals(typeof mapped.token_expires_at, "string");
});