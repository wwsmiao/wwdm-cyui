"""Krea2 Turbo 文生图：8 步出图，5 个串联的 LoRA 槽。

节点分工（改映射前先看这里）：
  55 UNETLoader（krea2_turbo_fp8）→ 59 → 71 → 72 → 73 → 74 五个 LoraLoaderModelOnly → 53 KSampler.model
  56 CLIPLoader（qwen3vl_4b_fp8_scaled, type=krea2）→ 51 CLIPTextEncode
  63 PrimitiveStringMultiline 是提示词本体，51.text 通过连线取它
  58 ConditioningZeroOut 做负面条件（图里没有负面提示词节点，负向要求写进提示词即可）
  52 EmptyLatentImage → 53 KSampler → 54 VAEDecode → 29 SaveImage

和 Qwen 系列的差别：
  · 图里叠了 5 层同款 krea2_darkbrush（0.8），实测这台机器上叠 5 层会直接出噪点、3 层严重糊化，
    1 层最稳（风格最接近原图又不崩），所以默认只沿用第 1 层；要更重的画风在设置里逐层加，别超过 2 层
  · 没有负面提示词节点，所以不暴露 negative 参数
"""
from workflows.base import Workflow


class Krea2TurboT2I(Workflow):
    id = "krea2-turbo-文生图"
    name = "Krea2 Turbo 文生图"
    description = "8 步快速文生图 · 默认 1 层 LoRA · 最多 5 个 LoRA 槽 · 15 节点"
    kind = "image"
    graph_file = "krea2-turbo-文生图.json"

    mapping = {
        "prompt": ["63", "inputs", "value"],
        "width": ["52", "inputs", "width"],
        "height": ["52", "inputs", "height"],
        "batch": ["52", "inputs", "batch_size"],
        "seed": ["53", "inputs", "seed"],
        "steps": ["53", "inputs", "steps"],
        "cfg": ["53", "inputs", "cfg"],
        "sampler_name": ["53", "inputs", "sampler_name"],
        "scheduler": ["53", "inputs", "scheduler"],
        "denoise": ["53", "inputs", "denoise"],
        "unet": ["55", "inputs", "unet_name"],
        "clip": ["56", "inputs", "clip_name"],
        "vae": ["57", "inputs", "vae_name"],
    }

    param_map = {
        "seed": ["53", "inputs", "seed"],
        "steps": ["53", "inputs", "steps"],
        "cfg": ["53", "inputs", "cfg"],
        "sampler_name": ["53", "inputs", "sampler_name"],
        "scheduler": ["53", "inputs", "scheduler"],
        "denoise": ["53", "inputs", "denoise"],
        "unet": ["55", "inputs", "unet_name"],
        "clip": ["56", "inputs", "clip_name"],
        "vae": ["57", "inputs", "vae_name"],
    }

    # 五个 LoRA 槽：55 → 59 → 71 → 72 → 73 → 74 → 53.model
    lora = {
        "nodes": ["59", "71", "72", "73", "74"],
        "source": ["55", 0],
        "target_node": "53",
        "target_input": "model",
        "strength_default": 0.8,
    }
    # 图里五层 krea2_darkbrush（0.8）叠满会出噪点，默认只沿用第一层；
    # 要更重的画风在设置里逐层加，实测 2 层已经是明显油画感，3 层以上就崩了
    lora_keep = ("59",)


WORKFLOW = Krea2TurboT2I()
