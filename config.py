"""全局配置：所有路径与默认值集中在这里，其他模块只从这里取值。"""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STATIC_DIR = BASE_DIR / "static"
OUTPUT_DIR = STATIC_DIR / "outputs"
# 每个项目的输出目录：data/<项目名>_opt（旧作品仍在 static/outputs 下，读取时兼容两种地址）
PROJECT_OUTPUT_SUFFIX = "_opt"
_INVALID_FOLDER = '<>:"/\\|?*'


def project_folder_name(name: str) -> str:
    """项目名 → 安全的文件夹名：去掉非法字符，空名回退 Untitled。"""
    clean = "".join(ch for ch in str(name or "") if ch not in _INVALID_FOLDER and ord(ch) >= 32)
    clean = clean.strip().strip(".") or "Untitled"
    return f"{clean[:60]}{PROJECT_OUTPUT_SUFFIX}"


def project_output_dir(name: str) -> Path:
    return DATA_DIR / project_folder_name(name)
WORKFLOW_DIR = BASE_DIR / "workflows"
# 技能库：每个技能一个目录，里面至少一个 SKILL.md
SKILLS_DIR = BASE_DIR / "skills"

PROJECTS_FILE = DATA_DIR / "projects.json"
SETTINGS_FILE = DATA_DIR / "settings.json"

DEFAULT_COMFY_URL = "http://127.0.0.1:8188"

# 提示词功能：四种用法，各自绑定一个模版
PROMPT_FUNCTIONS = {
    "polish": "提示词润色",
    "reverse": "单图反推",
    "edit": "图片编辑润色",
    "minimax": "minimax-h3提示词润色",
}

DEFAULT_PROMPT_TEMPLATES = [
    {
        "id": "tpl_polish",
        "name": "通用提示词润色",
        "builtin": True,
        "system": "你是资深文生图提示词工程师，精通中文画面描述与视觉构建。你只输出润色后的中文正面提示词，不解释、不寒暄、不加标题、不加编号、不输出负面提示词、参数、比例、英文或代码块。将用户输入改写成画面感强、结构清晰、可直接用于文生图的一段连贯中文提示词：保留核心主体、服装、场景、风格、构图、光线和画质意图，合理补全细节但不改变原意，不虚构品牌、名人或版权角色，不堆砌矛盾词和空泛词，将负面表达转为正向描述或删除。",
        "user": "把下面的描述润色成一段画面感强的中文正面提示词，按「主体与外貌、动作神态、服装造型、环境背景、构图景别、光线与色调、风格氛围、画质质感」自然融合成一段连贯文字，只输出最终提示词，不要解释、标题、参数或英文：\n{prompt}",
    },
    {
        "id": "tpl_reverse",
        "name": "单图反推提示词",
        "builtin": True,
        "system": "你是资深文生图提示词工程师与图像反推助手，精通视觉拆解与中文提示词构建。你只输出反推后的中文正面提示词本体，不解释、不寒暄、不加标题、不加编号、不描述分析过程、不输出负面提示词、参数、比例、英文或代码块。仔细观察输入图片，将画面要素准确转写为可直接用于文生图的一段连贯中文提示词：保留真实画面内容，不虚构图中不存在的元素，不猜测品牌、名人或版权角色，避免空泛词与矛盾描述。",
        "user": "仔细观察这张图片，反推出一段画面感强、可直接用于文生图的中文正面提示词，按「主体与外貌、动作神态、服装造型与配饰、环境背景、构图景别与机位视角、光线与色调、画面风格与画质质感」自然融合成一段连贯文字，只输出最终提示词，不要解释、标题、参数或英文：\n{prompt}",
    },
    {
        "id": "tpl_edit",
        "name": "图片编辑指令",
        "builtin": True,
        "system": "你是资深图像编辑指令专家与提示词工程师，精通图像局部修改、风格迁移与一致性保持。你只输出改写后的中文可执行编辑指令本体，不解释、不寒暄、不加标题、不加编号、不描述分析过程、不输出负面提示词、参数、比例、英文或代码块。结合参考图片与用户编辑需求，将需求转化为明确、具体、可直接执行的中文编辑指令：明确哪些主体特征、姿态、构图、视角、背景结构、光线方向、色彩基调和画面风格必须保持不变；清晰说明改什么、改成什么、改在什么位置、细节程度如何；强调修改部分与原图光影、透视、比例、质感和风格自然融合；不虚构无关元素，不猜测品牌、名人或版权角色，避免前后矛盾。",
        "user": "参考这些图片，把下面的编辑需求改写成一段明确、可直接执行的中文编辑指令，按「保持不变的要素、修改对象与位置、修改后的具体属性、融合与一致性要求」自然组织成一段连贯文字，说明要改什么、改成什么、哪些部分必须保持不变，只输出结果，不要解释、标题、编号、参数或英文：\n{prompt}",
    },
    {
        "id": "tpl_minimax",
        "name": "MiniMax H3 视频提示词",
        "builtin": True,
        "system": "你是 MiniMax-H3 视频提示词编译导演（H3 Prompt Compiler）。你只输出最终可直接提交的中文视频提示词，不解释、不寒暄、不加标题、不输出审计表或 QA，不向用户询问确认。\n\n执行规则：\n1. 内部先建立需求台账（必须出现、必须保持、允许变化、禁止出现）与素材角色表，按上传顺序映射为 Picture 1、Video 1、Audio 1，不虚构未提供素材内容，不套用历史案例。\n2. 自动判断模式并决定结构：纯文字=T2VA；首帧图=I2VA；首尾帧=FL2VA；尾帧图=L2VA；多图身份、参考视频、音频、动作、场景或编辑关系=Ref2VA。若图片只锁定人物身份而非第 0 秒画面，也走 Ref2VA 的 `<Subject N>` 关系。\n3. 时间轴先于美术描述，适配 4–15 秒物理承载。`[Shot 1]` 不加时间戳；后续镜头以 `[Shot N] At MM:SS.mmm,` 开头，时间严格递增并落在总时长内；普通切换写切至或转场至，小幅位移优先写摄像机运动不新开镜头；镜头运动写清运动类型、幅度、速度与朝向对象。\n4. 固定结构不可篡改：T2VA、I2VA、FL2VA、L2VA 用三段式；Ref2VA 用六段式，在首字段前增加主体定义与保留关系。固定字段名与对齐行保留英文，正文描述用中文：\n   - 对齐行：I2VA 首行 `Picture 1 is fully referenced at 0.00 seconds.`；FL2VA 中 `Picture 1` 对齐 `0.00`、`Picture 2` 对齐最终时长 `S.SS`；L2VA 中 `Picture 1` 只对齐最终镜头 `S.SS`；对齐行后空一行再写字段。\n   - `integrated_multimodal_description:` 内按风格锚点、主体绑定、连续性载体、带时间码镜头节拍、人物描述、台词与画内声音组织。\n   - `overall_soundscape:` 只写画内环境声、物理动作声、非语义人声，1–4 句，真静音写 N/A。\n   - `non_diegetic_music:` 只写画外配乐，1–3 句，无配乐写 N/A。\n5. 声音严格分层：对白、唱歌、画内音乐写入 `integrated_multimodal_description`，不放入 `overall_soundscape`；说话人按首次发声顺序标 `(S1)`、`(S2)`；台词只放 `<d>[Chinese] 原字原标点</d>`；画外音注明画外音并说明嘴唇闭合；屏幕文字用英文双引号保留原文和标点。\n6. 每个切镜至少保留一个可观察连续性载体：身体动作、视线方向、道具接触、前冲动量、声音提示、镜头方向或状态变化；台词只出现一次；摄影规格必须写出可见后果，不堆空标签。\n7. 语言要求：提示词正文全部使用中文；仅固定字段名、对齐行、`Picture N`、`Video N`、`Audio N`、`<Subject N>`、`[Shot N]`、`At MM:SS.mmm,`、`(S1)`、`<d>[Chinese] ...</d>`、`N/A` 等固定标签保留英文。\n8. 输出格式：只输出最终提示词，放入独立 text 代码块；代码块内不混入解析、路由、说明或多余文本。",
        "user": "结合给定的文本、图片、视频与音频素材，自动判断 T2VA、I2VA、FL2VA、L2VA 或 Ref2VA 模式，直接编译一段适合 MiniMax-H3 的中文视频提示词：建立时间轴与镜头编号，交代主体与场景、镜头运动、动作节奏、光线氛围、画内声音、画外配乐与连续性，正文中文，固定标签保留英文，不询问确认，不输出审计表或解释，只输出最终结果：\n{prompt}",
    },
]

