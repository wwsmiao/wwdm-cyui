"""Qwen-Image 2.1 图生图（LoRA 版）：参考图 → VAEEncode → 低强度重绘，最多 5 个 LoRA。

节点分工（改映射前先看这里）：
  1 UNETLoader → 12 → 13 → 14 → 15 → 16 五个 LoraLoaderModelOnly → 7 QwenImage21Cache → 6 KSampler.model
  4 TextEncodeQwenImage21：prompt / negative_prompt / resolution（clip=2）
  11 LoadImage → 10 VAEEncode（vae=3）→ 6 KSampler.latent_image
  6 KSampler（denoise 决定像不像原图）→ 8 VAEDecode → 9 SaveImageAdvanced

和文生图的区别：
  · 尺寸由参考图决定，所以 supports_size=False（比例 / 分辨率 / 自定义宽高全部忽略）
  · 每张参考图各提交一个任务，所以 supports_batch=False（生成张数忽略）
  · 11 LoadImage 读参考图，6.denoise 默认 0.35（越小越像原图，越大改得越狠）
"""
from workflows.base import Workflow


class QwenImage21I2ILora(Workflow):
    id = "qwen-image-2.1-图生图-lora"
    name = "Qwen-Image 2.1 图生图"
    description = "参考图重绘 · 25 步 · 最多 5 个 LoRA"
    kind = "image"
    needs_image = True
    supports_size = False        # 尺寸跟参考图走
    supports_batch = False       # 一张参考图一个任务
    graph_file = "qwen-image-2.1-图生图-lora.json"

    mapping = {
        "prompt": ["4", "inputs", "prompt"],
        "negative": ["4", "inputs", "negative_prompt"],
        "seed": ["6", "inputs", "seed"],
        "steps": ["6", "inputs", "steps"],
        "cfg": ["6", "inputs", "cfg"],
        "sampler_name": ["6", "inputs", "sampler_name"],
        "scheduler": ["6", "inputs", "scheduler"],
        "denoise": ["6", "inputs", "denoise"],
        "unet": ["1", "inputs", "unet_name"],
        "clip": ["2", "inputs", "clip_name"],
        "vae": ["3", "inputs", "vae_name"],
        "image": ["11", "inputs", "image"],
    }

    # 设置面板里能改的（prompt、参考图不在此列）
    param_map = {
        "negative": ["4", "inputs", "negative_prompt"],
        "seed": ["6", "inputs", "seed"],
        "steps": ["6", "inputs", "steps"],
        "cfg": ["6", "inputs", "cfg"],
        "sampler_name": ["6", "inputs", "sampler_name"],
        "scheduler": ["6", "inputs", "scheduler"],
        "denoise": ["6", "inputs", "denoise"],
        "resolution": ["4", "inputs", "resolution"],
        "unet": ["1", "inputs", "unet_name"],
        "clip": ["2", "inputs", "clip_name"],
        "vae": ["3", "inputs", "vae_name"],
    }

    # 五个 LoRA 槽：1 → 12 → 13 → 14 → 15 → 16 → 7
    lora = {
        "nodes": ["12", "13", "14", "15", "16"],
        "source": ["1", 0],
        "target_node": "7",
        "target_input": "model",
        "strength_default": 1,
    }


WORKFLOW = QwenImage21I2ILora()
