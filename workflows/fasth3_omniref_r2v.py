"""FastH3 OmniRef 多参考生视频：最多 9 图 + 3 视频 + 3 音频参考 → 带同步音频的视频。

FastH3 是 MiniMax H3 的 8 步蒸馏版（FastVideo × Nuva Lab），这张图比官方模板精简，
只保留采样主链，不接参考视频 / 音频时必须把槽位摘干净，否则空的 LoadVideo / LoadAudio
会让 ComfyUI 直接报错。

节点分工（改映射前先看这里）：
  127 UNETLoader（fasth3_omniref_8step_pruned_int8_convrot）
    → 141 MiniMaxH3SigmaShift（shift_video 12 / shift_audio 3）
    → 142 ModelAttentionBackend（comfy kitchen attention）
    → 143 BlockSparseAttention（vsa，保留 10%，模型就是照着稀疏注意力训的，别关）
  143 → 124 BasicScheduler（8 步 / simple） + 126 BasicGuider
  128 CLIP（minimax）/ 119 视频 VAE / 120 音频 VAE
  136 MiniMaxH3ReferenceToVideo：prompt（138 PrimitiveStringMultiline）/
       width·height（115 ResolutionSelector）/ length（131 = 时长 × 149 帧率，对齐 17 帧）/
       ref_image_size /
       ref_images.ref_image_0..8 → LoadImage 150/151/152/153/154/155/156/157/158
       ref_videos.ref_video_0..2 + ref_video_audios.* → LoadVideo 160/163/165 + GetVideoComponents 161/162/164
       ref_audios.ref_audio_0..2 → LoadAudio 166/167/168
  125 SamplerCustomAdvanced（129 噪声 / 123 采样器 / 124 sigmas）
      → 122 VAEDecode + 121 VAEDecodeAudio → 130 CreateVideo → 92 SaveVideo
"""
from workflows.base import Workflow

MIN_DURATION, MAX_DURATION = 1.0, 24.0
MIN_QUALITY, MAX_QUALITY = 0.2, 2.0

# 界面比例 → ResolutionSelector 的选项全名
RATIO_OPTIONS = {
    "1:1": "1:1 (Square)",
    "2:3": "2:3 (Portrait Photo)",
    "3:2": "3:2 (Photo)",
    "3:4": "3:4 (Portrait Standard)",
    "4:3": "4:3 (Standard)",
    "9:16": "9:16 (Portrait Widescreen)",
    "16:9": "16:9 (Widescreen)",
    "21:9": "21:9 (Ultrawide)",
}

# 参考素材槽位：参数键 ↔ 图里的节点（顺序就是界面上的编号）
IMAGE_SLOTS = [
    ("image", "150"), ("image2", "151"), ("image3", "152"),
    ("image4", "153"), ("image5", "154"), ("image6", "155"),
    ("image7", "156"), ("image8", "157"), ("image9", "158"),
]
VIDEO_SLOTS = [
    ("video", ("160", "161")), ("video2", ("163", "162")), ("video3", ("165", "164")),
]
AUDIO_SLOTS = [("audio", "166"), ("audio2", "167"), ("audio3", "168")]


