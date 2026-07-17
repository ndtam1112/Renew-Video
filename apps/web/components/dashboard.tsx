"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

type HealthResponse = {
  ok: boolean;
  database: boolean;
  redis: boolean;
  omnivoice: boolean;
  settings: {
    aiModel: string;
    whisperModel: string;
    resolution: string;
    fps: number;
    bitrate: string;
    voiceEngine: string;
    subtitleStyle: string;
    outputFormat: string;
  };
};

type ProjectRecord = {
  id: string;
  name: string;
  sourceType: string;
  sourceUrl: string | null;
  status: string;
  createdAt: string;
};

type JobRecord = {
  id: string;
  projectId: string;
  videoId: string | null;
  type: string;
  status: string;
  progress: number;
  attempts: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

type UploadSourceType = 'youtube' | 'direct' | 'upload';

type TimelineOverview = {
  projectId: string;
  videoId: string;
  renderProfile: {
    resolution: string;
    fps: number;
    bitrate: string;
    outputFormat: string;
  };
  narration: {
    audioPath: string | null;
    segments: Array<{ sceneId: string; text: string }>;
  };
  subtitles: {
    cues: Array<{ index: number; text: string }>;
  };
  scenes: Array<{
    sceneId: string;
    summary: string;
    startMs: number;
    endMs: number;
  }>;
};

export function Dashboard() {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:3001';
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectSourceType, setProjectSourceType] = useState<UploadSourceType>('upload');
  const [projectSourceUrl, setProjectSourceUrl] = useState('');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [uploadSourceType, setUploadSourceType] = useState<UploadSourceType>('upload');
  const [uploadSourceUrl, setUploadSourceUrl] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [timelineOverview, setTimelineOverview] = useState<TimelineOverview | null>(null);

  const refresh = useCallback(async () => {
    const [healthRes, projectsRes, jobsRes] = await Promise.all([
      fetch(`${apiBase}/api/v1/health`),
      fetch(`${apiBase}/api/v1/projects`),
      fetch(`${apiBase}/api/v1/jobs`),
    ]);

    if (!healthRes.ok || !projectsRes.ok || !jobsRes.ok) {
      throw new Error('Failed to fetch studio status');
    }

    const [healthData, projectsData, jobsData] = await Promise.all([
      healthRes.json() as Promise<HealthResponse>,
      projectsRes.json() as Promise<{ data: ProjectRecord[] }>,
      jobsRes.json() as Promise<{ data: JobRecord[] }>,
    ]);

    const normalizedProjects = projectsData.data.map((project) => ({
      ...project,
      name: project.name?.trim() || 'Untitled Project',
      sourceType: project.sourceType?.trim() || 'upload',
      status: project.status?.trim() || 'draft',
    }));
    const activeProjectId = uploadProjectId || normalizedProjects[0]?.id;

    let nextTimelineOverview: TimelineOverview | null = null;
    if (activeProjectId) {
      const timelineRes = await fetch(`${apiBase}/api/v1/projects/${activeProjectId}/timeline`);
      if (timelineRes.ok) {
        const timelineData = await timelineRes.json() as {
          data: {
            videos: Array<{
              id: string;
              timeline: TimelineOverview | null;
            }>;
          };
        };
        nextTimelineOverview = timelineData.data.videos.find((video) => video.timeline)?.timeline ?? null;
      }
    }

    setHealth(healthData);
    setProjects(normalizedProjects);
    setJobs(
      jobsData.data.map((job) => ({
        ...job,
        type: job.type?.trim() || 'pipeline',
        status: job.status?.trim() || 'queued',
        progress: Number.isFinite(job.progress) ? job.progress : 0,
      }))
    );
    setTimelineOverview(nextTimelineOverview);
    setError(null);
  }, [apiBase, uploadProjectId]);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      try {
        await refresh();
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : 'Unknown error');
        }
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };

    void load();
    const interval = window.setInterval(() => void load(), 10_000);

    return () => {
      alive = false;
      window.clearInterval(interval);
    };
  }, [refresh]);

  useEffect(() => {
    const firstProject = projects[0];
    if (!uploadProjectId && firstProject) {
      setUploadProjectId(firstProject.id);
    }
  }, [projects, uploadProjectId]);

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    setActionMessage(null);

    try {
      const response = await fetch(`${apiBase}/api/v1/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: projectName.trim() || 'Untitled Project',
          sourceType: projectSourceType,
          sourceUrl: projectSourceUrl.trim() || undefined,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to create project');
      }

      const payload = (await response.json()) as { data: ProjectRecord };
      setActionMessage(`Created project ${payload.data.name}`);
      setProjectName('');
      setProjectSourceUrl('');
      setUploadProjectId(payload.data.id);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    setActionMessage(null);

    try {
      if (!uploadProjectId) {
        throw new Error('Choose a project first');
      }
      if (uploadSourceType !== 'upload' && !uploadSourceUrl.trim()) {
        throw new Error('Enter a source URL for YouTube or Direct URL uploads');
      }

      let response: Response;
      if (uploadSourceType === 'upload') {
        if (!uploadFile) {
          throw new Error('Choose a local video file');
        }

        const formData = new FormData();
        formData.append('projectId', uploadProjectId);
        formData.append('sourceType', uploadSourceType);
        formData.append('file', uploadFile);

        response = await fetch(`${apiBase}/api/v1/upload`, {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch(`${apiBase}/api/v1/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: uploadProjectId,
            sourceType: uploadSourceType,
            sourceUrl: uploadSourceUrl.trim(),
          }),
        });
      }

      if (!response.ok) {
        const message = await response.text().catch(() => '');
        throw new Error(message || 'Failed to queue upload');
      }

      setActionMessage('Video queued successfully');
      setUploadSourceUrl('');
      setUploadFile(null);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to upload video');
    } finally {
      setBusy(false);
    }
  }

  const statusPills = useMemo(() => {
    if (!health) {
      return [];
    }

    return [
      { label: 'Database', ok: health.database },
      { label: 'Redis', ok: health.redis },
      { label: 'OmniVoice', ok: health.omnivoice },
    ];
  }, [health]);

  const recentJobs = useMemo(() => {
    const activeProjectId = uploadProjectId || projects[0]?.id;
    const filtered = activeProjectId ? jobs.filter((job) => job.projectId === activeProjectId) : jobs;
    return filtered.slice(0, 6);
  }, [jobs, projects, uploadProjectId]);

  return (
    <main className="min-h-screen px-6 py-8 md:px-10 lg:px-14">
      <section className="mx-auto max-w-7xl">
        <div className="mb-8 overflow-hidden rounded-[2rem] border border-white/10 bg-[linear-gradient(135deg,rgba(8,16,28,0.86),rgba(18,26,40,0.88))] p-8 shadow-[0_32px_120px_rgba(0,0,0,0.35)]">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="mb-4 text-sm uppercase tracking-[0.35em] text-sky-300/80">Local AI Video Recreation Studio</p>
              <h1 className="text-4xl font-semibold tracking-tight text-white md:text-6xl">
                Offline video recreation, built like a studio console.
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-7 text-slate-300 md:text-lg">
                Local import, local analysis, local transcription, local voice, and local rendering all flow through
                the same queue-driven architecture. No cloud dependency, no API billing, no vendor lock-in.
              </p>
            </div>

            <div className="grid min-w-[280px] gap-3 rounded-3xl border border-white/10 bg-white/5 p-4 backdrop-blur">
              <div className="text-xs uppercase tracking-[0.25em] text-slate-400">Current Model</div>
              <div className="text-2xl font-semibold text-white">{health?.settings.aiModel ?? 'Gemini 3.5 Flash'}</div>
              <div className="text-sm text-slate-300">{health?.settings.whisperModel ?? 'Whisper model pending'}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {statusPills.map((pill) => (
                  <span
                    key={pill.label}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      pill.ok ? 'bg-emerald-400/15 text-emerald-200' : 'bg-rose-400/15 text-rose-200'
                    }`}
                  >
                    {pill.label}: {pill.ok ? 'online' : 'offline'}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {error ? (
          <div className="mb-6 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-rose-100">
            {error}
          </div>
        ) : null}

        {actionError ? (
          <div className="mb-6 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-rose-100">
            {actionError}
          </div>
        ) : null}

        {actionMessage ? (
          <div className="mb-6 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-emerald-100">
            {actionMessage}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.95fr]">
          <section className="rounded-[1.75rem] border border-white/10 bg-[var(--panel)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.28)] backdrop-blur">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-white">Projects</h2>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs uppercase tracking-[0.25em] text-slate-300">
                {projects.length} total
              </span>
            </div>

            <div className="mt-5 space-y-3">
              {loading ? (
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-slate-300">Loading projects...</div>
              ) : projects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 p-5 text-slate-300">
                  No projects yet. Create one and upload a video to start a recreation run.
                </div>
              ) : (
                projects.map((project) => (
                  <article key={project.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-lg font-semibold text-white">{project.name}</h3>
                        <p className="mt-1 text-sm text-slate-400">
                          {project.sourceType.toUpperCase()} {project.sourceUrl ? `- ${project.sourceUrl}` : ''}
                        </p>
                      </div>
                    <button
                      type="button"
                      onClick={() => setUploadProjectId(project.id)}
                      className="rounded-full bg-sky-400/15 px-3 py-1 text-xs font-medium text-sky-200 transition hover:bg-sky-400/25"
                    >
                        Use for upload
                      </button>
                    </div>
                    <div className="mt-4 flex items-center justify-between text-xs uppercase tracking-[0.24em] text-slate-500">
                      <span>Created {new Date(project.createdAt).toLocaleString()}</span>
                      <span>{project.status}</span>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="space-y-6">
            <div className="rounded-[1.75rem] border border-white/10 bg-[var(--panel)] p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-white">Queue Monitor</h2>
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs uppercase tracking-[0.25em] text-slate-300">
                  {recentJobs.length} visible
                </span>
              </div>
              <div className="mt-5 space-y-3">
                {recentJobs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.04] p-4 text-sm text-slate-300">
                    No jobs yet for the selected project.
                  </div>
                ) : (
                  recentJobs.map((job) => (
                    <article key={job.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-sm uppercase tracking-[0.24em] text-sky-200">{job.type}</div>
                          <div className="mt-2 text-sm text-slate-300">
                            Job {job.id.slice(0, 8)} / {job.videoId ? `video ${job.videoId.slice(0, 8)}` : 'project scope'}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-medium ${
                            job.status === 'succeeded'
                              ? 'bg-emerald-400/15 text-emerald-200'
                              : job.status === 'failed'
                                ? 'bg-rose-400/15 text-rose-200'
                                : job.status === 'active'
                                  ? 'bg-amber-400/15 text-amber-200'
                                  : 'bg-slate-400/15 text-slate-200'
                          }`}
                        >
                          {job.status}
                        </span>
                      </div>
                      <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-sky-400 transition-all"
                          style={{ width: `${Math.max(4, Math.min(100, job.progress || 0))}%` }}
                        />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs uppercase tracking-[0.22em] text-slate-500">
                        <span>{Math.round(job.progress || 0)}% progress</span>
                        <span>{new Date(job.updatedAt).toLocaleString()}</span>
                      </div>
                      {job.error ? (
                        <div className="mt-3 text-sm text-rose-200">{job.error}</div>
                      ) : null}
                    </article>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-white/10 bg-[var(--panel)] p-6">
              <h2 className="text-xl font-semibold text-white">Control Room</h2>
              <div className="mt-5 grid gap-5">
                <form className="grid gap-4" onSubmit={handleCreateProject}>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="grid gap-2 text-sm text-slate-300">
                      Project name
                      <input
                        value={projectName}
                        onChange={(event) => setProjectName(event.target.value)}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none ring-0 placeholder:text-slate-500 focus:border-sky-400/50"
                        placeholder="My recreation project"
                      />
                    </label>
                    <label className="grid gap-2 text-sm text-slate-300">
                      Source type
                      <select
                        value={projectSourceType}
                        onChange={(event) => setProjectSourceType(event.target.value as UploadSourceType)}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none focus:border-sky-400/50"
                      >
                        <option value="upload">Upload</option>
                        <option value="youtube">YouTube</option>
                        <option value="direct">Direct URL</option>
                      </select>
                    </label>
                  </div>
                  <label className="grid gap-2 text-sm text-slate-300">
                    Source URL
                    <input
                      value={projectSourceUrl}
                      onChange={(event) => setProjectSourceUrl(event.target.value)}
                      className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none ring-0 placeholder:text-slate-500 focus:border-sky-400/50"
                      placeholder="Optional URL for YouTube or direct source"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-2xl bg-sky-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Create Project
                  </button>
                </form>

                <form className="grid gap-4 border-t border-white/10 pt-5" onSubmit={handleUpload}>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="grid gap-2 text-sm text-slate-300">
                      Target project
                      <select
                        value={uploadProjectId}
                        onChange={(event) => setUploadProjectId(event.target.value)}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none focus:border-sky-400/50"
                      >
                        <option value="">Select a project</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-2 text-sm text-slate-300">
                      Source type
                      <select
                        value={uploadSourceType}
                        onChange={(event) => {
                          const nextType = event.target.value as UploadSourceType;
                          setUploadSourceType(nextType);
                          setUploadFile(null);
                          if (nextType === 'upload') {
                            setUploadSourceUrl('');
                          }
                        }}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none focus:border-sky-400/50"
                      >
                        <option value="upload">Upload file</option>
                        <option value="youtube">YouTube URL</option>
                        <option value="direct">Direct URL</option>
                      </select>
                    </label>
                  </div>
                  {uploadSourceType === 'upload' ? (
                    <label className="grid gap-2 text-sm text-slate-300">
                      Video file
                      <input
                        key="upload-file-input"
                        type="file"
                        accept="video/*"
                        onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white file:mr-4 file:rounded-xl file:border-0 file:bg-sky-400 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-950"
                      />
                    </label>
                  ) : (
                    <label className="grid gap-2 text-sm text-slate-300">
                      Source URL
                      <input
                        key="upload-url-input"
                        value={uploadSourceUrl}
                        onChange={(event) => setUploadSourceUrl(event.target.value)}
                        className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white outline-none ring-0 placeholder:text-slate-500 focus:border-sky-400/50"
                        placeholder="https://..."
                      />
                    </label>
                  )}
                    <button
                      type="submit"
                      disabled={busy || (uploadSourceType !== 'upload' && !uploadSourceUrl.trim()) || (uploadSourceType === 'upload' && !uploadFile)}
                      className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Queue Upload
                    </button>
                  </form>
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-white/10 bg-[var(--panel)] p-6">
              <h2 className="text-xl font-semibold text-white">Runtime Settings</h2>
              <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
                <Setting label="AI" value={health?.settings.aiModel ?? 'Gemini 3.5 Flash'} />
                <Setting label="Whisper" value={health?.settings.whisperModel ?? 'small'} />
                <Setting label="Resolution" value={health?.settings.resolution ?? '1080p'} />
                <Setting label="FPS" value={String(health?.settings.fps ?? 30)} />
                <Setting label="Bitrate" value={health?.settings.bitrate ?? '12M'} />
                <Setting label="Voice" value={health?.settings.voiceEngine ?? 'omnivoice'} />
              </dl>
            </div>

            <div className="rounded-[1.75rem] border border-white/10 bg-[var(--panel)] p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-white">Timeline Contract</h2>
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs uppercase tracking-[0.25em] text-slate-300">
                  {timelineOverview ? 'loaded' : 'pending'}
                </span>
              </div>
              {timelineOverview ? (
                <div className="mt-5 grid gap-4">
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <Setting label="Scenes" value={String(timelineOverview.scenes.length)} />
                    <Setting label="Subtitle Cues" value={String(timelineOverview.subtitles.cues.length)} />
                    <Setting label="Narration" value={timelineOverview.narration.audioPath ? 'audio ready' : 'script only'} />
                    <Setting label="Render" value={`${timelineOverview.renderProfile.resolution} / ${timelineOverview.renderProfile.fps}fps`} />
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="text-xs uppercase tracking-[0.24em] text-slate-500">First scene</div>
                    <div className="mt-2 text-base font-medium text-white">
                      {timelineOverview.scenes[0]?.summary ?? 'No timeline scenes yet'}
                    </div>
                    <div className="mt-2 text-sm text-slate-300">
                      {timelineOverview.subtitles.cues[0]?.text ?? 'No subtitles persisted yet'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-5 rounded-2xl border border-dashed border-white/10 bg-white/[0.04] p-4 text-sm text-slate-300">
                  No authoritative timeline has been persisted for the selected project yet.
                </div>
              )}
            </div>

            <div className="rounded-[1.75rem] border border-white/10 bg-[linear-gradient(180deg,rgba(125,211,252,0.12),rgba(8,16,28,0.8))] p-6">
              <h2 className="text-xl font-semibold text-white">Pipeline</h2>
              <p className="mt-3 text-sm leading-6 text-slate-300">
                Each expensive stage is isolated in BullMQ. The server stays responsive while the worker handles
                downloads, normalization, scene detection, script generation, transcription, analysis, subtitle
                generation, voice, and render jobs.
              </p>
              <div className="mt-5 grid gap-3 text-sm text-slate-200">
                <PipelineStep label="1. Import" />
                <PipelineStep label="2. Normalize" />
                <PipelineStep label="3. Detect scenes" />
                <PipelineStep label="4. Analyze locally" />
                <PipelineStep label="5. Generate script" />
                <PipelineStep label="6. Transcribe + subtitle" />
                <PipelineStep label="7. Synthesize voice" />
                <PipelineStep label="8. Render final video" />
              </div>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}

function Setting({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <dt className="text-xs uppercase tracking-[0.25em] text-slate-500">{label}</dt>
      <dd className="mt-2 text-base font-medium text-white">{value}</dd>
    </div>
  );
}

function PipelineStep({ label }: { label: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
      {label}
    </div>
  );
}
