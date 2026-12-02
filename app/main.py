from __future__ import annotations

import asyncio
import json
import shutil
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app.config import (
    ALLOWED_AUDIO_EXTENSIONS,
    MODEL_MAP,
    OUTPUTS_DIR,
    STATIC_DIR,
    UPLOADS_DIR,
    ensure_directories,
)
from app.services.separator import (
    check_environment,
    get_models_catalog,
    sanitize_filename,
    separation_manager,
)

ensure_directories()

app = FastAPI(
    title="BS-Roformer Audio Studio",
    description="Web app tách giọng hát và nhạc cụ sử dụng BS-Roformer",
    version="1.0.0",
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "environment": check_environment(),
    }


@app.get("/api/models")
async def list_models() -> dict[str, Any]:
    return {"models": get_models_catalog()}


@app.post("/api/separate")
async def create_separation_job(
    file: UploadFile = File(...),
    model_id: str = Form("roformer-model-bs-roformer-vocals-resurrection-by-unwa"),
    device: str = Form("auto"),
    skip_wav_conversion: bool = Form(True),
) -> dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Thiếu tên file âm thanh.")

    suffix = Path(file.filename).suffix.lower()
    if suffix not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Định dạng '{suffix}' không được hỗ trợ. Hỗ trợ: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}",
        )

    if model_id not in MODEL_MAP:
        raise HTTPException(status_code=400, detail=f"Model '{model_id}' không hợp lệ.")

    if device not in {"auto", "cuda", "cpu"}:
        raise HTTPException(status_code=400, detail="Device phải là 'auto', 'cuda' hoặc 'cpu'.")

    job_id = uuid.uuid4().hex[:12]
    safe_name = sanitize_filename(file.filename)
    job_upload_dir = UPLOADS_DIR / job_id
    job_upload_dir.mkdir(parents=True, exist_ok=True)
    dest_path = job_upload_dir / safe_name

    try:
        with dest_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as exc:
        shutil.rmtree(job_upload_dir, ignore_errors=True)
        raise HTTPException(status_code=500, detail=f"Không thể lưu file tải lên: {exc}") from exc
    finally:
        await file.close()

    if dest_path.stat().st_size == 0:
        shutil.rmtree(job_upload_dir, ignore_errors=True)
        raise HTTPException(status_code=400, detail="File tải lên bị rỗng.")

    job = separation_manager.create_job(
        original_filename=file.filename,
        stored_filename=safe_name,
        model_id=model_id,
        device=device,
        skip_wav_conversion=skip_wav_conversion,
        job_id=job_id,
    )
    return {"job": job}


@app.get("/api/jobs")
async def list_jobs() -> dict[str, Any]:
    return {"jobs": separation_manager.list_jobs()}


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str) -> dict[str, Any]:
    job = separation_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    return {"job": job}


@app.get("/api/jobs/{job_id}/events")
async def stream_job_events(job_id: str) -> StreamingResponse:
    job = separation_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")

    async def event_generator():
        last_payload = ""
        while True:
            current = separation_manager.get_job(job_id)
            if not current:
                yield f"event: deleted\ndata: {json.dumps({'id': job_id})}\n\n"
                break
            payload = json.dumps(current, ensure_ascii=False)
            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
            if current["status"] in {"completed", "failed", "cancelled"}:
                break
            await asyncio.sleep(0.5)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_job(job_id: str) -> dict[str, Any]:
    if not separation_manager.get_job(job_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    cancelled = separation_manager.cancel_job(job_id)
    return {"cancelled": cancelled, "job": separation_manager.get_job(job_id)}


@app.delete("/api/jobs/{job_id}")
async def delete_job(job_id: str) -> dict[str, Any]:
    deleted = separation_manager.delete_job(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    return {"deleted": True, "id": job_id}


def _safe_resolve_inside(base_dir: Path, filename: str) -> Path:
    target = (base_dir / filename).resolve()
    base_resolved = base_dir.resolve()
    if base_resolved not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="Không tìm thấy file.")
    return target


@app.get("/api/jobs/{job_id}/input")
async def get_job_input(job_id: str) -> FileResponse:
    job = separation_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    file_path = _safe_resolve_inside(UPLOADS_DIR / job_id, job["stored_filename"])
    return FileResponse(path=file_path, filename=job["original_filename"])


@app.get("/api/jobs/{job_id}/files/{filename}")
async def get_job_output_file(
    job_id: str,
    filename: str,
    download: bool = Query(False),
) -> FileResponse:
    job = separation_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ.")
    file_path = _safe_resolve_inside(OUTPUTS_DIR / job_id, filename)
    if download:
        return FileResponse(
            path=file_path,
            media_type="audio/wav",
            filename=filename,
        )
    return FileResponse(path=file_path, media_type="audio/wav")


@app.get("/api/jobs/{job_id}/download-all")
async def download_all_stems(job_id: str) -> FileResponse:
    zip_path = separation_manager.build_zip_archive(job_id)
    if not zip_path or not zip_path.is_file():
        raise HTTPException(status_code=404, detail="Chưa có file kết quả để nén tải xuống.")
    return FileResponse(
        path=zip_path,
        media_type="application/zip",
        filename=zip_path.name,
    )
