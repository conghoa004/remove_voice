(() => {
  const state = {
    models: [],
    jobs: [],
    activeJobId: null,
    activeJob: null,
    selectedFile: null,
    eventSource: null,
    activeTab: "mixer", // mixer | logs
    mixer: {
      tracks: [], // { audio: HTMLAudioElement, muted: bool, solo: bool, volume: number }
      originalAudio: null,
      abMode: "stems", // stems | original
      playing: false,
      rafId: null,
      duration: 0,
    },
  };

  const els = {
    envBadges: document.getElementById("env-badges"),
    envWarning: document.getElementById("env-warning"),
    envWarningDetail: document.getElementById("env-warning-detail"),
    setupModal: document.getElementById("setup-modal"),
    btnSetupModal: document.getElementById("btn-setup-modal"),
    btnOpenSetupFromBanner: document.getElementById("btn-open-setup-from-banner"),
    btnCloseSetup: document.getElementById("btn-close-setup"),

    form: document.getElementById("separate-form"),
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("audio-file-input"),
    selectedFileCard: document.getElementById("selected-file-card"),
    selectedFileName: document.getElementById("selected-file-name"),
    selectedFileMeta: document.getElementById("selected-file-meta"),
    btnClearFile: document.getElementById("btn-clear-file"),
    previewAudio: document.getElementById("preview-audio"),
    presetButtons: document.querySelectorAll(".preset-btn"),
    modelSelect: document.getElementById("model-select"),
    modelDownloadedBadge: document.getElementById("model-downloaded-badge"),
    modelDescription: document.getElementById("model-description"),
    deviceSelect: document.getElementById("device-select"),
    skipWavCheckbox: document.getElementById("skip-wav-checkbox"),
    formError: document.getElementById("form-error"),
    btnSubmit: document.getElementById("btn-submit"),
    btnSubmitText: document.getElementById("btn-submit-text"),

    workspaceEmpty: document.getElementById("workspace-empty"),
    jobPanel: document.getElementById("job-panel"),
    jobStatusBadge: document.getElementById("job-status-badge"),
    jobIdLabel: document.getElementById("job-id-label"),
    jobTitle: document.getElementById("job-title"),
    jobSubtitle: document.getElementById("job-subtitle"),
    btnCancelJob: document.getElementById("btn-cancel-job"),
    btnDownloadZip: document.getElementById("btn-download-zip"),
    jobProgressText: document.getElementById("job-progress-text"),
    jobElapsed: document.getElementById("job-elapsed"),
    stepDownload: document.getElementById("step-download"),
    stepConvert: document.getElementById("step-convert"),
    stepInfer: document.getElementById("step-infer"),
    stepDone: document.getElementById("step-done"),
    jobErrorBox: document.getElementById("job-error-box"),

    tabBtnMixer: document.getElementById("tab-btn-mixer"),
    tabBtnLogs: document.getElementById("tab-btn-logs"),
    tabPanelMixer: document.getElementById("tab-panel-mixer"),
    tabPanelLogs: document.getElementById("tab-panel-logs"),
    btnCopyLogs: document.getElementById("btn-copy-logs"),
    mixerPendingNote: document.getElementById("mixer-pending-note"),

    mixerContainer: document.getElementById("mixer-container"),
    btnMixerPlay: document.getElementById("btn-mixer-play"),
    iconPlay: document.getElementById("icon-play"),
    iconPause: document.getElementById("icon-pause"),
    btnModeStems: document.getElementById("btn-mode-stems"),
    btnModeOriginal: document.getElementById("btn-mode-original"),
    mixerCurrentTime: document.getElementById("mixer-current-time"),
    mixerDuration: document.getElementById("mixer-duration"),
    mixerSeek: document.getElementById("mixer-seek"),
    stemsList: document.getElementById("stems-list"),

    logsCount: document.getElementById("logs-count"),
    jobLogs: document.getElementById("job-logs"),

    historyList: document.getElementById("history-list"),
    historyCount: document.getElementById("history-count"),
    btnRefreshJobs: document.getElementById("btn-refresh-jobs"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return "";
    const units = ["B", "KB", "MB", "GB"];
    let val = bytes;
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx++;
    }
    return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatElapsed(startIso, endIso) {
    if (!startIso) return "";
    const start = new Date(startIso).getTime();
    const end = endIso ? new Date(endIso).getTime() : Date.now();
    const diffSec = Math.max(0, Math.floor((end - start) / 1000));
    return `${diffSec}s`;
  }

  function statusMeta(status) {
    const map = {
      queued: { label: "Đang chờ", cls: "bg-slate-700/60 text-slate-300 border border-white/10" },
      downloading_model: { label: "Tải model", cls: "bg-sky-500/15 text-sky-300 border border-sky-500/30" },
      converting: { label: "Chuẩn hóa WAV", cls: "bg-amber-500/15 text-amber-300 border border-amber-500/30" },
      separating: { label: "Đang tách AI", cls: "bg-indigo-500/20 text-indigo-300 border border-indigo-500/35 animate-pulse" },
      completed: { label: "Hoàn tất", cls: "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30" },
      failed: { label: "Thất bại", cls: "bg-rose-500/15 text-rose-300 border border-rose-500/30" },
      cancelled: { label: "Đã hủy", cls: "bg-slate-700/60 text-slate-400 border border-white/10" },
    };
    return map[status] || map.queued;
  }

  function stemDotColor(label) {
    const lower = label.toLowerCase();
    if (lower.includes("vocal")) return "bg-pink-400";
    if (lower.includes("instrumental") || lower.includes("no vocal")) return "bg-cyan-400";
    if (lower.includes("drum")) return "bg-amber-400";
    if (lower.includes("bass")) return "bg-violet-400";
    if (lower.includes("guitar")) return "bg-emerald-400";
    if (lower.includes("piano")) return "bg-sky-400";
    return "bg-slate-400";
  }

  function switchTab(tab) {
    state.activeTab = tab;
    const isMixer = tab === "mixer";
    els.tabPanelMixer.classList.toggle("hidden", !isMixer);
    els.tabPanelLogs.classList.toggle("hidden", isMixer);
    els.btnCopyLogs.classList.toggle("hidden", isMixer);

    els.tabBtnMixer.className = isMixer
      ? "px-3 py-2 text-xs font-medium border-b-2 border-indigo-500 text-white transition"
      : "px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 transition";
    els.tabBtnLogs.className = !isMixer
      ? "px-3 py-2 text-xs font-medium border-b-2 border-indigo-500 text-white transition flex items-center gap-1.5"
      : "px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 transition flex items-center gap-1.5";
  }

  async function loadHealth() {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      const env = data.environment;
      const pill = (ok, text, warnText) => {
        if (ok) {
          return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.04] text-slate-300 border border-white/[0.07]"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>${escapeHtml(text)}</span>`;
        }
        return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.04] text-slate-400 border border-white/[0.07]"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>${escapeHtml(warnText)}</span>`;
      };

      const gpuPill = env.cuda_available
        ? pill(true, env.gpu_name || "CUDA GPU", "")
        : pill(false, "", env.gpu_name ? "CPU (chưa có CUDA)" : "CPU");

      els.envBadges.innerHTML = [
        gpuPill,
        pill(env.ffmpeg_installed, "FFmpeg", "Thiếu FFmpeg"),
        pill(env.bs_roformer_installed, "BS-Roformer", "Thiếu Engine"),
      ].join("");

      const missing = [];
      if (!env.bs_roformer_installed) missing.push("chưa cài `bs-roformer-infer`");
      if (!env.ffmpeg_installed) missing.push("chưa có `ffmpeg` trong PATH");
      if (missing.length > 0) {
        els.envWarningDetail.textContent = missing.join(" · ");
        els.envWarning.classList.remove("hidden");
      } else {
        els.envWarning.classList.add("hidden");
      }
    } catch (err) {
      console.error("Failed to check health", err);
    }
  }

  async function loadModels() {
    try {
      const res = await fetch("/api/models");
      const data = await res.json();
      state.models = data.models || [];
      const currentVal = els.modelSelect.value;
      els.modelSelect.innerHTML = "";

      for (const m of state.models) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = `${m.name} (${m.category})`;
        els.modelSelect.appendChild(opt);
      }

      if (currentVal && state.models.some((m) => m.id === currentVal)) {
        els.modelSelect.value = currentVal;
      }
      updateModelDetails();
    } catch (err) {
      console.error("Failed to load models", err);
    }
  }

  function updateModelDetails() {
    const selectedId = els.modelSelect.value;
    const model = state.models.find((m) => m.id === selectedId);
    if (!model) return;

    els.modelDescription.textContent = `${model.description} (${model.stems_hint} · ${model.vram_note})`;
    if (model.downloaded) {
      els.modelDownloadedBadge.textContent = "Đã tải sẵn";
      els.modelDownloadedBadge.className = "text-[10px] px-2 py-0.5 rounded-md font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25";
    } else {
      els.modelDownloadedBadge.textContent = "Tải tự động";
      els.modelDownloadedBadge.className = "text-[10px] px-2 py-0.5 rounded-md font-medium bg-white/[0.05] text-slate-400 border border-white/[0.08]";
    }

    els.presetButtons.forEach((btn) => {
      const isMatch = btn.dataset.model === selectedId;
      btn.className = isMatch
        ? "preset-btn text-left px-3 py-2 rounded-xl border border-indigo-500/70 bg-indigo-500/15 text-xs transition"
        : "preset-btn text-left px-3 py-2 rounded-xl border border-white/[0.08] bg-canvas/50 hover:border-white/20 text-xs transition";
    });
  }

  function setSelectedFile(file) {
    state.selectedFile = file;
    els.formError.classList.add("hidden");
    if (!file) {
      els.dropzone.classList.remove("hidden");
      els.selectedFileCard.classList.add("hidden");
      els.previewAudio.removeAttribute("src");
      els.btnSubmit.disabled = true;
      els.btnSubmitText.textContent = "Chọn file nhạc để bắt đầu";
      return;
    }
    els.dropzone.classList.add("hidden");
    els.selectedFileName.textContent = file.name;
    els.selectedFileMeta.textContent = `${formatBytes(file.size)} · ${file.type || "audio"}`;
    els.previewAudio.src = URL.createObjectURL(file);
    els.selectedFileCard.classList.remove("hidden");
    els.btnSubmit.disabled = false;
    els.btnSubmitText.textContent = "Bắt đầu tách âm thanh";
  }

  async function loadJobs(autoSelectFirst = false) {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      state.jobs = data.jobs || [];
      renderHistory();
      if (autoSelectFirst && !state.activeJobId && state.jobs.length > 0) {
        selectJob(state.jobs[0].id);
      }
    } catch (err) {
      console.error("Failed to load jobs", err);
    }
  }

  function renderHistory() {
    els.historyCount.textContent = String(state.jobs.length);
    if (!state.jobs.length) {
      els.historyList.innerHTML = `<div class="px-5 py-6 text-xs text-slate-500 text-center">Chưa có tác vụ nào trong lịch sử.</div>`;
      return;
    }

    els.historyList.innerHTML = state.jobs
      .map((job) => {
        const meta = statusMeta(job.status);
        const isActive = job.id === state.activeJobId;
        const rowBg = isActive ? "bg-indigo-500/[0.07]" : "hover:bg-white/[0.025]";
        const stemCount = job.outputs ? job.outputs.length : 0;
        return `
          <div class="px-5 py-3 flex items-center justify-between gap-4 transition cursor-pointer ${rowBg}" data-job-card="${escapeHtml(job.id)}">
            <div class="flex items-center gap-3 min-w-0">
              <span class="px-2 py-0.5 rounded-md text-[10px] font-medium shrink-0 ${meta.cls}">${meta.label}</span>
              <div class="min-w-0">
                <p class="text-xs font-medium text-white truncate" title="${escapeHtml(job.original_filename)}">${escapeHtml(job.original_filename)}</p>
                <p class="text-[11px] text-slate-500 truncate">${escapeHtml(job.model_name)}</p>
              </div>
            </div>
            <div class="flex items-center gap-3 shrink-0">
              ${stemCount ? `<span class="hidden sm:inline text-[11px] font-mono text-slate-400 tabular-nums">${stemCount} stems</span>` : ""}
              <button type="button" data-delete-job="${escapeHtml(job.id)}"
                class="text-[11px] text-slate-500 hover:text-rose-400 px-2 py-1 rounded-md hover:bg-white/[0.05] transition">
                Xóa
              </button>
            </div>
          </div>
        `;
      })
      .join("");

    els.historyList.querySelectorAll("[data-job-card]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-delete-job]")) return;
        selectJob(card.dataset.jobCard);
      });
    });

    els.historyList.querySelectorAll("[data-delete-job]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = btn.dataset.deleteJob;
        await fetch(`/api/jobs/${id}`, { method: "DELETE" });
        if (state.activeJobId === id) {
          closeEventSource();
          destroyMixer();
          state.activeJobId = null;
          state.activeJob = null;
          els.jobPanel.classList.add("hidden");
          els.workspaceEmpty.classList.remove("hidden");
        }
        await loadJobs(false);
      });
    });
  }

  function closeEventSource() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
  }

  async function selectJob(jobId) {
    closeEventSource();
    state.activeJobId = jobId;
    renderHistory();

    const res = await fetch(`/api/jobs/${jobId}`);
    if (!res.ok) return;
    const data = await res.json();
    updateActiveJobUI(data.job);

    if (["completed"].includes(data.job.status)) {
      switchTab("mixer");
    } else if (["failed"].includes(data.job.status)) {
      switchTab("logs");
    }

    if (!["completed", "failed", "cancelled"].includes(data.job.status)) {
      switchTab("logs");
      subscribeJobEvents(jobId);
    }
  }

  function subscribeJobEvents(jobId) {
    closeEventSource();
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    state.eventSource = es;

    es.onmessage = (event) => {
      const job = JSON.parse(event.data);
      updateActiveJobUI(job);
      const idx = state.jobs.findIndex((j) => j.id === job.id);
      if (idx >= 0) state.jobs[idx] = job;
      else state.jobs.unshift(job);
      renderHistory();

      if (["completed", "failed", "cancelled"].includes(job.status)) {
        es.close();
        state.eventSource = null;
        loadModels();
        if (job.status === "completed") {
          switchTab("mixer");
        }
      }
    };

    es.onerror = () => {
      es.close();
      state.eventSource = null;
    };
  }

  function setStepStyle(el, mode) {
    if (mode === "done") {
      el.className = "px-2 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-center font-medium";
    } else if (mode === "active") {
      el.className = "px-2 py-1 rounded-md border border-indigo-500/50 bg-indigo-500/15 text-indigo-200 text-center font-medium animate-pulse";
    } else if (mode === "error") {
      el.className = "px-2 py-1 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-300 text-center font-medium";
    } else {
      el.className = "px-2 py-1 rounded-md border border-white/[0.06] bg-canvas/50 text-slate-500 text-center";
    }
  }

  function updatePipelineSteps(status) {
    if (status === "queued") {
      setStepStyle(els.stepDownload, "idle");
      setStepStyle(els.stepConvert, "idle");
      setStepStyle(els.stepInfer, "idle");
      setStepStyle(els.stepDone, "idle");
    } else if (status === "downloading_model") {
      setStepStyle(els.stepDownload, "active");
      setStepStyle(els.stepConvert, "idle");
      setStepStyle(els.stepInfer, "idle");
      setStepStyle(els.stepDone, "idle");
    } else if (status === "converting") {
      setStepStyle(els.stepDownload, "done");
      setStepStyle(els.stepConvert, "active");
      setStepStyle(els.stepInfer, "idle");
      setStepStyle(els.stepDone, "idle");
    } else if (status === "separating") {
      setStepStyle(els.stepDownload, "done");
      setStepStyle(els.stepConvert, "done");
      setStepStyle(els.stepInfer, "active");
      setStepStyle(els.stepDone, "idle");
    } else if (status === "completed") {
      setStepStyle(els.stepDownload, "done");
      setStepStyle(els.stepConvert, "done");
      setStepStyle(els.stepInfer, "done");
      setStepStyle(els.stepDone, "done");
    } else {
      setStepStyle(els.stepDownload, "done");
      setStepStyle(els.stepConvert, "done");
      setStepStyle(els.stepInfer, "error");
      setStepStyle(els.stepDone, "error");
    }
  }

  function updateActiveJobUI(job) {
    const prevJob = state.activeJob;
    state.activeJob = job;

    els.workspaceEmpty.classList.add("hidden");
    els.jobPanel.classList.remove("hidden");

    const meta = statusMeta(job.status);
    els.jobStatusBadge.textContent = meta.label;
    els.jobStatusBadge.className = `px-2 py-0.5 rounded-md text-[11px] font-medium ${meta.cls}`;
    els.jobIdLabel.textContent = `#${job.id}`;
    els.jobTitle.textContent = job.original_filename;
    els.jobSubtitle.textContent = `${job.model_name} · ${job.device.toUpperCase()}`;
    els.jobProgressText.textContent = job.progress_text || "";
    els.jobElapsed.textContent = formatElapsed(job.started_at, job.finished_at);

    updatePipelineSteps(job.status);

    const isRunning = ["queued", "downloading_model", "converting", "separating"].includes(job.status);
    els.btnCancelJob.classList.toggle("hidden", !isRunning);

    if (job.error) {
      els.jobErrorBox.textContent = job.error;
      els.jobErrorBox.classList.remove("hidden");
    } else {
      els.jobErrorBox.classList.add("hidden");
    }

    const logs = job.logs || [];
    els.logsCount.textContent = String(logs.length);
    els.jobLogs.textContent = logs.join("\n");
    els.jobLogs.scrollTop = els.jobLogs.scrollHeight;

    if (job.status === "completed" && job.outputs && job.outputs.length > 0) {
      els.btnDownloadZip.href = `/api/jobs/${job.id}/download-all`;
      els.btnDownloadZip.classList.remove("hidden");
      els.mixerPendingNote.classList.add("hidden");
      els.mixerContainer.classList.remove("hidden");

      const needsRebuild =
        !prevJob ||
        prevJob.id !== job.id ||
        prevJob.status !== "completed" ||
        state.mixer.tracks.length !== job.outputs.length;
      if (needsRebuild) {
        buildMixer(job);
      }
    } else {
      els.btnDownloadZip.classList.add("hidden");
      els.mixerPendingNote.classList.remove("hidden");
      els.mixerContainer.classList.add("hidden");
      destroyMixer();
    }
  }

  function destroyMixer() {
    if (state.mixer.rafId) {
      cancelAnimationFrame(state.mixer.rafId);
      state.mixer.rafId = null;
    }
    for (const track of state.mixer.tracks) {
      track.audio.pause();
      track.audio.src = "";
    }
    if (state.mixer.originalAudio) {
      state.mixer.originalAudio.pause();
      state.mixer.originalAudio.src = "";
      state.mixer.originalAudio = null;
    }
    state.mixer.tracks = [];
    state.mixer.abMode = "stems";
    state.mixer.playing = false;
    state.mixer.duration = 0;
    els.stemsList.innerHTML = "";
    els.mixerSeek.value = "0";
    els.mixerCurrentTime.textContent = "00:00";
    els.mixerDuration.textContent = "00:00";
    els.iconPlay.classList.remove("hidden");
    els.iconPause.classList.add("hidden");
    updateABModeUI();
  }

  function updateABModeUI() {
    const isStems = state.mixer.abMode === "stems";
    els.btnModeStems.className = isStems
      ? "px-2.5 py-1 rounded-md font-medium bg-indigo-600 text-white transition"
      : "px-2.5 py-1 rounded-md font-medium text-slate-400 hover:text-white transition";
    els.btnModeOriginal.className = !isStems
      ? "px-2.5 py-1 rounded-md font-medium bg-indigo-600 text-white transition"
      : "px-2.5 py-1 rounded-md font-medium text-slate-400 hover:text-white transition";
  }

  function applyMixerVolumes() {
    const isOriginal = state.mixer.abMode === "original";
    if (state.mixer.originalAudio) {
      state.mixer.originalAudio.volume = isOriginal ? 1 : 0;
    }
    const anySolo = state.mixer.tracks.some((t) => t.solo);

    state.mixer.tracks.forEach((track, i) => {
      const audible = !isOriginal && (anySolo ? track.solo : !track.muted);
      track.audio.volume = audible ? track.volume : 0;

      const muteBtn = els.stemsList.querySelector(`[data-mute="${i}"]`);
      const soloBtn = els.stemsList.querySelector(`[data-solo="${i}"]`);
      const volLabel = els.stemsList.querySelector(`[data-vol-label="${i}"]`);
      if (muteBtn) {
        muteBtn.className = track.muted
          ? "w-7 h-7 rounded-md text-[11px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40 transition"
          : "w-7 h-7 rounded-md text-[11px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] text-slate-400 border border-white/[0.08] transition";
      }
      if (soloBtn) {
        soloBtn.className = track.solo
          ? "w-7 h-7 rounded-md text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 transition"
          : "w-7 h-7 rounded-md text-[11px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] text-slate-400 border border-white/[0.08] transition";
      }
      if (volLabel) {
        volLabel.textContent = `${Math.round(track.volume * 100)}%`;
      }
    });
  }

  function buildMixer(job) {
    destroyMixer();

    const origAudio = new Audio(`/api/jobs/${job.id}/input`);
    origAudio.preload = "metadata";
    state.mixer.originalAudio = origAudio;

    els.stemsList.innerHTML = job.outputs
      .map((stem, idx) => {
        const dotCls = stemDotColor(stem.label);
        const fileUrl = `/api/jobs/${job.id}/files/${encodeURIComponent(stem.filename)}`;
        return `
          <div class="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-2 h-2 rounded-full ${dotCls} shrink-0"></span>
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-semibold text-white">${escapeHtml(stem.label)}</span>
                  <span class="text-[10px] font-mono text-slate-500 tabular-nums">${formatBytes(stem.size_bytes)}</span>
                </div>
                <p class="text-[11px] text-slate-500 truncate">${escapeHtml(stem.filename)}</p>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" data-mute="${idx}" title="Tắt tiếng (Mute)"
                class="w-7 h-7 rounded-md text-[11px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] text-slate-400 border border-white/[0.08]">M</button>
              <button type="button" data-solo="${idx}" title="Nghe riêng (Solo)"
                class="w-7 h-7 rounded-md text-[11px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] text-slate-400 border border-white/[0.08]">S</button>
              <input type="range" min="0" max="1" step="0.02" value="1" data-vol="${idx}"
                class="studio-slider w-24" title="Âm lượng" />
              <span data-vol-label="${idx}" class="w-8 text-right text-[11px] font-mono text-slate-400 tabular-nums">100%</span>
              <a href="${fileUrl}?download=1" title="Tải WAV"
                class="ml-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-indigo-600 text-slate-200 hover:text-white border border-white/[0.08] hover:border-indigo-500 transition">
                WAV
              </a>
            </div>
          </div>
        `;
      })
      .join("");

    state.mixer.tracks = job.outputs.map((stem) => {
      const audio = new Audio(`/api/jobs/${job.id}/files/${encodeURIComponent(stem.filename)}`);
      audio.preload = "metadata";
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration) && audio.duration > state.mixer.duration) {
          state.mixer.duration = audio.duration;
          els.mixerSeek.max = String(audio.duration);
          els.mixerDuration.textContent = formatTime(audio.duration);
        }
      });
      audio.addEventListener("ended", () => {
        if (state.mixer.playing) {
          pauseMixer();
        }
      });
      return { audio, muted: false, solo: false, volume: 1 };
    });

    els.stemsList.querySelectorAll("[data-mute]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.mute);
        state.mixer.tracks[i].muted = !state.mixer.tracks[i].muted;
        applyMixerVolumes();
      });
    });

    els.stemsList.querySelectorAll("[data-solo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.solo);
        state.mixer.tracks[i].solo = !state.mixer.tracks[i].solo;
        applyMixerVolumes();
      });
    });

    els.stemsList.querySelectorAll("[data-vol]").forEach((slider) => {
      slider.addEventListener("input", () => {
        const i = Number(slider.dataset.vol);
        state.mixer.tracks[i].volume = Number(slider.value);
        applyMixerVolumes();
      });
    });

    applyMixerVolumes();
  }

  function updateMixerProgress() {
    if (!state.mixer.tracks.length) return;
    const lead = state.mixer.tracks[0].audio;
    els.mixerCurrentTime.textContent = formatTime(lead.currentTime);
    els.mixerSeek.value = String(lead.currentTime || 0);
    if (state.mixer.playing) {
      state.mixer.rafId = requestAnimationFrame(updateMixerProgress);
    }
  }

  function allMixerAudios() {
    const list = state.mixer.tracks.map((t) => t.audio);
    if (state.mixer.originalAudio) list.push(state.mixer.originalAudio);
    return list;
  }

  async function playMixer() {
    if (!state.mixer.tracks.length) return;
    const t = state.mixer.tracks[0].audio.currentTime;
    const audios = allMixerAudios();
    for (const audio of audios) {
      if (Math.abs(audio.currentTime - t) > 0.08) {
        audio.currentTime = t;
      }
    }
    await Promise.all(audios.map((a) => a.play().catch(() => {})));
    state.mixer.playing = true;
    els.iconPlay.classList.add("hidden");
    els.iconPause.classList.remove("hidden");
    updateMixerProgress();
  }

  function pauseMixer() {
    for (const audio of allMixerAudios()) {
      audio.pause();
    }
    state.mixer.playing = false;
    els.iconPlay.classList.remove("hidden");
    els.iconPause.classList.add("hidden");
    if (state.mixer.rafId) {
      cancelAnimationFrame(state.mixer.rafId);
      state.mixer.rafId = null;
    }
  }

  // Event bindings
  els.fileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
  });

  ["dragenter", "dragover"].forEach((evt) => {
    els.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropzone.classList.add("border-indigo-400", "bg-indigo-500/[0.06]");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    els.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove("border-indigo-400", "bg-indigo-500/[0.06]");
    });
  });

  els.dropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0] || null;
    if (file) {
      setSelectedFile(file);
    }
  });

  els.btnClearFile.addEventListener("click", () => {
    els.fileInput.value = "";
    setSelectedFile(null);
  });

  els.presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      els.modelSelect.value = btn.dataset.model;
      updateModelDetails();
    });
  });

  els.modelSelect.addEventListener("change", updateModelDetails);

  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.selectedFile) return;

    els.formError.classList.add("hidden");
    els.btnSubmit.disabled = true;
    els.btnSubmitText.textContent = "Đang tải file lên...";

    try {
      const fd = new FormData();
      fd.append("file", state.selectedFile);
      fd.append("model_id", els.modelSelect.value);
      fd.append("device", els.deviceSelect.value);
      fd.append("skip_wav_conversion", els.skipWavCheckbox.checked ? "true" : "false");

      const res = await fetch("/api/separate", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Không thể tạo tác vụ tách âm thanh.");
      }

      await loadJobs(false);
      await selectJob(data.job.id);
    } catch (err) {
      els.formError.textContent = err.message;
      els.formError.classList.remove("hidden");
    } finally {
      els.btnSubmit.disabled = !state.selectedFile;
      els.btnSubmitText.textContent = state.selectedFile ? "Bắt đầu tách âm thanh" : "Chọn file nhạc để bắt đầu";
    }
  });

  els.btnCancelJob.addEventListener("click", async () => {
    if (!state.activeJobId) return;
    await fetch(`/api/jobs/${state.activeJobId}/cancel`, { method: "POST" });
  });

  els.btnMixerPlay.addEventListener("click", () => {
    if (state.mixer.playing) pauseMixer();
    else playMixer();
  });

  els.btnModeStems.addEventListener("click", () => {
    state.mixer.abMode = "stems";
    updateABModeUI();
    applyMixerVolumes();
  });

  els.btnModeOriginal.addEventListener("click", () => {
    state.mixer.abMode = "original";
    updateABModeUI();
    applyMixerVolumes();
  });

  els.mixerSeek.addEventListener("input", () => {
    const t = Number(els.mixerSeek.value);
    for (const audio of allMixerAudios()) {
      audio.currentTime = t;
    }
    els.mixerCurrentTime.textContent = formatTime(t);
  });

  els.tabBtnMixer.addEventListener("click", () => switchTab("mixer"));
  els.tabBtnLogs.addEventListener("click", () => switchTab("logs"));
  els.btnCopyLogs.addEventListener("click", async () => {
    const text = els.jobLogs.textContent || "";
    if (!text) return;
    await navigator.clipboard.writeText(text).catch(() => {});
    const old = els.btnCopyLogs.textContent;
    els.btnCopyLogs.textContent = "Đã chép";
    setTimeout(() => {
      els.btnCopyLogs.textContent = old;
    }, 1200);
  });

  els.btnRefreshJobs.addEventListener("click", () => loadJobs(false));

  const openSetup = () => els.setupModal.classList.remove("hidden");
  const closeSetup = () => els.setupModal.classList.add("hidden");
  els.btnSetupModal.addEventListener("click", openSetup);
  els.btnOpenSetupFromBanner.addEventListener("click", openSetup);
  els.btnCloseSetup.addEventListener("click", closeSetup);
  els.setupModal.addEventListener("click", (e) => {
    if (e.target === els.setupModal) closeSetup();
  });

  // Init
  loadHealth();
  loadModels();
  loadJobs(true);
})();
