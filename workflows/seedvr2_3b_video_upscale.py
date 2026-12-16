"""SeedVR2 3B 视频放大：整段视频按块 + 按时间切片放大，保留原音轨。

节点分工（改映射前先看这里）：
  73  LoadVideo（输入视频）
  118 ComfySwitchNode：试跑开关（false = 整段，true = 只跑前 N 秒）
  117 Video Slice：试跑时切出前 N 秒（duration 可调）
  115 GetVideoComponents：拆出帧 / 音轨 / 帧率 / 位深
  111 ResizeImageMaskNode：按倍数（124 PrimitiveFloat）先放大分辨率
  112 SeedVR2Preprocess → 106 VAEEncodeTiled（tile_size / overlap / 时序窗口）
  123 PrimitiveBoolean：是否启用时序切片（chunking）
  119 SeedVR2TemporalChunk → 109 KSampler（1 步、cfg 1）→ 120 SeedVR2TemporalMerge
  121 / 122 两个 ComfySwitchNode 按 123 在「整段」与「切片」之间切换
  110 VAEDecodeTiled → 113 SeedVR2PostProcessing（色彩校正）
  116 CreateVideo（沿用原帧率与音轨）→ 76 SaveVideo

和 TTP 放大的区别：
  · 输入是视频，按时间切片而不是按图分块拼接，输出仍是视频（带原声）
  · 采样固定 1 步 / cfg 1（SeedVR2 是放大模型，不是重绘模型）
  · 大视频可以先开「试跑秒数」只处理前几秒，确认效果再跑全片
"""
from workflows.base import Workflow

MIN_SCALE, MAX_SCALE = 1.0, 4.0
MAX_PREVIEW = 3600.0      # 试跑秒数上限（防止填个离谱的数把节点卡死）


class SeedVR2VideoUpscale(Workflow):
    id = "seedvr2-3b-视频放大"
    name = "SeedVR2 3B 视频放大"
    description = "分块 + 时序切片放大视频 · 保留原音轨，倍数可调"
    kind = "video"
    # 只吃一段视频，不吃提示词、不吃参考图
    needs_video = True
    max_videos = 1
    max_images = 0
    max_audios = 0
    supports_size = False       # 尺寸 = 原视频 × 放大倍数
    supports_batch = False
    supports_prompt = False
    estimate_size = False
    # 作品卡片右键「画面修复 → 视频放大」用它筛选
    category = "upscale"

    scale_param = {"min": MIN_SCALE, "max": MAX_SCALE, "step": 0.25,
                   "default": 2.0, "label": "放大倍数"}

    graph_file = "seedvr2-3b-视频放大.json"

    mapping = {
        "video": ["73", "inputs", "file"],
        "scale": ["124", "inputs", "value"],
    }

    param_map = {
        "unet": ["108", "inputs", "unet_name"],
        "vae": ["107", "inputs", "vae_name"],
        "steps": ["109", "inputs", "steps"],
        "cfg": ["109", "inputs", "cfg"],
        "denoise": ["109", "inputs", "denoise"],
        "sampler_name": ["109", "inputs", "sampler_name"],
        "scheduler": ["109", "inputs", "scheduler"],
        "chunking": ["123", "inputs", "value"],
        # 分块尺寸编码 / 解码两边都要一致，这里先写 106，build 里同步给 110
        "tile_size": ["106", "inputs", "tile_size"],
        "overlap": ["106", "inputs", "overlap"],
        "temporal_size": ["106", "inputs", "temporal_size"],
        "temporal_overlap": ["106", "inputs", "temporal_overlap"],
        "color_correction": ["113", "inputs", "color_correction_method"],
        "seed": ["109", "inputs", "seed"],
    }

    option_sources = {
        "unet": ("UNETLoader", "unet_name"),
        "vae": ("VAELoader", "vae_name"),
        "sampler_name": ("KSampler", "sampler_name"),
        "scheduler": ("KSampler", "scheduler"),
    }

    settings_fields = [
        {"key": "unet", "label": "SeedVR2 UNet", "type": "select", "full": True},
        {"key": "vae", "label": "VAE 模型", "type": "select", "full": True},
        {"key": "steps", "label": "采样步数（该模型固定 1 步）", "type": "number"},
        {"key": "cfg", "label": "CFG", "type": "number"},
        {"key": "denoise", "label": "降噪（固定 1）", "type": "number"},
        {"key": "sampler_name", "label": "采样器", "type": "select"},
        {"key": "scheduler", "label": "调度器", "type": "select"},
        {"key": "tile_size", "label": "分块边长（像素，512 比较稳）", "type": "number"},
        {"key": "overlap", "label": "分块重叠（像素）", "type": "number"},
        {"key": "temporal_size", "label": "时序窗口（帧）", "type": "number"},
        {"key": "temporal_overlap", "label": "时序重叠（帧）", "type": "number"},
        {"key": "chunking", "label": "启用时序切片（长视频必开）", "type": "bool"},
        {"key": "color_correction", "label": "色彩校正方法", "type": "text"},
        {"key": "seed", "label": "种子（-1 = 每次随机）", "type": "number"},
    ]

    def values(self, prompt: str, params: dict, seed: int, negative: str | None) -> dict:
        try:
            scale = float(params.get("scale", 2))
        except (TypeError, ValueError):
            scale = 2.0
        scale = max(MIN_SCALE, min(MAX_SCALE, scale))
        # 试跑秒数：0 = 整段；>0 = 从 0 秒开始只放大前 N 秒。
        # 这是「每次生成可选」的参数，和放大倍数一起放在创作台，不进设置页。
        try:
            preview = float(params.get("preview_seconds") or 0)
        except (TypeError, ValueError):
            preview = 0.0
        preview = max(0.0, min(MAX_PREVIEW, preview))
        return {"video": params.get("video"), "scale": round(scale, 2), "preview_seconds": preview}

    def apply_params(self, nodes, workflow_params=None):
        """设置里的参数照常应用；但试跑秒数只认本次提交时带的 params，不认设置里存的值。"""
        super().apply_params(nodes, workflow_params)
        # param_map 里不再有 preview_seconds，这里只是防设置里残留的旧值被套进去

    def build(self, prompt: str, params: dict | None = None, seed: int = 42,
              negative: str | None = None, workflow_params: dict | None = None) -> dict | None:
        graph = super().build(prompt, params, seed, negative, workflow_params)
        if graph is None:
            return None
        nodes = self.nodes_of(graph)
        params = params or {}
        cfg = workflow_params or {}

        # 1) 解码端（110）的分块参数必须和编码端一致，否则接缝会花
        encode = nodes.get("106", {}).get("inputs", {})
        decode = nodes.get("110", {}).get("inputs", {})
        for key in ("tile_size", "overlap", "temporal_size", "temporal_overlap"):
            if key in encode:
                decode[key] = encode[key]

        # 2) 试跑：只处理前 N 秒（默认整段）
        #    优先用本次提交的 params（创作台滑块），没有才看旧配置
        raw = params.get("preview_seconds", cfg.get("preview_seconds"))
        try:
            preview = float(raw or 0)
        except (TypeError, ValueError):
            preview = 0.0
        preview = max(0.0, min(MAX_PREVIEW, preview))
        switch = nodes.get("118", {}).get("inputs", {})
        if preview > 0:
            nodes.setdefault("117", {}).setdefault("inputs", {})["duration"] = preview
            switch["switch"] = True
        else:
            switch["switch"] = False
        return graph


WORKFLOW = SeedVR2VideoUpscale()
