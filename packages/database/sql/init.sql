create extension if not exists pgcrypto;

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_type text not null,
  source_url text,
  status text not null default 'draft',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  source_uri text not null,
  local_path text,
  normalized_path text,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  video_id uuid references videos(id) on delete set null,
  type text not null,
  status text not null default 'queued',
  progress numeric(5,2) not null default 0,
  attempts integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists frames (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references videos(id) on delete cascade,
  scene_id uuid,
  frame_index integer not null,
  timestamp_ms integer not null,
  path text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists scenes (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references videos(id) on delete cascade,
  scene_index integer not null,
  start_ms integer not null,
  end_ms integer not null,
  duration_ms integer not null,
  summary text not null default '',
  detailed_description text not null default '',
  camera jsonb not null default '{}'::jsonb,
  characters jsonb not null default '[]'::jsonb,
  speech jsonb not null default '{}'::jsonb,
  prompts jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists analysis (
  id uuid primary key default gen_random_uuid(),
  scene_id uuid references scenes(id) on delete cascade,
  video_id uuid not null references videos(id) on delete cascade,
  provider text not null,
  model text not null,
  kind text not null,
  output jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists scripts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references projects(id) on delete cascade,
  video_id uuid references videos(id) on delete cascade,
  high_level_summary text not null default '',
  storyboard jsonb not null default '{}'::jsonb,
  scene_script jsonb not null default '{}'::jsonb,
  narration jsonb not null default '{}'::jsonb,
  subtitles jsonb not null default '{}'::jsonb,
  render_timeline jsonb not null default '{}'::jsonb,
  output_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists voices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  video_id uuid references videos(id) on delete cascade,
  engine text not null,
  voice_ref text,
  settings jsonb not null default '{}'::jsonb,
  waveform_path text,
  script_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists renders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  video_id uuid references videos(id) on delete cascade,
  composition text not null,
  output_path text not null,
  resolution text not null,
  fps numeric(8,2) not null,
  bitrate text not null,
  status text not null default 'draft',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null,
  owner_id uuid not null,
  kind text not null,
  path text not null,
  mime_type text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists logs (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  level text not null,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists pipeline_artifacts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  video_id uuid not null references videos(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, video_id, kind)
);

create unique index if not exists scenes_video_scene_index_key on scenes (video_id, scene_index);
create unique index if not exists frames_video_frame_index_key on frames (video_id, frame_index);
create unique index if not exists analysis_video_kind_scene_key on analysis (video_id, kind, coalesce(scene_id, '00000000-0000-0000-0000-000000000000'::uuid));
create unique index if not exists voices_project_video_engine_key on voices (project_id, coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid), engine);
create unique index if not exists renders_project_video_composition_key on renders (project_id, coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid), composition);
