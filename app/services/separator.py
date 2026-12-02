from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import (
    MODEL_MAP,
    MODELS_DIR,
    OUTPUTS_DIR,
    SUPPORTED_MODELS,
    UPLOADS_DIR,
    WORKSPACE_DIR,
    ensure_directories,
)

SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
MAX_LOG_LINES = 400


def sanitize_filename(name: str) -> str:
    stem = Path(name).stem
    suffix = Path(name).suffix.lower()
    clean_stem = SAFE_FILENAME_RE.sub("_", stem).strip("._") or "audio"
    return f"{clean_stem}{suffix}"


def _resolve_cli(tool_name: str) -> str | None:
    found = shutil.which(tool_name)
    if found:
        return found
    scripts_dir = Path(sys.executable).resolve().parent
    for ext in ("", ".exe", ".cmd", ".bat"):
        candidate = scripts_dir / f"{tool_name}{ext}"
        if candidate.is_file():
            return str(candidate)
    return None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _detect_stem_label(stem_filename: str, input_stem: str) -> str:
    base = Path(stem_filename).stem
    if base.startswith(f"{input_stem}_"):
        label = base[len(input_stem) + 1 :]
    elif base.endswith(f"_{input_stem}"):
        label = base[: -len(input_stem) - 1]
    else:
        label = base
    return label.replace("_", " ").strip().title() or base


def find_model_assets(model_id: str) -> tuple[Path | None, Path | None]:
    model_dir = MODELS_DIR / model_id
    if not model_dir.is_dir():
        return None, None
    weights = sorted(
        [*model_dir.rglob("*.ckpt"), *model_dir.rglob("*.safetensors")]
    )
    configs = sorted([*model_dir.rglob("*.yaml"), *model_dir.rglob("*.yml")])
    return (weights[0] if weights else None, configs[0] if configs else None)


def is_model_downloaded(model_id: str) -> bool:
    weight, config = find_model_assets(model_id)
    return weight is not None and config is not None


def check_environment() -> dict[str, Any]:
    ffmpeg_path = _resolve_cli("ffmpeg")
    infer_path = _resolve_cli("bs-roformer-infer")
    download_path = _resolve_cli("bs-roformer-download")

    cuda_available = False
    gpu_name: str | None = None
    torch_version: str | None = None

    try:
        import torch  # type: ignore

        torch_version = getattr(torch, "__version__", None)
        cuda_available = bool(torch.cuda.is_available())
        if cuda_available:
            gpu_name = torch.cuda.get_device_name(0)
    except Exception:
        nvidia_smi = _resolve_cli("nvidia-smi")
        if nvidia_smi:
            try:
                res = subprocess.run(
                    [nvidia_smi, "--query-gpu=name", "--format=csv,noheader"],
                    capture_output=True,
                    text=True,
                    timeout=3,
                    check=False,
                )
                if res.returncode == 0 and res.stdout.strip():
                    gpu_name = res.stdout.strip().splitlines()[0].strip()
            except Exception:
                pass

    return {
        "python_version": sys.version.split()[0],
        "ffmpeg_installed": ffmpeg_path is not None,
        "ffmpeg_path": ffmpeg_path,
        "bs_roformer_installed": infer_path is not None and download_path is not None,
        "infer_cli_path": infer_path,
        "download_cli_path": download_path,
        "torch_version": torch_version,
        "cuda_available": cuda_available,
        "gpu_name": gpu_name,
    }


@dataclass
class OutputStem:
    filename: str
    label: str
    size_bytes: int


@dataclass
class SeparationJob:
    id: str
    original_filename: str
    stored_filename: str
    model_id: str
    model_name: str
    device: str
    skip_wav_conversion: bool
    status: str = "queued"  # queued | downloading_model | converting | separating | completed | failed | cancelled
    progress_text: str = "Đang chờ trong hàng đợi..."
    created_at: str = field(default_factory=_utc_now_iso)
    started_at: str | None = None
    finished_at: str | None = None
    error: str | None = None
    outputs: list[OutputStem] = field(default_factory=list)
    logs: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "original_filename": self.original_filename,
            "stored_filename": self.stored_filename,
            "model_id": self.model_id,
            "model_name": self.model_name,
            "device": self.device,
            "skip_wav_conversion": self.skip_wav_conversion,
            "status": self.status,
            "progress_text": self.progress_text,
            "created_at": self.created_at,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "error": self.error,
            "outputs": [asdict(item) for item in self.outputs],
            "logs": self.logs,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "SeparationJob":
        outputs = [OutputStem(**o) for o in data.get("outputs", [])]
        return cls(
            id=data["id"],
            original_filename=data["original_filename"],
            stored_filename=data["stored_filename"],
            model_id=data["model_id"],
            model_name=data.get("model_name", data["model_id"]),
            device=data.get("device", "auto"),
            skip_wav_conversion=bool(data.get("skip_wav_conversion", True)),
            status=data.get("status", "failed"),
            progress_text=data.get("progress_text", ""),
            created_at=data.get("created_at", _utc_now_iso()),
            started_at=data.get("started_at"),
            finished_at=data.get("finished_at"),
            error=data.get("error"),
            outputs=outputs,
            logs=list(data.get("logs", [])),
        )


