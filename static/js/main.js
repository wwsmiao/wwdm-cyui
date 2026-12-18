/* 启动编排：装配各模块 + 顶栏杂项 + 统一轮询 */
window.Main = {
  refreshAll() {
    Works.reset();
    Works.load().catch(() => {});
    Monitor.refreshStats().catch(() => {});
    Notes.refresh();
  },
};

async function initSettings() {
  const modal = $("#settingsModal");
  const close = () => { modal.hidden = true; };

  /* 当前实例能干什么：节点数 + 哪些工作流跑不起来（远程实例最常见的就是缺自定义节点） */
  const refreshInstance = async () => {
    const box = $("#comfyInstanceNote");
    if (!box) return;
    box.textContent = "正在检查当前实例…";
    box.classList.remove("warn");
    try {
      const status = await API.comfyStatus();
      const inst = status.instance || {};
      const parts = [status.online ? "实例在线" : "实例离线"];
      if (inst.local === false) parts.push("远程");
      else if (inst.local === true) parts.push("本机");
      if (inst.node_count) parts.push(`${inst.node_count} 个节点`);
      if (inst.unavailable?.length) {
        parts.push(`${inst.unavailable.length} 个工作流跑不起来：` +
          inst.unavailable.map((item) => item.name).join("、"));
        box.classList.add("warn");
      } else if (inst.workflow_count) {
        parts.push(`${inst.workflow_count} 个工作流全部可用`);
      }
      box.textContent = parts.join(" · ");
    } catch (error) {
      box.textContent = `当前实例检查失败：${error.message}`;
      box.classList.add("warn");
    }
  };
  window.Main.refreshInstance = refreshInstance;

  const load = async () => {
    try {
      const settings = await API.settings();
      if (settings.workflow_params && Object.keys(settings.workflow_params).length) {
        WorkflowParams.data = {
          ...WorkflowParams.data,
          ...Object.fromEntries(Object.entries(settings.workflow_params).map(
            ([id, values]) => [id, { ...(WorkflowParams.data[id] || {}), ...values }]
          )),
        };
      }
      $("#comfyUrlInput").value = settings.comfy_url || "";
      $("#comfyUrlInput").dataset.loaded = settings.comfy_url || "";
      $("#comfyDirInput").value = settings.comfy_dir || "";
      $("#clientIdInput").value = settings.client_id || "";
      $("#timeoutInput").value = settings.task_timeout || 1800;
    } catch { /* 加载失败时保留输入框当前内容 */ }
  };

  $("#settingsBtn").addEventListener("click", async () => {
    await load();
    modal.hidden = false;
    refreshInstance();
  });
  $("#settingsClose").addEventListener("click", close);
  $("#settingsCancel").addEventListener("click", close);
  modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) close();
  });

  $("#settingsMenu").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-section]");
    if (!btn) return;
    $$("#settingsMenu button").forEach((node) => node.classList.toggle("active", node === btn));
    $$(".settings-panel").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== btn.dataset.section;
    });
    if (["workflow", "video", "audio"].includes(btn.dataset.section)) WorkflowParams.load().catch(() => {});
    if (btn.dataset.section === "manifest") Manifest.load().catch(() => {});
    if (btn.dataset.section === "templates") PromptTemplates.load().catch(() => {});
    if (btn.dataset.section === "prompt") PromptParams.load().catch(() => {});
    if (btn.dataset.section === "skills") Skills.load(true).catch(() => {});
    if (btn.dataset.section === "about") fillUpdatePrompts().catch(() => {});
  });

  // 关于页：微信号 / QQ / 群号点一下就能复制；更新指令按框里的原文复制
  document.addEventListener("click", (event) => {
    const boxBtn = event.target.closest("[data-copy-box]");
    if (boxBtn) {
      const box = document.getElementById(boxBtn.dataset.copyBox);
      const text = (box?.value || "").trim();
      if (!text) return toast("指令还是空的，等一下再复制", true);
      navigator.clipboard?.writeText(text).then(
        () => toast(`已复制「${boxBtn.closest(".update-box")?.querySelector(".update-head span")?.textContent || "指令"}」，去粘给 AI 助手吧`),
        () => toast("复制失败，可以手动选中框里的文字", true),
      );
      return;
    }
    const target = event.target.closest("[data-about-copy]");
    if (!target) return;
    const text = target.dataset.aboutCopy || "";
    navigator.clipboard?.writeText(text).then(
      () => toast(`已复制：${text}`),
      () => toast("复制失败", true),
    );
  });

  /* 更新指令：路径按本机填好（/api/about），用户改过的就不再覆盖 */
  const UPDATE_FALLBACK_APP = "G:/wwdm-cyui/wwdm-cyui【这里改成你的 CYUI 软件安装路径】";
  const UPDATE_FALLBACK_COMFY = "G:/wwdm-cyui/ComfyUI【这里改成你的 ComfyUI 根目录】";
  const UPDATE_FALLBACK_PY = "G:/wwdm-cyui/python312/python.exe【这里改成启动 ComfyUI 的 python 路径】";
  const UPDATE_FALLBACK_APP_PY = "G:/wwdm-cyui/wwdm-cyui/.venv/Scripts/python.exe【这里改成运行 CYUI 的 python 路径】";
  const REPO = "https://github.com/wwsmiao/wwdm-cyui";

  /* 软件本体更新：只覆盖程序文件，不碰数据/作品/自定义技能；兼容 git 仓库与压缩包两种安装方式 */
  const updateCodeText = (appDir, appPy, comfyDir) => `请帮我把 CYUI 创作台更新到这个仓库的最新版：${REPO}
我的 CYUI 安装目录：${appDir}
运行 CYUI 的 Python（没有可留空，我会自己判断）：${appPy}
我的 ComfyUI 根目录（只用来确认配置，更新软件时不要动它）：${comfyDir}

执行要求：
1. 先确认安装目录里确实有 app.py 与 core/ 目录，没有就停下来问我，别改错目录。
2. 更新前先备份：把 data/ 整目录复制到 data.bak-日期时间/；记录 workflows/ 与 skills/ 下我手动改过的文件（git diff --stat 有输出的）。
3. 拉取代码，二选一：
   - 目录是 git 仓库：先 git status 看是否有我的未提交改动，有就先 stash（或 commit）再 git fetch + git reset --hard origin/main；
   - 不是 git 仓库：下载仓库 main 分支压缩包解压，只把程序文件覆盖过去。
4. 只覆盖程序文件：app.py、config.py、requirements.txt、api/、core/、static/、templates/、workflows/、skills/。
   绝对不要删除或覆盖：data/、static/outputs/、data.bak-*/、我的项目、作品、设置（data/settings.json 里的 API Key 和路径）、我的自定义技能。
5. 依赖有变化就装：用上面填的 Python 执行「python -m pip install -r requirements.txt」；
   前面空着就依次试 安装目录/.venv/Scripts/python.exe、安装目录/venv/Scripts/python.exe，都没有就问我。
6. 更新完启动或重启 CYUI（默认 7860 端口；如果正在运行的是旧进程，先结束旧进程再启动），
   打开 http://127.0.0.1:7860 确认首页能打开，并调 /api/about 确认 app_dir 指向我的安装目录。
7. 最后汇报：更新到的提交号（或压缩包版本）、改了哪些文件、git 有没有冲突、依赖装没装、有没有需要我手动处理的。
全程不要动我的 ComfyUI 目录，也不要用 manage/update 脚本之外的方式去改 data/ 里的内容。`;

  /* 插件/模型/依赖配置：以仓库的「项目清单」为准，按清单逐个补齐，适配不同的 ComfyUI 布局 */
  const updateDepsText = (comfyDir, pyPath, appPy, appDir) => `请根据 ${REPO} 仓库里的项目清单，帮我把我的 ComfyUI 环境配置好，需要的插件、模型和 Python 依赖都补齐。

我的环境：
- ComfyUI 根目录：${comfyDir}（里面应有 main.py、custom_nodes/、models/；如果这层是上面还有一层，请自己进到含 main.py 的那层）
- 启动 ComfyUI 的 Python：${pyPath}
- CYUI 软件目录：${appDir}（只用来读清单，不要改它）
- 运行 CYUI 的 Python：${appPy}

第一步：先核对清单，不要凭印象装
- 读 ${REPO} 里的 core/manifest.py（或运行中的软件「设置 → 项目清单」/ GET /api/about 所在服务 的 /api/manifest），
  拿到「自定义节点包」和「模型」两组清单；清单里每个条目都有仓库地址、放置目录和用途。
- 先在 custom_nodes/ 下看已装了哪些节点包（按目录名或 git remote -v 判断），在 models/ 下按清单的 folder 逐项查文件是否存在；
  只补缺的，已经有的不要重复下载。

第二步：按清单补齐
- 节点包：缺的用 git clone 到 ComfyUI/custom_nodes/<仓库名>；装完进入它目录用上面的 Python 执行
  「python -m pip install -r requirements.txt」（若没有 requirements 跳过）。已有同名目录不要删，先 git pull 即可。
- 模型：严格按清单的 folder（diffusion_models / text_encoders / vae / loras / checkpoints / SEEDVR2）放到
  ComfyUI/models/<folder>/ 下，文件名与清单保持一致。清单里的仓库地址（魔搭 / HuggingFace）都能下载；
  如果某个文件仓库里没有或需要登录，把它的文件名与地址记下来让我手动下载，不要卡住其它文件。
- 大文件下载给你我的建议：网络不好就用 hf-mirror.com 镜像或魔搭；下载完核对文件大小不为 0。
- 不同显存换量化版：清单 note 里写了同系列替代（如 nvfp4 / int8_convrot / fp16），如果显存不够，
  按 note 里的建议换成小一点的版本，并同步更新对应工作流设置里的模型名（设置 → 图片参数 / 视频参数）。
- Python 依赖：插件各自的 requirements.txt 用上面的 Python 安装；如果 ComfyUI 自己缺依赖，
  用同一个 Python 装，不要混用系统的其它 python。
- 清单里的「推荐 ComfyUI-Manager」可以顺手装（已有就跳过）。

第三步：自检
- 在 ComfyUI 机器上请求 http://127.0.0.1:8188/object_info 确认清单里的自定义节点都出现了；
  再到 CYUI 的「设置 → 项目清单」点「重新读取」，确认每个节点包显示「已安装」、每个模型显示「实例已有」。
- 重启 ComfyUI，确认能正常启动、没有节点导入报错。

第四步：汇报
- 列出：缺了什么、补了什么（节点包 / 模型 / pip 包）、哪些需要我手动下载（附文件名和地址）、
  还有哪些没对上（例如版本不兼容）。全程不要删除我已有的节点和模型；同名文件冲突时先备份再覆盖。`;

  let updateInfo = null;
  const fillUpdatePrompts = async (force = false) => {
    const codeBox = $("#updateCodeText");
    const depsBox = $("#updateDepsText");
    if (!codeBox || !depsBox) return;
    if (!updateInfo || force) {
      try {
        updateInfo = await API.about();
      } catch {
        updateInfo = {};
      }
    }
    const appDir = (updateInfo?.app_dir || "").trim() || UPDATE_FALLBACK_APP;
    const comfyDir = (updateInfo?.comfy_dir || "").trim() || UPDATE_FALLBACK_COMFY;
    const pyPath = (updateInfo?.comfy_python || "").trim() || UPDATE_FALLBACK_PY;
    const appPy = (updateInfo?.app_python || "").trim() || UPDATE_FALLBACK_APP_PY;
    // 用户改过（dataset.edited）就不再动，避免每次进设置把人家填的路径冲掉
    if (force || !codeBox.dataset.edited) codeBox.value = updateCodeText(appDir, appPy, comfyDir);
    if (force || !depsBox.dataset.edited) depsBox.value = updateDepsText(comfyDir, pyPath, appPy, appDir);
  };
  ["updateCodeText", "updateDepsText"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", (event) => {
      event.target.dataset.edited = "1";
    });
  });

  $("#settingsSave").addEventListener("click", async () => {
    try {
      const payload = {
        comfy_url: $("#comfyUrlInput").value.trim() || "http://127.0.0.1:8188",
        comfy_dir: $("#comfyDirInput").value.trim(),
        client_id: $("#clientIdInput").value.trim() || "wwdm-comfy-proxy",
        task_timeout: Number($("#timeoutInput").value) || 1800,
      };
      if (typeof Agent !== "undefined" && Agent.cfg) payload.agent = Agent.collectForm();
      if (WorkflowParams.loaded) payload.workflow_params = WorkflowParams.values();
      if (PromptParams.loaded) payload.prompt_params = PromptParams.values();
      await API.saveSettings(payload);
      // 保存后停留在设置弹窗，仅用按钮状态反馈，用户自己关闭才退出
      const saveBtn = $("#settingsSave");
      saveBtn.textContent = "已保存";
      saveBtn.classList.add("saved");
      clearTimeout(saveBtn._timer);
      saveBtn._timer = setTimeout(() => {
        saveBtn.textContent = "保存";
        saveBtn.classList.remove("saved");
      }, 1600);
      toast("设置已保存");
      Monitor.refreshStats();
      // 换了 ComfyUI 地址：模型清单和实例能力都要重新拉，否则下拉框还是旧实例的文件名
      const prevUrl = $("#comfyUrlInput").dataset.loaded || "";
      const urlChanged = payload.comfy_url !== prevUrl;
      if (urlChanged) {
        $("#comfyUrlInput").dataset.loaded = payload.comfy_url;
        WorkflowParams.loaded = false;
        await Composer.loadWorkflows().catch(() => {});
      }
      if (WorkflowParams.loaded || urlChanged) WorkflowParams.load(true).catch(() => {});
      refreshInstance();
    } catch (error) {
      Dialog.warn({ title: "操作失败", message: error.message });
    }
  });
}

