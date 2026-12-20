# WWDM CYUI 创作台

基于 ComfyUI 的本地 AI 创作台。把 ComfyUI 的节点工作流包成一套顺手的中文界面：卡片流、无限画布、文本三种视图，作品、素材、项目都留在本机。本地或远程 ComfyUI 都能连。

> **软件整合包（含 ComfyUI + 本项目用到的全部插件与模型）**
> 夸克网盘：<https://pan.quark.cn/s/29a3bb94f9cb?pwd=y5iP> ｜ 提取码 `y5iP`
> 更新时整包覆盖即可；只缺个别文件的话，看应用内「设置 → 项目清单」里每个文件的仓库地址。

## 功能

- **三种视图**：卡片流（浏览作品）、无限画布（节点连线创作）、文本（提示词模式），切换不丢输入
- **工作流接入**：Qwen-Image 2.1 文生图 / 文生图 LoRA / 图生图（LoRA）/ 图片编辑 / Turbo 图片编辑 / 局部重绘、Breeze TTS 2 声音设计 / 声音克隆（音频）、Krea2 Turbo 文生图 / 图生图、MiniMax H3 文生 / 首帧 / 尾帧 / 首尾帧 / 多参考生视频、FastH3 首帧 / Omni 多参考生视频（8 步蒸馏）、Wan 2.2 5B 文生/图生视频、Z-Image Turbo 文生图与图生图、TTP + SeedVR2 高清放大、**SeedVR2 3B 视频放大（放大倍数 + 试跑秒数，保留音轨）**、**MiniMax H3 动作迁移（源视频动作 + 一张角色图 → 角色替换，12G 显存分段跑）**、SD1.5 局部重绘
- **工作流分类**：设置里图片 / 视频 / 音频 / 提示词四类参数与创作台、画布的工作流下拉都按模型系列分组（Qwen-Image 2.1 / MiniMax H3 / FastH3 / Wan 2.2 / Z-Image / Krea2 / SeedVR2 / Breeze TTS / DeepSeek / Qwen3-VL / Gemma）
- **视频放大**：创作台（视频模式）、画布视频节点、作品卡片弹窗「画面修复 → 视频放大」都能用；放大倍数 1–4 倍 + 试跑秒数（0 = 整段，N = 从 0 秒起只放大前 N 秒）
- **动作迁移**：创作台（视频模式，参考素材里加一段源视频 + 一张角色图，提示词只写「要替换谁」一句话）、画布视频节点（源视频 + 角色图连线）、作品卡片弹窗「画面修复 → 动作迁移」（本地选角色图）都能用；可调 像素预算（0.2–2.0MP，按源视频比例换算宽高）、处理秒数（0 = 整段，N = 只迁移前 N 秒）、Turbo 加速（4 步 / 20 步）、保留原声；Agent 提交时不跑 minimax 提示词润色（工作流自带固定模板）
- **音频生成**：图片 / 视频 / 音频 / 提示词四种生成类型；声音设计用音色描述控制嗓音，声音克隆给一段参考音频 + 逐字稿即可复刻音色，成品是可直接播放的音频作品
- **局部重绘**：作品卡片或画布节点上涂遮罩，只重画选中区域；弹窗里可临时改负面提示词、重绘幅度、遮罩外扩
- **纯 Python 工作流**：网格拼接（多图按 a×b 原画质拼接）、视频尾帧提取（取视频最后一帧存成新图片），都不走 ComfyUI
- **多模态参考**：最多 9 图 + 3 视频 + 3 音频一起喂给多参考工作流
- **实例自适应**：换 ComfyUI 实例后模型名自动对齐（量化后缀 / 子目录前缀 / 大小写差异）；对齐不上的按你设置里选的模型走，
  缺模型只给提示、不再隐藏工作流（只有缺自定义节点才标为不可用）
- **AI 助手**：提示词润色、单图反推、图片编辑指令、Agent 对话（支持 DeepSeek 官方 API）；
  对话可直接拖入 / 选择文档（txt、md、docx、pdf、csv、json、srt…），后端抽成纯文本随消息发给模型，剧本动辄几万字也不用手动粘贴；
  对话历史本地 + 服务端各存一份（`data/agent_history.json`），刷新、清缓存、换浏览器都不会丢；
  输入框上方点 Skills 可直接指定技能（或选「自动判断」），选中后技能名显示在输入框上方，发送时自动带上执行指令
