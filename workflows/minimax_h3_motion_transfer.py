"""MiniMax H3 动作迁移（角色替换）：源视频的动作/镜头/背景 + 一张角色图 → 换上该角色的新视频。

节点分工（改映射前先看这里，节点号已从子图 59:* 归一为普通数字）：
  1  LoadVideo（源视频：动作、镜头、背景、原声）
  2  LoadImage（角色图：三视图 / 立绘 / 单张人像都行）
  3  PrimitiveString ← prompt（要替换谁，一句话，例如「穿短款旗袍的人」）
  4  StringReplace：把图里固定模板里的 {who} 换成 3 → 40.prompt
  5  PrimitiveFloat ← megapixels（像素预算，决定输出分辨率）
  6  PrimitiveFloat ← preview_seconds（0 = 整段；N = 只处理前 N 秒）
  7  PrimitiveBoolean ← turbo（4 步加速）
  8  PrimitiveBoolean ← keep_audio（保留源视频原声）
  9  PrimitiveInt ← seed
  21 UNET / 25 CLIP（minimax）/ 26 视频 VAE / 27 音频 VAE
  22 turbo LoRA ← 7 开关 → 23，再串 24 角色替换 LoRA（h3_character_swap）
  10 GetVideoComponents → 11 GetImageSize → 12 帧数（秒数 × 24，0 = 整段）
  14/15 宽高（由像素预算 5 与源视频比例算，32 对齐）；16/17/19 循环段数 / 总帧数
  18/37/39/55 原声按时长裁剪
  31~34 把视频帧缩放到目标尺寸，末尾补 22 帧给下一段当引导
  35 StartLoop（每轮 102 帧 + 22 帧上下文 = 124 帧，12G 显存分段跑）
  40 MiniMaxH3ReferenceToVideo（角色图 ref_image_0 + 视频段 ref_video_0 + 对应音频）
  41 MiniMaxH3AddGuide（非首轮用上一段最后 22 帧接续）→ 42 开关
  43~47 采样（RandomNoise / KSamplerSelect res_multistep / BasicScheduler / BasicGuider /
         SamplerCustomAdvanced）→ 48 VAEDecode → 49~52 去重 + 收集 → 53~54 拼回完整帧数
  56 开关（保留原声）→ 57 CreateVideo（24fps）→ 58 SaveVideo

注意：
  · 和其他 H3 工作流不同，提示词不是画面描述，而是「把谁替换成角色图里的人」这一句；
    画面模板（Replace only the {who} ...）固定在 4 号节点里，不要改写成整段视频提示词。
  · 所以 auto_polish=False：Agent 提交前不要跑「minimax-h3提示词润色」，否则套不进模板。
  · 输出宽高由「像素预算」和源视频比例自动算，没有比例 / 时长滑块；时长只有「处理秒数」。
"""
from workflows.base import Workflow

MIN_MEGAPIXELS, MAX_MEGAPIXELS = 0.2, 2.0
MAX_SECONDS = 3600.0
FPS = 24

# 每次生成可在创作台 / 画布调的参数（不属于设置页）
RUN_FIELDS = [
    {"key": "megapixels", "label": "像素预算", "type": "range",
     "min": MIN_MEGAPIXELS, "max": MAX_MEGAPIXELS, "step": 0.1, "default": 1.0,
     "unit": "MP", "digits": 1,
     "hint": "按源视频比例换算输出宽高（1024×1024 约等于 1.0MP）"},
    {"key": "preview_seconds", "label": "处理秒数", "type": "range",
     "min": 0, "max": 30, "step": 1, "default": 0,
     "unit": "秒", "zero": "整段",
     "hint": "0 = 处理整段源视频；填 N 只迁移前 N 秒（先试效果更省时间）"},
    {"key": "turbo", "label": "Turbo 加速（4 步）", "short": "Turbo", "type": "switch", "default": True,
     "hint": "开 = 4 步快出；关 = 20 步更稳"},
    {"key": "keep_audio", "label": "保留原声", "short": "原声", "type": "switch", "default": True,
     "hint": "把源视频的音轨沿用到输出；关 = 输出静音"},
]


def _number(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


def _flag(value, fallback):
    if value is None or value == "":
        return fallback
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "on", "yes", "开", "开启")
    return bool(value)


