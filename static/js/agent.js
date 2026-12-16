/* ============ AI Agent（独立模块）：悬浮球 + 右侧可伸缩面板 + 设置接入 ============ */
const Agent = {
  cfg: null,
  messages: [],
  pendingImages: [],
  pendingDocs: [],          // 上传的文档（txt/md/docx/pdf…）：{name, chars, text, note}
  busy: false,
  stopping: false,          // 用户点了停止：本轮立刻收尾，不再多发一轮请求
  chatAbort: null,          // 正在飞的 /api/agent/chat 请求
  opened: false,
  mode: "dock",           // dock | full
  width: 420,
  drag: null,
  skills: [
    { title: "一键出图", desc: "建提示词节点 + 创作节点 + 连线 + 提交", art: "⚡", tint: "linear-gradient(140deg,#3a4a2a,#6a8f3a)", prompt: "在画布上给我搭一条最简流程：一个提示词节点写上「窗台上的橘猫，午后柔光，浅景深」，再建一个图片创作节点连过去，用最合适的文生图工作流，然后直接提交生成。" },
    { title: "批量出四版", desc: "同一提示词出四个不同风格节点", art: "🎛", tint: "linear-gradient(140deg,#2a2f3a,#4a6a8f)", prompt: "用同一个主体提示词，在画布上并排建 4 个创作节点，分别对应写实、国风、电影感、插画四种风格（提示词你来改），都连到同一个提示词节点，然后一起提交。" },
    { title: "调 LoRA 风格", desc: "换 LoRA 槽位与权重再出图", art: "🧬", tint: "linear-gradient(140deg,#3a2a3e,#8f4a8a)", prompt: "先告诉我当前图片工作流里有哪些 LoRA 可用，然后给我的创作节点配一个合适的人像 LoRA（权重 0.8），再提交生成。" },
    { title: "参数调优", desc: "步数 / CFG / 采样器对比出图", art: "🎚", tint: "linear-gradient(140deg,#3a3226,#8f7a4a)", prompt: "帮我把当前图片工作流调成适合人像写真的参数（步数、CFG、采样器），说明理由，然后重新生成一张。" },
    { title: "参考图改造", desc: "把画布上的素材接到创作节点再生成", art: "🖼", tint: "linear-gradient(140deg,#2a3a3a,#4a8f8a)", prompt: "看看我画布上有没有图片素材，把它连到一个图生图的创作节点，写一段合适的提示词，然后提交生成。" },
    { title: "整理画布", desc: "把散乱的节点按依赖关系排好", art: "🧹", tint: "linear-gradient(140deg,#2a2a30,#5a6a8a)", prompt: "帮我整理一下画布，节点不要重叠，按依赖从左到右排列，然后告诉我每个节点是干什么的。" },
    { title: "高清放大", desc: "接上分块放大工作流出一张大图", art: "🔍", tint: "linear-gradient(140deg,#33302a,#8a7a5a)", prompt: "把画布上最新的那张作品，接到高清放大工作流放大 2 倍，然后提交。" },
    { title: "分镜脚本", desc: "把一句话拆成三个镜头节点", art: "🎬", tint: "linear-gradient(140deg,#2a2a3a,#7a4a8f)", prompt: "把我接下来这句话拆成三个镜头的视频创作节点，排成一排并各自写好镜头提示词：" },
  ],
  visibleSkills: [],
  sessionId: "",             // 当前会话 id（服务端会话，跟着项目走）
  sessionTitle: "",
  sessions: [],              // 当前项目的历史对话列表
  historyPicked: new Set(),  // 历史面板里勾选的会话
  historyProject: "",        // 上一次同步用的项目 id：切项目要重新拉会话
  archiveDocChars: 12000,   // 历史里单份附件最多存这么多字：本地 localStorage / 服务端各一份，太大装不下
  runPhase: "",             // 当前在干什么（显示在「思考中」旁边，用户能看出还活着）
  runStarted: 0,
  runNote: null,            // 正在跑的提示行 DOM
  runTimer: null,           // 心跳：每 500ms 刷一次耗时
  _typeTimer: null,         // 打字机定时器
  _stopTimer: null,

  /* 本地缓存的键：按项目分，换项目不会串味 */
  historyCacheKey() {
    let pid = State?.activeId || "";
    if (!pid) {
      // 首次启动时 activeId 可能还没回来：用上次记住的项目，总比读 "default" 强
      try { pid = localStorage.getItem("wwdm-project") || ""; } catch { /* 忽略 */ }
    }
    return `wwdm-agent-history:${pid || "default"}`;
  },

  /* ---------------- 初始化 ---------------- */
  init() {
    if (!$("#agentOrb")) return;
    this.orb = $("#agentOrb");
    this.layer = $("#agentLayer");
    this.panel = $("#agentPanel");
    this.body = $("#agentBody");
    this.input = $("#agentInput");
    this.visibleSkills = this.pickSkills();
    this.bindOrb();
    this.bindPanel();
    this.bindSettings();
    this.restoreLayout();
    this.restoreHistory();
    this.renderWelcome();
    this.loadConfig().then(() => this.syncServerHistory().then(() => {
      // 上次「跑到一半刷新 / 关页面」：清掉残留标记；对话末尾会显示「继续」条
      this.clearRunMark();
    }));
    // 刷新前正开着面板：等配置回来再打开，避免「记录其实在、界面却收着」
    if (localStorage.getItem("wwdm-agent-open") === "1") {
      setTimeout(() => {
        if (this.cfg?.enabled !== false) this.openPanel();
      }, 260);
    }
  },

  async loadConfig() {
    try {
      this.cfg = await API.agentConfig();
    } catch {
      this.cfg = null;
    }
    this.syncChrome();
    this.renderWelcome();
  },

  configured() {
    return !!this.cfg?.api_key;
  },

  syncChrome() {
    const tag = $("#agentModelTag");
    if (tag) tag.textContent = this.configured() ? (this.cfg.model || "未选模型") : "未接入";
    const head = $("#agentHeadModel");
    if (head) head.textContent = this.configured() ? this.cfg.model || "" : "";
    this.orb.classList.toggle("hidden", this.cfg ? this.cfg.enabled === false : false);
  },

  /* ---------------- 悬浮球：拖动 + 点击 ---------------- */
  bindOrb() {
    let start = null;
    this.orb.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const rect = this.orb.getBoundingClientRect();
      start = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
      try { this.orb.setPointerCapture(event.pointerId); } catch { /* 合成事件没有真实指针 */ }
      this.orb.classList.add("dragging");
    });
    this.orb.addEventListener("pointermove", (event) => {
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) < 4) return;
      start.moved = true;
      const size = this.orb.offsetWidth || 54;
      const left = Math.min(window.innerWidth - size - 6, Math.max(6, start.left + dx));
      const top = Math.min(window.innerHeight - size - 6, Math.max(6, start.top + dy));
      this.orb.style.left = `${left}px`;
      this.orb.style.top = `${top}px`;
      this.orb.style.right = "auto";
      this.orb.style.bottom = "auto";
    });
    const finish = () => {
      if (!start) return;
      const moved = start.moved;
      start = null;
      this.orb.classList.remove("dragging");
      if (moved) {
        const rect = this.orb.getBoundingClientRect();
        localStorage.setItem("wwdm-agent-orb", JSON.stringify({ x: Math.round(rect.left), y: Math.round(rect.top) }));
      } else {
        this.toggle();
      }
    };
    this.orb.addEventListener("pointerup", finish);
    this.orb.addEventListener("pointercancel", finish);
    window.addEventListener("resize", () => this.clampOrb());
  },

  clampOrb() {
    const rect = this.orb.getBoundingClientRect();
    const size = this.orb.offsetWidth || 54;
    if (rect.top > window.innerHeight - size || rect.left > window.innerWidth - size) {
      this.orb.style.left = `${Math.max(6, window.innerWidth - size - 24)}px`;
      this.orb.style.top = `${Math.max(6, window.innerHeight - size - 96)}px`;
      this.orb.style.right = "auto";
      this.orb.style.bottom = "auto";
    }
  },

  /* ---------------- 面板 ---------------- */
  bindPanel() {
    $("#agentClose").addEventListener("click", () => this.close());
    $("#agentNewChat")?.addEventListener("click", () => this.resetChat());
    $("#agentHistory")?.addEventListener("click", () => this.toggleHistory());
    $("#agentHistoryClose")?.addEventListener("click", () => this.closeHistory());
    $("#agentHistoryAll")?.addEventListener("click", () => this.toggleHistoryAll());
    $("#agentHistoryDelete")?.addEventListener("click", () => this.deletePickedSessions());
    // 点面板外面 / 按 Esc 收起历史列表（历史是浮层，不该挡住对话）
    document.addEventListener("pointerdown", (event) => {
      const pop = $("#agentHistoryPop");
      if (!pop || pop.hidden) return;
      if (pop.contains(event.target) || event.target.closest?.("#agentHistory")) return;
      this.closeHistory();
    }, true);
    $("#agentToggleFull").addEventListener("click", () => this.setMode(this.mode === "full" ? "dock" : "full"));
    // 同一个按钮：空闲时发送，运行中变成「停止」，点了立刻中断本轮（省 token）
    $("#agentSend").addEventListener("click", () => (this.busy ? this.stop() : this.send()));
    $("#agentInputExpand").addEventListener("click", () => this.setMode("full"));
    $("#agentAttachBtn").addEventListener("click", () => $("#agentFile").click());
    // 工具行：技能库入口 / 语音 / 模型标签
    $(".agent-tools")?.addEventListener("click", (event) => {
      const tool = event.target.closest("[data-agent-tool]");
      if (!tool) return;
      if (tool.dataset.agentTool === "skill") this.openSkills();
      if (tool.dataset.agentTool === "mic") this.toggleVoice();
    });
    // 技能选择器：点条目选中 / 点 × 取消 / 点空白收起来
    $("#agentSkillPickClose")?.addEventListener("click", () => this.closeSkillPick());
    $("#agentSkillPickList")?.addEventListener("click", (event) => {
      const option = event.target.closest("[data-skill-pick]");
      if (!option) return;
      this.pickSkill(option.dataset.skillPick || "");
    });
    $("#agentSkillActive")?.addEventListener("click", (event) => {
      if (event.target.closest("[data-skill-clear]")) this.pickSkill("");
    });
    document.addEventListener("click", (event) => {
      const pop = $("#agentSkillPick");
      if (!pop || pop.hidden) return;
      if (pop.contains(event.target) || event.target.closest?.('[data-agent-tool="skill"]')) return;
      this.closeSkillPick();
    }, true);
    $("#agentModelTag")?.addEventListener("click", () => this.openSettings());
    $("#agentFile").addEventListener("change", (event) => {
      this.addFiles([...(event.target.files || [])]);
      event.target.value = "";
    });
    // 拖文件到面板里也能加（剧本常是拖进来的）
    ["dragover", "dragenter"].forEach((type) => this.panel.addEventListener(type, (event) => {
      if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
      event.preventDefault();
      this.panel.classList.add("dropping");
    }));
    this.panel.addEventListener("dragleave", (event) => {
      if (event.target === this.panel) this.panel.classList.remove("dropping");
    });
    this.panel.addEventListener("drop", (event) => {
      const files = [...(event.dataTransfer?.files || [])];
      if (!files.length) return;
      event.preventDefault();
      this.panel.classList.remove("dropping");
      this.addFiles(files);
    });
    $("#agentInput").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.send();
      }
    });
    $("#agentInput").addEventListener("input", () => this.autosize());
    $("#agentInput").addEventListener("paste", (event) => {
      const files = [...(event.clipboardData?.files || [])]
        .filter((f) => f.type.startsWith("image/") || /^(text\/|application\/(pdf|json|msword|vnd\.openxmlformats))/.test(f.type || ""));
      if (!files.length) return;
      event.preventDefault();
      this.addFiles(files);
    });
    this.body.addEventListener("click", (event) => {
      const skill = event.target.closest("[data-skill]");
      if (skill) return this.useSkill(Number(skill.dataset.skill));
      if (event.target.closest("[data-agent-resume]")) {
        if (this.busy) return;
        this.input.value = "继续";
        this.autosize();
        return this.send();
      }
      if (event.target.closest("[data-agent-shuffle]")) {
        this.visibleSkills = this.pickSkills();
        return this.renderWelcome();
      }
      if (event.target.closest("[data-agent-setup]")) return this.openSettings();
      const copy = event.target.closest("[data-agent-copy]");
      if (copy) {
        const text = this.messages[Number(copy.dataset.agentCopy)]?.content;
        if (typeof text === "string") navigator.clipboard?.writeText(text).then(() => toast("已复制"));
      }
    });
    this.layer.addEventListener("click", (event) => {
      if (event.target === this.layer && this.mode === "full") this.setMode("dock");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!$("#agentSkillPick")?.hidden) return this.closeSkillPick();   // 先收技能浮层
      if (!$("#agentHistoryPop")?.hidden) return this.closeHistory();   // 再收历史浮层
      if (this.opened && event.target.closest("#agentPanel, #agentInput")) this.close();
    });
    this.bindResize();
  },

  bindResize() {
    const handle = $("#agentResize");
    let start = null;
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      start = { x: event.clientX, width: this.panel.offsetWidth };
      try { handle.setPointerCapture(event.pointerId); } catch { /* 合成事件没有真实指针 */ }
      document.body.style.cursor = "ew-resize";
    });
    handle.addEventListener("pointermove", (event) => {
      if (!start) return;
      const next = Math.min(760, Math.max(340, start.width - (event.clientX - start.x)));
      this.width = next;
      this.panel.style.setProperty("--agent-w", `${next}px`);
    });
    const stop = () => {
      if (!start) return;
      start = null;
      document.body.style.cursor = "";
      localStorage.setItem("wwdm-agent-width", String(this.width));
    };
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  },

  restoreLayout() {
    try {
      const pos = JSON.parse(localStorage.getItem("wwdm-agent-orb") || "null");
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        // 上次可能是在更大的窗口里拖的，直接还原会把球放到视口外（看起来就是「Agent 消失了」）
        const size = this.orb.offsetWidth || 54;
        const maxX = Math.max(6, window.innerWidth - size - 6);
        const maxY = Math.max(6, window.innerHeight - size - 6);
        const x = Math.min(maxX, Math.max(6, pos.x));
        const y = Math.min(maxY, Math.max(6, pos.y));
        this.orb.style.left = `${x}px`;
        this.orb.style.top = `${y}px`;
        this.orb.style.right = "auto";
        this.orb.style.bottom = "auto";
        if (x !== pos.x || y !== pos.y) {
          localStorage.setItem("wwdm-agent-orb", JSON.stringify({ x: Math.round(x), y: Math.round(y) }));
        }
      }
    } catch { /* 位置坏了就用默认位置 */ }
    const width = Number(localStorage.getItem("wwdm-agent-width")) || 420;
    this.width = Math.min(760, Math.max(340, width));
    this.panel.style.setProperty("--agent-w", `${this.width}px`);
  },

  toggle() {
    if (this.opened) this.close();
    else this.openPanel();
  },

  openPanel() {
    this.opened = true;
    try { localStorage.setItem("wwdm-agent-open", "1"); } catch { /* 忽略 */ }
    this.orb.classList.add("away");
    this.layer.hidden = false;
    requestAnimationFrame(() => this.layer.classList.add("open"));
    if (!this.messages.length) this.renderWelcome();
    // 每次打开都对一次会话：切过项目、或在别处改过历史，这里跟服务端对齐
    this.syncServerHistory();
    setTimeout(() => this.input.focus(), 260);
  },

  close() {
    try { localStorage.removeItem("wwdm-agent-open"); } catch { /* 忽略 */ }
    this.stopVoice();
    try { window.speechSynthesis?.cancel(); } catch { /* 忽略 */ }
    this.opened = false;
    this.orb.classList.remove("away");
    this.layer.classList.remove("open");
    this.setMode("dock", true);
    setTimeout(() => {
      if (!this.opened) this.layer.hidden = true;
    }, 260);
  },

  setMode(mode, silent = false) {
    this.mode = mode;
    this.layer.dataset.mode = mode;
    $("#agentToggleFull")?.classList.toggle("active", mode === "full");
    if (!silent && mode === "full") setTimeout(() => this.input.focus(), 200);
  },

  /* ---------------- 技能选择器：点 Skills 选一个技能，下一句就按它执行 ---------------- */
  activeSkill: null,       // {id, name}：发消息时会在正文前带一句「用技能 X」
  skillCache: null,        // 技能列表缓存（点开时按需刷新）

  async openSkills() {
    const pop = $("#agentSkillPick");
    if (!pop) return;
    if (!pop.hidden) return this.closeSkillPick();
    pop.hidden = false;
    $(".agent-skill-btn")?.classList.add("active");
    await this.loadSkillList();
  },

  closeSkillPick() {
    const pop = $("#agentSkillPick");
    if (pop) pop.hidden = true;
    $(".agent-skill-btn")?.classList.remove("active");
  },

  async loadSkillList() {
    const list = $("#agentSkillPickList");
    const count = $("#agentSkillPickCount");
    if (!list) return;
    if (!this.skillCache) list.innerHTML = `<div class="agent-skill-pick-empty">正在读取技能…</div>`;
    try {
      const data = await API.listSkills();
      this.skillCache = (data.skills || []).filter((item) => item.enabled !== false);
    } catch (error) {
      list.innerHTML = `<div class="agent-skill-pick-empty">读取技能失败：${escapeHtml(error.message)}</div>`;
      return;
    }
    const rows = this.skillCache;
    if (count) count.textContent = rows.length ? `${rows.length} 个可用` : "";
    if (!rows.length) {
      list.innerHTML = `<div class="agent-skill-pick-empty">
        还没有启用中的技能。到 <b>设置 → 技能</b> 里导入，或直接跟我说「给我装一个 XX 技能」。
      </div>`;
      return;
    }
    const masters = rows.filter((item) => !item.parent);
    const byId = new Map(rows.map((item) => [item.id, item]));
    // 已选的技能排在最前，省得每次翻
    const current = this.activeSkill?.id;
    const card = (item, isChild = false) => {
      const on = current === item.id;
      const kids = (item.children || []).filter((id) => byId.has(id));
      return `
        <div class="agent-skill-opt ${isChild ? "child" : ""} ${on ? "on" : ""}" data-skill-pick="${escapeHtml(item.id)}">
          <div class="agent-skill-opt-main">
            <b>${escapeHtml(item.name || item.id)}${item.version ? ` <em>v${escapeHtml(item.version)}</em>` : ""}</b>
            <span>${escapeHtml(item.summary || "（没有描述）")}</span>
          </div>
          ${kids.length ? `<em class="agent-skill-opt-kit">套件</em>` : ""}
          <svg class="tiny"><use href="#i-chevron"/></svg>
        </div>
        ${kids.map((id) => card(byId.get(id), true)).join("")}`;
    };
    const ordered = [
      ...masters.filter((item) => item.id === current),
      ...masters.filter((item) => item.id !== current),
    ];
    list.innerHTML = `
      <div class="agent-skill-opt auto ${current ? "" : "on"}" data-skill-pick="">
        <div class="agent-skill-opt-main">
          <b>自动判断</b><span>不指定技能，由薇薇按你的需求自己决定查哪份手册</span>
        </div>
        <svg class="tiny"><use href="#i-check"/></svg>
      </div>
      ${ordered.map((item) => card(item)).join("")}`;
  },

  pickSkill(id) {
    if (!id) {
      this.activeSkill = null;
    } else {
      const found = (this.skillCache || []).find((item) => item.id === id);
      this.activeSkill = { id, name: found?.name || id };
    }
    this.renderSkillChip();
    this.closeSkillPick();
    this.input?.focus();
  },

  /* 指定技能时插在正文最前面的那句话（也用于气泡里把它藏掉） */
  skillDirective(skill) {
    return `【用技能 ${skill.id}】本次先 read_skill 读它，按它的流程和细则执行；缺细则再 read_skill_file。`;
  },

  renderSkillChip() {
    const box = $("#agentSkillActive");
    if (!box) return;
    const skill = this.activeSkill;
    if (!skill) {
      box.hidden = true;
      box.innerHTML = "";
      $(".agent-skill-btn")?.classList.remove("picked");
      return;
    }
    box.hidden = false;
    box.innerHTML = `
      <span class="agent-skill-chip" title="发送时会让薇薇先读这个技能再执行">
        ${icon("sparkle", "tiny")}<b>${escapeHtml(skill.name)}</b>
        <button type="button" data-skill-clear title="取消指定技能"><svg><use href="#i-close"/></svg></button>
      </span>`;
    $(".agent-skill-btn")?.classList.add("picked");
  },

  /* ---------------- 语音对话 ---------------- */
  voiceActive: false,

  voiceSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  },

  toggleVoice() {
    if (this.voiceActive) return this.stopVoice();
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      return Dialog.warn({
        title: "这个浏览器不支持语音输入",
        message: "建议用 Edge 或 Chrome。也可以直接把想说的打出来。",
      });
    }
    if (this.busy) return toast("等这次回复结束再说话", true);

    const rec = new Recognition();
    rec.lang = "zh-CN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    const base = this.input.value.trim();
    let finalText = "";
    let failed = "";

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      this.input.value = `${base}${base && (finalText || interim) ? " " : ""}${finalText}${interim}`.trim();
      this.autosize();
      this.scrollToEnd();
    };
    rec.onerror = (event) => {
      failed = {
        "not-allowed": "没有麦克风权限，请在浏览器地址栏允许后重试",
        "service-not-allowed": "系统没有开放语音服务",
        "no-speech": "没听清，再说一次？",
        network: "语音识别需要联网（浏览器自带服务）",
        aborted: "",
      }[event.error] || `语音识别出错：${event.error}`;
    };
    rec.onend = () => {
      this.stopVoice();
      if (failed) {
        if (failed) toast(failed, true);
        return;
      }
      if (this.input.value.trim()) this.send();
    };

    try {
      rec.start();
    } catch (error) {
      return toast(`麦克风启动失败：${error.message}`, true);
    }
    this.voiceRec = rec;
    this.voiceActive = true;
    this.orb.classList.add("thinking");
    const btn = $(".agent-mic");
    btn?.classList.add("listening");
    btn?.setAttribute("title", "正在听…再点一下结束");
    $(".agent-input")?.classList.add("listening");
    $("#agentInput")?.setAttribute("placeholder", "我在听，说吧…");
  },

  stopVoice() {
    this.voiceActive = false;
    try { this.voiceRec?.stop(); } catch { /* 已经停了 */ }
    this.voiceRec = null;
    this.orb.classList.remove("thinking");
    const btn = $(".agent-mic");
    btn?.classList.remove("listening");
    btn?.setAttribute("title", "语音输入（点一下开始说话）");
    $(".agent-input")?.classList.remove("listening");
    $("#agentInput")?.setAttribute("placeholder", "描述你想创作的内容…");
  },

  /* 回复朗读（语音对话模式，默认关） */
  speak(text) {
    if (localStorage.getItem("wwdm-agent-voice-reply") !== "1") return;
    if (!window.speechSynthesis || !text) return;
    const clean = String(text)
      .replace(/```[\s\S]*?```/g, "代码块")
      .replace(/[#*`>_-]/g, "")
      .replace(/\n+/g, "。")
      .slice(0, 320);
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = "zh-CN";
      utter.rate = 1.05;
      speechSynthesis.speak(utter);
    } catch { /* 浏览器不支持就静默 */ }
  },

  openSettings(section = "agent") {
    this.close();
    $("#settingsBtn")?.click();
    setTimeout(() => {
      $$("#settingsMenu button").forEach((btn) => {
        if (btn.dataset.section === section) btn.click();
      });
    }, 120);
  },

  /* ---------------- 欢迎态 ---------------- */
  pickSkills() {
    const pool = [...this.skills];
    const picked = [];
    while (picked.length < 4 && pool.length) {
      picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    return picked;
  },

  renderWelcome() {
    if (this.messages.length) return;
    const ready = this.configured();
    this.body.classList.add("is-welcome");
    this.body.innerHTML = `
      <div class="agent-hello">
        <div class="agent-greet">Hi，我是薇薇</div>
        <h2>今天想画点什么？</h2>
        <div class="agent-skill-head">专业技能 <span class="agent-new">NEW</span></div>
        <div class="agent-skills">
          ${this.visibleSkills.map((skill, index) => `
            <button class="agent-skill" data-skill="${index}">
              <span class="agent-skill-art" style="background:${skill.tint}">${skill.art}</span>
              <b>${escapeHtml(skill.title)}</b>
              <em>${escapeHtml(skill.desc)}</em>
            </button>`).join("")}
        </div>
        <div class="agent-skill-more">
          <button data-agent-shuffle>${icon("rotate")}换一批</button>
        </div>
        ${ready ? "" : `<div class="agent-setup-tip">
          还没接入模型。到 <b>设置 → AI Agent</b> 填接口地址和 API Key 就能开始对话。
          <br><button data-agent-setup>去配置</button>
        </div>`}
        <p class="agent-cap">接入后我可以直接操作画布：建提示词节点、建创作节点、连线、挑工作流、
        配 LoRA 与步数 CFG、提交生成。${ready ? "" : ""}</p>
      </div>`;
  },

  useSkill(index) {
    const skill = this.visibleSkills[index];
    if (!skill) return;
    this.input.value = skill.prompt;
    this.autosize();
    this.input.focus();
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
  },

  autosize() {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(168, Math.max(42, this.input.scrollHeight))}px`;
  },

  /* ---------------- 图片附件 ---------------- */
  async addImages(files) {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    for (const file of images.slice(0, 4)) {
      if (file.size > 6 * 1024 * 1024) {
        toast("图片超过 6MB，先压缩一下", true);
        continue;
      }
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      }).catch(() => "");
      // 同时留一份原始 File：发送时要传上服务器、落到画布素材节点
      if (url) this.pendingImages.push({ url, file, name: file.name || "上传图片" });
    }
    this.renderAttachments();
  },

  /* ---------------- 附件：图片 + 文档 ---------------- */
  async addFiles(files) {
    const images = files.filter((file) => (file.type || "").startsWith("image/"));
    const docs = files.filter((file) => !(file.type || "").startsWith("image/"));
    if (images.length) await this.addImages(images);
    if (docs.length) await this.addDocs(docs);
  },

  /* 文档：交给后端抽文本（txt/md/docx/pdf/csv/json…），文字随消息一起发给模型 */
  async addDocs(files) {
    for (const file of files.slice(0, 3)) {
      if (file.size > 20 * 1024 * 1024) {
        toast(`${file.name} 超过 20MB，先精简一下`, true);
        continue;
      }
      const chip = this.appendDocChip(file.name);
      try {
        const doc = await API.agentExtract(file);
        if (this.pendingDocs.some((item) => item.name === doc.name && item.chars === doc.chars)) {
          chip?.remove();
          toast(`「${doc.name}」已经加过了`);
          continue;
        }
        this.pendingDocs.push({
          name: doc.name, chars: doc.chars, text: doc.text, note: doc.note, kind: doc.kind,
        });
        if (doc.note) toast(doc.note);
      } catch (error) {
        chip?.remove();
        toast(`${file.name}：${error.message}`, true);
      } finally {
        chip?.remove();
        this.renderAttachments();
      }
    }
  },

  /* 解析期间的占位条，避免用户以为没反应 */
  appendDocChip(name) {
    const box = $("#agentAttach");
    box.hidden = false;
    const chip = document.createElement("span");
    chip.className = "doc-chip loading";
    chip.innerHTML = `${icon("file-plus", "tiny")}<b>${escapeHtml(name)}</b><em>解析中…</em>`;
    box.appendChild(chip);
    return chip;
  },

  renderAttachments() {
    const box = $("#agentAttach");
    const total = this.pendingImages.length + this.pendingDocs.length;
    box.hidden = !total;
    if (!total) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML = [
      ...this.pendingDocs.map((doc, index) => `
        <span class="doc-chip" title="${escapeHtml(doc.name)}">
          ${icon("file-plus", "tiny")}
          <b>${escapeHtml(doc.name)}</b>
          <em>${this.sizeLabel(doc.chars)}字</em>
          <button data-drop-doc="${index}" title="移除">${icon("close")}</button>
        </span>`),
      ...this.pendingImages.map((item, index) => `
        <span class="thumb" title="${escapeHtml(item.name || "")}">
          <img src="${item.url}" alt="">
          <button data-drop-image="${index}" title="移除">${icon("close")}</button>
        </span>`),
    ].join("");
    $$("[data-drop-doc]", box).forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pendingDocs.splice(Number(btn.dataset.dropDoc), 1);
        this.renderAttachments();
      });
    });
    $$("[data-drop-image]", box).forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pendingImages.splice(Number(btn.dataset.dropImage), 1);
        this.renderAttachments();
      });
    });
  },

  sizeLabel(chars) {
    const n = Number(chars) || 0;
    return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  },

  /* 拼给模型的一整段文字：正文 + 各附件全文（用醒目标记括起来） */
  composeWithDocs(text, docs) {
    if (!docs.length) return text;
    const blocks = docs.map((doc) =>
      `【附件：${doc.name}（${doc.chars} 字）】\n<<<\n${doc.text}\n>>>`);
    return `${text}\n\n${blocks.join("\n\n")}`;
  },

  /* 气泡里不要把整份剧本铺出来：只显示正文 + 附件名 */
  splitAttachments(text) {
    const raw = typeof text === "string" ? text : String(text?.find?.((p) => p.type === "text")?.text || "");
    const marks = ["\n\n【附件：", "\n\n【我上传的图片（"].map((mark) => raw.indexOf(mark)).filter((at) => at >= 0);
    if (!marks.length) return { body: raw, docs: [] };
    const at = Math.min(...marks);
    const docs = [...raw.matchAll(/【附件：(.+?)（(\d+) 字）】/g)].map((m) => ({ name: m[1], chars: Number(m[2]) }));
    return { body: raw.slice(0, at), docs };
  },

  /* 上传的图片：传进 ComfyUI input → 在画布上摆成素材节点，返回给模型看的节点清单 */
  async uploadImagesToCanvas(images) {
    const notes = [];
    // AgentTools 是顶格 const（不在 window 上），两种都试一下
    const tools = window.AgentTools || (typeof AgentTools !== "undefined" ? AgentTools : null);
    const canPlace = typeof tools?.create_asset_node === "function";
    for (const item of images) {
      const label = item.name || "上传图片";
      try {
        if (!item.file) throw new Error("文件已失效，请重新拖一次");
        const res = await API.uploadReferences([item.file], State.activeId);
        const prepared = (res?.items || [])[0];
        if (!prepared?.name) throw new Error(res?.error || "服务器没返回文件名");
        const source = prepared.source || "input";
        const url = API.comfyFileUrl(source, prepared.name);
        if (!canPlace) {
          // 画布工具没就绪也要把图传上去：把地址交给模型，让它自己 create_asset_node
          notes.push(`- 「${label}」已上传但没自动摆上画布，地址：${url}（用 create_asset_node 摆上去）`);
          continue;
        }
        const node = await tools.create_asset_node({ url, source, name: prepared.origin || label });
        if (node?.ok && node.node_id) {
          notes.push(`- ${node.node_id}「${node.name || label}」${node.reused ? "（复用画布上已有的同图节点）" : ""}`);
          toast(`「${label}」已放到画布`);
        } else {
          notes.push(`- 「${label}」已上传但没落到画布：${node?.error || "未知原因"}，地址：${url}`);
          toast(`「${label}」没落到画布：${node?.error || "未知原因"}`, true);
        }
      } catch (error) {
        const reason = String(error?.message || error);
        notes.push(`- 「${label}」上传失败：${reason}`);
        toast(`「${label}」上传失败：${reason}`, true);
      }
    }
    return notes;
  },

  /* ---------------- 对话 ---------------- */
  async send() {
    const text = this.input.value.trim();
    // 正在等用户点选：这句话就是答案，不另起一轮
    if (text && AgentTools?.answerPending?.(text)) {
      this.input.value = "";
      this.autosize();
      return;
    }
    if (this.busy) return;
    if (!text && !this.pendingImages.length && !this.pendingDocs.length) return;
    if (!this.configured()) {
      return Dialog.warn({
        title: "还没接入模型",
        message: "先到 设置 → AI Agent 填好接口地址、API Key 和模型，再回来对话。",
      });
    }
    const images = [...this.pendingImages];
    const docs = [...this.pendingDocs];
    const fallback = docs.length
      ? "我上传了文档，先通读，再按我接下来说的要求处理。"
      : "看看这些图，给我一些创作建议。";
    let merged = this.composeWithDocs(text || fallback, docs);
    // 用户在 Skills 里指定了技能：在正文最前面加一句明确的执行要求。
    // 这样既不用改接口，模型也一定看得见（气泡里会把这一行藏起来，不脏眼睛）。
    if (this.activeSkill?.id) {
      merged = `${this.skillDirective(this.activeSkill)}\n\n${merged}`;
    }
    // 图片先传上服务器再落到画布：模型拿到节点 id 才能把这些图当参考图/素材用
    if (images.length) {
      const notes = await this.uploadImagesToCanvas(images);
      if (notes.length) {
        merged += `\n\n【我上传的图片（已经放到画布上了，直接用节点 id）】\n${notes.join("\n")}`;
      }
    }
    const content = images.length
      ? [{ type: "text", text: merged },
         ...images.map((item) => ({ type: "image_url", image_url: { url: item.url } }))]
      : merged;

    this.messages.push({ role: "user", content });
    this.input.value = "";
    this.pendingImages = [];
    this.pendingDocs = [];
    this.renderAttachments();
    this.autosize();
    // 先置 busy 再渲染：否则「最后一条是用户消息」会被当成待续，闪一下「继续」条
    this.busy = true;
    this.stopping = false;
    this.awaitingResume = false;
    this.renderMessages();
    // 先把「我发了什么」存下来：模型还没回就刷新 / 被中断时，至少不会连提问都丢
    this.saveHistory();
    // 运行时标记：刷新后靠它判断「上一轮被打断了」，并给出继续入口
    this.beginRun(text || merged);

    this.orb.classList.add("thinking");
    this.setRunning(true);
    const bubble = this.appendPending();
    this.runBubble = bubble;
    try {
      const result = await this.runAgentLoop();
      let reply = result.reply || "";
      // 有步骤失败就明说一句，别让用户对着「已完成」的清单猜哪里出错了
      if (this._runFail) {
        reply += `\n\n> 本轮有 ${this._runFail} 步失败：点上面「失败·…」那一行能展开看原始报错和修复建议。`;
      }
      this.messages.push({ role: "assistant", content: reply });
      this.typewrite(this.currentBubble(bubble), reply);
      this.speak(result.reply);
      if (result.model) $("#agentHeadModel").textContent = result.model;
      this.saveHistory();
    } catch (error) {
      const target = this.currentBubble(bubble);
      if (error?.aborted || this.stopping) {
        // 中断不是失败：已经做过的步骤都保留，只把这一轮停掉
        target.innerHTML = `<p class="agent-aborted">已停止这一轮。已完成的画布操作和作品都在，随时可以继续。</p>`;
        this.saveHistory();
      } else {
        const reason = String(error?.message || error || "未知错误").trim() || "未知错误";
        target.innerHTML = `<p class="agent-fail"><strong>这一轮没跑完</strong>：${escapeHtml(reason)}</p>`
          + `<p class="agent-fail-hint">已经做过的画布操作和作品都保留着。可以直接再发一次，或换个小一点的模型；`
          + `上面的步骤点一下能看完整报错。本轮按原文记进对话历史。</p>`;
        // 别 pop：失败时只 push 过用户消息，pop 会把「刚上传的剧本 + 提问」一起删掉
        this.persistHistory();
      }
    } finally {
      this.busy = false;
      this.stopping = false;
      this.chatAbort = null;
      this.endRun();
      this.orb.classList.remove("thinking");
      this.setRunning(false);
      // 兜底：这一步期间对话区万一被别处重建（切视图 / 会话同步 / 刷新恢复），
      // 气泡就脱离 DOM 了，回复写进去也看不见。发现对不上就按消息重画一遍。
      this.syncDom(bubble);
    }
  },

  /* 发送按钮的两副面孔：空闲=发送，运行中=停止 */
  setRunning(on) {
    const btn = $("#agentSend");
    if (!btn) return;
    btn.classList.toggle("stopping", !!on);
    btn.disabled = false;   // 运行中也要可点：这一下就是「停止」
    btn.title = on ? "停止（中断这一轮，保 token；已完成的步骤保留）" : "发送";
    btn.querySelector("use")?.setAttribute("href", on ? "#i-stop" : "#i-send");
  },

  /* 用户点停止：掐掉在飞的请求 + 让工具循环立刻收手 + 界面立刻给出反馈 */
  stop() {
    if (!this.busy) {
      // 没有在跑请求，但回复还在逐字打：点一下直接出全文
      if (this._typeFinish) { this._typeFinish(); return; }
      return;
    }
    this.stopping = true;
    this.setPhase("正在停止");
    try { this.chatAbort?.abort(); } catch { /* 已经结束就无所谓 */ }
    window.AgentTools?.abort?.();
    const btn = $("#agentSend");
    if (btn) {
      btn.classList.add("stopping");
      btn.title = "正在停止…";
    }
    this.appendStep("已请求停止，正在收尾…");
    toast("已中断本轮", true);
    // 工具可能正在收尾（比如 ffmpeg 拼接），最多几秒；超时就告诉用户在等什么，别让他以为卡死
    clearTimeout(this._stopTimer);
    this._stopTimer = setTimeout(() => {
      if (this.busy) this.setPhase("等工具收尾（最多几秒）");
    }, 4000);
  },

  /* ---------------- 运行态：心跳 / 超时 / 断线恢复 ---------------- */
  runKey() {
    return "wwdm-agent-run";
  },

  beginRun(promptText = "") {
    this.runStarted = Date.now();
    this.runPhase = "模型思考中";
    try {
      localStorage.setItem(this.runKey(), JSON.stringify({
        pid: State?.activeId || "",
        session: this.sessionId || "",
        at: this.runStarted,
        prompt: String(promptText || "").slice(0, 200),
      }));
    } catch { /* 隐私模式写不进去不影响对话 */ }
    this.startHeartbeat();
  },

  endRun() {
    this.stopHeartbeat();
    clearTimeout(this._stopTimer);
    this.runPhase = "";
    this.runNote = null;
    this.runBubble = null;
    try { localStorage.removeItem(this.runKey()); } catch { /* 忽略 */ }
  },

  startHeartbeat() {
    this.stopHeartbeat();
    this.runTimer = setInterval(() => {
      // 对话区被别处重建过（切视图 / 会话同步等）：把运行中的气泡补回来，别让用户看着空白
      if (this.busy && (!this.runNote || !this.runNote.isConnected)) this.rebuildRunningView();
      this.paintRunNote();
    }, 500);
    this.paintRunNote();
  },

  /* 运行中被重建：按消息重画，再挂一个新的「思考中」气泡 */
  rebuildRunningView() {
    if (!this.busy) return;
    this.renderMessages();
    this.runBubble = this.appendPending();
  },

  stopHeartbeat() {
    if (this.runTimer) clearInterval(this.runTimer);
    this.runTimer = null;
  },

  setPhase(text) {
    this.runPhase = text || "处理中";
    this.paintRunNote();
  },

  /* 「思考中 · 32s」：模型一轮要 30 秒以上是常态，没有这个用户会以为断线了 */
  paintRunNote() {
    const note = this.runNote;
    if (!note || !note.isConnected) return;
    const sec = Math.round((Date.now() - (this.runStarted || Date.now())) / 1000);
    const slow = sec >= 90 ? " · 响应较慢，可点右下角停止" : "";
    note.textContent = `${this.runPhase || "处理中"} · ${sec}s${slow}`;
  },

  /* 对话区是否还是「这一轮」的 DOM：气泡被重建过就按消息重画 */
  syncDom(bubble) {
    if (!this.opened) return;
    const rendered = this.body.querySelectorAll(".agent-msg").length;
    let lost = !bubble || !bubble.isConnected || rendered !== this.messages.length;
    // 数字对得上也可能「气泡在、内容空」（被清空过）：最后一条助手消息必须有字
    if (!lost) {
      const tail = this.messages[this.messages.length - 1];
      if (tail?.role === "assistant" && tail.content) {
        const bubbles = this.body.querySelectorAll(".agent-msg:not(.user) .agent-bubble");
        const lastBubble = bubbles[bubbles.length - 1];
        const text = (lastBubble?.innerText || "").trim();
        if (text.length < 2) lost = true;
      }
    }
    if (lost) this.renderMessages();
  },

  /* 当前有效的气泡：中途被重建过就用新挂的那个 */
  currentBubble(fallback) {
    if (this.runBubble && this.runBubble.isConnected) return this.runBubble;
    return fallback;
  },

  /* 刷新/关页面会把正在飞的模型请求掐掉。这里只清理残留标记；
     真正给用户的说明放在对话末尾的「继续」条里（不进历史，避免每刷新一次多一条）。 */
  clearRunMark() {
    try { localStorage.removeItem(this.runKey()); } catch { /* 忽略 */ }
  },

  /* 是否启用画布工具（设置里可以关掉） */
  toolsEnabled() {
    return !!this.cfg && this.cfg.allow_canvas !== false && typeof AgentTools !== "undefined";
  },

  /* 多轮工具循环：模型要工具 → 本地执行 → 结果回传 → 继续，直到它给出最终回答 */
  async runAgentLoop() {
    const convo = this.contextMessages();
    const tools = this.toolsEnabled() ? AgentTools.declare() : undefined;
    const limit = this.roundLimit();
    const batches = this.autoBatches();
    this._runFail = 0;
    let model = "";
    let rounds = 0;
    // 只读工具重复调用没有意义（模型想二刷同一份细则时纯浪费轮次），第二次起直接告诉它别再读
    const readOnly = new Set(["list_skills", "read_skill", "read_skill_file"]);
    const seen = new Map();
    window.AgentTools?.resume?.();
    for (let batch = 0; batch < batches; batch += 1) {
      if (batch) {
        // 上一批用满了：接着做，不要停下来等用户说继续
        this.setPhase(`续跑第 ${batch + 1} 批 · 已跑 ${rounds} 轮`);
        convo.push({
          role: "user",
          content: "[系统] 上一批工具调用轮次用满了，现在自动续跑。继续把剩下该做的做完"
            + "（建节点 / 提交 / 等待出结果 / 合成），不要问我、不要重复已经完成的步骤，"
            + "全部做完再一次性总结。",
        });
      }
      for (let round = 0; round < limit; round += 1) {
      rounds += 1;
      if (this.stopping) throw this.abortError();
      this.setPhase(rounds > 1 ? `第 ${rounds} 轮 · 模型思考中` : "模型思考中");
      let res;
      try {
        res = await this.chatOnce(convo, tools);
      } catch (error) {
        if (this.stopping || error?.aborted) throw this.abortError();
        // 第一轮就没连上：直接把错误抛给用户看
        if (!rounds) throw error;
        // 做到一半模型接口断了：别整轮报废，把已完成的步骤列清楚
        return { reply: this.partialSummary(error), model, interrupted: true };
      }
      model = res.model || model;
      const calls = res.tool_calls || [];
      if (!calls.length) return { reply: res.reply || "（没有内容）", model, rounds };
      convo.push({ role: "assistant", content: res.reply || "", tool_calls: calls });
      for (const call of calls) {
        if (this.stopping) throw this.abortError();
        const name = call.function?.name || "";
        const args = this.parseArgs(call.function?.arguments);
        this.setPhase(this.toolLabel(name).replace(/^正在/, ""));
        const row = this.appendStep(`正在${this.toolLabel(name)}${this.stepHint(name, args)}…`, "busy");
        const key = `${name}:${JSON.stringify(args)}`;
        const times = seen.get(key) || 0;
        seen.set(key, times + 1);
        let result;
        if (times > 0 && readOnly.has(name)) {
          result = { ok: true, repeated: true,
            note: "同一个工具同样的参数刚调用过，内容就是上一条结果，不要重复读；换 skill_id / path，或直接按已读到的内容给结论。" };
        } else {
          result = await AgentTools.run(name, args);
        }
        if (this.stopping) throw this.abortError();
        this.finishStep(row, name, result, args);
        if (result?.ok === false) this._runFail = (this._runFail || 0) + 1;
        // 技能正文上万字、画布现场带 28 个工作流，3500/4000 都会砍半，模型只能再查一遍；按工具分档
        const budget = name.startsWith("read_skill") ? 11000
          : (name === "get_workspace" || name === "get_workflow_params") ? 9000
            : 4000;
        convo.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result).slice(0, budget),
        });
      }
      }
    }
    // 用满轮次（含自动续跑）：带着已有材料收个尾，而不是甩一句「到上限了」把用户晾着
    return { reply: await this.wrapUp(convo, rounds), model, finished: true };
  },

  /* 单次模型往返：带看门狗（模型不回就自己断，别干等）+ 一次自动重试（网关抖一下就重连，
     不让整轮任务因为一次超时直接死掉）。 */
  async chatOnce(convo, tools) {
    const LIMIT = 150000;   // 后端请求超时 180s，前端早点放手，避免白等；超时再试 2 次
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (this.stopping) throw this.abortError();
      const ctrl = new AbortController();
      this.chatAbort = ctrl;
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        try { ctrl.abort(); } catch { /* 已经结束 */ }
      }, LIMIT);
      try {
        return await API.agentChat(convo, tools, { signal: ctrl.signal });
      } catch (error) {
        if (this.stopping) throw this.abortError();
        lastError = error;
        // 超时/断网这类，报错原文（AbortError / Failed to fetch）用户看不懂，换成能行动的说明
        const raw = String(error?.message || error || "");
        const readable = timedOut
          ? `模型 ${Math.round(LIMIT / 1000)} 秒没有响应（多半是排队或网络断了）`
          : /Failed to fetch|NetworkError|load failed/i.test(raw)
            ? "连不上模型接口（网络断开 / 代理不通 / 接口地址写错）"
            : raw || "模型没有返回内容";
        lastError = new Error(readable);
        // 配置类错误（Key 无效 / 余额 / 模型名错）重试没意义，直接报
        const fatal = /返回 (401|402|403|404)/.test(raw);
        if (attempt === 2 || fatal) throw lastError;
        this.setPhase(`${readable}，自动重试 1 次`);
        await new Promise((resolve) => setTimeout(resolve, 1200));
      } finally {
        clearTimeout(timer);
        this.chatAbort = null;
      }
    }
    throw lastError || new Error("模型没有响应");
  },

  /* 中断信号：跟网络失败区分开，上层按「已停止」处理而不是报错 */
  abortError() {
    const error = new Error("已停止");
    error.aborted = true;
    return error;
  },

  /* 工具轮次用尽后的收尾：不再给工具，让模型把已完成的讲清楚 */
  /* 模型接口中途断开时的兜底汇报：把已经做完的步骤读出来，别让用户对着一屏「卡住」 */
  partialSummary(error) {
    const rows = [...(this.body?.querySelectorAll(".agent-step") || [])]
      .map((row) => (row.querySelector(".label")?.textContent || "").trim())
      .filter((text) => text.startsWith("已完成") || text.startsWith("失败"))
      .slice(-14);
    const done = rows.filter((text) => text.startsWith("已完成"));
    const failed = rows.filter((text) => text.startsWith("失败"));
    const reason = String(error?.message || error || "未知原因");
    const lines = [
      `模型接口中途断了：${reason}`,
      "",
      done.length ? `已经完成的步骤（${done.length} 步，画布上的节点都在）：` : "还没做完任何一步。",
      ...done.map((text) => `- ${text}`),
    ];
    if (failed.length) {
      lines.push("", `其中 ${failed.length} 步失败：`, ...failed.map((text) => `- ${text}`));
    }
    lines.push("", "直接说「继续」我接着往下做，不用重新描述需求。");
    return lines.join("\n");
  },

  async wrapUp(convo, limit) {
    const nudge = `[系统提示] 本轮工具调用已达 ${limit} 次上限，无法再调工具。`
      + "请基于上面已经拿到的信息直接给出最终答复：先说已完成的部分和产出（文件/节点/参数），"
      + "再说还差什么、下一步建议，最后一行注明「要继续做就说继续」。";
    try {
      this.setPhase("整理结论");
      const res = await this.chatOnce([...convo.slice(-30), { role: "user", content: nudge }], undefined);
      const text = (res.reply || "").trim();
      if (text) return text;
    } catch (error) {
      if (error?.aborted || this.stopping) throw this.abortError();
      /* 收尾也失败就退回静态说明，至少不吞掉已完成的步骤 */
    }
    return `工具调用用满了 ${limit} 轮，先停在这里。上面每一步的结果都还在，要继续就说「继续」。`;
  },

  /* 工具轮次上限：设置里可改（4–40），默认 12 轮够读技能 + 查现场 + 落画布 */
  roundLimit() {
    const raw = Number(this.cfg?.max_rounds);
    if (!Number.isFinite(raw)) return 24;
    return Math.max(4, Math.min(80, Math.round(raw)));
  },

  /* 每批轮次用完后自动续跑几批：长流程（做短剧/批量出图）不该在半路停住 */
  autoBatches() {
    const raw = Number(this.cfg?.auto_batches);
    if (!Number.isFinite(raw)) return 2;
    return Math.max(1, Math.min(4, Math.round(raw)));
  },

  parseArgs(raw) {
    if (!raw) return {};
    if (typeof raw === "object") return raw;
    try { return JSON.parse(raw); } catch { return {}; }
  },

  toolLabel(name) {
    return {
      get_workspace: "查看画布现场",
      get_workflow_params: "读取工作流参数",
      set_workflow_params: "调整工作流参数",
      set_lora: "配置 LoRA",
      create_prompt_node: "创建提示词节点",
      create_gen_node: "创建创作节点",
      connect_nodes: "连接节点",
      update_node: "修改节点",
      submit_generation: "提交生成",
      arrange_canvas: "整理画布",
      list_skills: "查看技能库",
      read_skill: "查阅技能说明",
      read_skill_file: "查阅技能细则",
      optimize_prompt: "润色提示词",
      install_skill: "安装技能",
      uninstall_skill: "卸载技能",
      enable_skill: "启停技能",
      write_skill: "编写技能",
      ask_user: "等你选一下",
      wait_tasks: "等待出图/出片",
      attach_media: "挂参考素材",
      get_recent_works: "翻作品库",
      compose_video: "拼接成片",
      list_workflows: "查看工作流",
      arrange_canvas: "整理画布",
      delete_node: "删除节点",
      duplicate_node: "复制节点",
      run_prompt: "运行提示词",
    }[name] || `执行 ${name}`;
  },

  appendStep(text, state = "") {
    const row = document.createElement("div");
    row.className = `agent-step ${state}`.trim();
    row.innerHTML = `<span class="dot"></span><span class="label">${escapeHtml(text)}</span>`;
    this.body.appendChild(row);
    this.scrollToEnd();
    return row;
  },

  finishStep(row, name, result, args) {
    const ok = result?.ok !== false;
    row.classList.remove("busy");
    row.classList.add(ok ? "ok" : "error");
    const label = row.querySelector(".label");
    if (!label) return;
    const hint = this.stepHint(name, args || {});
    const detail = this.stepDetail(name, result);
    if (!ok) {
      const reason = String(result?.error || result?.note || "失败").replace(/\s+/g, " ").slice(0, 120);
      label.textContent = `失败·${this.toolLabel(name)}${hint}：${reason}`;
    } else {
      label.textContent = `已完成·${this.toolLabel(name)}${hint}${detail}`;
    }
    // 每次调用的完整返回都能点开看（失败时含原始报错与修复建议），不再只留一行小字
    this.attachStepOutput(row, { tool: name, args: args || {}, result });
  },

  /* 执行中的一句话：让用户看到这次到底在读哪个技能 / 哪个工作流 / 几个任务 */
  stepHint(name, args) {
    const a = args || {};
    const cut = (text, n) => {
      const str = String(text || "").replace(/\s+/g, " ").trim();
      return str.length > n ? `${str.slice(0, n)}…` : str;
    };
    if (name === "read_skill") return a.skill_id ? `《${cut(a.skill_id, 30)}》` : "";
    if (name === "read_skill_file") {
      const target = a.path || (a.skill_id ? a.skill_id : "");
      return target ? `《${cut(target, 34)}》` : "";
    }
    if (name === "get_workspace") return a.keyword ? `（筛选：${cut(a.keyword, 14)}）` : "";
    if (name === "get_workflow_params" || name === "set_workflow_params") return a.workflow_id ? `（${cut(a.workflow_id, 28)}）` : "";
    if (name === "create_gen_node") return a.name ? `（${cut(a.name, 18)}）` : (a.workflow_id ? `（${cut(a.workflow_id, 24)}）` : "");
    if (name === "create_prompt_node") return a.title ? `（${cut(a.title, 18)}）` : "";
    if (name === "submit_generation") return a.node_id ? `（${cut(a.node_id, 14)}）` : "";
    if (name === "wait_tasks") return Array.isArray(a.task_ids) ? `（${a.task_ids.length} 个任务）` : "";
    if (name === "connect_nodes") return a.from_node_id ? `（${cut(a.from_node_id, 12)} → ${cut(a.to_node_id, 12)}）` : "";
    if (name === "disconnect_nodes") return a.node_id ? `（${cut(a.node_id, 12)}）` : "";
    if (name === "delete_nodes") return Array.isArray(a.node_ids) ? `（${a.node_ids.length} 个节点）` : "";
    if (name === "create_asset_node") return a.name ? `（${cut(a.name, 18)}）` : "";
    if (name === "rename_asset") return a.name ? `（改成 ${cut(a.name, 16)}）` : "";
    if (name === "compose_video") return Array.isArray(a.task_ids) ? `（${a.task_ids.length} 段）` : "";
    if (name === "ask_user") return a.question ? `（${cut(a.question, 18)}）` : "";
    if (name === "attach_media") return a.node_id ? `（${cut(a.node_id, 14)}）` : "";
    if (name === "optimize_prompt") {
      const which = { minimax: "minimax-h3提示词润色", polish: "提示词润色", edit: "图片编辑润色" }[a.function] || "minimax-h3提示词润色";
      return `（${which}${a.node_id ? ` · ${cut(a.node_id, 12)}` : ""}）`;
    }
    if (name === "install_skill") return a.source ? `（${cut(a.source, 30)}）` : "";
    if (name === "uninstall_skill") return a.skill_id ? `（${cut(a.skill_id, 24)}）` : "";
    if (name === "enable_skill") return a.skill_id ? `（${cut(a.skill_id, 24)}·${a.enabled === false ? "停用" : "启用"}）` : "";
    if (name === "write_skill") return a.skill_id ? `（${cut(a.skill_id, 24)}${a.name ? `「${cut(a.name, 12)}」` : ""}）` : "";
    return "";
  },

  /* 完成后的补充信息：字数、节点 id、任务数、完成度…（有就显示，没有就空） */
  stepDetail(name, result) {
    if (!result) return "";
    if (name === "read_skill") {
      const chars = String(result.content || "").length;
      return chars ? `（${chars} 字${result.truncated ? "，已截断" : ""}）` : "";
    }
    if (name === "read_skill_file") return `（${String(result.content || "").length} 字）`;
    if (name === "get_workspace") {
      const count = Array.isArray(result.nodes) ? result.nodes.length : 0;
      const edges = Array.isArray(result.edges) ? result.edges.length : 0;
      return count ? `（${count} 个节点 / ${edges} 条连线）` : "";
    }
    if (name === "create_gen_node" || name === "create_prompt_node") {
      return result.node_id ? `（${result.node_id}${result.name ? `「${result.name}」` : ""}）` : "";
    }
    if (name === "create_asset_node") return result.node_id ? `（${result.node_id}）` : "";
    if (name === "submit_generation") {
      const ids = Array.isArray(result.task_ids) ? result.task_ids : (result.task_id ? [result.task_id] : []);
      return ids.length ? `（${result.status || "已提交"} · ${ids.length} 个任务）` : "";
    }
    if (name === "wait_tasks") {
      return Number.isFinite(result.total) ? `（${result.done || 0}/${result.total} 完成${result.waited_sec ? `，等了 ${result.waited_sec}s` : ""}）` : "";
    }
    if (name === "set_lora") return result.lora ? `（${result.lora}）` : "";
    if (name === "connect_nodes") return result.from_name ? `（${result.from_name} → ${result.to_name || ""}）` : "";
    if (name === "compose_video") return result.name ? `（${result.name}）` : "";
    if (name === "ask_user") return "（已展开选项）";
    if (name === "optimize_prompt") {
      if (!result?.ok) return "";
      const bits = [result.chars ? `${result.chars} 字` : "", result.template || "",
        result.applied ? "已写回节点" : ""].filter(Boolean);
      return bits.length ? `（${bits.join(" · ")}）` : "";
    }
    if (name === "install_skill") {
      const rows = Array.isArray(result.installed) ? result.installed : [];
      return rows.length ? `（${rows.length} 个：${rows.map((row) => row.id).join("、")}）` : "";
    }
    if (name === "uninstall_skill") {
      return result.removed ? `（${result.removed}${result.backup ? "，已备份" : ""}）` : "";
    }
    if (name === "enable_skill") return result.enabled ? "（已启用）" : "（已停用）";
    if (name === "write_skill") {
      return result.skill_id ? `（${result.skill_id}${result.created ? "·新建" : "·覆盖"}，${result.chars || 0} 字）` : "";
    }
    return "";
  },

  /* 完整返回：默认收起，点一下这行就能看（失败时也看得到原始报错） */
  attachStepOutput(row, payload) {
    let text = "";
    try { text = JSON.stringify(payload.result ?? {}, null, 2); } catch { text = String(payload.result); }
    const head = `${payload.tool}(${JSON.stringify(payload.args || {})})`;
    const body = `${head}\n${text}`;
    if (!body.trim()) return;
    row.classList.add("has-out");
    row.title = "点一下看完整返回";
    const out = document.createElement("div");
    out.className = "agent-step-out";
    out.hidden = true;
    const pre = document.createElement("pre");
    pre.textContent = body.length > 12000 ? `${body.slice(0, 12000)}\n…（太长，只显示前 12000 字）` : body;
    out.appendChild(pre);
    row.after(out);
    row.addEventListener("click", () => {
      out.hidden = !out.hidden;
      row.classList.toggle("open", !out.hidden);
    });
  },

  /* 历史只存对话文本（工具过程不入历史，需要时模型自己 get_workspace 查）。
     注意：这里生成的是「存档副本」，绝不能回写 this.messages——
     回写会把刚发出的附件正文删掉，模型当场就看不到剧本了。 */
  archiveMessages() {
    return this.messages
      .filter((msg) => msg.role === "user" || msg.role === "assistant")
      .map((msg) => {
        const text = typeof msg.content === "string"
          ? msg.content
          : String(msg.content.find((part) => part.type === "text")?.text || "");
        // 图片是 data URL、动辄几 MB，不进存档；附件正文留一份截断版，刷新后还能接着做
        return { role: msg.role, content: msg.role === "user" ? this.clipAttachments(text) : text };
      })
      .filter((msg) => msg.content.trim())
      .slice(-20);
  },

  /* 附件正文超长时截断（标记留着，恢复后气泡照样显示附件名和字数） */
  clipAttachments(text) {
    const limit = this.archiveDocChars || 12000;
    return String(text || "").replace(
      /【附件：(.+?)（(\d+) 字）】\n<<<\n([\s\S]*?)\n>>>/g,
      (whole, name, chars, body) => {
        if (body.length <= limit) return whole;
        return `【附件：${name}（${chars} 字）】\n<<<\n${body.slice(0, limit)}` +
          `\n…（原文 ${chars} 字，存档只保留前 ${limit} 字）\n>>>`;
      },
    );
  },

  /* 发给模型的上下文：只让最近一份带附件的消息保留全文，更早的收成一句说明；
     否则多轮之后每轮都重发整部剧本，token 全烧在重复内容上。 */
  contextMessages() {
    const list = this.messages.slice(-24);
    let kept = false;
    const out = [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const msg = list[i];
      const hasDocs = msg.role === "user" && typeof msg.content === "string"
        && msg.content.includes("【附件：");
      if (hasDocs && kept) {
        out.push({ role: msg.role, content: this.stripAttachmentBodies(msg.content) });
      } else {
        if (hasDocs) kept = true;
        out.push(msg);
      }
    }
    return out.reverse();
  },

  stripAttachmentBodies(text) {
    return String(text || "").replace(
      /【附件：(.+?)（(\d+) 字）】\n<<<\n[\s\S]*?\n>>>/g,
      "【附件：$1（$2 字）全文已在上一条消息给过，不再重复】",
    );
  },

  saveHistory() {
    this.persistHistory(this.archiveMessages());
  },

  /* 本地缓存 + 服务端各存一份：localStorage 会被清、换端口就换 origin，服务端那份才是兜底 */
  persistHistory(messages) {
    const list = (Array.isArray(messages) ? messages : this.archiveMessages()).slice(-20);
    // 统一用「秒」：服务端 updated_at 是秒，本地存毫秒会和它没法比（旧缓存还会压住服务端的新版本）
    const stamp = Math.floor(Date.now() / 1000);
    this.historyStamp = stamp;
    try {
      localStorage.setItem(this.historyCacheKey(), JSON.stringify({
        messages: list, updated_at: stamp, session_id: this.sessionId || "",
      }));
    } catch { /* 超配额就只保内存里的，不影响当次对话 */ }
    const pid = State?.activeId || "";
    const save = this.sessionId
      ? API.saveAgentSession(this.sessionId, pid, list)
      : API.saveAgentHistory(list, pid);
    save.then((data) => {
      // 服务端可能新建了一条会话：记住 id，后面就写进同一条
      if (data?.id && !this.sessionId) this.sessionId = data.id;
      if (data?.title && !this.sessionTitle) this.sessionTitle = data.title;
    }).catch(() => {});
  },

  localHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(this.historyCacheKey()) || "null");
      if (Array.isArray(raw)) return { messages: raw, updated_at: 0, session_id: "" };   // 旧格式
      const messages = Array.isArray(raw?.messages) ? raw.messages : [];
      // 老版本存的是毫秒：读的时候折算成秒，否则永远比服务端「新」，本地旧副本会一直赢
      const stamp = Number(raw?.updated_at) || 0;
      return {
        messages,
        updated_at: stamp > 1e12 ? Math.round(stamp / 1000) : stamp,
        session_id: String(raw?.session_id || ""),
      };
    } catch {
      return { messages: [], updated_at: 0, session_id: "" };
    }
  },

  cleanMessages(list) {
    return (Array.isArray(list) ? list : [])
      .filter((msg) => msg && (msg.role === "user" || msg.role === "assistant") && typeof msg.content === "string")
      .slice(-20);
  },

  restoreHistory() {
    const local = this.localHistory();
    this.messages = this.cleanMessages(local.messages);
    this.historyStamp = local.updated_at;
    this.sessionId = local.session_id || "";
    if (this.messages.length) this.renderMessages();
  },

  /* 切项目时被 Projects.load 调用：让对话跟着项目换，别串味 */
  onProjectChanged() {
    if (this.busy) return;
    if (this.historyProject === (State?.activeId || "")) return;
    this.syncServerHistory();
  },

  /* 服务端会话：项目切换或刷新后以服务端「当前会话」为准 */
  async syncServerHistory() {
    const pid = State?.activeId || "";
    if (this.historyProject && this.historyProject !== pid) {
      // 换了项目：先清屏，避免把上一个项目的对话带过来
      this.messages = [];
      this.sessionId = "";
      this.sessionTitle = "";
      if (!this.busy) {
        this.body.innerHTML = "";
        this.renderWelcome();
      }
    }
    this.historyProject = pid;
    try {
      const list = await API.agentSessions(pid);
      this.sessions = list.sessions || [];
      let active = list.active_id || "";
      // 服务端一条都没有、本地却有内容：把它迁成一条会话，别让老记录白丢
      if (!active && this.messages.length && !this.busy) {
        const made = await API.createAgentSession(pid, this.messages.length ? "" : "新对话");
        active = made?.id || "";
        if (active) {
          await API.saveAgentSession(active, pid, this.archiveMessages()).catch(() => {});
          this.sessions = (await API.agentSessions(pid))?.sessions || this.sessions;
        }
      }
      if (!active) return;
      this.sessionId = active;
      const full = await API.agentSession(active, pid);
      if (this.busy) return;
      const messages = this.cleanMessages(full.messages);
      this.sessionTitle = full.title || "";
      const remote = Number(full.updated_at) || 0;
      // 服务端有内容就以它为准确（换浏览器 / 清缓存后也能恢复）；本地更全时保留本地
      if (messages.length && (messages.length >= this.messages.length || remote >= (this.historyStamp || 0))) {
        this.messages = messages;
        this.historyStamp = remote;
        this.renderMessages();
      }
    } catch { /* 服务端不可用就继续用本地那份 */ }
  },

  /* 新对话：另起一条会话，旧对话留在历史里（画布节点/作品不受影响） */
  async resetChat() {
    if (this.busy) return toast("等这一轮结束再开新对话", true);
    const pid = State?.activeId || "";
    try {
      const made = await API.createAgentSession(pid);
      this.sessionId = made?.id || "";
      this.sessionTitle = "";
      this.messages = [];
      this.awaitingResume = false;
      this.historyStamp = 0;
      // 新对话不继承上一次指定的技能，需要时重新点 Skills
      this.activeSkill = null;
      this.renderSkillChip();
      try { localStorage.removeItem(this.historyCacheKey()); } catch { /* 忽略 */ }
      this.body.innerHTML = "";
      this.renderWelcome();
      this.closeHistory();
      await this.refreshSessions();
    } catch (error) {
      toast(`新对话没建成：${error.message}`, true);
    }
  },

  /* ---------------- 历史对话 ---------------- */
  async toggleHistory() {
    const pop = $("#agentHistoryPop");
    if (!pop) return;
    if (!pop.hidden) return this.closeHistory();
    pop.hidden = false;
    this.historyPicked.clear();
    await this.refreshSessions();
    this.renderHistory();
  },

  closeHistory() {
    const pop = $("#agentHistoryPop");
    if (pop) pop.hidden = true;
    this.historyPicked.clear();
  },

  async refreshSessions() {
    try {
      const data = await API.agentSessions(State?.activeId || "");
      this.sessions = data.sessions || [];
      if (!this.sessionId) this.sessionId = data.active_id || "";
      const current = this.sessions.find((item) => item.id === this.sessionId);
      if (current) this.sessionTitle = current.title;
    } catch { /* 离线就看本地缓存 */ }
    return this.sessions;
  },

  renderHistory() {
    const list = $("#agentHistoryList");
    const count = $("#agentHistoryCount");
    const del = $("#agentHistoryDelete");
    const all = $("#agentHistoryAll");
    if (!list) return;
    const rows = this.sessions || [];
    if (count) count.textContent = rows.length ? `${rows.length} 条` : "";
    if (del) {
      del.disabled = this.historyPicked.size === 0;
      del.textContent = this.historyPicked.size ? `删除(${this.historyPicked.size})` : "删除";
    }
    if (all) all.textContent = rows.length && this.historyPicked.size === rows.length ? "取消全选" : "全选";
    if (!rows.length) {
      list.innerHTML = `<div class="agent-history-empty">这个项目还没有历史对话</div>`;
      return;
    }
    list.innerHTML = rows.map((row) => {
      const active = row.id === this.sessionId;
      const picked = this.historyPicked.has(row.id);
      const when = this.historyTime(row.updated_at);
      const sub = [row.count ? `${row.count} 条消息` : "空对话", when, row.preview]
        .filter(Boolean).join(" · ");
      return `
        <div class="agent-history-row ${active ? "active" : ""} ${picked ? "picked" : ""}" data-session="${row.id}">
          <span class="box" data-pick="${row.id}">${picked ? "✓" : ""}</span>
          <div class="meta">
            <div class="title">${escapeHtml(row.title || "新对话")}</div>
            <div class="sub">${escapeHtml(sub)}</div>
          </div>
          <div class="act">
            <button data-rename="${row.id}" title="重命名">${icon("edit")}</button>
            <button data-drop="${row.id}" title="删除这条">${icon("trash")}</button>
          </div>
        </div>`;
    }).join("");

    list.onclick = (event) => {
      const box = event.target.closest("[data-pick]");
      if (box) {
        event.stopPropagation();
        const id = box.dataset.pick;
        if (this.historyPicked.has(id)) this.historyPicked.delete(id);
        else this.historyPicked.add(id);
        return this.renderHistory();
      }
      const rename = event.target.closest("[data-rename]");
      if (rename) { event.stopPropagation(); return this.renameSession(rename.dataset.rename); }
      const drop = event.target.closest("[data-drop]");
      if (drop) {
        event.stopPropagation();
        this.historyPicked.clear();
        this.historyPicked.add(drop.dataset.drop);
        return this.deletePickedSessions();
      }
      const row = event.target.closest("[data-session]");
      if (row) this.switchSession(row.dataset.session);
    };
  },

  historyTime(stamp) {
    const time = Number(stamp) * 1000;
    if (!time) return "";
    const date = new Date(time);
    const today = new Date();
    const sameDay = date.toDateString() === today.toDateString();
    const hhmm = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
    return sameDay ? hhmm : `${date.getMonth() + 1}/${date.getDate()} ${hhmm}`;
  },

  toggleHistoryAll() {
    const rows = this.sessions || [];
    if (!rows.length) return;
    if (this.historyPicked.size === rows.length) this.historyPicked.clear();
    else rows.forEach((row) => this.historyPicked.add(row.id));
    this.renderHistory();
  },

  async switchSession(id, options = {}) {
    if (!id) return;
    if (this.busy) return toast("等这一轮结束再切换对话", true);
    if (id === this.sessionId && this.messages.length) {
      this.closeHistory();
      return;
    }
    try {
      const data = await API.activateAgentSession(id, State?.activeId || "");
      this.sessionId = data.id || id;
      this.sessionTitle = data.title || "";
      this.awaitingResume = false;
      this.messages = this.cleanMessages(data.messages);
      this.historyStamp = Number(data.updated_at) || 0;
      this.body.innerHTML = "";
      if (this.messages.length) this.renderMessages();
      else this.renderWelcome();
      this.closeHistory();
      if (!options.quiet) toast(`已切到「${data.title || "新对话"}」`);
    } catch (error) {
      toast(`切换对话失败：${error.message}`, true);
    }
  },

  async renameSession(id) {
    const row = (this.sessions || []).find((item) => item.id === id);
    const title = await Dialog.prompt({
      title: "重命名对话",
      label: "标题",
      value: row?.title || "",
      placeholder: "比如：第 1 集资产",
      confirmText: "保存",
    });
    if (title === null) return;
    try {
      await API.renameAgentSession(id, title);
      await this.refreshSessions();
      this.renderHistory();
    } catch (error) {
      toast(`改名字失败：${error.message}`, true);
    }
  },

  async deletePickedSessions() {
    const ids = [...this.historyPicked];
    if (!ids.length) return;
    const ok = await Dialog.confirm({
      title: "删除对话",
      message: ids.length === 1
        ? "删除这条对话？画布节点和已生成的作品不受影响，但对话记录无法恢复。"
        : `删除选中的 ${ids.length} 条对话？画布节点和已生成的作品不受影响，对话记录无法恢复。`,
    });
    if (!ok) return;
    try {
      await API.deleteAgentSessions(ids);
      this.historyPicked.clear();
      const droppedCurrent = ids.includes(this.sessionId);
      await this.refreshSessions();
      if (droppedCurrent) {
        this.messages = [];
        this.sessionId = "";
        this.sessionTitle = "";
        this.body.innerHTML = "";
        this.renderWelcome();
        const next = this.sessions[0]?.id;
        if (next) await this.switchSession(next, { quiet: true });
      }
      this.renderHistory();
      toast(ids.length === 1 ? "已删除对话" : `已删除 ${ids.length} 条对话`);
    } catch (error) {
      toast(`删除失败：${error.message}`, true);
    }
  },

  appendPending() {
    const wrap = document.createElement("div");
    wrap.className = "agent-msg assistant";
    wrap.innerHTML = `<div class="avatar">薇</div><div class="agent-bubble">
      <span class="agent-typing"></span><em class="agent-run-note"></em></div>`;
    this.body.appendChild(wrap);
    this.runNote = wrap.querySelector(".agent-run-note");
    this.paintRunNote();
    this.scrollToEnd();
    return wrap.querySelector(".agent-bubble");
  },

  renderMessages() {
    this.body.classList.remove("is-welcome");
    this.body.innerHTML = this.messages.map((msg, index) => {
      const isUser = msg.role === "user";
      const full = typeof msg.content === "string"
        ? msg.content
        : (msg.content.find((part) => part.type === "text")?.text || "");
      // 指定技能那句是给模型看的指令，气泡里不展示（技能已经在输入框上方显示着）
      const shown = isUser ? full.replace(/^【用技能 [^】]+】[^\n]*\n\n/, "") : full;
      const { body: text, docs } = isUser ? this.splitAttachments(shown) : { body: full, docs: [] };
      const images = typeof msg.content === "string"
        ? []
        : msg.content.filter((part) => part.type === "image_url").map((part) => part.image_url.url);
      return `
        <div class="agent-msg ${isUser ? "user" : "assistant"}">
          <div class="avatar">${isUser ? "你" : "薇"}</div>
          <div class="agent-bubble">
            ${isUser ? `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>` : this.md(text)}
            ${docs.map((doc) => `<span class="doc-chip static">${icon("file-plus", "tiny")}<b>${escapeHtml(doc.name)}</b><em>${this.sizeLabel(doc.chars)}字</em></span>`).join("")}
            ${images.map((url) => `<img class="agent-img" src="${url}" alt="">`).join("")}
            ${isUser ? "" : `<button class="agent-copy" data-agent-copy="${index}">${icon("text")}复制</button>`}
          </div>
        </div>`;
    }).join("");
    // 最后一条是用户提问、又没有回复（刷新/中断/失败）：给一个「继续」入口，不用重新描述需求
    const tail = this.messages[this.messages.length - 1];
    const pending = !this.busy && (tail?.role === "user" || this.awaitingResume);
    if (pending) {
      this.body.insertAdjacentHTML("beforeend", `
        <div class="agent-resume">
          <span>这一轮还没跑完（刷新页面会中断正在跑的请求；已完成的画布操作和作品都还在）</span>
          <button data-agent-resume>继续</button>
        </div>`);
    }
    this.scrollToEnd();
  },

  /* 打字机：用 setTimeout 而不是 requestAnimationFrame——标签页在后台时 rAF 会停，
     回复就永远打不完（用户看着就是「卡住不动，点一下才继续」）。 */
  typewrite(el, text) {
    if (!el) return;
    const total = Math.min(1200, Math.max(240, text.length * 4));
    const start = performance.now();
    const finish = () => {
      this._typeFinish = null;
      clearTimeout(this._typeTimer);
      if (!el.isConnected) return;
      el.innerHTML = this.md(text);
      const index = this.messages.length - 1;
      el.insertAdjacentHTML("beforeend",
        `<button class="agent-copy" data-agent-copy="${index}">${icon("text")}复制</button>`);
      this.scrollToEnd();
    };
    if (document.hidden) return finish();
    this._typeFinish = finish;
    clearTimeout(this._typeTimer);
    const step = () => {
      if (!el.isConnected) return;
      const ratio = Math.min(1, (performance.now() - start) / total);
      el.textContent = text.slice(0, Math.ceil(text.length * ratio));
      this.scrollToEnd();
      if (ratio < 1) this._typeTimer = setTimeout(step, 60);
      else finish();
    };
    step();
  },

  scrollToEnd() {
    this.body.scrollTop = this.body.scrollHeight;
  },

  /* Markdown：标题 / 列表 / 表格 / 代码块 / 行内代码 / 粗体 / 引用 / <details> 折叠块 */
  md(text) {
    // 折叠块先摘出来：内层正文按 markdown 再渲染一遍，用户能点开看全文
    const folds = [];
    const kept = String(text || "").replace(/<details([^>]*)>([\s\S]*?)<\/details>/gi, (_, attrs, inner) => {
      const sm = inner.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
      const title = ((sm ? sm[1] : "详情") || "详情").trim();
      const body = sm ? inner.replace(sm[0], "") : inner;
      const open = /\bopen\b/i.test(attrs) ? " open" : "";
      folds.push(`<details class="agent-fold"${open}><summary>${escapeHtml(title)}</summary>`
        + `<div class="agent-fold-body">${this.md(body)}</div></details>`);
      return `\u0001F${folds.length - 1}\u0001`;
    });
    return this.mdBlocks(kept).replace(/\u0001F(\d+)\u0001/g, (_, index) => folds[Number(index)] || "");
  },

  mdBlocks(text) {
    const blocks = [];
    let source = escapeHtml(String(text || "")).replace(/\r\n/g, "\n");
    source = source.replace(/```([\s\S]*?)```/g, (_, code) => {
      blocks.push(`<pre><code>${code.replace(/^\n/, "")}</code></pre>`);
      return `\u0000${blocks.length - 1}\u0000`;
    });
    const lines = source.split("\n");
    const out = [];
    let list = null;
    const closeList = () => {
      if (list) { out.push(list === "ul" ? "</ul>" : "</ol>"); list = null; }
    };
    const isRow = (line) => /^\s*\|.*\|\s*$/.test(line);
    const isSplit = (line) => /^\s*\|[\s:|-]+\|\s*$/.test(line);
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed) { closeList(); continue; }
      if (/^\u0000\d+\u0000$/.test(trimmed)) {
        closeList();
        out.push(blocks[Number(trimmed.replace(/\u0000/g, ""))]);
        continue;
      }
      // 折叠块是块级元素，不能包进 <p>（否则浏览器会自动闭合，版面乱掉）
      if (/^\u0001F\d+\u0001$/.test(trimmed)) {
        closeList();
        out.push(trimmed);
        continue;
      }
      // 表格：表头行 + 分隔行 + 若干数据行（技能里的资产清单/分镜表都靠它）
      if (isRow(trimmed) && i + 1 < lines.length && isSplit(lines[i + 1])) {
        closeList();
        const head = this.mdCells(trimmed);
        i += 2;
        const rows = [];
        while (i < lines.length && isRow(lines[i])) { rows.push(this.mdCells(lines[i])); i += 1; }
        i -= 1;
        out.push(`<div class="agent-table"><table><thead><tr>`
          + head.map((cell) => `<th>${cell}</th>`).join("")
          + `</tr></thead><tbody>`
          + rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")
          + `</tbody></table></div>`);
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        closeList();
        out.push(`<p><strong>${heading[2]}</strong></p>`);
        continue;
      }
      const quote = trimmed.match(/^>\s?(.*)$/);
      if (quote) {
        closeList();
        out.push(`<blockquote>${this.inline(quote[1])}</blockquote>`);
        continue;
      }
      const bullet = trimmed.match(/^[-*]\s+(.*)$/);
      if (bullet) {
        if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; }
        out.push(`<li>${this.inline(bullet[1])}</li>`);
        continue;
      }
      const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (ordered) {
        if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; }
        out.push(`<li>${this.inline(ordered[1])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${this.inline(trimmed)}</p>`);
    }
    closeList();
    return out.join("");
  },

  mdCells(line) {
    const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return inner.split("|").map((cell) => this.inline(cell.trim()));
  },

  inline(text) {
    return text
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  },

  /* ---------------- 设置页：Agent 接入 ---------------- */
  bindSettings() {
    $("#settingsMenu")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-section]");
      if (btn?.dataset.section === "agent") this.loadSettingsForm();
    });
    $("#agentModelFetch")?.addEventListener("click", () => this.fetchModels());
    // 下拉选完同步到手填框，保证只有一个「当前模型」来源
    $("#agentModelSelect")?.addEventListener("change", (event) => {
      if (event.target.value) $("#agentModelInput").value = event.target.value;
    });
    $("#agentTest")?.addEventListener("click", () => this.testConnection());
    $("#agentSaveCfg")?.addEventListener("click", () => this.saveSettingsForm());
    // 一旦手填新 Key，状态立刻变成「待保存」，不用靠点数猜
    $("#agentApiKey")?.addEventListener("input", () => this.markKeyEditing());
    $("#agentKeyChange")?.addEventListener("click", () => {
      const input = $("#agentApiKey");
      input.value = "";
      input.placeholder = "sk-...";
      input.focus();
      $("#agentKeyChange").hidden = true;
      this.setKeyState("pending", "填入新的 Key 后点「保存 Agent 配置」才会覆盖旧密钥");
    });
    $("#agentTemperature")?.addEventListener("input", (event) => {
      const out = event.target.closest(".agent-temp-row")?.querySelector("output");
      if (out) out.textContent = Number(event.target.value).toFixed(1);
    });
  },

  async loadSettingsForm() {
    if (!this.cfg) await this.loadConfig();
    const cfg = this.cfg || {};
    $("#agentBaseUrl").value = cfg.base_url || "";
    this.applyKeyState(cfg);
    $("#agentModelInput").value = cfg.model || "";
    $("#agentTemperature").value = cfg.temperature ?? 0.7;
    const out = $("#agentTemperature")?.closest(".agent-temp-row")?.querySelector("output");
    if (out) out.textContent = Number(cfg.temperature ?? 0.7).toFixed(1);
    $("#agentSystem").value = cfg.system_prompt || "";
    if ($("#agentProxy")) $("#agentProxy").value = cfg.proxy || "";
    if ($("#agentMaxRounds")) $("#agentMaxRounds").value = cfg.max_rounds ?? 24;
    if ($("#agentAutoBatches")) $("#agentAutoBatches").value = cfg.auto_batches ?? 2;
    const enabled = $("#agentEnabled");
    if (enabled) enabled.value = cfg.enabled === false ? "0" : "1";
    const allowCanvas = $("#agentAllowCanvas");
    if (allowCanvas) allowCanvas.value = cfg.allow_canvas === false ? "0" : "1";
    const voiceReply = $("#agentVoiceReply");
    if (voiceReply) voiceReply.value = localStorage.getItem("wwdm-agent-voice-reply") === "1" ? "1" : "0";
    const select = $("#agentModelSelect");
    if (select) select.innerHTML = `<option value="">（点「拉取模型」获取列表）</option>`;
  },

  /* API Key 的状态展示：已保存时输入框留空 + 脱敏预览，明确告诉用户存没存上 */
  applyKeyState(cfg = this.cfg) {
    const input = $("#agentApiKey");
    if (!input) return;
    const saved = !!cfg?.api_key_set;
    const hint = cfg?.api_key_hint || "";
    input.value = "";
    input.placeholder = saved ? "sk-...（已保存，留空不修改）" : "sk-...";
    $("#agentKeyChange").hidden = !saved;
    this.setKeyState(saved ? "saved" : "",
      saved ? `✓ 已保存（${hint}）· 要换密钥点右边「更换」` : "未设置：填入 Key 后点下方「保存 Agent 配置」");
  },

  /* 用户开始手填新 Key：状态切到「待保存」，填完点保存才算数 */
  markKeyEditing() {
    const input = $("#agentApiKey");
    if (!input) return;
    const value = input.value.trim();
    if (!value) return this.applyKeyState(this.cfg);
    $("#agentKeyChange").hidden = true;
    this.setKeyState("pending", "待保存：点下方「保存 Agent 配置」后生效");
  },

  setKeyState(kind, text) {
    const state = $("#agentKeyState");
    if (!state) return;
    state.className = `agent-key-state ${kind || ""}`.trim();
    state.textContent = text;
  },

  collectForm() {
    const cfg = this.cfg || {};
    const pick = (id, fallback) => {
      const value = $(id)?.value?.trim();
      return value || fallback || "";
    };
    return {
      base_url: pick("#agentBaseUrl", cfg.base_url),
      api_key: pick("#agentApiKey", cfg.api_key),
      model: pick("#agentModelInput", cfg.model) || $("#agentModelSelect")?.value || "",
      temperature: Number($("#agentTemperature")?.value) || cfg.temperature || 0.7,
      system_prompt: $("#agentSystem") ? $("#agentSystem").value.trim() : (cfg.system_prompt || ""),
      proxy: $("#agentProxy") ? $("#agentProxy").value.trim() : (cfg.proxy || ""),
      max_rounds: Number($("#agentMaxRounds")?.value) || cfg.max_rounds || 24,
      auto_batches: Math.max(1, Math.min(4, Number($("#agentAutoBatches")?.value) || cfg.auto_batches || 2)),
      enabled: $("#agentEnabled")?.value !== "0",
      allow_canvas: $("#agentAllowCanvas")?.value !== "0",
    };
  },

  /* 拉模型 / 测连接用：直接带上当前表单值，不必先保存 */
  override() {
    const form = this.collectForm();
    return { base_url: form.base_url, api_key: form.api_key, model: form.model, proxy: form.proxy };
  },

  async fetchModels() {
    const btn = $("#agentModelFetch");
    const patch = this.collectForm();
    btn.disabled = true;
    btn.textContent = "拉取中…";
    try {
      const result = await API.agentModels({ base_url: patch.base_url, api_key: patch.api_key, model: patch.model });
      const names = result.models || [];
      const select = $("#agentModelSelect");
      select.innerHTML = names.length
        ? names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")
        : `<option value="">没有返回模型</option>`;
      const wanted = patch.model || this.cfg?.model;
      if (wanted && names.includes(wanted)) select.value = wanted;
      toast(names.length ? `拿到 ${names.length} 个模型` : "接口没有返回模型列表");
    } catch (error) {
      Dialog.warn({ title: "拉取模型失败", message: error.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "拉取模型";
    }
  },

  async testConnection() {
    const btn = $("#agentTest");
    btn.disabled = true;
    btn.textContent = "测试中…";
    try {
      const result = await API.agentTest(this.override());
      const lines = [];
      if (result.via === "models") {
        lines.push(`连接正常，可用模型 ${result.count} 个。`);
        if (result.models?.length) lines.push(result.models.slice(0, 8).join("\n"));
      } else {
        lines.push("对话接口可用。");
        if (result.reply) lines.push(`模型回：${String(result.reply).slice(0, 60)}`);
        if (result.note) lines.push(result.note);
      }
      Dialog.info({ title: "测试通过", message: lines.join("\n\n") });
    } catch (error) {
      Dialog.warn({ title: "测试失败", message: error.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "测试连接";
    }
  },

  async saveSettingsForm() {
    localStorage.setItem("wwdm-agent-voice-reply", $("#agentVoiceReply")?.value === "1" ? "1" : "0");
    const btn = $("#agentSaveCfg");
    btn.disabled = true;
    btn.textContent = "保存中…";
    try {
      this.cfg = await API.saveAgentConfig(this.collectForm());
      this.applyKeyState(this.cfg);
      this.syncChrome();
      toast("Agent 配置已保存");
    } catch (error) {
      Dialog.warn({ title: "保存失败", message: error.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "保存 Agent 配置";
    }
  },
};

window.Agent = Agent;
