"""FastH3 首帧生视频：一张参考图（首帧）→ 带同步音频的短视频，8 步蒸馏。

FastH3 是 MiniMax H3 的 8 步蒸馏版（FastVideo），这张图是 i2v 版本：
不做 ResolutionSelector，输出宽高直接取参考图缩放后的尺寸，比例永远跟随参考图。

节点分工（改映射前先看这里）：
  136 LoadImage（首帧原图，直接进 156.first_frame）
    → 142 ImageScaleToTotalPixels（按 megapixels + resolution_steps 缩放）
    → 141 GetImageSize → 156.width / 156.height —— 输出尺寸就是参考图的比例
  158 PrimitiveFloat 时长（秒） + 162 PrimitiveFloat 帧率
      → 157 数学表达式 max(5, round(秒*帧率)) 对齐 17 帧 → 156.length
  152 UNETLoader
    → 161 MiniMaxH3SigmaShift（shift_video 10 / shift_audio 3）
    → 160 ModelAttentionBackend（comfy kitchen attention）
    → 159 BlockSparseAttention（vsa，保留 10%，模型就是照着稀疏注意力训的，别关）
  159 → 149 BasicScheduler（8 步 / simple）+ 151 BasicGuider
  153 CLIP（minimax）/ 144 视频 VAE / 145 音频 VAE
  150 SamplerCustomAdvanced（154 噪声 / 148 采样器 / 149 sigmas）
      → 147 VAEDecode + 146 VAEDecodeAudio → 155 CreateVideo（fps 来自 162）→ 92 SaveVideo
"""
from workflows.base import Workflow

MIN_DURATION, MAX_DURATION = 1.0, 15.0


def _clamp(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


class FastH3FirstFrame(Workflow):
    id = "fasth3-首帧生视频"
    name = "FastH3 首帧生视频"
    description = "8 步蒸馏版 H3 · 一张首帧 + 提示词 → 带声音的视频 · 尺寸跟随参考图"
    kind = "video"
    needs_image = True
    # 首帧只用一张参考图，多出来的会造出重复视频
    min_images = 1
    max_images = 1
    images_per_task = 1
    supports_size = False   # 没有 ResolutionSelector：比例 / 画质由参考图 + 142 的百万像素决定
    supports_batch = False
    estimate_size = False   # 尺寸由参考图缩放后算，提交时的像素估算没意义
    graph_file = "fasth3-首帧生视频.json"

    mapping = {
        "prompt": ["156", "inputs", "prompt"],
        "seed": ["154", "inputs", "noise_seed"],
        "duration": ["158", "inputs", "value"],
    }

    param_map = {
        "unet": ["152", "inputs", "unet_name"],
        "clip": ["153", "inputs", "clip_name"],
        "vae": ["144", "inputs", "vae_name"],
        "audio_vae": ["145", "inputs", "vae_name"],
        "sampler_name": ["148", "inputs", "sampler_name"],
        "scheduler": ["149", "inputs", "scheduler"],
        "steps": ["149", "inputs", "steps"],
        "fps": ["162", "inputs", "value"],
        "megapixels": ["142", "inputs", "megapixels"],
        "resolution_steps": ["142", "inputs", "resolution_steps"],
        "shift_video": ["161", "inputs", "shift_video"],
        "shift_audio": ["161", "inputs", "shift_audio"],
        "attention": ["160", "inputs", "attention"],
        "seed": ["154", "inputs", "noise_seed"],
    }

    option_sources = {
        "sampler_name": ("KSamplerSelect", "sampler_name"),
        "scheduler": ("BasicScheduler", "scheduler"),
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
        {"key": "megapixels", "label": "参考图缩放（百万像素）", "type": "number",
         "hint": "12G 显存建议 0.4 – 0.6；比例跟随参考图，这里只决定像素预算"},
        {"key": "resolution_steps", "label": "尺寸对齐步长", "type": "number"},
        {"key": "shift_video", "label": "视频 shift", "type": "number"},
        {"key": "shift_audio", "label": "音频 shift", "type": "number"},
        {"key": "attention", "label": "注意力后端", "type": "select"},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    def __init__(self):
        # 首帧写进 136 LoadImage 的 image 字段；156.first_frame 的线在 graph 里已经接好
        self.mapping = {**type(self).mapping, "image": ["136", "inputs", "image"]}

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        """时长每次生成可选；比例/像素预算跟着参考图和设置走，这里不写宽高。"""
        duration = _clamp(params.get("duration", 5), MIN_DURATION, MAX_DURATION, 5)
        return {
            "prompt": prompt,
            "seed": int(seed),
            "image": params.get("image"),
            "duration": round(duration, 2),
        }


WORKFLOW = FastH3FirstFrame()
