export type DashboardAssignmentRecord = {
  id: string;
  course_id: string;
  course_name: string;
  name: string;
  due_at: string | null;
  points_possible: number | null;
  canvas_submission_state: string | null;
  override_status: string | null;
  missing: boolean;
};

export type ConnectionStatus = {
  last_synced_at: string | null;
  sync_status: "idle" | "syncing" | "error" | null;
  last_sync_error_message: string | null;
  next_sync_at?: string | null;
};