- **技能库**：Agent 可调用 `skills/<id>/SKILL.md` 里的成套流程；支持「套件」——多个环节技能用 frontmatter
  `includes` 归到一个总技能下，界面上只显示一张卡片、Agent 系统提示里也只占一行；
  例如 `studio-film`（一条龙短剧制片）就收了 7 个环节：大纲 / 角色 / 美术 / 剧本 / 站位 / 分镜 / 角色参考图；
  设置 → 技能里按两列卡片展示，可启停、从 GitHub 导入；设置 → AI Agent 里可调「工具调用轮次上限」（默认 12，用满会先收尾汇报而不是中断）
- **一条龙出片**：给剧本 → 改编大纲 → 角色/美术/剧本 → 站位分镜 → 出角色与场景图 → 逐镜出视频 → 合成成片。
  Agent 用 `wait_tasks` 等生成完成、按有无首帧自动选文生/首帧工作流，最后 `compose_video` 调本地 ffmpeg 拼成一条作品
- **素材与作品**：图库、资产库、项目分组、按原图重新生成、批量下载/删除
- **不依赖公网服务**：界面通过后端代理访问 ComfyUI，前端不直连

## 环境要求

| 项目 | 要求 |
|---|---|
| 系统 | Windows 10 / 11（其他系统未测） |
| Python | 3.10+，3.12 实测 |
| ComfyUI | ≥ 0.44（Qwen-Image 2.1、MiniMax H3、ResolutionSelector、SaveImageAdvanced 都是内置节点，版本太老会提示缺节点），本机或远程均可 |
| 显存 | 视模型而定：Qwen-Image 2.1 int8 约 12G，MiniMax H3 pruned 约 16G+ |
| ffmpeg | 可选，「视频尾帧」「视频合成」功能需要（放在 `PATH` 里，或用环境变量 `FFMPEG_BIN` 指定路径） |
| 显存（视频放大） | SeedVR2 3B 视频放大较吃显存：512 分块 + 时序切片可跑在 12G 卡上，长视频请开「试跑秒数」先验证 |

## 安装

```bash
git clone https://github.com/wwsmiao/wwdm-cyui.git
cd wwdm-cyui
pip install -r requirements.txt
python app.py
```

打开 <http://127.0.0.1:7860>。首次启动会自动创建 `data/`、`static/outputs/`、`workflows/graphs/` 等目录。

也可以不手动装：直接用上面的整合包，解压即用。

## 连接 ComfyUI

「设置 → ComfyUI 连接」里填服务地址：

- 本机：`http://127.0.0.1:8188`（连接本机时 `comfy_dir` 可留空自动探测，用于浏览 input/output 素材）
- 远程：`https://你的实例地址`（建议 https，进度走 wss）

填完点保存，界面会自动重新拉取该实例的节点与模型清单。

## 插件与模型

本项目只需要**四个**自定义节点包（缺了对应工作流会被标为「当前实例不可用」），其余都是 ComfyUI 内置节点：

| 节点包 | 用途 | 地址 |
|---|---|---|
| ComfyUI-SeedVR2 Video Upscaler | SeedVR2 高清放大 / 二采 / 3B 视频放大 | <https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler> |
| ComfyUI TTP Toolset | 图片分块批处理（配合放大） | <https://github.com/TTPlanetPig/ComfyUI_TTP_Toolset> |
| Qwen-Image 2.1 Viggle Turbo | Viggle 6 步加速 | <https://github.com/RiverSide71/Qwen-Image-2.1-viggle-turbo> |
| ComfyUI Breeze TTS 2 | Breeze TTS 2 语音合成（声音设计 / 声音克隆） | <https://github.com/Saganaki22/ComfyUI-Breeze-TTS-2> |
| ComfyUI-Manager（推荐） | 一键安装 / 更新节点与缺失模型 | <https://github.com/ltdrdata/ComfyUI-Manager> |

模型按目录分七类（diffusion_models / text_encoders / vae / loras / checkpoints / SEEDVR2 / TTS），
**只列本项目工作流实际用到的文件**（由工作流图自动扫描生成，不是全量模型表），
完整清单、文件名、放置路径和来源仓库都在应用内 **设置 → 项目清单** 里，
可以直接复制下载链接，也能看到当前连接的实例还缺哪个文件。

主要来源仓库：

