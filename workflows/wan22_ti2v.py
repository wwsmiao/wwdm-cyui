"""Wan 2.2 TI2V 5B：一条工作流同时干文生视频和图生视频。

不接图 → 纯文生视频，尺寸用设置里的「文生视频宽高」（默认 1280×704）；
接一张图 → 图生视频：参考图先按 megapixels 缩放，再用它的宽高当输出尺寸
（避免固定 16:9 把竖图裁掉），缩放后的图接 Wan22ImageToVideoLatent.start_image。

节点分工（改映射前先看这里）：
  37 UNETLoader（wan2.2_ti2v_5B_fp16）→ 48 ModelSamplingSD3（shift 8）
  38 CLIP（umt5，type=wan）→ 6 正向 / 7 反向 CLIPTextEncode
  39 VAE → 55 Wan22ImageToVideoLatent（width/height/length/batch_size/vae，start_image 可选）
  60 时长(秒) × 62 帧率 → 61 数学表达式 a*b+1 → 55.length
  3 KSampler（20 步 / cfg 5 / uni_pc / simple）→ 8 VAEDecode → 57 CreateVideo（fps 取 62）→ 58 SaveVideo

动态节点（只在传图时加进图里，不传就整段不存在）：
  90 LoadImage → 91 ImageScaleToTotalPixels（megapixels，resolution_steps=32）
     → 92 GetImageSize → 55.width / 55.height；91 同时接 55.start_image
"""
from workflows.base import Workflow

MIN_DURATION, MAX_DURATION = 1.0, 15.0
DEFAULT_WIDTH, DEFAULT_HEIGHT = 1280, 704
DEFAULT_MEGAPIXELS = 0.9      # 1280×704 ≈ 0.9MP，和官方 720p 档对齐


def _clamp(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


class Wan22TI2V(Workflow):
    id = "wan2.2-5b-文生图生视频"
    name = "Wan 2.2 5B 文生/图生视频"
    description = "提示词 → 视频；传一张图就是图生视频 · 5B · 720p · 20 步"
    kind = "video"
    needs_image = False     # 图片可选：有图走图生视频，没图纯文生
    image_optional = True   # 前端据此保留已选参考图（否则会被当「不吃素材」丢掉）
    min_images = 0
    max_images = 1
    images_per_task = 1
    supports_size = False   # 尺寸由参考图或设置决定，创作框里不显示比例/画质
    supports_batch = False
    estimate_size = False   # 图生视频的宽高要等参考图缩放后才确定
    graph_file = "wan2.2-5b-文生图生视频.json"

    # 设置面板里没有对应节点输入、但要用到的默认值
    default_params = {"megapixels": DEFAULT_MEGAPIXELS}

    mapping = {
        "prompt": ["6", "inputs", "text"],
        "negative": ["7", "inputs", "text"],
        "seed": ["3", "inputs", "seed"],
        "duration": ["60", "inputs", "value"],
    }

    param_map = {
        "unet": ["37", "inputs", "unet_name"],
        "clip": ["38", "inputs", "clip_name"],
        "vae": ["39", "inputs", "vae_name"],
        "steps": ["3", "inputs", "steps"],
        "cfg": ["3", "inputs", "cfg"],
        "sampler_name": ["3", "inputs", "sampler_name"],
        "scheduler": ["3", "inputs", "scheduler"],
        "shift": ["48", "inputs", "shift"],
        "fps": ["62", "inputs", "value"],
        "width": ["55", "inputs", "width"],
        "height": ["55", "inputs", "height"],
        "seed": ["3", "inputs", "seed"],
    }

    option_sources = {
        # 这张图用的是普通 KSampler，采样器 / 调度器都在它身上
        "sampler_name": ("KSampler", "sampler_name"),
        "scheduler": ("KSampler", "scheduler"),
    }

    settings_fields = [
        {"key": "unet", "label": "视频 UNet", "type": "select", "full": True},
        {"key": "clip", "label": "CLIP / 文本编码器", "type": "select", "full": True},
        {"key": "vae", "label": "视频 VAE", "type": "select"},
        {"key": "steps", "label": "采样步数", "type": "number"},
        {"key": "cfg", "label": "CFG", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select"},
        {"key": "scheduler", "label": "调度器", "type": "select"},
        {"key": "shift", "label": "采样 shift（SD3）", "type": "number"},
        {"key": "fps", "label": "帧率", "type": "number", "hint": "帧数 = 时长 × 帧率 + 1"},
        {"key": "width", "label": "文生视频宽（不传图时）", "type": "number"},
        {"key": "height", "label": "文生视频高（不传图时）", "type": "number"},
        {"key": "megapixels", "label": "图生视频参考图缩放（百万像素）", "type": "number",
         "hint": "传图时按这个像素预算缩放，输出宽高跟随参考图比例"},
        {"key": "negative", "label": "负面提示词（留空 = 用图里自带）", "type": "textarea", "full": True},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        """文生视频的宽高与时长每次可选；图生视频的宽高在 build 里由参考图决定。"""
        duration = _clamp(params.get("duration", 5), MIN_DURATION, MAX_DURATION, 5)
        return {
            "prompt": prompt,
            "negative": negative,
            "seed": int(seed),
            "duration": round(duration, 2),
        }

    @staticmethod
    def _int_of(raw, fallback: int) -> int:
        try:
            return int(float(raw))
        except (TypeError, ValueError):
            return fallback

    def build(self, prompt: str, params: dict | None = None, seed: int = 42,
              negative: str | None = None, workflow_params: dict | None = None) -> dict | None:
        graph = super().build(prompt, params, seed, negative, workflow_params)
        if graph is None:
            return None
        nodes = self.nodes_of(graph)
        params = params or {}
        settings = workflow_params or {}
        latent = nodes.get("55")
        if latent is None:
            return graph

        image = str(params.get("image") or "").strip()
        if image:
            # 图生视频：参考图缩放后同时决定 start_image 与输出宽高
            megapixels = _clamp(settings.get("megapixels", DEFAULT_MEGAPIXELS), 0.1, 2.0, DEFAULT_MEGAPIXELS)
            nodes["90"] = {"class_type": "LoadImage", "inputs": {"image": image},
                           "_meta": {"title": "加载图像"}}
            nodes["91"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
                "upscale_method": "nearest-exact",
                "megapixels": round(megapixels, 2),
                "resolution_steps": 32,
                "image": ["90", 0],
            }, "_meta": {"title": "缩放图像（像素）"}}
            nodes["92"] = {"class_type": "GetImageSize", "inputs": {"image": ["91", 0]},
                           "_meta": {"title": "获取图像尺寸"}}
            inputs = latent.setdefault("inputs", {})
            inputs["start_image"] = ["91", 0]
            inputs["width"] = ["92", 0]
            inputs["height"] = ["92", 1]
        else:
            # 文生视频：宽高用设置里的数值（apply_params 已经写过，这里只兜底）
            for node_id in ("90", "91", "92"):
                nodes.pop(node_id, None)
            inputs = latent.setdefault("inputs", {})
            inputs.pop("start_image", None)
            inputs["width"] = self._int_of(settings.get("width"), DEFAULT_WIDTH)
            inputs["height"] = self._int_of(settings.get("height"), DEFAULT_HEIGHT)

        # 成片帧率和「算长度用的帧率」保持一致
        try:
            fps = float(nodes["62"]["inputs"]["value"])
        except (KeyError, TypeError, ValueError):
            fps = 24.0
        if fps > 0:
            nodes.setdefault("57", {}).setdefault("inputs", {})["fps"] = fps

        return graph


WORKFLOW = Wan22TI2V()
