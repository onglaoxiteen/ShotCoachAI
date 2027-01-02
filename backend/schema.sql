-- ShotCoach AI — Cloudflare D1 Schema for Cloud Pose Library (CP-6.1)
-- Apply with:
--   npx wrangler d1 execute shotcoach-poses --file=./schema.sql          (local)
--   npx wrangler d1 execute shotcoach-poses --remote --file=./schema.sql (production)

CREATE TABLE IF NOT EXISTS poses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_tip TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'portrait',
  people_count TEXT NOT NULL DEFAULT '1 người',
  person_count INTEGER NOT NULL DEFAULT 1,
  tags_json TEXT NOT NULL DEFAULT '[]',
  steps_json TEXT NOT NULL DEFAULT '[]',
  recommended_lens TEXT NOT NULL DEFAULT '1x',
  recommended_angle TEXT NOT NULL DEFAULT 'eye_level',
  shapes_json TEXT NOT NULL DEFAULT '[]',
  angles_shapes_json TEXT,
  formation_shapes_json TEXT,
  preview_angles_shapes_json TEXT,
  preview_formation_shapes_json TEXT,
  preview_view_box_w REAL,
  preview_view_box_h REAL,
  image_aspect REAL,
  default_render_mode TEXT NOT NULL DEFAULT 'angles',
  demo_key TEXT,
  silhouette_key TEXT,
  sketch_key TEXT,
  -- Access control & visibility: 'public' | 'vip' | 'hidden'
  access_level TEXT NOT NULL DEFAULT 'public',
  -- 1 = enabled, 0 = disabled (soft hide without deleting)
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_poses_active_access
  ON poses (is_active, access_level, category, sort_order, updated_at DESC);
