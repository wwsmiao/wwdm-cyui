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
  const UPDATE_FALLBACK_APP = "G:////wwdm-cyui////wwdm-cyui【这里改成你的 CYUI 软件安装路径】";
  const UPDATE_FALLBACK_COMFY = "G:////wwdm-cyui////ComfyUI【这里改成你的 ComfyUI 根目录】";
  const UPDATE_FALLBACK_PY = "G:////wwdm-cyui////python312////python.exe【这里改成启动 ComfyUI 的 python 路径】";

  const updateCodeText = (appDir) => `请为我更新这个仓库的代码 https://github.com/wwsmiao/wwdm-cyui 到我的软件，路径为：${appDir}

要求：
1. 动手前先备份 data 目录，并记下 workflows/ 与 skills/ 下我改过的文件；
2. 只覆盖程序文件（app.py、api/、core/、static/、templates/、workflows/、skills/ 与依赖清单），
   不要删除或覆盖 data/、static/outputs/、我的项目与作品；
3. 依赖有变化就装（缺 Python 包时告诉我用哪个解释器）；
4. 更新完重启软件，确认首页能打开、AI 对话能正常回话；
5. 最后汇报：拉到的提交号、改了哪些文件、有没有冲突或需要我手动处理的。`;

  const updateDepsText = (comfyDir, pyPath) => `根据这个 https://github.com/wwsmiao/wwdm-cyui 仓库，配置好该仓库所需要的所有模型、插件和依赖，我的 comfyui 根目录为：${comfyDir}，该 comfyui 使用的 python 路径为：${pyPath}

要求：
1. 先读仓库里的项目清单（core/manifest.py 生成的清单，或软件里「设置 → 项目清单」的内容），
   按清单逐项核对 ComfyUI/custom_nodes 与 ComfyUI/models 下对应文件是否齐全；
2. 缺的节点从清单里的仓库地址 clone 到 custom_nodes（装完记得装它自己的 requirements）；
3. 缺的模型按清单里的下载地址放到对应 models 子目录，文件名与清单保持一致；
4. Python 依赖用上面这个 python 执行 pip install，装完重启 ComfyUI；
5. 全程不要删我已有的节点和模型；同名文件先备份再覆盖；
6. 最后给我一份清单：缺了什么、补了什么、哪些必须我手动下载（要登录或网盘的）。`;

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
    // 用户改过（dataset.edited）就不再动，避免每次进设置把人家填的路径冲掉
    if (force || !codeBox.dataset.edited) codeBox.value = updateCodeText(appDir);
    if (force || !depsBox.dataset.edited) depsBox.value = updateDepsText(comfyDir, pyPath);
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