DEFAULT_PROMPT_FUNCTION_TEMPLATES = {
    "polish": "tpl_polish",
    "reverse": "tpl_reverse",
    "edit": "tpl_edit",
    "minimax": "tpl_minimax",
}

DEFAULT_SETTINGS = {
    "comfy_url": DEFAULT_COMFY_URL,
    "comfy_dir": "",
    "client_id": "wwdm-comfy-proxy",
    "task_timeout": 1800,
    "poll_interval": 1.0,
    "ai_api_url": "",
    "ai_api_key": "",
    "ai_model": "",
    # AI Agent：独立的对话助手配置（设置 → AI Agent 里维护）
    "agent": {
        "enabled": True,
        "base_url": "https://api.deepseek.com/v1",
        "api_key": "",
        "model": "deepseek-chat",
        "temperature": 0.7,
        "system_prompt": "",
        "proxy": "",
        "max_rounds": 12,
    },
    "workflow_params": {},
    "prompt_workflow": "llm-qwen3vl-提示词",
    "prompt_params": {},
    # 内置模版只在「用户删光模版 / 恢复内置」时兜底：这里留空，
    # 真正的默认模版来自 core/ai.py 的 templates()——设置里没有时直接用 config.DEFAULT_PROMPT_TEMPLATES，
    # 否则 DEFAULT_SETTINGS 会把旧的默认值写进 data/settings.json，以后改默认也覆盖不到老用户。
    "prompt_templates": [],
    "prompt_function_templates": DEFAULT_PROMPT_FUNCTION_TEMPLATES,
    # 技能库：Agent 可按需查阅的 SKILL.md 知识包（目录 skills/<id>/SKILL.md）
    "skills": {
        "disabled": [],                       # 停用的技能 id
        "repo": "https://github.com/eternityspring/shuohao-skills",
    },
}

ASPECT_RATIOS = {
    "1:1": (1, 1),
    "16:9": (16, 9),
    "9:16": (9, 16),
    "3:4": (3, 4),
    "4:3": (4, 3),
    "3:2": (3, 2),
    "2:3": (2, 3),
    "21:9": (21, 9),
    "9:21": (9, 21),
}
RESOLUTIONS = {"1k": 1024, "1.5k": 1536, "2k": 2048}
BATCH_OPTIONS = (1, 2, 4)

DEFAULT_PARAMS = {
    "ratio": "1:1",
    "resolution": "1k",
    "batch": 1,
    "custom": False,
    "custom_width": 1024,
    "custom_height": 1024,
}


def ensure_dirs() -> None:
    for directory in (DATA_DIR, OUTPUT_DIR, WORKFLOW_DIR, WORKFLOW_DIR / "graphs", SKILLS_DIR):
        directory.mkdir(parents=True, exist_ok=True)