- Qwen-Image 2.1：<https://modelscope.cn/models/Comfy-Org/Qwen-Image-2.1>
- Qwen3-VL 文本编码器：<https://modelscope.cn/models/Comfy-Org/Qwen3-VL>
- MiniMax H3：<https://modelscope.cn/models/Comfy-Org/MiniMax-H3>
- FastH3 Omni（8 步蒸馏版，多参考）：<https://huggingface.co/FastVideo/FastH3-Omni-Comfy>
- FastH3 8step V2（8 步蒸馏版，首帧）：<https://huggingface.co/FastVideo/FastVideo-FastH3-Comfy>
- Wan 2.2（TI2V 5B 与 VAE，ComfyUI 重打包）：<https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged>
- Z-Image Turbo：<https://modelscope.cn/models/Comfy-Org/z_image_turbo>
- Gemma 4：<https://modelscope.cn/models/Comfy-Org/gemma-4>
- Qwen-Image 2.1 Viggle Turbo LoRA：<https://modelscope.cn/models/Viggle/Qwen-Image-2.1-viggle-turbo>
- SeedVR2 权重（含 3B 视频放大的 int8 版）：<https://modelscope.cn/models/numz/SeedVR2_comfyUI>
- SD1.5 inpaint（diffusers 格式，需转单文件）：<https://modelscope.cn/models/AI-ModelScope/stable-diffusion-inpainting>

> 自备文件（Krea2、自研 LoRA 等没有公开地址的）不进清单，避免列出一堆点不开的条目。

## 目录结构

```
app.py                Flask 入口（默认 7860 端口，支持 PORT 环境变量）
config.py             路径、默认参数、比例与分辨率表
api/                  HTTP 接口（作品、生成、素材、设置、Agent、项目清单…）
core/                 业务核心：任务调度、ComfyUI 客户端、实例探测、模型名解析、
                      工作流装配、图片处理、网格拼接、素材库、监控、项目清单
workflows/            每个 ComfyUI 工作流一个模块 + graphs/ 下的工作流图
skills/               技能库：每个技能一个目录，含 SKILL.md 与 references/（Agent 按需查阅）
core/docs.py          文档抽取：txt/md/docx/pdf/csv… → 纯文本（docx 用 zip+xml，PDF 用 pypdf）
core/video_concat.py  多段视频按顺序拼成成片（ffmpeg：先归一分辨率/帧率/音轨，再 concat -c copy）
core/manifest.py      项目清单：从工作流图扫出插件与模型，配来源表（仓库/目录/说明/是否可选）
templates/index.html  单页界面
static/css|js         样式与模块化前端（composer / canvas-composer / card-menu / mask-editor /
                      wf-family 工作流分类 / manifest 项目清单 …）
data/                 项目、作品、设置（不入库）
```

## 数据与隐私

- 作品、项目、素材索引、设置（含 API Key）全部存在本机 `data/`，已在 `.gitignore` 里排除，不会进仓库
- 仓库里只有代码与工作流图，没有任何作品图片
- 界面所有请求走后端代理，API Key 只保存在本机配置文件

## 几个已知要点

- **局部重绘必须 `denoise = 1.0`**：`VAEEncodeForInpaint` 会先把遮罩区填灰再编码，调小会留灰块
- **SeedVR2 视频放大固定 1 步 / CFG 1**：`steps`、`denoise` 被误存成其它值会直接报 KSampler 校验失败；设置里改回 1 即可。
  放大倍率（1–4）与试跑秒数（0 = 整段，N = 从 0 秒起只放大前 N 秒）在创作台 / 画布 / 卡片弹窗里调，不在设置页
- **视频任务的产出只收 `type=output`**：LoadVideo 的预览条目（`type=input`）不会被当成成品落盘，避免多存一份原片
- **换实例后改设置里的模型**：不同实例的模型文件名常常不一致（量化后缀、子目录、大小写）。模型字段（UNet / CLIP / VAE / 音频 VAE / 加速 LoRA / LoRA 槽位 / SeedVR2 等）都能在「设置 → 图片参数 / 视频参数」里改；
  打开设置时会按本机清单自动对上同名模型并提示「已按本机同名模型自动对应」，确认后点保存即写回；提交时还会再对一次，映射不到的 LoRA 跳过并提示
- **远程实例偶尔读超时**：轮询已做容错；排队中的任务在作品卡上点「找回」会重新挂上进度
- **修改工作流图后要重启服务**：图有内存缓存

## 版本

当前版本 `1.3.0`，ComfyUI 适配 ≥ 0.44。

## 反馈

问题反馈与改进方向收集：<https://docs.qq.com/form/page/DZmZLQ0prWU5wbEdp>

## 作者

- 微微的猫
- B 站：<https://space.bilibili.com/472768517>
- AI 绘画交流 QQ 群：652115462
- 拼多多店铺：像素织梦
