"""Krea2 Turbo 图生图：参考图 → VAEEncode → KSampler，8 步出图，5 个 LoRA 槽。

节点分工（改映射前先看这里）：
  4 UNETLoader（krea2_turbo_fp8）→ 5 → 13 → 14 → 15 → 16 五个 LoraLoaderModelOnly → 11 KSampler.model
  6 CLIPLoader（qwen3vl_4b_fp8_scaled, type=krea2）→ 7 CLIPTextEncode
  10 ConditioningZeroOut 拿 7 的输出做负面条件（图里没有负面提示词节点，负向要求写进提示词）
  8 VAELoader（qwen_image_vae）
  18 LoadImage → 17 VAEEncode（vae=8）→ 11 KSampler.latent_image
  11 KSampler → 12 VAEDecode → 1 SaveImage

和文生图的区别：
  · 尺寸由参考图决定，所以 supports_size=False（比例 / 分辨率 / 自定义宽高全部忽略）
  · 每张参考图各提交一个任务，所以 supports_batch=False（生成张数忽略）
  · 11.denoise 决定改动幅度，默认 0.35（改动小、很接近参考图）；调大改得更多，
    1 = 完全按提示词重画（参考图只剩构图尺寸）
  · 图里那 5 层 LoRA 是 k2t-shinaicos-v1（本机没有这个文件），而且同款叠 5 层会糊 / 出噪点，
    所以 5 个槽默认都空着：要画风或人物 LoRA 在设置里选，实测别超过 2 层
"""
from workflows.base import Workflow


class Krea2TurboI2I(Workflow):
    id = "krea2-turbo-图生图"
    name = "Krea2 Turbo 图生图"
    description = "参考图重绘 · 8 步 · 降噪默认 0.35 · 最多 5 个 LoRA · 15 节点"
    kind = "image"
    needs_image = True
    supports_size = False        # 尺寸跟参考图走
    supports_batch = False       # 一张参考图一个任务
    graph_file = "krea2-turbo-图生图.json"

    mapping = {
        "prompt": ["7", "inputs", "text"],
        "seed": ["11", "inputs", "seed"],
        "steps": ["11", "inputs", "steps"],
        "cfg": ["11", "inputs", "cfg"],
        "sampler_name": ["11", "inputs", "sampler_name"],
        "scheduler": ["11", "inputs", "scheduler"],
        "denoise": ["11", "inputs", "denoise"],
        "unet": ["4", "inputs", "unet_name"],
        "clip": ["6", "inputs", "clip_name"],
        "vae": ["8", "inputs", "vae_name"],
        "image": ["18", "inputs", "image"],
    }

    # 设置面板里能改的（prompt、参考图不在此列）
    param_map = {
        "seed": ["11", "inputs", "seed"],
        "steps": ["11", "inputs", "steps"],
        "cfg": ["11", "inputs", "cfg"],
        "sampler_name": ["11", "inputs", "sampler_name"],
        "scheduler": ["11", "inputs", "scheduler"],
        "denoise": ["11", "inputs", "denoise"],
        "unet": ["4", "inputs", "unet_name"],
        "clip": ["6", "inputs", "clip_name"],
        "vae": ["8", "inputs", "vae_name"],
    }

    # 五个 LoRA 槽：4 → 5 → 13 → 14 → 15 → 16 → 11.model
    lora = {
        "nodes": ["5", "13", "14", "15", "16"],
        "source": ["4", 0],
        "target_node": "11",
        "target_input": "model",
        "strength_default": 0.9,
    }
    # 图里自带的是 k2t-shinaicos-v1（本机没有）；同款叠 5 层实测会出噪点，
    # 所以默认一个都不沿用，哪层要用来设置里选


WORKFLOW = Krea2TurboI2I()
