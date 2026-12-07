---
name: canvas-operator
description: 在本项目画布上真正把图生出来：建创作节点、选工作流、配尺寸与 LoRA、提交、等结果、处理缺模型/参考图/失败重试。电商出图流程里的执行环节。
metadata:
  version: 1.0.0
---

# 画布执行

本项目的图都在画布上生成，工具已经内置。**不要写 Python、不要调外部 CLI、不要假设有 `app/pipeline.py`**——那套东西在这里不存在。

## 一、开工前先看一眼现场

```
get_workspace()          // 项目名、当前画布节点、可用工作流、可选比例/分辨率/批量
```

输出里重点看三件事：

1. `workflows[].available` —— 为 false 的别选（缺节点/缺模型，`unavailable_reason` 写原因）
2. `workflows[].needs_image` —— true 的必须先有参考图连进来
3. `generation_options` —— 当前项目支持的比例、分辨率、批量

## 二、选工作流

| 想做什么 | 用哪个 |
|---|---|
| 白底主图、场景图、概念图 | `qwen-image-2.1-文生图`（有自家 LoRA 用 `qwen-image-2.1-文生图-lora`） |
| 快速试风格、出草图 | `z-image-turbo-文生图` / `krea2-turbo-文生图` |
| 改实拍图、换背景、保留产品结构 | `qwen-image-2.1-图片编辑`（needs_image） |
| 按实拍图重绘同款 | `qwen-image-2.1-图生图-lora`（needs_image） |
| 交付前放大 | `ttp-高清放大` / `seedvr2-ttp-zt-二采`（needs_image） |

工作流 id 必须来自 `get_workspace` 返回的列表，别自己拼。

## 三、建节点 + 出图（最短路径）

```
create_gen_node({
  kind: "image",
  workflow_id: "qwen-image-2.1-文生图",
  prompt: "<按 visual-planner 的提示词>",
  name: "镜03 沈砚推门",          // 可选但强烈建议：卡片 / 画布 / 文件名共用
  params: { custom: true, custom_width: 1200, custom_height: 1200, batch: 1 },
  x: 0, y: 0
})
→ submit_generation({ node_id, name: "镜03 沈砚推门" })
→ wait_tasks({ task_ids: [...], timeout_sec: 300 })
```

要点：

- **给素材起名**：`name` 会同时成为卡片标题、画布节点名和落盘文件名。做多镜时统一用
  「镜03 沈砚推门」「定妆 沈砚」「主场景 驿站堂屋」这种格式；用户自己直接点的生成不用给，按提示词前 10 字。
  已经出好的作品要改名用 `rename_asset({ node_id | task_id, name })`（只改显示名，文件已落盘不变）。
- `submit_generation` 返回 `task_ids`，**必须**接着 `wait_tasks`，不要提交完就说「已生成」。
- 一批最多 4 张（`batch` 或节点数），12GB 显存下再多就排队变慢。
- 出图失败：先看 `wait_tasks` 返回的状态和报错；模型缺失会在返回的 `model_warnings` 里点名，把缺的模型告诉用户，不要偷偷换工作流。
- 同一节点不要连点两次提交，会重复排队。

## 四、参考图怎么给（不用让用户拖画布）

`needs_image` 的工作流（首帧生视频、图片编辑、图生图、放大、多参考）都必须挂图，否则提交直接报错。
**挂图 = 建素材节点 + 连线**：工具会自动在创作节点左边摆好素材节点（同一张图复用，不重复建），
再用连线接到创作节点。不要用「把图写进节点参数」那种硬塞方式——画布上看不见来源，用户没法核对。

**方式 A：建节点时就带图**（推荐）

```
create_gen_node({
  kind: "video",
  workflow_id: "minimax-h3-首帧生视频",
  prompt: "<H3 结构提示词>",
  image_url: "<作品地址 /api/output/...>",
  params: { video_ratio: "9:16", duration: 5 }
})
optimize_prompt({ function: "minimax", node_id: "<上面的视频节点>" })   // 用内置 minimax-h3提示词润色，结果写回节点
submit_generation({ node_id })                                          // H3 视频提交时也会自动补润色
```
minimax-h3 系（首帧 / 多参考 / 首尾帧 / 文生视频）**提交前一定要先 `optimize_prompt(function:"minimax")`**：
它会带上节点挂的参考图，产出的提示词才是最终版；润色失败才用原提示词，并说明「这条没润色」。

多参考就传数组，**顺序就是参考图 1、2、3…**：

```
create_gen_node({ kind: "video", workflow_id: "fasth3-omni-多参考生视频",
                  image_urls: [主角定妆, 场景主视角, 道具] })
```

**方式 B：先建节点、后补图**

```
attach_media({ node_id, from_node_ids: ["gen:xxx", "gen:yyy"] })   // 把画布上已出图的节点连过来（顺序即 1/2/3）
attach_media({ node_id, urls: ["<作品地址>"] })                     // 追加
attach_media({ node_id, urls: [...], replace: true })               // 覆盖
```

图从哪来：

| 来源 | 拿法 |
|---|---|
| 刚出的图 | `submit_generation` → `wait_tasks` 返回的 `tasks[tid].url` |
| 项目里的作品 | `get_recent_works` → 每条带 `label` / `url` / `node_id` / `images[]` |
| 已有画布节点 | `get_workspace` 看节点 id（带 `label`、`has_result`），直接放进 `from_node_ids` |

