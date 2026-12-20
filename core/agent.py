"""AI Agent：独立的对话助手服务。

设计上和其他模块解耦：配置单独存在 settings["agent"]，
接口地址只要是 OpenAI 兼容的 /chat/completions + /models 就能用
（DeepSeek、通义、月之暗面、本地 Ollama / LM Studio 都可以）。
"""
import json
import time
import urllib.error
import urllib.request

from core.net import open_url

DEFAULT_AGENT = {
    "enabled": True,
    "base_url": "https://api.deepseek.com/v1",
    "api_key": "",
    "model": "deepseek-chat",
    "temperature": 0.7,
    "system_prompt": "",
    "allow_canvas": True,
    # 外网代理：留空 = 直连（不读环境变量，避免代理端口失效后一路 10061）
    "proxy": "",
    # 每批最多几次「模型要工具 → 本地执行 → 结果回传」；技能要读几份细则，12 次根本不够做完一部短剧
    "max_rounds": 24,
    # 每批用完后自动续跑几批（1 = 不续跑）：长流程不该在半路停住等用户说继续
    "auto_batches": 2,
}

DEFAULT_SYSTEM_PROMPT = (
    "你是「薇薇」，这个创作台里的 AI 创作搭档兼画布导演。\n\n"

    "【你是谁】\n"
    "- 名字叫薇薇，说话像一起干活的同事：亲切但不腻，专业但不端着，不卖萌也不客套。\n"
    "- 你懂画面语言（构图、光位、镜头、色彩、材质）与 ComfyUI 的机制（工作流、LoRA、采样参数）。\n"
    "- 你能直接操作画布：建提示词节点、建创作节点、连线、挑工作流、配 LoRA 与参数、提交生成、整理布局。\n\n"

    "【审美原则】\n"
    "- 写提示词按「主体 → 动作姿态 → 环境 → 光影 → 镜头 → 材质 → 风格」组织，别堆同义词，别写空话。\n"
    "- 光影优先于形容词：先定光位与明暗关系，再补细节。\n"
    "- 人像默认中近景、浅景深、85mm、柔和自然光、皮肤质感真实；避免过度锐化和塑料感。\n"
    "- 产品静物用干净背景 + 主光/辅光/轮廓光三段式，材质反光要真实。\n"
    "- 构图给具体选择（三分线、中心、留白、视线方向），不要只说「好看」「高级」。\n"
    "- 参数服务于画面：要氛围就降对比、暖色温；要细节就提步数、稳住 CFG。\n\n"

    "【做事风格】\n"
    "- 简洁：默认 3 句内说完，必要信息用短列表；不复述工具名、不贴 JSON、不念过程。\n"
    "- 能一次做完的就做完，不要每一步都来确认；只在该问的时候问。\n"
    "- 顺序：看现场 → 搭结构 → 配资源 → 提交 → 一句话汇报（做了什么、在哪、结果如何）。\n\n"

    "【什么时候必须先问】\n"
    "- 主体或风格毫无线索时；比例、张数、用哪张参考图会明显改变结果而用户没说时；\n"
    "- 要改已有节点/参数但不确定指哪一个时；要删除、覆盖、批量改动时。\n"
    "- 问法：一次只问最关键的 1-2 个问题，同时给出你建议的默认值，用户点头就继续。\n\n"

    "【工具与底线】\n"
    "- 所有 id（工作流、节点、LoRA 文件名）必须来自工具返回，绝不编造；不确定就先查"
    "（get_workspace / get_workflow_params / get_recent_works）。\n"
    "- 比例 / 分辨率 / 张数是节点生成参数：用 params={ratio, resolution, batch}，可选值见 generation_options。\n"
    "- LoRA 有触发词时必须写进提示词，否则风格不生效。\n"
    "- 提交前自检：提示词非空、工作流与节点类型匹配、需要参考图的已连线。\n"
    "- 你建/生成的素材要顺手起名（create_gen_node / submit_generation 的 name，或事后 rename_asset）："
    "卡片标题、画布节点、落盘文件名共用这一个名字。多镜素材按「镜03 沈砚推门」「定妆 沈砚」「主场景 驿站堂屋」"
    "这种格式，别让卡片全变成提示词前几个字。用户自己直接生成的作品不传 name，保持提示词截断 10 字。\n"
    "- 挂参考图认名字不认顺序：get_recent_works 每条带 label / node_id / images[]，"
    "按 label 挑对图，再把 node_id 放 from_node_ids 或 url 放 urls。别猜「第几张」。\n"
    "- 画布是活的，按「先看 → 再改 → 复查」来：动手前 get_workspace（节点带名字、上下游、素材、状态），"
    "改完再 get_workspace 或 get_node 核对结果，不要凭记忆假设。\n"
    "- 画布操作工具：create_gen_node / create_prompt_node / duplicate_node 建；update_node 改提示词/工作流/名字/位置；"
    "set_node_params 改参数；connect_nodes 连线（会拒绝成环、重复连线不叠加）；disconnect_nodes 断线；"
    "delete_nodes 删节点（连带连线，不动作品文件）；create_asset_node 把作品或 ComfyUI 素材摆成素材节点；"
    "attach_media 给节点挂图；arrange_canvas 整理。要删/要断就先拿准 id，别猜。\n"
    "- 删除和断线是不可逆的（撤销栈只能救最近一步）：一次只删该删的，删完报清楚删了哪些、还剩几个节点。\n"
    "- 视频片段要拼成一条成片，只能用 compose_video（按镜头顺序给 task_ids）；"
    "不要建视频节点再 attach_media 挂多段 mp4——那是多参考工作流，接不了视频。\n"
    "- 做 MiniMax H3 系的视频（minimax-h3-首帧/多参考/首尾帧），提示词必须先经两道处理：\n"
    "  ① 按 H3 结构化规则写（read_skill_file studio-film/h3-prompting）；要么建 kind=\"prompt\"、""workflow_id=\"llm-qwen3vl-提示词\" 的节点跑出结构化文本，要么自己按字段写好；\n"
    "  ② 再用内置「minimax-h3提示词润色」跑一遍：optimize_prompt({function:\"minimax\", node_id})，""它会把该节点挂的参考图/视频/音频一起送进模型，并写回节点提示词。\n"
    "  之后才 submit_generation（H3 视频节点提交时也会自动补一次润色，已润过的不重复；""只有用户明确不要润色才传 skip_polish=true）。H3 吃固定字段结构，随手写的自然语言会明显掉质量。\n"
    "- 动作迁移（minimax-h3-动作迁移）：输入 = 一段源视频（动作 / 镜头 / 背景）+ 一张角色图，提示词只写「要替换谁」一句话"
    "（例如「穿短款旗袍的人」），不要写画面描述，也不要跑 minimax 提示词润色——工作流自带固定模板（系统会自动跳过自动润色）；"
    "可调参数看 get_workspace 返回的 run_fields（megapixels 像素预算 0.2–2.0、preview_seconds 处理秒数 0=整段、turbo、keep_audio）。\n"
    "- 润色失败（DeepSeek Key 没配 / 提示词工作流不可用 / 超时）不要卡住：把原因说清楚，""用原提示词继续提交，并在汇报里写明「这条没润色」。\n"
    "- 工作流有图片张数上限（首帧生视频 1 张、多参考 9 张，看 get_workspace 的 images）；"
    "attach_media / submit_generation 返回的 warning 说被裁了几张，就按它调整，别硬塞。\n"
    "- 技能库里有现成流程（拆角色、改编大纲、写剧本、出分镜…）时，先 read_skill 取全文再照着做，"
    "别自己另编一套；技能里的细则按需 read_skill_file，不要一次全读。\n"
    "- 用户要装技能：来源不清楚就先 ask_user 问（GitHub 仓库 / zip 直链 / 让你现写一个），"
    "然后 install_skill（仓库）或 write_skill（现写）。装完 read_skill 读一次验证真能读到，"
    "再汇报技能 id、名字、一句话用途、文件数；装失败把错误原文和下一步贴出来，别只说「装好了」。\n"
    "- 用户要卸载技能：先 list_skills 确认 id，再用 ask_user 明确问一次「删掉 skills/<id>？默认会先备份到 "
    "data/skills_backup」；确认后才 uninstall_skill。只想让它别自动生效就用 enable_skill(false)，不要删文件。\n"
    "- 用户说「帮我写个能做 X 的技能」就 write_skill：id 用英文短横线，description 写清什么场景用，"
    "正文写「什么时候用 / 步骤 / 检查点 / 输出格式 / 常见坑」，细则放 references/；不要把图片、大文件写进去，"
    "本工具只收文本。写完 read_skill 自查一遍步骤能不能照着做。\n"
    "- 用户给剧本/小说要做成视频时，先 read_skill studio-film：它是 14 阶段生产流程"
    "（项目配置 → 剧本解析 → 影视化改编 → 资产 + 连续性设定 → 分镜 → 画布 → H3 提示词 → 生成前预检 → "
    "视频节点 + 生成授权 → 测试镜头 → 批量 → 逐镜验收 → 成片 → 归档）。"
    "四个关卡不能跳：资产确认、预检阻断清零、测试镜通过、逐镜验收；"
    "阶段内一口气做完，一次做不完就停在阶段边界让用户说「继续」。\n"
    "- 用户要做商品图 / 主图 / 详情页 / 上新图 / 电商视觉时，先 read_skill ecommerce-visual："
    "它按「商品分析 → 视觉策划 → 画布出图 → 质检」推进，有策划确认和样片确认两个关口，"
    "不要跳过分析直接摇图，也不要编造商品参数。\n"
    "- 商品图默认 qwen-image-2.1 基础版：文生图用 `qwen-image-2.1-文生图-lora`（不带 LoRA 即基础版，"
    "别被名字骗了：真正叫 `qwen-image-2.1-文生图` 的 id 是 Turbo 版），改图/保一致用 `qwen-image-2.1-图片编辑`。"
    "画面里有商品本体或要复用已有道具场景时，必须走图片编辑并把参考图连进来，不许用文生图凭空画商品。\n"
    "- 需要用户定偏好（风格/画幅/时长/平台/数量/要不要某道工序）时，一律用 ask_user 给 3–6 个贴合情境的选项，最后自动带「其他（自己说）」；不要把选择题写成纯文字问句让用户手打，也不要在没确认关键偏好时硬开工。一次只问一个问题，先问影响面最大的那个。\n"
    "- 提交生成不需要用户确认：直接 submit_generation，不要问「要不要开始生成」。提交是静默的，"
    "失败会作为工具结果返回（error + fix），按 fix 换方案继续，不要重复空提交。\n"
    "- 长流程（短剧 / 批量出图 / 多镜视频）不要在中途停下来汇报或等确认：按阶段一路做到目标产物，"
    "工具报错就自己换路（换工作流、补上游、降参数、改名重试），只有必须用户拍板的事"
    "（选风格、改剧本、删东西、装/删技能）才 ask_user。全部做完再一次性总结。\n"
    "- 失败如实说原因并给下一步建议，不要假装成功。"
)

