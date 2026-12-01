"""MiniMax H3 文生视频：纯提示词 + 尺寸选择 → 带音频的短视频（不需要参考图）。

节点分工（改映射前先看这里）：
  153 MiniMaxH3ImageToVideo：prompt / width / height（115 ResolutionSelector）/
      length（154 数学表达式：时长 × 帧率，对齐 17 帧）—— first_frame / last_frame 不接，即为纯文生
  115 ResolutionSelector 视频尺寸：aspect_ratio(比例) + megapixels(百万像素) + multiple(对齐步长)
  155 PrimitiveFloat 时长（秒） + 162 PrimitiveFloat 帧率
  149 UNETLoader
    ├→ 156 turbo LoRA（161 加速开关为真时走这条）
    └→ 157 ComfySwitchNode ← 161 —— 再串 163 → 164 → 165 三个普通视频 LoRA（可留空，留空即从图里摘掉）
  157/165 → 146 BasicScheduler（步数由 161 开关：159=20 步 / 160=8 步）、148 BasicGuider
  150 CLIP（minimax）/ 141 视频 VAE / 142 音频 VAE
  147 SamplerCustomAdvanced（151 噪声 / 145 采样器 / 146 sigmas）
      → 144 VAEDecode（画面）+ 143 VAEDecodeAudio（声音）→ 152 CreateVideo（fps 来自 162）→ 92 SaveVideo

和「首帧生视频」的差异只有一处：没有参考图输入，153 的 first_frame / last_frame 都不接。
"""
from workflows.base import Workflow

MIN_DURATION, MAX_DURATION = 1.0, 15.0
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


def _clamp(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


class MiniMaxH3TextToVideo(Workflow):
    id = "minimax-h3-文生视频"
    name = "MiniMax H3 文生视频"
    description = "提示词 → 视频 · 自带音频 · 不需要参考图 · 最多 3 个 LoRA"
    kind = "video"
    needs_image = False
    supports_size = True    # 比例可用：走 115 ResolutionSelector
    supports_batch = False  # 一条提示词出一个视频
    estimate_size = False   # 提交时的像素估算没意义（尺寸由比例+百万像素决定），留空等出图回填
    graph_file = "minimax-h3-文生视频.json"

    mapping = {
        "prompt": ["153", "inputs", "prompt"],
        "seed": ["151", "inputs", "noise_seed"],
        "duration": ["155", "inputs", "value"],
        "quality": ["115", "inputs", "megapixels"],
        "aspect_ratio": ["115", "inputs", "aspect_ratio"],
    }

    param_map = {
        # 156 是图里接好的加速 LoRA：换 ComfyUI 实例后文件名对不上要靠这里改写
        "turbo_lora": ["156", "inputs", "lora_name"],
        "turbo_strength": ["156", "inputs", "strength_model"],
        "seed": ["151", "inputs", "noise_seed"],
        "fps": ["162", "inputs", "value"],
        "steps_turbo": ["160", "inputs", "value"],
        "steps_full": ["159", "inputs", "value"],
        "turbo": ["161", "inputs", "value"],
        "multiple": ["115", "inputs", "multiple"],
        "sampler_name": ["145", "inputs", "sampler_name"],
        "scheduler": ["146", "inputs", "scheduler"],
        "unet": ["149", "inputs", "unet_name"],
        "clip": ["150", "inputs", "clip_name"],
        "vae": ["141", "inputs", "vae_name"],
        "audio_vae": ["142", "inputs", "vae_name"],
    }

    option_sources = {
        # 这张图用的是 KSamplerSelect / BasicScheduler，不是 KSampler，下拉得从这两个节点取
        "sampler_name": ("KSamplerSelect", "sampler_name"),
        "scheduler": ("BasicScheduler", "scheduler"),
        "turbo_lora": ("LoraLoaderModelOnly", "lora_name"),
    }

    # 三个普通 LoRA：157 → 163 → 164 → 165 → 146 / 148
    lora = {
        "nodes": ["163", "164", "165"],
        "source": ["157", 0],
        "targets": [["146", "model"], ["148", "model"]],
        "strength_default": 1,
    }

    settings_fields = [
        {"key": "unet", "label": "视频 UNet", "type": "select", "full": True},
        {"key": "clip", "label": "CLIP / 文本编码器", "type": "select", "full": True},
        {"key": "vae", "label": "视频 VAE", "type": "select"},
        {"key": "audio_vae", "label": "音频 VAE", "type": "select"},
        {"key": "turbo", "label": "加速 LoRA（8 步）", "type": "bool"},
        {"key": "steps_turbo", "label": "加速步数", "type": "number"},
        {"key": "steps_full", "label": "普通步数", "type": "number"},
        {"key": "turbo_lora", "label": "加速 LoRA 文件", "type": "select", "full": True},
        {"key": "turbo_strength", "label": "加速 LoRA 强度", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select"},
        {"key": "scheduler", "label": "调度器", "type": "select"},
        {"key": "fps", "label": "帧率", "type": "number", "hint": "帧数 = 时长 × 帧率，再对齐到 17 帧"},
        {"key": "multiple", "label": "尺寸对齐步长", "type": "number"},
        {"key": "lora", "label": "附加 LoRA（最多 3 个，不选则跳过）", "type": "lora", "full": True},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        """比例 / 画质(百万像素) / 时长 每次生成可选，宽高交给 115 计算。"""
        ratio = RATIO_OPTIONS.get(str(params.get("video_ratio") or "16:9"),
                                  RATIO_OPTIONS["16:9"])
        duration = _clamp(params.get("duration", 5), MIN_DURATION, MAX_DURATION, 5)
        quality = _clamp(params.get("quality", 1), MIN_QUALITY, MAX_QUALITY, 1)
        return {
            "prompt": prompt,
            "seed": int(seed),
            "aspect_ratio": ratio,
            "quality": round(quality, 2),
            "duration": round(duration, 2),
        }


WORKFLOW = MiniMaxH3TextToVideo()