def _clamp(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


class FastH3OmniReference(Workflow):
    id = "fasth3-omni-多参考生视频"
    name = "FastH3 OmniRef 多参考生视频"
    description = "8 步蒸馏版 H3 · 最多 9 图 + 3 视频 + 3 音频参考 · 自带同步配音"
    kind = "video"
    needs_image = True       # 至少要一张参考图（其余视频 / 音频可选）
    min_images = 1
    max_images = 9
    max_videos = 3
    max_audios = 3
    images_per_task = 9      # 所有参考素材一起进同一个任务，不按图拆
    supports_size = True     # 比例可用，走 115 ResolutionSelector
    supports_batch = False
    estimate_size = False    # 帧数/尺寸由工作流自己算，提交时的像素估算没意义
    graph_file = "fasth3-omni-多参考生视频.json"

    mapping = {
        "prompt": ["138", "inputs", "value"],
        "seed": ["129", "inputs", "noise_seed"],
        "aspect_ratio": ["115", "inputs", "aspect_ratio"],
        "quality": ["115", "inputs", "megapixels"],
    }

    param_map = {
        "unet": ["127", "inputs", "unet_name"],
        "clip": ["128", "inputs", "clip_name"],
        "vae": ["119", "inputs", "vae_name"],
        "audio_vae": ["120", "inputs", "vae_name"],
        "sampler_name": ["123", "inputs", "sampler_name"],
        "scheduler": ["124", "inputs", "scheduler"],
        "steps": ["124", "inputs", "steps"],
        "fps": ["149", "inputs", "value"],
        "multiple": ["115", "inputs", "multiple"],
        "ref_image_size": ["136", "inputs", "ref_image_size"],
        "shift_video": ["141", "inputs", "shift_video"],
        "shift_audio": ["141", "inputs", "shift_audio"],
        "attention": ["142", "inputs", "attention"],
        "seed": ["129", "inputs", "noise_seed"],
    }

    option_sources = {
        "sampler_name": ("KSamplerSelect", "sampler_name"),
        "scheduler": ("BasicScheduler", "scheduler"),
        "ref_image_size": ("MiniMaxH3ReferenceToVideo", "ref_image_size"),
        "attention": ("ModelAttentionBackend", "attention"),
    }

    settings_fields = [
        {"key": "unet", "label": "视频 UNet", "type": "select", "full": True},
        {"key": "clip", "label": "CLIP / 文本编码器", "type": "select", "full": True},
        {"key": "vae", "label": "视频 VAE", "type": "select"},
        {"key": "audio_vae", "label": "音频 VAE", "type": "select"},
        {"key": "steps", "label": "采样步数（8 步模型）", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select"},
        {"key": "scheduler", "label": "调度器", "type": "select"},
        {"key": "fps", "label": "帧率", "type": "number", "hint": "帧数 = 时长 × 帧率，再对齐到 17 帧"},
        {"key": "multiple", "label": "尺寸对齐步长", "type": "number"},
        {"key": "ref_image_size", "label": "参考图尺寸处理", "type": "select"},
        {"key": "shift_video", "label": "视频 shift", "type": "number"},
        {"key": "shift_audio", "label": "音频 shift", "type": "number"},
        {"key": "attention", "label": "注意力后端", "type": "select"},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    def __init__(self):
        # 参考素材：image→150 / image2→151 …… video→LoadVideo 160 / audio→LoadAudio 166
        mapping = dict(type(self).mapping)
        for key, node_id in IMAGE_SLOTS:
            mapping[key] = [node_id, "inputs", "image"]
        for key, (loader, _components) in VIDEO_SLOTS:
            mapping[key] = [loader, "inputs", "file"]
        for key, node_id in AUDIO_SLOTS:
            mapping[key] = [node_id, "inputs", "audio"]
        self.mapping = mapping

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        """比例 / 画质(百万像素) / 时长 每次生成可选；宽高交给 115，帧数在 build 里算。"""
        ratio = RATIO_OPTIONS.get(str(params.get("video_ratio") or "16:9"),
                                  RATIO_OPTIONS["16:9"])
        quality = _clamp(params.get("quality", 1), MIN_QUALITY, MAX_QUALITY, 1)
        result = {
            "prompt": prompt,
            "seed": int(seed),
            "aspect_ratio": ratio,
            "quality": round(quality, 2),
        }
        for key, _node in IMAGE_SLOTS + [(k, v[0]) for k, v in VIDEO_SLOTS] + AUDIO_SLOTS:
            value = params.get(key)
            if str(value or "").strip():
                result[key] = value
        return result

    def duration_of(self, params: dict) -> float:
        return _clamp((params or {}).get("duration", 5), MIN_DURATION, MAX_DURATION, 5)

    def build(self, prompt: str, params: dict | None = None, seed: int = 42,
              negative: str | None = None, workflow_params: dict | None = None) -> dict | None:
        graph = super().build(prompt, params, seed, negative, workflow_params)
        if graph is None:
            return None
        nodes = self.nodes_of(graph)
        params = params or {}
        encoder = nodes.get("136")
        if encoder is None:
            return graph
        inputs = encoder.setdefault("inputs", {})

        # 1) 帧数 = 时长 × 帧率，再对齐到 17 帧（同图里那条数学表达式）
        try:
            fps = float(nodes["149"]["inputs"]["value"])
        except (KeyError, TypeError, ValueError):
            fps = 24.0
        fps = fps if fps > 0 else 24.0
        frames = max(5, int(round(self.duration_of(params) * fps)))
        frames += (5 - (frames % 17)) % 17
        inputs["length"] = frames

        # 2) 没用到的参考素材槽：从 136 上摘掉对应输入，并把 Load 节点删掉
        for index, (key, node_id) in enumerate(IMAGE_SLOTS):
            if str(params.get(key) or "").strip():
                continue
            inputs.pop(f"ref_images.ref_image_{index}", None)
            nodes.pop(node_id, None)

        for index, (key, (loader, components)) in enumerate(VIDEO_SLOTS):
            if str(params.get(key) or "").strip():
                continue
            inputs.pop(f"ref_videos.ref_video_{index}", None)
            inputs.pop(f"ref_video_audios.ref_video_audio_{index}", None)
            nodes.pop(components, None)
            nodes.pop(loader, None)

        for index, (key, node_id) in enumerate(AUDIO_SLOTS):
            if str(params.get(key) or "").strip():
                continue
            inputs.pop(f"ref_audios.ref_audio_{index}", None)
            nodes.pop(node_id, None)

        return graph


WORKFLOW = FastH3OmniReference()
