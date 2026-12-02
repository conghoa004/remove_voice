from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOADS_DIR = BASE_DIR / "uploads"
WORKSPACE_DIR = BASE_DIR / "workspace"
OUTPUTS_DIR = BASE_DIR / "outputs"
MODELS_DIR = BASE_DIR / "models"
STATIC_DIR = Path(__file__).resolve().parent / "static"

ALLOWED_AUDIO_EXTENSIONS = {
    ".mp3",
    ".wav",
    ".flac",
    ".ogg",
    ".m4a",
    ".aac",
    ".wma",
    ".opus",
    ".webm",
}


@dataclass(frozen=True)
class ModelSpec:
    id: str
    name: str
    category: str
    checkpoint: str
    description: str
    stems_hint: str
    vram_note: str = "~2-4 GB VRAM"
    recommended: bool = False


SUPPORTED_MODELS: list[ModelSpec] = [
    ModelSpec(
        id="roformer-model-bs-roformer-vocals-resurrection-by-unwa",
        name="BS-Roformer Vocals Resurrection (Unwa)",
        category="vocals",
        checkpoint="bs_roformer_vocals_resurrection_unwa.ckpt",
        description="Tách giọng hát và nhạc nền chất lượng cao (khuyên dùng cho tách vocal).",
        stems_hint="Vocals + Instrumental",
        recommended=True,
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-sw-by-jarredou",
        name="BS-Roformer SW 6-Stem (Jarredou)",
        category="multi-stem",
        checkpoint="BS-Rofo-SW-Fixed.ckpt",
        description="Tách 6 nhạc cụ: vocals, drums, bass, guitar, piano, other + instrumental.",
        stems_hint="Vocals, Drums, Bass, Guitar, Piano, Other",
        vram_note="~4 GB VRAM",
        recommended=True,
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-instrumental-resurrection-by-unwa",
        name="BS-Roformer Instrumental Resurrection (Unwa)",
        category="instrumental",
        checkpoint="bs_roformer_instrumental_resurrection_unwa.ckpt",
        description="Tối ưu trích xuất phần nhạc nền sạch (beat/karaoke).",
        stems_hint="Instrumental + Vocals",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-vocals-revive-v3e-by-unwa",
        name="BS-Roformer Vocals Revive V3e (Unwa)",
        category="vocals",
        checkpoint="bs_roformer_vocals_revive_v3e_unwa.ckpt",
        description="Phiên bản Vocals Revive V3e bởi Unwa.",
        stems_hint="Vocals + Instrumental",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-vocals-revive-v2-by-unwa",
        name="BS-Roformer Vocals Revive V2 (Unwa)",
        category="vocals",
        checkpoint="bs_roformer_vocals_revive_v2_unwa.ckpt",
        description="Phiên bản Vocals Revive V2 bởi Unwa.",
        stems_hint="Vocals + Instrumental",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-vocals-revive-by-unwa",
        name="BS-Roformer Vocals Revive (Unwa)",
        category="vocals",
        checkpoint="bs_roformer_vocals_revive_unwa.ckpt",
        description="Phiên bản Vocals Revive bởi Unwa.",
        stems_hint="Vocals + Instrumental",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-vocals-by-gabox",
        name="BS-Roformer Vocals (Gabox)",
        category="vocals",
        checkpoint="bs_roformer_vocals_gabox.ckpt",
        description="Tách giọng hát bởi Gabox.",
        stems_hint="Vocals + Instrumental",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-chorus-male-female-by-sucial",
        name="BS-Roformer Chorus Male-Female (Sucial)",
        category="vocals",
        checkpoint="model_chorus_bs_roformer_ep_267_sdr_24.1275.ckpt",
        description="Tách bè / giọng nam-nữ bởi Sucial.",
        stems_hint="Chorus / Male / Female",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-male-female-by-aufr33",
        name="BS-Roformer Male-Female (Aufr33)",
        category="vocals",
        checkpoint="bs_roformer_male_female_by_aufr33_sdr_7.2889.ckpt",
        description="Phân tách giọng nam và giọng nữ bởi aufr33.",
        stems_hint="Male + Female",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-de-reverb",
        name="BS-Roformer De-Reverb",
        category="dereverb",
        checkpoint="deverb_bs_roformer_8_384dim_10depth.ckpt",
        description="Khử tiếng vang (reverb) trong bản thu âm.",
        stems_hint="Dry + Reverb",
    ),
    ModelSpec(
        id="roformer-model-bs-roformer-mvsep-mega-53-stems",
        name="BS-Roformer MVSEP Mega 53-Stem",
        category="multi-stem",
        checkpoint="",
        description="Tách chi tiết tới 53 loại nguồn âm thanh (đòi hỏi GPU VRAM lớn).",
        stems_hint="53 Stems",
        vram_note="~16 GB VRAM",
    ),
]

MODEL_MAP: dict[str, ModelSpec] = {m.id: m for m in SUPPORTED_MODELS}


def ensure_directories() -> None:
    for directory in (UPLOADS_DIR, WORKSPACE_DIR, OUTPUTS_DIR, MODELS_DIR):
        directory.mkdir(parents=True, exist_ok=True)
