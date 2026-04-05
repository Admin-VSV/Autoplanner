import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

import { supabase } from "./supabase";
import type { ConnectionStatus, DashboardAssignmentRecord } from "./types";

WebBrowser.maybeCompleteAuthSession();

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    throw error;
  }
}

export async function signUp(email: string, password: string) {
  const { error } = await supabase.auth.signUp({ email, password });
  if (error) {
    throw error;
  }
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export async function connectCanvas(canvasDomain: string) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Sign in before connecting Canvas.");
  }

  const redirectUrl = Linking.createURL("canvas-auth");
  const response = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/canvas-oauth-start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ canvasDomain, appRedirectUrl: redirectUrl }),
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  const { authorizeUrl } = await response.json() as { authorizeUrl: string };
  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, redirectUrl);

  if (result.type !== "success") {
    throw new Error("Canvas connection was canceled before it finished.");
  }

  return await runManualSync();
}

export async function connectCanvasWithPersonalToken(
  canvasDomain: string,
  accessToken: string,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Sign in before connecting Canvas.");
  }

  const response = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/canvas-token-connect`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ canvasDomain, accessToken }),
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return await runManualSync();
}

export async function runManualSync() {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Sign in before syncing.");
  }

  const response = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/canvas-sync`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return await response.json();
}

export async function loadDashboardAssignments(): Promise<DashboardAssignmentRecord[]> {
  const { data, error } = await supabase.rpc("get_dashboard_feed", {
    limit_count: 50,
  });

  if (error) {
    throw error;
  }

  return (data ?? []) as DashboardAssignmentRecord[];
}

export async function loadConnectionStatus(): Promise<ConnectionStatus | null> {
  const { data, error } = await supabase.rpc("get_canvas_connection_status");

  if (error) {
    throw error;
  }

  return (data?.[0] ?? null) as ConnectionStatus | null;
}

export async function markAssignmentDone(assignmentId: string) {
  const { error } = await supabase.rpc("mark_assignment_override", {
    target_assignment_id: assignmentId,
    next_status: "done",
    note: "Marked done from mobile app",
  });

  if (error) {
    throw error;
  }
}

export async function markAssignmentAlreadySubmitted(assignmentId: string) {
  const { error } = await supabase.rpc("mark_assignment_override", {
    target_assignment_id: assignmentId,
    next_status: "already_submitted",
    note: "Marked already submitted from mobile app",
  });

  if (error) {
    throw error;
  }
}