function initTopbar() {
  const applyZoom = () => {
    if (State.viewMode === "canvas") {
      window.Canvas?.setZoom(State.zoom);
      return;
    }
    $("#worksGrid").style.zoom = State.zoom;
    State.cardZoom = State.zoom;
    $("#zoomLabel").textContent = `${Math.round(State.zoom * 100)}%`;
  };
  // 画布：10%–1000%，按钮按倍数走（一成不变地 +10% 在 900% 时根本动不了）；卡片：50%–200%
  const stepZoom = (dir) => {
    if (State.viewMode === "canvas") {
      const cur = window.Canvas?.camera?.zoom || State.zoom || 1;
      const next = dir > 0 ? cur * 1.25 : cur / 1.25;
      window.Canvas?.setZoom(next);
      return;
    }
    State.zoom = Math.max(.5, Math.min(2, State.zoom + dir * .1));
    applyZoom();
  };
  $("#zoomIn").addEventListener("click", () => stepZoom(1));
  $("#zoomOut").addEventListener("click", () => stepZoom(-1));

  $("#filterBtn").addEventListener("click", () => Dialog.info({
    title: "筛选", message: "当前显示全部作品。",
  }));
  $("#searchBtn").addEventListener("click", () => Dialog.info({
    title: "搜索", message: "搜索功能将在后续版本开放。",
  }));
  $("#tidyBtn").addEventListener("click", () => {
    if (State.viewMode === "canvas") {
      if (window.Canvas?.tidyByRole) window.Canvas.tidyByRole();
      else window.Canvas?.tidy();
    } else Works.tidy();
  });
}