**认图靠 label，不靠顺序**：`get_recent_works` 的 `label` 是改过的名字或文件名，`node_id` 是它在画布哪个节点上。

注意：

- **视频节点只能挂图片**。把 mp4 传进去会被拒，提示「参考图只能是图片」——这时先用 `video-last-frame` 取尾帧，或重新出一张首帧。
- 对话里当附件发的图只进了对话，**不在画布也不在作品里**，不能当参考；要当参考必须先落成作品或素材。
- 工作流有图片张数上限（首帧生视频 1 张、多参考 9 张，见 `get_workspace` 的 `images`）。
  挂多了会被裁掉，`attach_media` / `submit_generation` 的 `warning` 会写明忽略了几张。
- 挂完看返回的 `media_count`；`submit_generation` 会回 `media_used`，为 0 就是没挂上。
  提交报错里出现「input 目录里找不到 / invalid image」= 图没真正传进 ComfyUI，重新挂一次再提交。

## 四点五、读画布 / 改画布（增删改连线）

**先看清现场，再动手；改完复查。**

```
get_workspace()                          // 全部节点：名字 / 类型 / 工作流 / 状态 / 上下游 / 素材
get_workspace({ keyword: "镜03" })        // 节点多时按名字或提示词收窄
get_workspace({ node_ids: ["gen:xx"] })   // 只看这几个（不带工作流清单，省 token）
get_node({ node_id })                    // 单个节点全明细：完整提示词、参数、素材、结果、task_ids
```

每个节点返回的关键字段：

| 字段 | 含义 |
|---|---|
| `name` / `alias` | 画布上显示的名字（Agent 起的 / 用户改的） |
| `inputs` / `outputs` | 上游 / 下游节点，**带名字**，例如 `定妆 沈砚 → 镜03 首帧` |
| `has_result` / `result` | 有没有出图；`result` 就是能直接当参考图的地址 |
| `media`（`get_node`） | 真正会传给 ComfyUI 的参考素材；为空时 `media_note` 会说缺什么 |
| `lonely_gens` | 一个线都没连的创作节点（多半漏了接素材） |

改画布：

| 要做的事 | 工具 |
|---|---|
| 建创作节点 | `create_gen_node` / `create_prompt_node` |
| 摆素材节点（作品 / ComfyUI 素材） | `create_asset_node({ url, name, connect_to })` —— 同一张图已存在就复用 |
| 连线 | `connect_nodes({ from_node_id, to_node_id })`（拒绝自连、拒绝成环；重复连线不叠加） |
| 断线 | `disconnect_nodes({ from_node_id, to_node_id })`，只给 `node_id` 就断它全部连线 |
| 删节点 | `delete_nodes({ node_ids })` —— 连带连线一起删，**不删作品文件** |
| 改提示词 / 工作流 / 名字 / 位置 | `update_node` |
| 改尺寸 / 张数 / 时长 | `set_node_params` |
| 排版 | `arrange_canvas` |

规矩：

- 删、断线不可逆（撤销栈只救最近一步）：先 `get_workspace` 拿准 id，一次只删该删的，删完报清楚删了哪些。
- 「这个节点挂了图吗」不要靠猜：`get_node` 看 `media`；为空但 `inputs` 有上游 → 说明上游还没出图。
- 提交失败说「没挂图」时，先看错误里的名字：`上游 XX 还没出图` 就去先把上游跑了，不要重复挂图。

## 五、参数怎么调

- 尺寸：`{"ratio":"1:1","resolution":"1.5k"}`；要精确像素用 `{"custom":true,"custom_width":1200,"custom_height":1200}`（8 的倍数）
- 张数：`batch: 1–4`
- 步数/CFG/采样器：`get_workflow_params({workflow_id})` 看有哪些字段，`set_workflow_params({workflow_id, params})` 改
- LoRA：`set_lora({workflow_id, lora, weight})`，可用列表在 `get_workflow_params` 里
- 改已有节点：`update_node`（提示词/工作流）、`set_node_params`（尺寸/批量）

## 六、多方案对比

要同题多版：`duplicate_node({ node_id, prompts: ["A版提示词","B版提示词","C版提示词"] })`，自动排开，再逐个提交。比自己建 4 个节点省轮次。

## 七、轮次预算（重要）

一次对话最多 12 轮工具调用，一个节点从建到出图约占 3 轮：

| 动作 | 轮次 |
|---|---|
| get_workspace | 1 |
| create_gen_node ×1 | 1 |
| submit_generation | 1 |
| wait_tasks | 1 |

所以**一轮对话最多稳妥做 2–3 张**。要做 10 张就分批，每批结束汇报「已出 X 张，要继续说继续」。

## 八、报错对照

| 现象 | 原因 | 怎么办 |
|---|---|---|
| `缺少 workflow_id` / 工作流不存在 | id 拼错或没装 | 重新 get_workspace 取准确 id |
| `needs_image` 但没连线 | 参考图没接 | 按第四节处理 |
| 提交后无任务 | 提示词为空或工作流不可用 | 检查 prompt、available |
| 一直 running | 队列前面有活 / 显存不足 | 等；或降 resolution、batch 1 |
| 出图纯噪点 | 工作流与模型不匹配 / LoRA 层数不对 | 换工作流，或把 LoRA 权重降到 0.6–0.8 |
| 模型缺失提示 | 本机没这个模型 | 告诉用户缺哪个，去 设置 里补，别换模型凑 |