class SeparationManager:
    def __init__(self) -> None:
        ensure_directories()
        self._lock = threading.Lock()
        self._jobs: dict[str, SeparationJob] = {}
        self._processes: dict[str, subprocess.Popen[str]] = {}
        self._cancelled: set[str] = set()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="roformer-worker")
        self._cli_caps_cache: dict[str, bool] | None = None
        self._load_existing_jobs()

    def _job_output_dir(self, job_id: str) -> Path:
        return OUTPUTS_DIR / job_id

    def _job_metadata_path(self, job_id: str) -> Path:
        return self._job_output_dir(job_id) / "metadata.json"

    def _save_job(self, job: SeparationJob) -> None:
        out_dir = self._job_output_dir(job.id)
        out_dir.mkdir(parents=True, exist_ok=True)
        meta_path = self._job_metadata_path(job.id)
        meta_path.write_text(json.dumps(job.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")

    def _load_existing_jobs(self) -> None:
        if not OUTPUTS_DIR.is_dir():
            return
        for entry in OUTPUTS_DIR.iterdir():
            if not entry.is_dir():
                continue
            meta_path = entry / "metadata.json"
            if not meta_path.is_file():
                continue
            try:
                raw = json.loads(meta_path.read_text(encoding="utf-8"))
                job = SeparationJob.from_dict(raw)
                if job.status in {"queued", "downloading_model", "converting", "separating"}:
                    job.status = "failed"
                    job.error = "Máy chủ đã khởi động lại khi tác vụ đang chạy."
                    job.progress_text = "Bị gián đoạn do khởi động lại máy chủ"
                    self._save_job(job)
                self._jobs[job.id] = job
            except Exception:
                continue

    def list_jobs(self) -> list[dict[str, Any]]:
        with self._lock:
            jobs = sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)
            return [j.to_dict() for j in jobs]

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.to_dict() if job else None

    def create_job(
        self,
        original_filename: str,
        stored_filename: str,
        model_id: str,
        device: str = "auto",
        skip_wav_conversion: bool = True,
        job_id: str | None = None,
    ) -> dict[str, Any]:
        job_id = job_id or uuid.uuid4().hex[:12]
        spec = MODEL_MAP.get(model_id)
        model_name = spec.name if spec else model_id
        job = SeparationJob(
            id=job_id,
            original_filename=original_filename,
            stored_filename=stored_filename,
            model_id=model_id,
            model_name=model_name,
            device=device,
            skip_wav_conversion=skip_wav_conversion,
        )
        with self._lock:
            self._jobs[job_id] = job
            self._save_job(job)
        self._executor.submit(self._run_job, job_id)
        return job.to_dict()

    def cancel_job(self, job_id: str) -> bool:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return False
            if job.status in {"completed", "failed", "cancelled"}:
                return False
            self._cancelled.add(job_id)
            proc = self._processes.get(job_id)
            if proc and proc.poll() is None:
                proc.terminate()
            job.status = "cancelled"
            job.progress_text = "Đã hủy bởi người dùng"
            job.finished_at = _utc_now_iso()
            self._append_log_locked(job, "[SYSTEM] Tác vụ đã bị hủy bởi người dùng.")
            self._save_job(job)
            return True

    def delete_job(self, job_id: str) -> bool:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return False
            if job.status in {"queued", "downloading_model", "converting", "separating"}:
                self._cancelled.add(job_id)
                proc = self._processes.get(job_id)
                if proc and proc.poll() is None:
                    proc.terminate()
            del self._jobs[job_id]

        for target in (
            OUTPUTS_DIR / job_id,
            WORKSPACE_DIR / job_id,
            UPLOADS_DIR / job_id,
        ):
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)
        return True

    def _append_log_locked(self, job: SeparationJob, line: str) -> None:
        cleaned = line.rstrip("\r\n")
        if not cleaned:
            return
        # Collapse tqdm-like carriage return updates when consecutive percentage lines appear
        if "%" in cleaned and job.logs and "%" in job.logs[-1] and (
            "Tracks:" in cleaned or "Downloading" in cleaned or "|" in cleaned
        ):
            job.logs[-1] = cleaned
        else:
            job.logs.append(cleaned)
        if len(job.logs) > MAX_LOG_LINES:
            job.logs = job.logs[-MAX_LOG_LINES:]

    def _update_job(
        self,
        job_id: str,
        *,
        status: str | None = None,
        progress_text: str | None = None,
        error: str | None = None,
        log_line: str | None = None,
        started_at: str | None = None,
        finished_at: str | None = None,
        outputs: list[OutputStem] | None = None,
    ) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            if status is not None:
                job.status = status
            if progress_text is not None:
                job.progress_text = progress_text
            if error is not None:
                job.error = error
            if started_at is not None:
                job.started_at = started_at
            if finished_at is not None:
                job.finished_at = finished_at
            if outputs is not None:
                job.outputs = outputs
            if log_line is not None:
                self._append_log_locked(job, log_line)
            self._save_job(job)

    def _run_subprocess(self, job_id: str, cmd: list[str], step_label: str) -> int:
        self._update_job(job_id, log_line=f"$ {' '.join(cmd)}")
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUTF8"] = "1"
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            env=env,
        )
        with self._lock:
            self._processes[job_id] = proc

        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                if job_id in self._cancelled:
                    proc.terminate()
                    break
                stripped = line.strip()
                if stripped:
                    self._update_job(job_id, log_line=stripped)
            return proc.wait()
        finally:
            with self._lock:
                self._processes.pop(job_id, None)

    def _get_infer_cli_capabilities(self, infer_cli: str) -> dict[str, bool]:
        if self._cli_caps_cache is not None:
            return self._cli_caps_cache
        caps = {
            "supports_model_slug": False,
            "supports_models_dir": False,
            "supports_device": False,
        }
        try:
            res = subprocess.run(
                [infer_cli, "--help"],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            help_text = f"{res.stdout}\n{res.stderr}"
            caps["supports_model_slug"] = "--model " in help_text or "--model\n" in help_text or "--model," in help_text
            caps["supports_models_dir"] = "--models_dir" in help_text
            caps["supports_device"] = "--device" in help_text
        except Exception:
            pass
        self._cli_caps_cache = caps
        return caps

    def _run_job(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job or job_id in self._cancelled:
                return

        try:
            self._update_job(
                job_id,
                started_at=_utc_now_iso(),
                log_line=f"[INFO] Bắt đầu xử lý file: {job.original_filename}",
            )

            infer_cli = _resolve_cli("bs-roformer-infer")
            download_cli = _resolve_cli("bs-roformer-download")
            if not infer_cli or not download_cli:
                raise RuntimeError(
                    "Chưa cài đặt `bs-roformer-infer`. Hãy cài đặt bằng lệnh: "
                    'pip install "bs-roformer-infer @ git+https://github.com/openmirlab/bs-roformer-infer.git"'
                )

            upload_path = UPLOADS_DIR / job_id / job.stored_filename
            if not upload_path.is_file():
                raise FileNotFoundError(f"Không tìm thấy file tải lên: {upload_path}")

            job_work_dir = WORKSPACE_DIR / job_id
            infer_input_dir = job_work_dir / "input"
            infer_input_dir.mkdir(parents=True, exist_ok=True)
            out_dir = self._job_output_dir(job_id)
            out_dir.mkdir(parents=True, exist_ok=True)

            # Step 1: Ensure model downloaded
            if not is_model_downloaded(job.model_id):
                self._update_job(
                    job_id,
                    status="downloading_model",
                    progress_text=f"Đang tải model {job.model_id}...",
                    log_line=f"[INFO] Đang tải model {job.model_id} vào {MODELS_DIR}",
                )
                rc = self._run_subprocess(
                    job_id,
                    [download_cli, "--model", job.model_id, "--output-dir", str(MODELS_DIR)],
                    "download_model",
                )
                if job_id in self._cancelled:
                    return
                if rc != 0:
                    raise RuntimeError(f"Tải model thất bại (mã thoát {rc}). Xem log chi tiết.")
            else:
                self._update_job(
                    job_id,
                    log_line=f"[INFO] Sử dụng model đã có sẵn trong {MODELS_DIR / job.model_id}",
                )

            # Step 2: Prepare WAV audio
            input_stem = Path(job.stored_filename).stem
            target_wav = infer_input_dir / f"{input_stem}.wav"
            if upload_path.suffix.lower() == ".wav" and job.skip_wav_conversion:
                self._update_job(
                    job_id,
                    status="converting",
                    progress_text="File đã ở định dạng WAV, bỏ qua bước chuyển đổi...",
                    log_line="[INFO] File đầu vào đã là .wav, sao chép trực tiếp không convert lại.",
                )
                shutil.copy2(upload_path, target_wav)
            else:
                ffmpeg_cli = _resolve_cli("ffmpeg")
                if not ffmpeg_cli:
                    if upload_path.suffix.lower() == ".wav":
                        shutil.copy2(upload_path, target_wav)
                    else:
                        raise RuntimeError(
                            "Không tìm thấy FFmpeg để chuyển đổi audio sang WAV 44.1kHz. "
                            "Trên Windows, chạy: winget install Gyan.FFmpeg rồi khởi động lại terminal."
                        )
                else:
                    self._update_job(
                        job_id,
                        status="converting",
                        progress_text="Đang chuyển đổi audio sang WAV 44.1kHz stereo...",
                    )
                    rc = self._run_subprocess(
                        job_id,
                        [
                            ffmpeg_cli,
                            "-y",
                            "-i",
                            str(upload_path),
                            "-ar",
                            "44100",
                            "-ac",
                            "2",
                            str(target_wav),
                        ],
                        "ffmpeg_convert",
                    )
                    if job_id in self._cancelled:
                        return
                    if rc != 0 or not target_wav.is_file():
                        raise RuntimeError(f"FFmpeg chuyển đổi thất bại (mã thoát {rc}).")

            # Step 3: Run bs-roformer-infer
            self._update_job(
                job_id,
                status="separating",
                progress_text="Đang chạy mô hình BS-Roformer tách âm thanh...",
            )

            caps = self._get_infer_cli_capabilities(infer_cli)
            infer_cmd: list[str] = [infer_cli]
            if caps["supports_model_slug"]:
                infer_cmd.extend(["--model", job.model_id])
                if caps["supports_models_dir"]:
                    infer_cmd.extend(["--models_dir", str(MODELS_DIR)])
            else:
                weight_path, config_path = find_model_assets(job.model_id)
                if not weight_path or not config_path:
                    raise RuntimeError(
                        f"Không tìm thấy checkpoint (.ckpt/.safetensors) hoặc config (.yaml) cho {job.model_id}"
                    )
                infer_cmd.extend(
                    ["--config_path", str(config_path), "--model_path", str(weight_path)]
                )

            infer_cmd.extend(["--input_folder", str(infer_input_dir), "--store_dir", str(out_dir)])
            if caps["supports_device"] and job.device:
                infer_cmd.extend(["--device", job.device])

            rc = self._run_subprocess(job_id, infer_cmd, "bs_roformer_infer")
            if job_id in self._cancelled:
                return
            if rc != 0:
                raise RuntimeError(f"Quá trình tách âm thanh thất bại (mã thoát {rc}).")

            wav_files = sorted(out_dir.glob("*.wav"))
            if not wav_files:
                raise RuntimeError("Không tìm thấy file WAV đầu ra sau khi chạy bs-roformer-infer.")

            outputs = [
                OutputStem(
                    filename=wav.name,
                    label=_detect_stem_label(wav.name, input_stem),
                    size_bytes=wav.stat().st_size,
                )
                for wav in wav_files
            ]
            self._update_job(
                job_id,
                status="completed",
                progress_text=f"Hoàn tất! Đã tạo {len(outputs)} track âm thanh.",
                finished_at=_utc_now_iso(),
                outputs=outputs,
                log_line=f"[DONE] Hoàn tất tách {len(outputs)} file kết quả.",
            )
        except Exception as exc:
            if job_id in self._cancelled:
                return
            self._update_job(
                job_id,
                status="failed",
                progress_text="Xử lý thất bại",
                finished_at=_utc_now_iso(),
                error=str(exc),
                log_line=f"[ERROR] {exc}",
            )
        finally:
            work_dir = WORKSPACE_DIR / job_id
            if work_dir.exists():
                shutil.rmtree(work_dir, ignore_errors=True)

    def build_zip_archive(self, job_id: str) -> Path | None:
        job = self.get_job(job_id)
        if not job or job["status"] != "completed":
            return None
        out_dir = self._job_output_dir(job_id)
        zip_path = out_dir / f"{Path(job['stored_filename']).stem}_stems.zip"
        if zip_path.is_file():
            return zip_path
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for stem in job["outputs"]:
                stem_file = out_dir / stem["filename"]
                if stem_file.is_file():
                    zf.write(stem_file, arcname=stem["filename"])
        return zip_path


separation_manager = SeparationManager()


def get_models_catalog() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for m in SUPPORTED_MODELS:
        items.append(
            {
                **asdict(m),
                "downloaded": is_model_downloaded(m.id),
            }
        )
    return items