async function bootstrap() {
  Dialog.init();
  Projects.bind();
  Works.bind();
  window.Canvas?.init();
  window.CanvasComposer?.init();
  CardMenu.init();
  // 局部重绘弹窗（作品卡片 → 画面修复 → 局部重绘）
  if (typeof MaskEditor !== "undefined") MaskEditor.init();
  // AI Agent（独立模块：悬浮球 + 面板 + 设置接入）
  // 注意：必须等 Projects.load 之后 init——它要按当前项目对齐会话，
  // 早点 init 时 activeId 还是空串，会先按 "default" 读缓存、再被服务端会话覆盖，
  // 表现就是「刷新后对话像断了 / 显示的不是这个项目的记录」。
  // 初始化先不在这里做，见下方 await Projects.load() 之后。
  // 工作台内联编辑器（顶层 const，不挂 window，直接按标识符调用）
  if (typeof WbEdit !== "undefined") WbEdit.init();
  Notes.init();
  PromptTemplates.init();
  Monitor.init();
  Gallery.init();
  Picker.init();
  AssetLib.init();
  initTopbar();
  await initSettings();

  try {
    await Projects.load();
    // 项目定了再起 Agent：会话按项目分，早起会读错缓存
    if (typeof Agent !== "undefined") Agent.init();
    await Composer.init();
    await Works.load();
    await Monitor.refreshStats();
  } catch (error) {
    Dialog.warn({ title: "操作失败", message: error.message });
    // 项目没拉起来也得把对话装上，否则整个 Agent 都点不开
    if (typeof Agent !== "undefined" && !Agent.orb) Agent.init();
  }

  // 刷新后停在离开时的页面（文本 / 卡片 / 画布）：
  // State.viewMode 启动时已经按 localStorage 初始化，这里必须无条件应用一次，
  // 才能把顶部按钮、笔记区、画布相机都切到正确状态
  if (["text", "card", "canvas"].includes(State.viewMode)) {
    Works.setViewMode(State.viewMode);
  }

  setInterval(() => {
    Works.load().catch(() => {});
    Monitor.refreshStats().catch(() => {});
    window.Composer?.updateSendButton();   // 任务结束后按钮自动从「停止」变回「生成」
  }, 1500);
}

document.addEventListener("DOMContentLoaded", bootstrap);
