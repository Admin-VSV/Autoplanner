import { fetchWithRetry } from "./http.ts";

export type CanvasTokenResponse = {
  access_token: string;
  refresh_token?: string | null;
  expires_in?: number | null;
  user?: {
    id?: number;
    name?: string;
  } | null;
};

export type CanvasConnectionRecord = {
  id: string;
  user_id: string;
  canvas_domain: string;
  access_token: string;
  refresh_token?: string | null;
  token_expires_at?: string | null;
};

function tokenEndpoint(canvasDomain: string): string {
  return `https://${canvasDomain}/login/oauth2/token`;
}

function tokenExpiresAt(expiresIn?: number | null): string | null {
  if (!expiresIn) {
    return null;
  }

  return new Date(Date.now() + (expiresIn * 1000)).toISOString();
}

export async function exchangeCanvasCode(params: {
  canvasDomain: string;
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<CanvasTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    code: params.code,
  });

  const response = await fetchWithRetry(tokenEndpoint(params.canvasDomain), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Canvas token exchange failed (${response.status}): ${errorBody}`);
  }

  return await response.json() as CanvasTokenResponse;
}

export async function refreshCanvasAccessToken(params: {
  canvasDomain: string;
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<CanvasTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: params.clientId,
    client_secret: params.clientSecret,
    refresh_token: params.refreshToken,
  });

  const response = await fetchWithRetry(tokenEndpoint(params.canvasDomain), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Canvas token refresh failed (${response.status}): ${errorBody}`);
  }

  return await response.json() as CanvasTokenResponse;
}

export function needsTokenRefresh(tokenExpiresAtIso?: string | null, skewMinutes = 5): boolean {
  if (!tokenExpiresAtIso) {
    return false;
  }

  const expiresAt = new Date(tokenExpiresAtIso).getTime();
  return expiresAt <= Date.now() + (skewMinutes * 60 * 1000);
}

export function mapTokenFields(token: CanvasTokenResponse) {
  return {
    access_token: token.access_token,
    refresh_token: token.refresh_token ?? null,
    token_expires_at: tokenExpiresAt(token.expires_in),
    canvas_user_id: token.user?.id ?? null,
  };
}