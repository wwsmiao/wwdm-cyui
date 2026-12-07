/* 所有后端接口集中在这里，页面逻辑不直接写 URL */
const API = {
  listProjects: () => request("/api/projects"),
  createProject: (name) => request("/api/projects", { method: "POST", body: { name } }),
  duplicateProject: (id) => request(`/api/projects/${id}/duplicate`, { method: "POST" }),
  batchDeleteProjects: (ids) => request("/api/projects/batch-delete", { method: "POST", body: { ids } }),
  activateProject: (id) => request(`/api/projects/${id}/activate`, { method: "POST" }),
  renameProject: (id, name) => request(`/api/projects/${id}`, { method: "PATCH", body: { name } }),
  saveNotes: (id, notes) => request(`/api/projects/${id}/notes`, { method: "PUT", body: { notes } }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: "DELETE" }),

  listWorkflows: () => request("/api/workflows"),
  projectLayout: (id) => request(`/api/projects/${id}/layout`),
  saveProjectLayout: (id, layout) =>
    request(`/api/projects/${id}/layout`, { method: "PUT", body: { layout } }),
  workflowParams: (id) => request(`/api/workflows/${encodeURIComponent(id)}/params`),
  generate: (payload) => request("/api/generate", { method: "POST", body: payload }),
  runPrompt: (body, opts = {}) => request("/api/prompt/run", { method: "POST", body, ...opts }),
  interruptComfy: () => request("/api/comfy/interrupt", { method: "POST" }),
  comfyStatus: () => request("/api/comfy/status"),
  about: () => request("/api/about"),
  promptTemplates: () => request("/api/prompt-templates"),
  savePromptTemplates: (templates, bindings) =>
    request("/api/prompt-templates", { method: "PUT", body: { templates, bindings } }),
  deepseekModels: (body) => request("/api/deepseek/models", { method: "POST", body }),
  tasks: (projectId) => request(`/api/projects/${projectId}/tasks`),
  task: (id) => request(`/api/tasks/${encodeURIComponent(id)}`),
  clearTasks: (projectId) => request(`/api/projects/${projectId}/tasks/clear`, { method: "POST" }),
  cancelTask: (id) => request(`/api/tasks/${id}/cancel`, { method: "POST" }),
  reclaimTask: (id) => request(`/api/tasks/${id}/reclaim`, { method: "POST" }),
  deleteTask: (id) => request(`/api/tasks/${id}`, { method: "DELETE" }),
  deleteImages: (items) => request("/api/images/delete", { method: "POST", body: { items } }),
  // 本地图片编辑：裁剪 / 旋转翻转 / 色调，直接出新作品
  editImage: (url, op, options = {}) =>
    request("/api/images/edit", { method: "POST", body: { url, op, options } }),
  // 本地取视频尾帧（ffmpeg）：输出一张新的图片作品。ref 是节点上的素材引用，
  // 用来读取 ComfyUI 素材目录 / 资产库里的视频（项目作品只靠 url 就够）
  // 多段视频按顺序拼成一条成片（本地 ffmpeg）
  concatVideo: (payload) => request("/api/video/concat", { method: "POST", body: payload }),
  videoLastFrame: (url, projectId = "", ref = null) =>
    request("/api/video/last-frame", { method: "POST", body: { url, project_id: projectId, ref } }),

  // 资产库：分类=文件夹，资产=文件
  libraryAssets: (category = "") =>
    request(`/api/library/assets${category ? `?category=${encodeURIComponent(category)}` : ""}`),
  libraryCreateCategory: (name) => request("/api/library/categories", { method: "POST", body: { name } }),
  libraryRenameCategory: (name, to) => request("/api/library/categories", { method: "PATCH", body: { name, to } }),
  libraryDeleteCategory: (name) => request("/api/library/categories", { method: "DELETE", body: { name } }),
  libraryAdd: (payload) => request("/api/library/items", { method: "POST", body: payload }),
  savePromptText: (text, title = "") =>
    request("/api/library/prompts", { method: "POST", body: { text, title } }),
  libraryMove: (payload) => request("/api/library/items", { method: "PATCH", body: payload }),
  libraryCopyItem: (payload) => request("/api/library/items/copy", { method: "POST", body: payload }),
  libraryRenameItem: (payload) => request("/api/library/items/rename", { method: "PATCH", body: payload }),
  libraryCopyCategory: (payload) => request("/api/library/categories/copy", { method: "POST", body: payload }),
  libraryRemove: (payload) => request("/api/library/items", { method: "DELETE", body: payload }),
  comfyDelete: (source, name) => request("/api/comfy/delete", { method: "POST", body: { source, name } }),

  stats: () => request("/api/system/stats"),
  manifest: () => request("/api/manifest"),
  assets: (scope, projectId) =>
    request(`/api/assets?scope=${encodeURIComponent(scope)}&project_id=${encodeURIComponent(projectId || "")}`),
  comfyFileUrl: (source, name) =>
    `/api/comfy/file?source=${encodeURIComponent(source)}&name=${encodeURIComponent(name)}`,
  importReferences: (items) => request("/api/references/import", { method: "POST", body: { items } }),
  uploadReferences: (files, projectId) => {
    const form = new FormData();
    [...files].forEach((file) => form.append("files", file, file.name));
    if (projectId) form.append("project_id", projectId);
    return request("/api/references/upload", { method: "POST", body: form, raw: true });
  },
  settings: () => request("/api/settings"),
  saveSettings: (body) => request("/api/settings", { method: "POST", body }),

  // ---- AI Agent（独立模块）----
  agentConfig: () => request("/api/agent/config"),
  saveAgentConfig: (body) => request("/api/agent/config", { method: "POST", body }),
  agentModels: (override) => request("/api/agent/models", { method: "POST", body: override || {} }),
  agentChat: (messages, tools, options) => request("/api/agent/chat", {
    method: "POST", body: { messages, tools }, ...(options || {}),
  }),
  agentHistory: (projectId) => request(`/api/agent/history?project_id=${encodeURIComponent(projectId || "")}`),
  saveAgentHistory: (messages, projectId) =>
    request("/api/agent/history", { method: "POST", body: { messages, project_id: projectId } }),
  clearAgentHistory: () => request("/api/agent/history", { method: "DELETE" }),
  // 多会话：每个项目可以有多条对话
  agentSessions: (projectId) => request(`/api/agent/sessions?project_id=${encodeURIComponent(projectId || "")}`),
  agentSession: (id, projectId) => request(`/api/agent/sessions/${encodeURIComponent(id)}?project_id=${encodeURIComponent(projectId || "")}`),
  createAgentSession: (projectId, title) =>
    request("/api/agent/sessions", { method: "POST", body: { project_id: projectId, title } }),
  saveAgentSession: (id, projectId, messages) =>
    request(`/api/agent/sessions/${encodeURIComponent(id)}/messages`, {
      method: "POST", body: { project_id: projectId, messages },
    }),
  activateAgentSession: (id, projectId) =>
    request(`/api/agent/sessions/${encodeURIComponent(id)}/active`, {
      method: "POST", body: { project_id: projectId },
    }),
  renameAgentSession: (id, title) =>
    request(`/api/agent/sessions/${encodeURIComponent(id)}`, { method: "PATCH", body: { title } }),
  deleteAgentSessions: (ids) =>
    request("/api/agent/sessions/delete", { method: "POST", body: { ids } }),
  renameMedia: (taskId, url, name) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/media-name`, { method: "POST", body: { url, name } }),
  saveWorkflowParams: (workflowId, params) =>
    request(`/api/workflows/${encodeURIComponent(workflowId)}/params`, { method: "POST", body: { params } }),
  agentTest: (override) => request("/api/agent/test", { method: "POST", body: override || {} }),
  // 上传文档（txt / md / docx / pdf …）→ 后端抽成纯文本，随对话发给模型
  agentExtract: (file) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request("/api/agent/extract", { method: "POST", body: form, raw: true });
  },

  // ---- 技能库（Agent 按需查阅的 SKILL.md）----
  listSkills: () => request("/api/skills"),
  skillDetail: (id) => request(`/api/skills/${encodeURIComponent(id)}`),
  skillFile: (id, path) => request(`/api/skills/${encodeURIComponent(id)}/file?path=${encodeURIComponent(path)}`),
  importSkills: (url) => request("/api/skills/import", { method: "POST", body: { url } }),
  toggleSkill: (id, enabled) =>
    request(`/api/skills/${encodeURIComponent(id)}/enable`, { method: "POST", body: { enabled } }),
  deleteSkill: (id, backup = true) =>
    request(`/api/skills/${encodeURIComponent(id)}?backup=${backup ? 1 : 0}`, { method: "DELETE" }),
  saveSkill: (body) => request("/api/skills/local", { method: "POST", body }),
};