class MiniMaxH3MotionTransfer(Workflow):
    id = "minimax-h3-动作迁移"
    name = "MiniMax H3 动作迁移"
    description = "源视频动作 + 一张角色图 → 角色替换 · 12G 显存分段跑"
    kind = "video"
    needs_image = True        # 角色图
    needs_video = True        # 源视频（动作 / 镜头 / 背景）
    max_images = 1
    max_videos = 1
    max_audios = 0
    min_images = 1
    images_per_task = 1
    supports_size = False     # 宽高由像素预算 + 源视频比例自动算
    supports_batch = False
    supports_prompt = True    # 提示词 = 要替换谁（一句话），套进固定模板
    estimate_size = False
    # Agent 提交前不要跑 minimax 提示词润色（本工作流的 prompt 是一句话，不是视频描述）
    auto_polish = False

    graph_file = "minimax-h3-动作迁移.json"

    mapping = {
        "prompt": ["3", "inputs", "value"],
        "image": ["2", "inputs", "image"],
        "video": ["1", "inputs", "file"],
        "seed": ["9", "inputs", "value"],
        "megapixels": ["5", "inputs", "value"],
        "preview_seconds": ["6", "inputs", "value"],
        "turbo": ["7", "inputs", "value"],
        "keep_audio": ["8", "inputs", "value"],
    }

    param_map = {
        "unet": ["21", "inputs", "unet_name"],
        "clip": ["25", "inputs", "clip_name"],
        "vae": ["26", "inputs", "vae_name"],
        "audio_vae": ["27", "inputs", "vae_name"],
        "turbo_lora": ["22", "inputs", "lora_name"],
        "turbo_strength": ["22", "inputs", "strength_model"],
        "swap_lora": ["24", "inputs", "lora_name"],
        "swap_strength": ["24", "inputs", "strength_model"],
        "steps_turbo": ["28", "inputs", "value"],
        "steps_full": ["29", "inputs", "value"],
        "sampler_name": ["44", "inputs", "sampler_name"],
        "scheduler": ["45", "inputs", "scheduler"],
        "ref_image_size": ["40", "inputs", "ref_image_size"],
        "seed": ["9", "inputs", "value"],
    }

    option_sources = {
        "unet": ("UNETLoader", "unet_name"),
        "clip": ("CLIPLoader", "clip_name"),
        "vae": ("VAELoader", "vae_name"),
        "audio_vae": ("VAELoader", "vae_name"),
        "sampler_name": ("KSamplerSelect", "sampler_name"),
        "scheduler": ("BasicScheduler", "scheduler"),
        "turbo_lora": ("LoraLoaderModelOnly", "lora_name"),
        "swap_lora": ("LoraLoaderModelOnly", "lora_name"),
        "ref_image_size": ("MiniMaxH3ReferenceToVideo", "ref_image_size"),
    }

    settings_fields = [
        {"key": "unet", "label": "视频 UNet", "type": "select", "full": True},
        {"key": "clip", "label": "CLIP / 文本编码器", "type": "select", "full": True},
        {"key": "vae", "label": "视频 VAE", "type": "select"},
        {"key": "audio_vae", "label": "音频 VAE", "type": "select"},
        {"key": "turbo_lora", "label": "Turbo 加速 LoRA 文件", "type": "select", "full": True},
        {"key": "turbo_strength", "label": "Turbo LoRA 强度", "type": "number"},
        {"key": "steps_turbo", "label": "Turbo 步数", "type": "number"},
        {"key": "steps_full", "label": "普通步数", "type": "number"},
        {"key": "swap_lora", "label": "角色替换 LoRA 文件", "type": "select", "full": True},
        {"key": "swap_strength", "label": "角色替换 LoRA 强度", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select"},
        {"key": "scheduler", "label": "调度器", "type": "select"},
        {"key": "ref_image_size", "label": "参考图尺寸处理", "type": "select"},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    run_fields = RUN_FIELDS

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        params = params or {}
        megapixels = _number(params.get("megapixels"), MIN_MEGAPIXELS, MAX_MEGAPIXELS, 1.0)
        seconds = _number(params.get("preview_seconds"), 0.0, MAX_SECONDS, 0.0)
        return {
            "prompt": str(prompt or "").strip(),
            "image": params.get("image"),
            "video": params.get("video"),
            "seed": int(seed),
            "megapixels": round(megapixels, 2),
            "preview_seconds": round(seconds, 2),
            "turbo": _flag(params.get("turbo"), True),
            "keep_audio": _flag(params.get("keep_audio"), True),
        }


WORKFLOW = MiniMaxH3MotionTransfer()
