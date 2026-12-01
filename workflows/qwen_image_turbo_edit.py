"""Qwen-Image 2.1 Turbo 图片编辑：给 1-10 张参考图 + 编辑指令，改图且尽量保持原样。

节点分工（改映射前先看这里）：
  508 UNETLoader（qwen_image_2.1_turbo_int8_convrot）→ 514 QwenImage21Cache
  509 CLIPLoader（qwen3vl_8b_int8_convrot）→ 515 TextEncodeQwenImage21
  515 TextEncode：prompt / negative / resolution / images.image_1..10 / vae
      → 526 CFGGuider（positive / negative）→ 525 SamplerCustomAdvanced.guider
  513 ComfySwitchNode：switch=True 用 511 EmptyLatent（自定义尺寸），
                       switch=False 用 515 输出的 latent（保持第一张参考图尺寸）
  524 RandomNoise 给种子、523 KSamplerSelect 给采样器、522 ManualSigmas 给固定 sigma 串
  525 SamplerCustomAdvanced → 512 VAEDecode → 461 SaveImageAdvanced

和普通版（qwen-image-2.1-图片编辑）的区别：
  · 用 turbo 模型 + SamplerCustomAdvanced + 固定 sigmas，采样器 / 步数由 sigma 串决定
  · 默认保持参考图尺寸（switch=False），勾「自定义尺寸」才用 511 的比例 / 分辨率
  · 没用到的图片槽必须从图里摘掉，否则 LoadImage 会拿到空文件名
"""
from workflows.base import Workflow

# 参考图槽位：TextEncode 的 image_N 键 ↔ LoadImage 节点（图里的接线顺序，不是节点号顺序）
IMAGE_SLOTS = [
    ("image_1", "527"),
    ("image_2", "528"),
    ("image_3", "529"),
    ("image_4", "530"),
    ("image_5", "531"),
    ("image_6", "536"),
    ("image_7", "532"),
    ("image_8", "533"),
    ("image_9", "534"),
    ("image_10", "535"),
]


class QwenImage21TurboEdit(Workflow):
    id = "qwen-image-2.1-turbo-图片编辑"
    name = "Qwen-Image 2.1 Turbo 图片编辑"
    description = "Turbo 参考图编辑 · 最多 10 张图 · 默认保持原图尺寸"
    kind = "image"
    needs_image = True
    supports_size = True          # 只有勾「自定义尺寸」时生效
    supports_batch = False
    max_images = 10
    images_per_task = 10          # 1-10 张一起进同一个任务，不拆
    graph_file = "qwen-image-2.1-turbo-图片编辑.json"

    mapping = {
        "prompt": ["515", "inputs", "prompt"],
        "negative": ["515", "inputs", "negative_prompt"],
        "width": ["511", "inputs", "width"],
        "height": ["511", "inputs", "height"],
        "seed": ["524", "inputs", "noise_seed"],
        "cfg": ["526", "inputs", "cfg"],
        "sampler_name": ["523", "inputs", "sampler_name"],
        "unet": ["508", "inputs", "unet_name"],
        "clip": ["509", "inputs", "clip_name"],
        "vae": ["510", "inputs", "vae_name"],
        "image": ["527", "inputs", "image"],
        "switch": ["513", "inputs", "switch"],
    }

    # 设置面板里能改的（prompt、参考图不在此列）；谱线串决定步数与强度走向
    param_map = {
        "negative": ["515", "inputs", "negative_prompt"],
        "seed": ["524", "inputs", "noise_seed"],
        "cfg": ["526", "inputs", "cfg"],
        "sampler_name": ["523", "inputs", "sampler_name"],
        "resolution": ["515", "inputs", "resolution"],
        "sigmas": ["522", "inputs", "sigmas"],
        "unet": ["508", "inputs", "unet_name"],
        "clip": ["509", "inputs", "clip_name"],
        "vae": ["510", "inputs", "vae_name"],
        "custom_size": ["513", "inputs", "switch"],
    }

    # 这张图没有 KSampler 的步数 / 调度器 / denoise，设置面板只显示真正能调的那几项
    settings_fields = [
        {"key": "seed", "label": "种子（-1 随机）", "type": "number"},
        {"key": "cfg", "label": "CFG", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select", "options": "sampler_name"},
        {"key": "resolution", "label": "参考图分辨率", "type": "number", "hint": "0 = 按原图"},
        {"key": "sigmas", "label": "采样谱线 sigmas", "type": "text", "full": True,
         "hint": "逗号分隔，1.0 → 0 由大到小；项数 ≈ 步数"},
        {"key": "unet", "label": "UNet 模型", "type": "select", "options": "unet", "full": True},
        {"key": "clip", "label": "CLIP 模型", "type": "select", "options": "clip", "full": True},
        {"key": "vae", "label": "VAE 模型", "type": "select", "options": "vae", "full": True},
    ]

    def __init__(self):
        # 十张参考图各自写入自己的 LoadImage：image → 527、image2 → 528 … image10 → 535
        mapping = dict(type(self).mapping)
        for index, (_image_key, node_id) in enumerate(IMAGE_SLOTS, start=1):
            mapping["image" if index == 1 else f"image{index}"] = [node_id, "inputs", "image"]
        self.mapping = mapping

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        result = super().values(prompt, params, seed, negative)
        # 默认走「保持参考图尺寸」；设置里勾了 custom_size 才会被 param_map 覆盖成 True
        result["switch"] = False
        # 第 2 张起：image2 → image_2 …… image10 → image_10
        for index in range(2, len(IMAGE_SLOTS) + 1):
            key = f"image{index}"
            if params.get(key):
                result[key] = params.get(key)
        return result

    def build(self, prompt: str, params: dict | None = None, seed: int = 42,
              negative: str | None = None, workflow_params: dict | None = None) -> dict | None:
        graph = super().build(prompt, params, seed, negative, workflow_params)
        if graph is None:
            return None
        nodes = self.nodes_of(graph)
        # 前端传来的图片数量决定用几个槽；多余的槽（含 LoadImage 节点）整段摘掉，
        # 否则 LoadImage 会拿到空文件名，ComfyUI 直接报错
        given = [f"image{i}" if i > 1 else "image" for i in range(1, len(IMAGE_SLOTS) + 1)]
        params = params or {}
        used = sum(1 for key in given if str(params.get(key) or "").strip())
        used = max(1, min(len(IMAGE_SLOTS), used))
        encoder = nodes.get("515")
        for index, (image_key, node_id) in enumerate(IMAGE_SLOTS):
            if index < used:
                continue
            if encoder is not None:
                encoder.setdefault("inputs", {}).pop(f"images.{image_key}", None)
            nodes.pop(node_id, None)
        return graph


WORKFLOW = QwenImage21TurboEdit()
