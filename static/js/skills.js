/* 设置 → 技能：本地 skills/ 目录里的 SKILL.md 列表、启停、导入、预览 */
const Skills = {
  data: [],
  loaded: false,
  openId: "",

  async load(force = false) {
    if (this.loaded && !force) return;
    const list = $("#skillList");
    if (list && !this.loaded) list.innerHTML = `<div class="wf-empty">正在读取技能…</div>`;
    try {
      const data = await API.listSkills();
      this.data = data.skills || [];
      this.root = data.root || "";
      this.repo = data.repo || "";
      const input = $("#skillRepoUrl");
      if (input && !input.value) input.value = this.repo;
      this.loaded = true;
      this.bindImport();
      this.render();
    } catch (error) {
      if (list) list.innerHTML = `<div class="wf-empty">读取失败：${escapeHtml(error.message)}</div>`;
    }
  },

  bindImport() {
    const btn = $("#skillImport");
    if (!btn || btn._bound) return;
    btn.addEventListener("click", () => this.importFromRepo());
    btn._bound = true;
  },

  render() {
    const box = $("#skillList");
    if (!box) return;
    const status = $("#skillStatus");
    const on = this.data.filter((item) => item.enabled !== false).length;
    const masters = this.data.filter((item) => !item.parent);
    const childCount = this.data.length - masters.length;
    const kits = masters.filter((item) => (item.children || []).length).length;
    const singles = masters.length - kits;
    if (status) {
      status.textContent = this.data.length
        ? `已装 ${this.data.length} 个技能${childCount
          ? `（${kits} 个套件${singles ? ` + ${singles} 个独立技能` : ""}，套件含 ${childCount} 个环节）`
          : ""}，启用 ${on} 个 · 目录 ${this.root || "skills/"}`
        : "还没有技能。可以填上面的仓库地址导入，或把技能文件夹直接放进项目的 skills/ 目录。";
    }
    if (!this.data.length) {
      box.innerHTML = `<div class="wf-empty">暂无技能</div>`;
      return;
    }
    box.innerHTML = masters.map((item) => {
      const enabled = item.enabled !== false;
      const files = (item.files || []).length;
      const refs = (item.references || []).length;
      const scripts = (item.scripts || []).length;
      const children = item.children || [];
      return `
        <div class="skill-item ${enabled ? "" : "off"}" data-id="${escapeHtml(item.id)}">
          <div class="skill-head">
            <div class="skill-title">
              <strong>${escapeHtml(item.name || item.id)}</strong>
              ${item.version ? `<em>v${escapeHtml(item.version)}</em>` : ""}
            </div>
            <button type="button" class="switch" data-skill-toggle="${escapeHtml(item.id)}"
                    role="switch" aria-checked="${enabled}"><span></span></button>
          </div>
          <p class="skill-desc">${escapeHtml(item.summary || "（没有描述）")}</p>
          <div class="skill-meta">
            <span>${files} 文件</span><span>细则 ${refs}</span><span>脚本 ${scripts}</span>
            ${children.length ? `<span class="skill-kit">套件 · ${children.length} 环节</span>` : ""}
          </div>
          ${children.length ? `
            <details class="skill-children">
              <summary>展开 ${children.length} 个环节</summary>
              ${children.map((childId) => {
                const child = this.data.find((row) => row.id === childId) || { id: childId };
                const childOn = child.enabled !== false;
                return `
                  <div class="skill-child ${childOn ? "" : "off"}" data-id="${escapeHtml(childId)}">
                    <div class="skill-child-main">
                      <b>${escapeHtml(child.name || childId)}</b>
                      <em>${escapeHtml(child.summary || "（没有描述）")}</em>
                    </div>
                    <div class="skill-child-actions">
                      <button type="button" class="soft-btn" data-skill-view="${escapeHtml(childId)}">说明</button>
                      <button type="button" class="switch" data-skill-toggle="${escapeHtml(childId)}"
                              role="switch" aria-checked="${childOn}"><span></span></button>
                    </div>
                  </div>`;
              }).join("")}
            </details>` : ""}
          <div class="skill-foot">
            <button type="button" class="soft-btn" data-skill-view="${escapeHtml(item.id)}">查看说明</button>
            <button type="button" class="soft-btn danger" data-skill-del="${escapeHtml(item.id)}">删除</button>
          </div>
        </div>`;
    }).join("");

    $$("[data-skill-toggle]", box).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.skillToggle;
        const next = btn.getAttribute("aria-checked") !== "true";
        btn.setAttribute("aria-checked", String(next));
        try {
          await API.toggleSkill(id, next);
          const row = this.data.find((item) => item.id === id);
          if (row) row.enabled = next;
          this.render();
          toast(next ? "已启用" : "已停用，Agent 不会再自动查它");
        } catch (error) {
          btn.setAttribute("aria-checked", String(!next));
          toast(error.message, true);
        }
      });
    });
    $$("[data-skill-view]", box).forEach((btn) => {
      btn.addEventListener("click", () => this.preview(btn.dataset.skillView).catch((e) => toast(e.message, true)));
    });
    $$("[data-skill-del]", box).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.skillDel;
        const ok = await Dialog.confirm({
          title: "删除技能",
          message: `从 skills/ 目录删掉「${id}」？删了要重新导入才能用（删前会自动备份到 data/skills_backup/）。`,
        });
        if (!ok) return;
        try {
          const result = await API.deleteSkill(id);
          toast(result.backup ? "已删除（备份在 data/skills_backup）" : "已删除");
          await this.load(true);
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  },

  async preview(id) {
    const box = $("#skillPreview");
    if (!box) return;
    if (this.openId === id) {
      this.openId = "";
      box.hidden = true;
      box.textContent = "";
      return;
    }
    box.hidden = false;
    box.textContent = "正在读取…";
    const detail = await API.skillDetail(id);
    this.openId = id;
    const head = `# ${detail.name || id}${detail.version ? ` v${detail.version}` : ""}\n\n`;
    const files = (detail.files || []).map((file) => file.path).join("\n");
    box.textContent = `${head}${detail.content || ""}\n\n---\n文件：\n${files}`;
    box.scrollTop = 0;
  },

  async importFromRepo() {
    const input = $("#skillRepoUrl");
    const url = (input?.value || "").trim();
    if (!url) return toast("先填仓库地址", true);
    const btn = $("#skillImport");
    const label = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = "导入中…"; }
    try {
      const result = await API.importSkills(url);
      const names = (result.installed || []).map((item) => item.name || item.id).join("、");
      toast(`已导入 ${result.installed?.length || 0} 个技能：${names || "无"}`);
      await this.load(true);
    } catch (error) {
      toast(error.message, true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label || "导入"; }
    }
  },
};
