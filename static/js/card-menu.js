/* 作品工作台：右键作品卡片 → 近全屏「左大图 + 右操作面板」，
   编辑（裁剪 / 旋转 / 色调）出图后自动切到新作品，方便直接看效果。 */
const CardMenu = {
  taskId: "",        // 当前正在看的作品
  pendingId: "",     // 高清放大等异步任务的 id，出图后自动切过去
  timer: 0,
  actualSize: false,

  init() {
    $("#worksGrid").addEventListener("contextmenu", (event) => {
      const card = event.target.closest(".work-card");
      if (!card) return;
      event.preventDefault();
      this.open(card.dataset.id);
    });

    $("#wbClose").addEventListener("click", () => this.close());
    $("#wbBack").addEventListener("click", () => {
      if (WbEdit.active()) WbEdit.cancel();
      else this.render();
    });
    $("#workbench").addEventListener("click", (event) => {
      if (event.target === $("#workbench")) this.close();
    });
    $("#wbFit").addEventListener("click", () => this.toggleFit());
    // 点图切换「适应窗口 / 实际大小」：编辑态不响应，拖动后松手产生的 click 也不算
    $("#wbMedia").addEventListener("pointerdown", (event) => {
      this._downAt = { x: event.clientX, y: event.clientY };
    });
    $("#wbMedia").addEventListener("click", (event) => {
      if (WbEdit.active()) return;                       // 裁剪 / 预览态一律不切
      if (event.target.closest("video,audio")) return;   // 视频交给原生控件
      const start = this._downAt;
      this._downAt = null;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
      this.toggleFit();
    });
    $("#wbFile").addEventListener("dblclick", async () => {
      const url = $("#wbFile").dataset.renameUrl;
      const task = this.task();
      if (!url || !task) return;
      const changed = await Works.renameMedia(task, url);
      if (changed) { this.adoptTask(State.tasks.find((t) => t.id === task.id) || task); }
    });
    $("#wbDownload").addEventListener("click", () => {
      const task = this.task();
      const url = (task?.images || [])[0];
      if (!url) return;
      const link = document.createElement("a");
      link.href = url;
      link.download = Works.downloadName(task, url);
      link.click();
    });

    $("#wbSideBody").addEventListener("click", (event) => {
      const copy = event.target.closest("[data-wb-copy]");
      if (copy) {
        const text = this.task()?.prompt || "";
        if (!text) return;
        navigator.clipboard?.writeText(text).then(
          () => toast("提示词已复制"),
          () => toast("复制失败", true),
        );
        return;
      }
      const btn = event.target.closest("[data-act]");
      if (!btn) return;
      this.run(btn.dataset.act);
    });
    $("#wbSideFoot").addEventListener("click", (event) => {
      const btn = event.target.closest("[data-act]");
      if (!btn) return;
      this.run(btn.dataset.act);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || $("#workbench").hidden) return;
      // 遮罩弹窗开着时 Esc 只关它，工作台留着
      if (typeof MaskEditor !== "undefined" && !$("#maskLayer").hidden) return;
      // 编辑态先退出编辑，再按一次才关工作台
      if (WbEdit.active()) WbEdit.cancel();
      else this.close();
    });
    window.addEventListener("resize", () => {
      if (!$("#workbench").hidden) this.toggleFit(this.actualSize);
    });
  },

  // ---------- 打开 / 关闭 ----------
  open(taskId) {
    const task = State.tasks.find((item) => item.id === taskId);
    if (!task) return toast("这条作品已经不在了", true);
    if (WbEdit.active()) WbEdit.cancel();
    this.taskId = taskId;
    this.actualSize = false;
    $("#workbench").hidden = false;
    $("#wbBack").hidden = true;
    this.render();
    this.startWatch();
  },

  close() {
    if (WbEdit.active()) WbEdit.cancel();
    $("#workbench").hidden = true;
    this.stopWatch();
    this.taskId = "";
    this.pendingId = "";
  },

  task() {
    return State.tasks.find((item) => item.id === this.taskId) || null;
  },

  /* 新作品（本地编辑 / 放大）产生后：并进列表、立刻切过去预览 */
  adoptTask(created) {
    if (!created?.id) return this.render();
    if (!(State.tasks || []).some((item) => item.id === created.id)) State.tasks.unshift(created);
    if (created.status === "done" && (created.images || []).length) {
      this.pendingId = "";
      this.taskId = created.id;
      this.render();
    } else {
      this.pendingId = created.id;
      toast("已提交，完成后会自动切到新作品");
      this.render();
    }
  },

  // ---------- 渲染 ----------
  render() {
    // 正在编辑（裁剪框 / 实时预览）时不要重绘，否则会打断交互
    if (WbEdit.active()) return;
    const task = this.task();
    // 正在等异步任务（如放大）时，列表里还没有新作品也不要关掉工作台
    if (!task) return this.pendingId ? undefined : this.close();
    this.renderStage(task);
    this.renderSide(task);
    $$(".work-card").forEach((card) => card.classList.toggle("menu-target", card.dataset.id === task.id));
  },

  renderStage(task) {
    const box = $("#wbMedia");
    const url = (task.images || [])[0] || "";
    const isVideo = (task.kind === "video") || /\.(mp4|webm|mov|mkv)$/i.test(url);
    box.innerHTML = !url
      ? `<div class="wb-empty">还没有图片</div>`
      : isVideo
        ? `<video src="${escapeHtml(url)}" controls autoplay muted loop playsinline></video>`
        : `<img src="${escapeHtml(url)}" alt="作品预览">`;
    // 用真实名称（提示词摘要 / 自定义名），双击也能改名
    const name = window.Works?.titleOf ? Works.titleOf(task, url) : decodeURIComponent(url.split("/").pop() || "");
    const size = task.width && task.height ? `${task.width} × ${task.height}` : "";
    $("#wbFile").textContent = [name, size].filter(Boolean).join(" · ") || "—";
    $("#wbFile").dataset.renameUrl = url;
    $("#wbFile").title = "双击可重命名";
    $("#wbSize").textContent = size;
    $("#wbTitle").textContent = task.workflow === "local-edit" ? "本地编辑作品" : "作品信息";
    $("#wbStage").classList.toggle("actual", false);
    this.actualSize = false;
  },

  /* 视频作品才有「提取尾帧」：返回视频地址，不是视频就返回空串 */
  videoOf(task) {
    const url = (task?.images || [])[0] || "";
    if (!url) return "";
    if (task.kind === "video") return url;
    return /\.(mp4|webm|mov|mkv|avi)$/i.test(url) ? url : "";
  },

  /* 局部重绘用的工作流（category = inpaint）：创作区的工作流下拉里不出现，只在这里用 */
  inpaintWorkflows() {
    // 当前实例跑不起来的（缺节点 / 缺模型）不列，免得点了才报错
    return (State.workflows || []).filter((wf) => wf.category === "inpaint" && wf.available !== false);
  },

  /* 视频放大用的工作流（kind = video + category = upscale）：只在大弹窗「画面修复」里出现，
     创作台里照常能在视频工作流里选到 */
  videoUpscaleWorkflows() {
    return (State.workflows || []).filter(
      (wf) => wf.kind === "video" && wf.category === "upscale" && wf.available !== false);
  },

  /* 动作迁移：视频 + 角色图一起吃（needs_video + needs_image），源视频取当前作品 */
  motionWorkflows() {
    return (State.workflows || []).filter(
      (wf) => wf.kind === "video" && wf.needs_video && wf.needs_image && wf.available !== false);
  },

  /* 图片编辑类工作流：吃参考图（needs_image）、不是局部重绘、不是放大/拼接这类专用工具 */
  editWorkflows() {
    return (State.workflows || []).filter((wf) => {
      if (wf.available === false) return false;
      if (wf.kind !== "image" || !wf.needs_image) return false;
      if (wf.category === "inpaint" || wf.category === "tool") return false;
      if (wf.scale || wf.grid || wf.engine === "python") return false;
      return wf.supports_prompt !== false;
    });
  },

  cell(act, label, iconName, { disabled = false, tag = "", placeholder = false } = {}) {
    const cls = placeholder ? ' class="placeholder"' : "";
    return `<button data-act="${act}"${disabled ? " disabled" : ""}${cls}>
      ${icon(iconName)}${escapeHtml(label)}${tag ? `<span class="wb-tag">${escapeHtml(tag)}</span>` : ""}
    </button>`;
  },

  group(title, cells, hint = "") {
    return `
      <div class="wb-group">
        <div class="wb-group-head">${icon("chevron-up")}${escapeHtml(title)}${
          hint ? `<span class="wb-group-hint">${escapeHtml(hint)}</span>` : ""}</div>
        <div class="wb-grid">${cells.join("")}</div>
      </div>`;
  },

  renderSide(task) {
    const hasImage = (task.images || []).length > 0;
    // 音频作品没有画面：图片类的裁剪 / 调色 / 重绘全都不适用，只留下载与存库
    const isAudio = (task.kind === "audio")
      || /\.(flac|wav|mp3|m4a|ogg|opus|aac)$/i.test((task.images || [])[0] || "");
    const canEditImage = hasImage && !isAudio;
    const videoUrl = this.videoOf(task);
    const wf = State.workflows.find((item) => item.id === task.workflow);
    const workflowName = wf?.name || (task.workflow === "local-edit" ? "本地编辑" : (task.workflow || "—"));
    const prompt = task.prompt || "";

    $("#wbSideBody").innerHTML = `
      <div class="wb-info">
        <span>工作流</span><b title="${escapeHtml(workflowName)}">${escapeHtml(workflowName)}</b>
        <span>时间</span><b>${escapeHtml(timeLabel(task.created_at))}</b>
        <span>状态</span><b>${escapeHtml(this.statusText(task))}</b>
      </div>

      <div class="wb-prompt${prompt ? "" : " empty"}">
        <div class="wb-prompt-head">
          <span>提示词 / 说明</span>
          ${prompt ? `<button data-wb-copy>复制</button>` : ""}
        </div>
        <p>${prompt ? escapeHtml(prompt) : "这条作品没有提示词"}</p>
      </div>

      ${this.group("快速编辑", [
        this.cell("crop", "裁剪", "crop", { disabled: !canEditImage }),
        this.cell("rotate", "旋转翻转", "rotate", { disabled: !canEditImage }),
        this.cell("tone", "色调调整", "sliders", { disabled: !canEditImage }),
        this.cell("upscale", "高清放大", "expand", { disabled: !canEditImage }),
        this.cell("last-frame", "提取尾帧", "image", { disabled: !videoUrl }),
      ])}

      ${this.group("画面修复", [
        this.cell("edit", "图片编辑", "edit", { disabled: !canEditImage || !this.editWorkflows().length }),
        this.cell("inpaint", "局部重绘", "mask", { disabled: !canEditImage || !this.inpaintWorkflows().length }),
        this.cell("video-upscale", "视频放大", "expand", { disabled: !videoUrl || !this.videoUpscaleWorkflows().length }),
        this.cell("video-motion", "动作迁移", "video", { disabled: !videoUrl || !this.motionWorkflows().length }),
      ], this.editWorkflows().length || this.inpaintWorkflows().length || this.videoUpscaleWorkflows().length
        || this.motionWorkflows().length ? "" : "需要图片编辑 / 视频放大 / 动作迁移工作流")}

      ${this.group("更多工具", [
        this.cell("refetch", "拿最新图片", "ref"),
        this.cell("library", "添加到资产库", "folder", { disabled: !hasImage }),
        this.cell("to-canvas", "发送到画布", "canvas", { disabled: !hasImage }),
        this.cell("prompt", "发送提示词", "send", { disabled: !prompt }),
        this.cell("download", isAudio ? "下载音频" : "下载图片", "download", { disabled: !hasImage }),
      ])}`;

    $("#wbSideFoot").innerHTML = `
      <button class="wb-cta" data-act="regen">${icon("sparkle")}用同样设置再生成${isAudio ? "一段" : "一张"}</button>
      <button class="wb-danger" data-act="remove">${icon("trash")}移除作品记录</button>`;
  },

  statusText(task) {
    const map = {
      queued: "排队中", submitting: "提交中", running: `生成中 ${task.progress || 0}%`,
      done: "已完成", error: task.error || "生成失败", cancelled: "已取消",
    };
    return map[task.status] || task.status || "—";
  },

  toggleFit(force) {
    if (WbEdit.active()) return;   // 编辑态容器尺寸变了会让裁剪框错位
    this.actualSize = typeof force === "boolean" ? force : !this.actualSize;
    $("#wbStage").classList.toggle("actual", this.actualSize);
  },

  // ---------- 轮询：异步任务出图后自动切过去 ----------
  startWatch() {
    this.stopWatch();
    this.timer = setInterval(() => {
      if ($("#workbench").hidden) return this.stopWatch();
      const current = this.task();
      if (current && (current.status === "running" || current.status === "queued")) {
        // 当前作品自己还在跑（如正在放大），到点了刷新一次展示
        const before = JSON.stringify(current.images || []);
        setTimeout(() => {
          if (!this.task()) return;
          if (JSON.stringify(this.task().images || []) !== before) this.render();
        }, 60);
      }
      if (!this.pendingId) return;
      const done = (State.tasks || []).find((item) => item.id === this.pendingId);
      if (done && done.status === "done" && (done.images || []).length) {
        this.pendingId = "";
        const target = done.id;
        this.taskId = target;
        this.render();
        toast("处理完成，已切到新作品");
      } else if (done && done.status === "error") {
        this.pendingId = "";
        toast(done.error || "放大失败", true);
      }
    }, 800);
  },

  stopWatch() {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
  },

  // ---------- 动作 ----------
  async run(act) {
    const task = this.task();
    if (!task) return;
    const first = (task.images || [])[0] || "";
    const needImage = () => {
      if (first) return true;
      Dialog.warn({ title: "还没有图片", message: "这条作品还没出图，先等生成完成。" });
      return false;
    };

    if (["crop", "rotate", "tone", "upscale"].includes(act)) {
      if (!needImage()) return;
      return void WbEdit.begin(act);
    }
    if (act === "refetch") {
      if (!task.prompt_id && !(task.images || []).length) {
        return Dialog.warn({
          title: "这条记录还没提交过",
          message: "它没有 ComfyUI 的 prompt_id，找不回图片，只能用原提示词重新生成。",
        });
      }
      const result = await Works.refetch(task.id);
      if (result) setTimeout(() => this.render(), 400);
      return;
    }
    if (act === "library") {
      if (!needImage()) return;
      return void AssetLib.openSave("project", first, task.prompt || "");
    }
    if (act === "to-canvas") return this.sendToCanvas(task);
    if (act === "prompt") {
      if (!task.prompt) return toast("这条作品没有提示词", true);
      this.close();
      Composer.setPrompt(task.prompt);
      return void toast("提示词已送到创作框");
    }
    if (act === "download") {
      if (!needImage()) return;
      const link = document.createElement("a");
      link.href = first;
      link.download = Works.downloadName(task, first);
      link.click();
      return;
    }
    if (act === "edit") {
      if (!needImage()) return;
      return void this.openEditPanel(task, first);
    }
    if (act === "inpaint") {
      if (!needImage()) return;
      if (!this.inpaintWorkflows().length) {
        return Dialog.warn({
          title: "还没有局部重绘工作流",
          message: "把局部重绘工作流放进 workflows/ 目录（category 设为 inpaint）后，这里就能直接选它重绘。",
        });
      }
      const name = window.Works?.titleOf ? Works.titleOf(task, first) : "";
      return void MaskEditor.open({
        url: first,
        name,
        label: "作品",
        projectId: task.project_id || State.activeId,
        onCreated: (created) => this.adoptTask(created),
      });
    }
    if (act === "last-frame") {
      const video = this.videoOf(task);
      if (!video) return toast("这条作品不是视频", true);
      return this.lastFrame(task, video);
    }
    if (act === "video-upscale") {
      const video = this.videoOf(task);
      if (!video) return toast("这条作品不是视频", true);
      return this.videoUpscale(task, video);
    }
    if (act === "video-motion") {
      const video = this.videoOf(task);
      if (!video) return toast("这条作品不是视频", true);
      return this.motionTransfer(task, video);
    }
    if (act === "regen") return this.regenerate(task);
    if (act === "remove") return this.remove(task);

    const label = { edit: "图片编辑" }[act] || "该功能";
    Dialog.info({
      title: `${label}尚未接入`,
      message: "入口已占位，等接入对应的 ComfyUI 编辑工作流（重绘 / 局部遮罩）后就能直接用这张图处理。",
    });
  },

  /* 图片编辑：选工作流 + 写要求 → 以这张作品为参考图提交（结果作为新作品） */
  async openEditPanel(task, url) {
    const list = this.editWorkflows();
    if (!list.length) {
      return Dialog.warn({
        title: "还没有图片编辑工作流",
        message: "接入一个「吃参考图 + 有提示词」的图片工作流（如 qwen-image-2.1-图片编辑）后，这里就能直接选它改图。",
      });
    }
    // 记住上次用的那个，重复改图不用每次重选
    const saved = localStorage.getItem("wwdm-wb-edit-workflow") || "";
    const preferred = list.find((wf) => wf.id === saved) || list.find((wf) => wf.id === "qwen-image-2.1-图片编辑") || list[0];
    const options = list.map((wf) => `<option value="${escapeHtml(wf.id)}"${wf.id === preferred.id ? " selected" : ""}>${escapeHtml(wf.name || wf.id)}</option>`).join("");
    const value = await new Promise((resolve) => {
      const layer = $("#promptLayer");
      const input = $("#promptField");
      if (!layer || !input) return resolve(null);
      $("#promptTitle").textContent = "图片编辑";
      $("#promptLabel").innerHTML = "改哪里、改成什么（参考图就是这张作品）"
        + `<select id="wbEditWorkflow" style="margin-top:6px;width:100%">${options}</select>`;
      $("#promptLabel").hidden = false;
      $("#promptOk").textContent = "开始编辑";
      $("#promptCancel").textContent = "取消";
      input.value = "";
      input.placeholder = "例如：把天空换成黄昏，人物服装改成深蓝，保持脸不变";
      layer.hidden = false;
      input.focus();
      const finish = (result) => {
        layer.hidden = true;
        $("#promptOk").removeEventListener("click", ok);
        $("#promptCancel").removeEventListener("click", cancel);
        input.removeEventListener("keydown", onKey);
        resolve(result);
      };
      const ok = () => {
        const wf = $("#wbEditWorkflow")?.value || preferred.id;
        if (!input.value.trim()) {
          toast("写一句要改什么，模型才知道怎么做", true);
          return;
        }
        finish({ workflow: wf, prompt: input.value.trim() });
      };
      const cancel = () => finish(null);
      const onKey = (event) => {
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); ok(); }
        if (event.key === "Escape") { event.preventDefault(); cancel(); }
      };
      $("#promptOk").addEventListener("click", ok);
      $("#promptCancel").addEventListener("click", cancel);
      input.addEventListener("keydown", onKey);
    });
    $("#promptLabel").innerHTML = "";
    if (!value) return;
    localStorage.setItem("wwdm-wb-edit-workflow", value.workflow);
    try {
      toast("正在提交图片编辑…");
      const imported = await API.importReferences([{ source: "project", name: url }]);
      const refName = imported?.items?.[0]?.name;
      if (!refName) throw new Error("参考图没能送进 ComfyUI");
      const created = await API.generate({
        project_id: task.project_id || State.activeId,
        prompt: value.prompt,
        workflow: value.workflow,
        params: { image: refName, batch: 1 },
      });
      if (created?.id) {
        toast("已提交，完成后自动切到新作品");
        this.adoptTask(created);
        window.Main?.refreshAll();
      }
    } catch (error) {
      Dialog.warn({ title: "图片编辑失败", message: error.message });
    }
  },

  /* 取视频最后一帧 → 新建一张图片作品，并自动切过去看 */
  /* 视频放大：问倍数 + 试跑秒数 → 把这段视频导进 ComfyUI → 提交（结果是新的视频作品） */
  async videoUpscale(task, video) {
    const list = this.videoUpscaleWorkflows();
    if (!list.length) {
      return Dialog.warn({
        title: "还没有视频放大工作流",
        message: "把视频放大工作流放进 workflows/ 目录（kind = video、category = upscale）后，这里就能直接放大这段视频。",
      });
    }
    const saved = localStorage.getItem("wwdm-wb-video-upscale-workflow") || "";
    const wf = list.find((item) => item.id === saved) || list[0];
    const scale = wf.scale || { min: 1, max: 4, step: 0.25, default: 2 };
    const value = await this.promptVideoUpscale(scale);
    if (!value) return;
    const { factor, preview } = value;
    localStorage.setItem("wwdm-wb-video-upscale-workflow", wf.id);
    try {
      toast("正在准备视频并提交放大…");
      const imported = await API.importReferences([{ source: "project", name: video }]);
      const refName = imported?.items?.[0]?.name;
      if (!refName) throw new Error("视频没能送进 ComfyUI");
      const created = await API.generate({
        project_id: task.project_id || State.activeId,
        prompt: "",
        workflow: wf.id,
        params: { video: refName, scale: factor, preview_seconds: preview },
      });
      if (created?.id) {
        toast("已提交视频放大，完成后自动切到新作品");
        this.adoptTask(created);
        window.Main?.refreshAll?.();
      }
    } catch (error) {
      Dialog.warn({ title: "视频放大提交失败", message: error.message });
    }
  },

  /* 动作迁移：源视频（当前作品）+ 角色图（本地选）+ 一句「替换谁」+ 像素预算 / 处理秒数 / 开关 → 提交（结果是新视频作品） */
  async motionTransfer(task, video) {
    const list = this.motionWorkflows();
    if (!list.length) {
      return Dialog.warn({
        title: "还没有动作迁移工作流",
        message: "把「minimax-h3-动作迁移」工作流放进 workflows/ 目录（kind = video、needs_image + needs_video）后，这里就能直接迁移这段视频的动作。",
      });
    }
    const wf = list[0];
    const value = await this.promptMotionTransfer();
    if (!value) return;
    const projectId = task.project_id || State.activeId;
    try {
      toast("正在上传角色图并提交动作迁移…");
      const uploaded = await API.uploadReferences([value.imageFile], projectId);
      const imageName = uploaded?.items?.[0]?.name;
      if (!imageName) throw new Error("角色图没能传进 ComfyUI");
      const imported = await API.importReferences([{ source: "project", name: video }]);
      const videoName = imported?.items?.[0]?.name;
      if (!videoName) throw new Error("源视频没能送进 ComfyUI");
      const created = await API.generate({
        project_id: projectId,
        prompt: value.who,
        workflow: wf.id,
        params: {
          image: imageName, video: videoName,
          megapixels: value.megapixels, preview_seconds: value.preview_seconds,
          turbo: value.turbo, keep_audio: value.keep_audio,
        },
      });
      if (created?.id) {
        toast("已提交动作迁移，完成后自动切到新作品");
        this.adoptTask(created);
        window.Main?.refreshAll?.();
      }
    } catch (error) {
      Dialog.warn({ title: "动作迁移提交失败", message: error.message });
    }
  },

  /* 动作迁移弹窗：角色图 + 替换谁 + 像素预算 + 处理秒数 + Turbo / 保留原声 */
  promptMotionTransfer() {
    return new Promise((resolve) => {
      const layer = $("#promptLayer");
      const input = $("#promptField");
      const labelBox = $("#promptLabel");
      if (!layer || !input) return resolve(null);
      const prevTitle = $("#promptTitle").textContent;
      const prevLabel = labelBox.innerHTML;
      const prevLabelHidden = labelBox.hidden;
      const prevOk = $("#promptOk").textContent;
      const prevCancel = $("#promptCancel").textContent;

      $("#promptTitle").textContent = "动作迁移（角色替换）";
      labelBox.innerHTML = `
        <span class="vu-row"><b>角色图</b><em>三视图 / 立绘 / 单张人像</em>
          <input id="mtImage" type="file" accept="image/*" style="width:170px;text-align:left"></span>
        <span class="vu-row"><b>替换谁</b><em>一句话，例如「穿短款旗袍的人」</em>
          <input id="mtWho" type="text" placeholder="要替换的人" style="width:170px;text-align:left"></span>
        <span class="vu-row"><b>像素预算</b><em>0.2 – 2.0（默认 1）</em>
          <input id="mtMp" type="number" min="0.2" max="2" step="0.1" value="1"></span>
        <span class="vu-row"><b>处理秒数</b><em>0 = 整段；N = 只迁移前 N 秒</em>
          <input id="mtSec" type="number" min="0" step="1" value="0"></span>
        <span class="vu-row"><b>Turbo 加速</b><em>开 = 4 步快出；关 = 20 步</em>
          <input id="mtTurbo" type="checkbox" checked style="width:auto;height:auto"></span>
        <span class="vu-row"><b>保留原声</b><em>沿用源视频音轨</em>
          <input id="mtKeep" type="checkbox" checked style="width:auto;height:auto"></span>`;
      labelBox.hidden = false;
      $("#promptOk").textContent = "开始迁移";
      $("#promptCancel").textContent = "取消";
      input.value = "";
      input.placeholder = "";
      input.hidden = true;
      layer.hidden = false;
      const whoInput = $("#mtWho");
      whoInput?.focus();

      const finish = (result) => {
        layer.hidden = true;
        input.hidden = false;
        labelBox.innerHTML = prevLabel;
        labelBox.hidden = prevLabelHidden;
        $("#promptTitle").textContent = prevTitle;
        $("#promptOk").textContent = prevOk;
        $("#promptCancel").textContent = prevCancel;
        $("#promptOk").removeEventListener("click", ok);
        $("#promptCancel").removeEventListener("click", cancel);
        [whoInput, $("#mtMp"), $("#mtSec")].forEach((el) => el?.removeEventListener("keydown", onKey));
        resolve(result);
      };
      const ok = () => {
        const file = $("#mtImage")?.files?.[0];
        const who = String(whoInput?.value || "").trim();
        const mp = Number(String($("#mtMp")?.value || "1").trim());
        const sec = Number(String($("#mtSec")?.value || "0").trim());
        if (!file) return toast("先选一张角色图（图片文件）", true);
        if (!who) return toast("写一句要替换谁，例如「穿短款旗袍的人」", true);
        if (!Number.isFinite(mp) || mp < 0.2 || mp > 2) return toast("像素预算要在 0.2 – 2.0 之间", true);
        if (!Number.isFinite(sec) || sec < 0) return toast("处理秒数要填 0 或正整数（0 = 整段）", true);
        finish({
          imageFile: file, who,
          megapixels: Math.round(mp * 100) / 100,
          preview_seconds: Math.min(3600, Math.floor(sec)),
          turbo: !!$("#mtTurbo")?.checked,
          keep_audio: !!$("#mtKeep")?.checked,
        });
      };
      const cancel = () => finish(null);
      const onKey = (event) => {
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); ok(); }
        if (event.key === "Escape") { event.preventDefault(); cancel(); }
      };
      $("#promptOk").addEventListener("click", ok);
      $("#promptCancel").addEventListener("click", cancel);
      [whoInput, $("#mtMp"), $("#mtSec")].forEach((el) => el?.addEventListener("keydown", onKey));
    });
  },

  /* 视频放大弹窗：放大倍数 + 试跑秒数（0 = 整段） */
  promptVideoUpscale(scale) {
    return new Promise((resolve) => {
      const layer = $("#promptLayer");
      const input = $("#promptField");
      const labelBox = $("#promptLabel");
      if (!layer || !input) return resolve(null);
      const prevTitle = $("#promptTitle").textContent;
      const prevLabel = labelBox.innerHTML;
      const prevLabelHidden = labelBox.hidden;
      const prevOk = $("#promptOk").textContent;
      const prevCancel = $("#promptCancel").textContent;

      $("#promptTitle").textContent = "视频放大";
      labelBox.innerHTML = `
        <span class="vu-row"><b>放大倍数</b><em>${scale.min} – ${scale.max} 倍</em>
          <input id="vuScale" type="number" min="${scale.min}" max="${scale.max}" step="${scale.step ?? 0.25}"
                 value="${scale.default ?? 2}"></span>
        <span class="vu-row"><b>试跑秒数</b><em>0 = 整段；N = 从 0 秒起放大前 N 秒</em>
          <input id="vuPreview" type="number" min="0" step="1" value="0"></span>`;
      labelBox.hidden = false;
      $("#promptOk").textContent = "开始放大";
      $("#promptCancel").textContent = "取消";
      input.value = "";
      input.placeholder = "";
      // 倍数和试跑秒数直接用上面的两个输入框；promptField 藏在后面只当占位
      input.hidden = true;
      layer.hidden = false;
      const scaleInput = $("#vuScale");
      const previewInput = $("#vuPreview");
      scaleInput?.focus();
      scaleInput?.select();

      const finish = (result) => {
        layer.hidden = true;
        input.hidden = false;
        labelBox.innerHTML = prevLabel;
        labelBox.hidden = prevLabelHidden;
        $("#promptTitle").textContent = prevTitle;
        $("#promptOk").textContent = prevOk;
        $("#promptCancel").textContent = prevCancel;
        $("#promptOk").removeEventListener("click", ok);
        $("#promptCancel").removeEventListener("click", cancel);
        [scaleInput, previewInput].forEach((el) => el?.removeEventListener("keydown", onKey));
        resolve(result);
      };
      const ok = () => {
        const factor = Number(String(scaleInput?.value ?? "").trim());
        const preview = Number(String(previewInput?.value ?? "").trim() || 0);
        if (!Number.isFinite(factor) || factor < scale.min || factor > scale.max) {
          return toast(`放大倍数要在 ${scale.min} – ${scale.max} 之间`, true);
        }
        if (!Number.isFinite(preview) || preview < 0) {
          return toast("试跑秒数要填 0 或正整数（0 = 整段）", true);
        }
        finish({ factor, preview: Math.min(3600, Math.floor(preview)) });
      };
      const cancel = () => finish(null);
      const onKey = (event) => {
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); ok(); }
        if (event.key === "Escape") { event.preventDefault(); cancel(); }
      };
      $("#promptOk").addEventListener("click", ok);
      $("#promptCancel").addEventListener("click", cancel);
      [scaleInput, previewInput].forEach((el) => el?.addEventListener("keydown", onKey));
    });
  },

  async lastFrame(task, url) {
    if (this._frameBusy) return;
    this._frameBusy = true;
    toast("正在提取视频尾帧…");
    try {
      const result = await API.videoLastFrame(url, task.project_id || State.activeId);
      if (!result?.task) return toast("没有取到尾帧", true);
      this.adoptTask(result.task);         // 直接切到新图
      window.Main?.refreshAll?.();         // 作品列表 / 画布同步这条新任务
      toast("已生成尾帧图片");
    } catch (error) {
      Dialog.warn({ title: "提取尾帧失败", message: error.message });
    } finally {
      this._frameBusy = false;
    }
  },

  /* 把这张作品作为素材节点发到无限画布，方便从它拉线继续创作 */
  async sendToCanvas(task) {
    const url = (task.images || [])[0];
    if (!url) return toast("这条作品还没有图片", true);
    if (task.project_id && State.activeId && task.project_id !== State.activeId) {
      return Dialog.warn({
        title: "不在当前项目",
        message: "这张作品属于其他项目。先切换到那个项目，再发送到画布。",
      });
    }
    this.close();
    if (State.viewMode !== "canvas") Works.setViewMode("canvas");
    // 等画布切好、项目布局同步完再放节点
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 80)));
    const canvas = window.Canvas;
    if (!canvas) return toast("画布还没准备好", true);
    const point = canvas.viewCenterWorld?.() || { x: 0, y: 0 };
    const fileName = decodeURIComponent(url.split("/").pop() || "") || "作品";
    const ids = canvas.placeAssets([{
      name: fileName,
      source: "project",
      kind: task.kind === "video" ? "video" : "image",
      origin: (task.prompt || "").slice(0, 60) || fileName,
      url,
      ref: { source: "project", name: url },
      width: task.width,
      height: task.height,
      task_id: task.id,
    }], point) || [];
    if (ids.length) canvas.select(ids[ids.length - 1]);
    toast("已发送到画布，可以从这个素材拉线继续创作");
  },

  /* 旧版本作品没有存参数快照：至少把当时用的 LoRA / 底模 / 负面词按原样带回去，
     其余参数（步数、采样器…）沿用当前设置 —— 这样改过 LoRA 也能按原图重出。 */
  legacySnapshot(task) {
    const snapshot = {};
    (task.loras || []).slice(0, 5).forEach((lora, index) => {
      if (!lora?.name) return;
      snapshot[`lora_${index + 1}`] = lora.name;
      if (lora.strength != null) snapshot[`lora_${index + 1}_strength`] = String(lora.strength);
    });
    if (task.model) snapshot.unet = task.model;
    if (task.negative) snapshot.negative = task.negative;
    return Object.keys(snapshot).length ? snapshot : null;
  },

  async regenerate(task) {
    if (!task.workflow || task.workflow === "local-edit") {
      return Dialog.warn({ title: "无法重复", message: "本地编辑的作品没有对应工作流，请重新选一张原图处理。" });
    }
    // 新作品直接用完整参数快照；旧作品至少还原 LoRA / 底模 / 负面词
    const saved = task.workflow_params;
    const snapshot = (saved && Object.keys(saved).length ? saved : null) || this.legacySnapshot(task);
    try {
      const created = await API.generate({
        project_id: task.project_id || State.activeId,
        prompt: task.prompt || "",
        workflow: task.workflow,
        params: task.params || {},
        workflow_params: snapshot,
      });
      if (created?.id) {
        toast(snapshot ? "已按原图的 LoRA / 参数重新提交" : "已按相同设置重新提交");
        window.Main?.refreshAll();
      }
    } catch (error) {
      Dialog.warn({ title: "重新生成失败", message: error.message });
    }
  },

  async remove(task) {
    if (!await Dialog.confirm({
      title: "移除作品记录",
      message: "确定从列表移除这张作品吗？本地图片文件不会被删除。",
      confirmText: "移除记录",
    })) return;
    try {
      await API.deleteTask(task.id);
      this.close();
      window.Main?.refreshAll();
    } catch (error) {
      Dialog.warn({ title: "操作失败", message: error.message });
    }
  },
};