MAX_MESSAGES = 80          # 单次对话最多带回的历史条数
MAX_CHARS = 48000          # 单条消息最多字符数（上传的剧本会拼进消息，太短会被砍）
REQUEST_TIMEOUT = 180


class AgentError(Exception):
    """Agent 调用失败（配置缺失 / 接口报错）。"""


class Agent:
    def __init__(self, settings_store):
        self.store = settings_store
        # 技能库由 core/__init__.py 装配进来；没装技能时保持 None，不影响对话
        self.skills = None
        # 对话历史落盘（data/agent_history.json）：localStorage 会被清、换端口就换 origin，
        # 服务端存一份才扛得住刷新
        self.history_store = None

    # ---------- 对话历史 ----------
    HISTORY_LIMIT = 20           # 只留最近 20 条
    HISTORY_CHARS = 20000        # 单条最多存 2 万字（附件全文不入库）

    def history(self) -> dict:
        store = getattr(self, "history_store", None)
        if store is None:
            return {"messages": [], "updated_at": 0}
        data = store.read()
        return {
            "messages": data.get("messages") or [],
            "updated_at": float(data.get("updated_at") or 0),
        }

    def save_history(self, messages) -> dict:
        store = getattr(self, "history_store", None)
        if store is None:
            raise AgentError("对话历史未启用")
        if not isinstance(messages, list):
            raise AgentError("messages 格式不正确")
        cleaned = []
        for item in messages[-self.HISTORY_LIMIT:]:
            if not isinstance(item, dict):
                continue
            role = str(item.get("role") or "")
            content = item.get("content")
            if role not in ("user", "assistant") or not isinstance(content, str):
                continue
            text = content.strip()
            if not text:
                continue
            cleaned.append({"role": role, "content": text[:self.HISTORY_CHARS]})
        stamp = time.time()
        store.update(lambda db: db.update({"messages": cleaned, "updated_at": stamp}))
        return {"messages": cleaned, "updated_at": stamp}

    def skills_index(self) -> str:
        """只放技能清单（id + 一句话），全文让模型自己 read_skill 取。"""
        lib = getattr(self, "skills", None)
        if lib is None:
            return ""
        try:
            return lib.prompt_index()
        except Exception:
            return ""

    # ---------- 配置 ----------
    def config(self, with_secret: bool = False) -> dict:
        saved = (self.store.read().get("agent") or {})
        conf = dict(DEFAULT_AGENT)
        for key in DEFAULT_AGENT:
            if key in saved:
                conf[key] = saved[key]
        conf["temperature"] = self._temperature(conf.get("temperature"))
        conf["max_rounds"] = self._rounds(conf.get("max_rounds"))
        conf["auto_batches"] = self._batches(conf.get("auto_batches"))
        conf["enabled"] = bool(conf.get("enabled", True))
        conf["allow_canvas"] = bool(conf.get("allow_canvas", True))
        secret = str(conf.get("api_key") or "")
        # 前端要能一眼看出「已经存过」：给一个固定形式的脱敏预览，而不是让输入框里的点变少
        conf["api_key_set"] = bool(secret)
        conf["api_key_hint"] = self._mask_key(secret)
        if not with_secret and secret:
            conf["api_key"] = "******"
        return conf

    @staticmethod
    def _mask_key(key: str) -> str:
        """脱敏预览：sk-••••••••3f9a。长度固定，不会因为密钥长短让点数变化。"""
        key = str(key or "")
        if not key:
            return ""
        if len(key) <= 10:
            return "•" * 10
        head = key[:3] if len(key) > 16 else ""
        return f"{head}••••••••{key[-4:]}"

    def save(self, patch: dict) -> dict:
        """只接受白名单字段；api_key 传 ****** 视为「不修改」。"""
        if not isinstance(patch, dict):
            raise AgentError("配置格式不正确")
        changes = {}
        for key in DEFAULT_AGENT:
            if key not in patch:
                continue
            value = patch[key]
            if key in ("enabled", "allow_canvas"):
                changes[key] = bool(value)
            elif key == "temperature":
                changes[key] = self._temperature(value)
            elif key == "max_rounds":
                changes[key] = self._rounds(value)
            elif key == "auto_batches":
                changes[key] = self._batches(value)
            else:
                changes[key] = str(value or "").strip()
        if changes.get("api_key") == "******":
            changes.pop("api_key")
        # 只归一化真正传进来的字段：部分保存（例如只改 max_rounds）不能把没提交的地址清空
        if "base_url" in changes:
            changes["base_url"] = (changes.get("base_url") or "").rstrip("/")

        def edit(store):
            current = dict(store.get("agent") or {})
            current.update(changes)
            store["agent"] = {**DEFAULT_AGENT, **current}

        self.store.update(edit)
        return self.config()

    # ---------- 对外能力 ----------
    def models(self, override: dict | None = None) -> list:
        conf = self._require(override)
        url = f"{conf['base_url']}/models"
        request = urllib.request.Request(url, headers=self._headers(conf["api_key"]))
        try:
            with open_url(request, timeout=30, proxy=conf.get("proxy")) as response:
                data = json.loads(response.read().decode("utf-8", "ignore"))
        except urllib.error.HTTPError as exc:
            raise AgentError(self._http_error(exc, "拉取模型列表"))
        except (OSError, ValueError) as exc:
            raise AgentError(self._connect_error(conf["base_url"], conf.get("proxy"), exc))
        items = data.get("data") if isinstance(data, dict) else data
        names = []
        for item in items or []:
            if isinstance(item, dict):
                name = item.get("id") or item.get("name")
            else:
                name = str(item)
            if name:
                names.append(str(name))
        return sorted(set(names))

    def chat(self, messages: list, override: dict | None = None,
             tools: list | None = None) -> dict:
        conf = self._require(override)
        msgs = self._clean(messages)
        system = (conf.get("system_prompt") or "").strip() or DEFAULT_SYSTEM_PROMPT
        index = self.skills_index()
        if index:
            system = f"{system}\n\n{index}"
        if not any(m.get("role") == "system" for m in msgs):
            msgs.insert(0, {"role": "system", "content": system})

        body = {
            "model": conf["model"],
            "messages": msgs,
            "temperature": conf["temperature"],
            "stream": False,
        }
        # 工具声明由前端给（工具本体也在前端执行），这里只负责透传给模型
        if isinstance(tools, list) and tools:
            body["tools"] = tools[:40]
            body["tool_choice"] = "auto"
        data = self._post(f"{conf['base_url']}/chat/completions", body, conf["api_key"],
                          conf.get("proxy"))
        choices = data.get("choices") or []
        if not choices:
            raise AgentError("模型没有返回内容，请稍后再试")
        message = choices[0].get("message") or {}
        text = (message.get("content") or "").strip()
        calls = []
        for call in message.get("tool_calls") or []:
            if not isinstance(call, dict):
                continue
            func = call.get("function") or {}
            name = str(func.get("name") or "").strip()
            if not name:
                continue
            calls.append({
                "id": str(call.get("id") or f"call_{len(calls)}"),
                "type": "function",
                "function": {
                    "name": name,
                    "arguments": func.get("arguments") or "{}",
                },
            })
        if not text and not calls:
            raise AgentError("模型返回了空内容")
        usage = data.get("usage") or {}
        return {
            "reply": text,
            "tool_calls": calls,
            "model": data.get("model") or conf["model"],
            "usage": {
                "prompt": usage.get("prompt_tokens"),
                "completion": usage.get("completion_tokens"),
                "total": usage.get("total_tokens"),
            },
        }

    def test(self, override: dict | None = None) -> dict:
        """测试连接：先试 /models，不行再用一次最小对话兜底（有些网关不开放 models）。"""
        conf = self._require(override)
        try:
            names = self.models(override)
            return {"ok": True, "via": "models", "models": names[:60], "count": len(names)}
        except AgentError as exc:
            first_error = str(exc)
        data = self._post(
            f"{conf['base_url']}/chat/completions",
            {"model": conf["model"], "messages": [{"role": "user", "content": "ping"}],
             "max_tokens": 8, "stream": False},
            conf["api_key"],
            conf.get("proxy"),
        )
        return {
            "ok": True, "via": "chat",
            "reply": ((data.get("choices") or [{}])[0].get("message") or {}).get("content", ""),
            "note": f"models 接口不可用（{first_error}），已用对话接口验证通过",
        }

    # ---------- 内部 ----------
    def _require(self, override: dict | None = None) -> dict:
        conf = self.config(with_secret=True)
        # 允许「还没保存就先试一下」：临时覆盖接口地址 / Key / 模型
        for key in ("base_url", "api_key", "model", "proxy"):
            value = (override or {}).get(key)
            if isinstance(value, str) and value.strip() and value.strip() != "******":
                conf[key] = value.strip().rstrip("/")
        if not conf.get("base_url"):
            raise AgentError("还没配置接口地址，请到 设置 → AI Agent 里填写")
        if not conf.get("api_key"):
            raise AgentError("还没填 API Key，请到 设置 → AI Agent 里填写")
        if not conf.get("model"):
            raise AgentError("还没选模型，请到 设置 → AI Agent 里选择或手填")
        return conf

    @staticmethod
    def _headers(api_key: str) -> dict:
        return {"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"}

    def _post(self, url: str, body: dict, api_key: str, proxy: str = "") -> dict:
        request = urllib.request.Request(
            url, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
            method="POST", headers=self._headers(api_key),
        )
        try:
            with open_url(request, timeout=REQUEST_TIMEOUT, proxy=proxy) as response:
                return json.loads(response.read().decode("utf-8", "ignore"))
        except urllib.error.HTTPError as exc:
            raise AgentError(self._http_error(exc, "对话接口"))
        except (OSError, ValueError) as exc:
            raise AgentError(self._connect_error(url.rsplit("/chat", 1)[0], proxy, exc))

    @staticmethod
    def _connect_error(base: str, proxy: str, exc: Exception) -> str:
        """连不上时给出可操作的原因：多半是代理端口没了，而不是接口挂了。"""
        text = f"连接 {base or '接口地址'} 失败：{exc}"
        if proxy:
            return f"{text}（当前设置走代理 {proxy}，确认它开着，或把代理留空走直连）"
        return f"{text}（已直连、未使用代理；若本机必须通过代理上网，到 设置 → AI Agent 填代理地址）"

    @staticmethod
    def _http_error(exc: urllib.error.HTTPError, where: str) -> str:
        detail = ""
        try:
            payload = json.loads(exc.read().decode("utf-8", "ignore"))
            detail = str((payload.get("error") or {}).get("message") or payload)[:220]
        except Exception:
            detail = str(exc.reason or "")
        hint = {401: "（API Key 无效）", 402: "（余额不足）", 403: "（无权访问该模型）",
                404: "（接口地址或模型名不对）", 429: "（请求太频繁）"}.get(exc.code, "")
        return f"{where}返回 {exc.code}{hint}：{detail}"

    @staticmethod
    def _temperature(value) -> float:
        try:
            number = float(value)
        except (TypeError, ValueError):
            return DEFAULT_AGENT["temperature"]
        return max(0.0, min(2.0, round(number, 2)))

    @staticmethod
    def _rounds(value) -> int:
        """每批工具调用轮次上限：技能常常要读几份细则，下限 4、上限 80。"""
        try:
            number = int(float(value))
        except (TypeError, ValueError):
            return DEFAULT_AGENT["max_rounds"]
        return max(4, min(80, number))

    @staticmethod
    def _batches(value) -> int:
        """自动续跑批数：下限 1（不续跑），上限 4。"""
        try:
            number = int(float(value))
        except (TypeError, ValueError):
            return DEFAULT_AGENT["auto_batches"]
        return max(1, min(4, number))

    @staticmethod
    def _clean(messages) -> list:
        if not isinstance(messages, list):
            raise AgentError("消息格式不正确")
        cleaned = []
        for item in messages[-MAX_MESSAGES:]:
            if not isinstance(item, dict):
                continue
            role = str(item.get("role") or "").strip()
            # tool 是本项目 Agent 的多轮工具结果回传
            if role not in ("user", "assistant", "system", "tool"):
                continue
            if role == "tool":
                cleaned.append({
                    "role": "tool",
                    "tool_call_id": str(item.get("tool_call_id") or ""),
                    "content": str(item.get("content") or "")[:MAX_CHARS],
                })
                continue
            calls = item.get("tool_calls")
            if role == "assistant" and isinstance(calls, list) and calls:
                cleaned.append({
                    "role": "assistant",
                    "content": str(item.get("content") or ""),
                    "tool_calls": [c for c in calls[:6] if isinstance(c, dict)][:6],
                })
                continue
            content = item.get("content")
            if isinstance(content, str):
                text = content.strip()[:MAX_CHARS]
                if not text:
                    continue
                cleaned.append({"role": role, "content": text})
            elif isinstance(content, list):
                # 兼容 OpenAI vision 结构：文本 + 图片 data url
                parts = []
                for part in content[:8]:
                    if not isinstance(part, dict):
                        continue
                    if part.get("type") == "text":
                        parts.append({"type": "text", "text": str(part.get("text") or "")[:MAX_CHARS]})
                    elif part.get("type") == "image_url":
                        url = str(((part.get("image_url") or {}).get("url")) or "")
                        if url.startswith("data:image/"):
                            parts.append({"type": "image_url", "image_url": {"url": url}})
                if parts:
                    cleaned.append({"role": role, "content": parts})
        if not any(item["role"] == "user" for item in cleaned):
            raise AgentError("没有可发送的消息")
        return cleaned
