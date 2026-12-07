"""Qwen-Image 2.1 Turbo 图生图：参考图 → VAEEncode → SamplerCustomAdvanced（固定 8 步谱线）。

节点分工（改映射前先看这里）：
  3 UNETLoader（qwen_image_2.1_turbo_int8_convrot）→ 1 → 11 → 12 → 14 → 13 五个 LoRA
      → 10 QwenImage21Cache → 18 CFGGuider.model
  5 CLIPLoader（qwen3vl_8b_int8_convrot）→ 4 TextEncodeQwenImage21：prompt / negative_prompt / resolution
  9 RandomNoise 给种子、17 KSamplerSelect 给采样器、16 ManualSigmas 给固定 8 步谱线
  → 21 SplitSigmasDenoise（denoise 默认 0.35，裁掉谱线前段做图生图）→ 8.sigmas
  20 LoadImage → 19 VAEEncode（vae=6）→ 8 SamplerCustomAdvanced.latent_image
  18 CFGGuider（positive 4:0 / negative 4:1）→ 8.guider
  8 SamplerCustomAdvanced → 7 VAEDecode → 2 SaveImageAdvanced

和文生图的区别：
  · 尺寸由参考图决定，所以 supports_size=False（比例 / 分辨率 / 自定义宽高全部忽略）
  · 每张参考图各提交一个任务，所以 supports_batch=False（生成张数忽略）
  · 这张图没有 KSampler，步数与强度走向全在 16 的谱线串里（9 个值 = 8 步），
    所以设置面板不显示「步数 / 调度器 / 降噪」，只给谱线串
  · 21 SplitSigmasDenoise 夹在 16（谱线）和 8（采样器）之间：denoise 决定从谱线哪一段开始，
    默认 0.35（改动小、很接近参考图）；1 = 从纯噪声开始（等于按提示词重画，参考图只定画幅）
  · 图里 5 层都是同款 qwt-xiayu-v1（1.2），同款叠 5 层会过曝；默认只沿用第 1 层，
    要更强在设置里逐层加，实测别超过 2 层
"""
from workflows.base import Workflow


class QwenImage21TurboI2I(Workflow):
    id = "qwen-image-2.1-turbo-图生图"
    name = "Qwen-Image 2.1 Turbo 图生图"
    description = "Turbo 8 步谱线 · 降噪默认 0.35 · 参考图重绘 · 最多 5 个 LoRA · 20 节点"
    kind = "image"
    needs_image = True
    supports_size = False        # 尺寸跟参考图走
    supports_batch = False       # 一张参考图一个任务
    graph_file = "qwen-image-2.1-turbo-图生图.json"

    mapping = {
        "prompt": ["4", "inputs", "prompt"],
        "negative": ["4", "inputs", "negative_prompt"],
        "seed": ["9", "inputs", "noise_seed"],
        "cfg": ["18", "inputs", "cfg"],
        "sampler_name": ["17", "inputs", "sampler_name"],
        "resolution": ["4", "inputs", "resolution"],
        "denoise": ["21", "inputs", "denoise"],
        "unet": ["3", "inputs", "unet_name"],
        "clip": ["5", "inputs", "clip_name"],
        "vae": ["6", "inputs", "vae_name"],
        "image": ["20", "inputs", "image"],
    }

    # 设置面板里能改的（prompt、参考图不在此列）
    param_map = {
        "negative": ["4", "inputs", "negative_prompt"],
        "seed": ["9", "inputs", "noise_seed"],
        "cfg": ["18", "inputs", "cfg"],
        "sampler_name": ["17", "inputs", "sampler_name"],
        "resolution": ["4", "inputs", "resolution"],
        "denoise": ["21", "inputs", "denoise"],
        "sigmas": ["16", "inputs", "sigmas"],
        "unet": ["3", "inputs", "unet_name"],
        "clip": ["5", "inputs", "clip_name"],
        "vae": ["6", "inputs", "vae_name"],
    }

    # 采样器来自 KSamplerSelect（不是 KSampler），下拉候选要按它取
    option_sources = {
        "sampler_name": ("KSamplerSelect", "sampler_name"),
    }

    # 这张图没有 KSampler，只能调谱线，别让设置面板出现改了也没用的步数 / 调度器 / 降噪
    settings_fields = [
        {"key": "seed", "label": "种子（-1 随机）", "type": "number"},
        {"key": "cfg", "label": "CFG", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select", "options": "sampler_name"},
        {"key": "resolution", "label": "文本编码分辨率", "type": "number"},
        {"key": "denoise", "label": "降噪（重绘幅度）", "type": "number",
         "hint": "默认 0.35；越小越像参考图，1 = 完全按提示词重画"},
        {"key": "sigmas", "label": "采样谱线 sigmas", "type": "text", "full": True,
         "hint": "逗号分隔，由大到小；9 个值 = 8 步。降噪会裁掉前段，实际执行 ≈ 8×降噪 步"},
        {"key": "unet", "label": "UNet 模型", "type": "select", "options": "unet", "full": True},
        {"key": "clip", "label": "CLIP 模型", "type": "select", "options": "clip", "full": True},
        {"key": "vae", "label": "VAE 模型", "type": "select", "options": "vae", "full": True},
        {"key": "lora", "label": "LoRA 模型（最多 5 个，不选则跳过）", "type": "lora", "full": True},
        {"key": "negative", "label": "负面提示词", "type": "textarea", "full": True},
    ]

    # 五个 LoRA 槽：3 → 1 → 11 → 12 → 14 → 13 → 10.model
    lora = {
        "nodes": ["1", "11", "12", "14", "13"],
        "source": ["3", 0],
        "target_node": "10",
        "target_input": "model",
        "strength_default": 1.2,
    }
    # 图里 5 层同款 qwt-xiayu-v1：只沿用第 1 层，叠满会过曝
    lora_keep = ("1",)


WORKFLOW = QwenImage21TurboI2I()
