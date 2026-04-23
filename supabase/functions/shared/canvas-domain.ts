export function normalizeCanvasDomain(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  const candidate = trimmed.startsWith("http://") || trimmed.startsWith("https://")
    ? trimmed
    : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    return isCanvasHost(url.hostname) ? url.hostname : null;
  } catch {
    return null;
  }
}

export function isCanvasHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === "instructure.com" || normalized.endsWith(".instructure.com");
}
