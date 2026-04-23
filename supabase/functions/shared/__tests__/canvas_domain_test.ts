import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

import { isCanvasHost, normalizeCanvasDomain } from "../canvas-domain.ts";

Deno.test("normalizeCanvasDomain accepts instructure hosts with or without protocol", () => {
  assertEquals(normalizeCanvasDomain("school.instructure.com"), "school.instructure.com");
  assertEquals(normalizeCanvasDomain("https://school.instructure.com/courses"), "school.instructure.com");
});

Deno.test("normalizeCanvasDomain rejects lookalike domains", () => {
  assertEquals(normalizeCanvasDomain("school.instructure.com.evil.test"), null);
  assertEquals(normalizeCanvasDomain("evil-instructure.com"), null);
});

Deno.test("isCanvasHost allows only instructure.com and subdomains", () => {
  assertEquals(isCanvasHost("instructure.com"), true);
  assertEquals(isCanvasHost("school.instructure.com"), true);
  assertEquals(isCanvasHost("notinstructure.com"), false);
});
