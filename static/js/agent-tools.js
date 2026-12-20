/* ============ AI Agent 的画布工具：声明 + 执行 ============
   工具在浏览器里跑（画布数据在 localStorage、生成走前端 API），
   后端只把声明透传给模型，并回传 tool_calls。
   想加新能力：在这里加一条 declare + 一个同名方法即可。 */
const AgentTools = {
  stopped: false,        // 用户点了「停止」：长循环工具自己退出
  /* OpenAI tools 格式：给模型看的说明书 */
  declare() {
    const workflowId = { type: "string", description: "工作流 id，例如 qwen-image-2.1-文生图（先 get_workspace 查）" };
    return [
      {
        type: "function",
        function: {
          name: "get_workspace",
          description: "查看现场：当前项目、视画布上每个节点的名字/类型/工作流/状态/上下游连线/参考素材，以及可用工作流清单。动手前先调它；改完画布再调一次核对。节点多时用 keyword 或 node_ids 收窄。",
          parameters: {
            type: "object",
            properties: {
              keyword: { type: "string", description: "按节点名 / 提示词 / 工作流模糊搜，例如「镜03」「沈砚」「定妆」" },
              node_ids: { type: "array", items: { type: "string" }, description: "只看这几个节点的完整明细（含完整提示词、素材、上下游）" },
              limit: { type: "integer", description: "最多返回多少个节点，默认 60，上限 200" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_workflow_params",
          description: "查某个工作流的当前参数、可选项（底模 / 采样器 / LoRA 文件列表）与 LoRA 槽位数。",
          parameters: {
            type: "object",
            properties: { workflow_id: workflowId },
            required: ["workflow_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "set_workflow_params",
          description: "改某个工作流的参数，例如 steps、cfg、seed、sampler_name、scheduler、unet、clip、negative。只传要改的键。",
          parameters: {
            type: "object",
            properties: {
              workflow_id: workflowId,
              params: { type: "object", description: "要改的参数键值，例如 {\"steps\":\"8\",\"cfg\":\"1.5\"}" },
            },
            required: ["workflow_id", "params"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "set_lora",
          description: "配置工作流的某个 LoRA 槽位。name 传空字符串表示清空该槽；strength 一般 0.6-1.2。",
          parameters: {
            type: "object",
            properties: {
              workflow_id: workflowId,
              slot: { type: "integer", description: "槽位序号，从 1 开始" },
              name: { type: "string", description: "LoRA 文件名（含子目录），必须在 get_workflow_params 返回的 lora 列表里；空字符串=清空" },
              strength: { type: "number", description: "权重，默认 1" },
            },
            required: ["workflow_id", "slot", "name"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "create_prompt_node",
          description: "在画布上创建一张文本卡（提示词 / 剧本 / 分镜 / 连续性设定都放这儿），返回节点 id。默认落在「文本」列，不重叠。",
          parameters: {
            type: "object",
            properties: {
              text: { type: "string", description: "卡片正文" },
              title: { type: "string", description: "卡片标题，例如「PRJ 配置」「分镜 镜03」「连续性 素娥」" },
              name: { type: "string", description: "同 title（兼容写法）" },
              x: { type: "number", description: "画布坐标 x（可省略，默认按类型列自动排）" },
              y: { type: "number", description: "画布坐标 y（可省略）" },
            },
            required: ["text"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "create_gen_node",
          description: "创建一个创作节点（图片/视频/提示词节点），可同时写入提示词、指定工作流。给了 image_url / image_urls / from_node_ids 时，会在左边建好素材节点并连线过来（不是硬塞参数）。节点类型会自动跟随工作流：llm-* 建成提示词节点、视频工作流建成视频节点。",
          parameters: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["image", "video", "prompt"], description: "节点类型，默认 image" },
              workflow_id: workflowId,
              prompt: { type: "string", description: "提示词；可留空等上游传入" },
              params: {
                type: "object",
                description: "生成参数：图片用 {\"ratio\":\"3:4\",\"resolution\":\"1k\",\"batch\":4}；视频用 {\"video_ratio\":\"16:9\",\"duration\":5}",
              },
              image_url: { type: "string", description: "参考图地址（作品 url 或素材地址）；needs_image 的工作流（首帧生视频 / 图片编辑 / 放大）必须给" },
              image_urls: {
                type: "array", items: { type: "string" },
                description: "多张参考图，顺序即参考图 1、2、3…（多参考生视频用）",
              },
              from_node_id: { type: "string", description: "从这个节点连线过来（可选；已出图的节点会把它的图当参考）" },
              from_node_ids: {
                type: "array", items: { type: "string" },
                description: "从多个已出图节点连线（顺序即参考图 1、2、3…）；跟 image_url / image_urls 可以混用",
              },
              name: {
                type: "string",
                description: "素材名（强烈建议给）：作品的卡片标题、画布节点、落盘文件名共用这一个名字，"
                  + "例如「镜03 沈砚推门」「定妆 沈砚」。留空则用提示词前 10 字。",
              },
              x: { type: "number" },
              y: { type: "number" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "connect_nodes",
          description: "把 from 节点连到 to 节点（to 必须是创作节点；素材节点 / 已出图节点 / 提示词节点都能连过去）。"
            + "会拒绝自连和成环，重复连线不会重复加。批量连线就多次调用。",
          parameters: {
            type: "object",
            properties: {
              from_node_id: { type: "string", description: "上游节点 id" },
              to_node_id: { type: "string", description: "下游创作节点 id" },
            },
            required: ["from_node_id", "to_node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "delete_nodes",
          description: "从画布删掉节点（图片/视频/提示词/素材都行），连带它们的连线一起删。只删画布节点，不会删作品文件。",
          parameters: {
            type: "object",
            properties: {
              node_ids: { type: "array", items: { type: "string" }, description: "要删的节点 id 列表" },
            },
            required: ["node_ids"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "disconnect_nodes",
          description: "断开连线：给 from+to 只断这一条；只给 node_id 就把它所有连线都断开。",
          parameters: {
            type: "object",
            properties: {
              from_node_id: { type: "string", description: "上游节点 id（可选）" },
              to_node_id: { type: "string", description: "下游节点 id（可选）" },
              node_id: { type: "string", description: "只给这个 = 断开它全部连线" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "create_asset_node",
          description: "在画布放一个「素材节点」并可选地连到某个创作节点。url 传作品地址（/api/output/...）会自动认出名字与类型；"
            + "也可以直接给 ComfyUI 素材文件名（source=input/output）。同一张图已有素材节点会复用，不会重复建。",
          parameters: {
            type: "object",
            properties: {
              url: { type: "string", description: "作品地址 /api/output/...，或 ComfyUI 素材文件名" },
              source: { type: "string", enum: ["project", "input", "output"], description: "素材来源，默认 project（作品）" },
              name: { type: "string", description: "素材显示名（给了就用它，否则自动从文件名推）" },
              kind: { type: "string", enum: ["image", "video", "audio"], description: "默认按扩展名判断" },
              x: { type: "number" },
              y: { type: "number" },
              connect_to: { type: "string", description: "可选：建完直接连到这个创作节点" },
            },
            required: ["url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_node",
          description: "查单个节点的完整明细：完整提示词、参数、上游素材（名字+来源）、下游节点、结果地址、任务 id。改某个节点前先看它。",
          parameters: {
            type: "object",
            properties: { node_id: { type: "string" } },
            required: ["node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "update_node",
          description: "改已有节点：提示词、绑定的工作流、位置、显示名（name）。改名会影响之后生成的作品名。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string" },
              name: { type: "string", description: "节点显示名 / 之后生成的作品名，例如「定妆 沈砚」" },
              prompt: { type: "string" },
              workflow_id: workflowId,
              x: { type: "number" },
              y: { type: "number" },
            },
            required: ["node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "optimize_prompt",
          description: "用内置「提示词润色」功能改写提示词（不是自己另写一遍）。function=minimax 是「minimax-h3提示词润色」："
            + "会把节点挂着的参考图/视频/音频一起喂给模型，产出 H3 图生视频能直接用的镜头提示词。"
            + "给 node_id 时默认用该节点当前提示词 + 它挂的素材，润色结果写回该节点（apply=false 才不写回）。"
            + "**给 minimax-h3 视频节点提交前必须先用它润色。**",
          parameters: {
            type: "object",
            properties: {
              function: {
                type: "string",
                enum: ["minimax", "polish", "edit"],
                description: "minimax=minimax-h3提示词润色（视频，默认）；polish=通用润色；edit=图片编辑指令润色",
              },
              prompt: { type: "string", description: "要润色的提示词；省略则用 node_id 节点的当前提示词" },
              node_id: { type: "string", description: "创作节点 id：取它的提示词与参考素材，并把结果写回它" },
              template_id: { type: "string", description: "指定提示词模版 id（一般不用）" },
              workflow: {
                type: "string",
                description: "用哪个提示词工作流（默认用设置里的）；GPU 正忙时可传 deepseek-api 走 API，几秒出结果",
              },
              apply: { type: "boolean", description: "是否把结果写回节点提示词，默认 true" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "rename_asset",
          description: "给已经生成好的作品改名：卡片标题、画布节点、图库都用这一个名字（已落盘的文件名不会变）。"
            + "做多镜素材时用它统一命名，之后一眼能看出哪张是哪一镜。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string", description: "画布节点 id（和 task_id 二选一）" },
              task_id: { type: "string", description: "作品/任务 id（和 node_id 二选一）" },
              name: { type: "string", description: "新名字，例如「镜03 沈砚推门」" },
            },
            required: ["name"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "set_node_params",
          description: "改已有创作节点的生成参数（比例 / 分辨率 / 张数 / 视频比例 / 时长 / 放大倍数），只传要改的键。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string" },
              params: { type: "object", description: "例如 {\"ratio\":\"3:4\",\"batch\":4}" },
            },
            required: ["node_id", "params"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "submit_generation",
          description: "提交某个创作节点的生成任务。提交前请确认提示词非空、工作流匹配、需要参考图的已连线。可以顺手给个 name，成品的卡片名/文件名就用它。"
            + "minimax-h3 系视频节点会自动先用「minimax-h3提示词润色」润一遍再提交（已润过的不重复）；"
            + "想跳过就传 skip_polish=true。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string" },
              name: { type: "string", description: "素材名（可选）：卡片标题 + 落盘文件名共用，例如「镜03 沈砚推门」" },
              skip_polish: { type: "boolean", description: "true = 视频不做自动润色（用户明确不要润色时才用）" },
            },
            required: ["node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "duplicate_node",
          description: "把一个创作节点复制成多个版本（各自可带不同提示词），自动在右边排开，适合做多方案对比。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string", description: "要复制的源节点" },
              prompts: {
                type: "array", items: { type: "string" },
                description: "每个副本的提示词；不传则沿用源节点提示词",
              },
              count: { type: "integer", description: "不传 prompts 时用它指定数量，默认 2，最多 4" },
            },
            required: ["node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_recent_works",
          description: "看本项目已生成的作品（提示词、工作流、尺寸、label、作品地址 url、所在画布节点），用于挑参考图、复用参数。长项目图多，用 keyword / workflow 收窄。",
          parameters: {
            type: "object",
            properties: {
              limit: { type: "integer", description: "条数，默认 5，最多 50" },
              keyword: { type: "string", description: "按提示词 / 改过的名字 / 工作流模糊搜，如「定妆」「主场景」「镜 03」" },
              workflow: { type: "string", description: "只看某个工作流产生的作品，如 qwen-image-2.1-图片编辑" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "attach_media",
          description: "给创作节点挂参考图/参考视频。会自动在画布上建「素材节点」并用连线接到目标节点（同一张图不会重复建），不要指望硬塞参数。三种给图方式任选：urls（作品地址 /api/output/...）、from_node_ids（画布上已出图的节点 id，直接连过去）、image_url（单张，也可在 create_gen_node 时给）。",
          parameters: {
            type: "object",
            properties: {
              node_id: { type: "string", description: "目标创作节点 id" },
              urls: {
                type: "array", items: { type: "string" },
                description: "图片地址列表，按顺序就是参考图 1、2、3…（多参考时顺序有意义）",
              },
              from_node_ids: {
                type: "array", items: { type: "string" },
                description: "从这些画布节点取它们的出图结果（顺序同上）；和 urls 可混用，from_node_ids 排在前面",
              },
              replace: { type: "boolean", description: "true 覆盖已有参考图；默认 false 追加" },
            },
            required: ["node_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "arrange_canvas",
          description: "整理画布布局。默认按类型分竖列（素材 / 文本 / 提示词 / 图片 / 视频），列内按创建顺序上下排，互不重叠；传 by= depth 则按连线依赖从左到右排。",
          parameters: {
            type: "object",
            properties: {
              by: { type: "string", enum: ["role", "depth"], description: "role=按类型分列（默认，推荐）；depth=按依赖分层" },
            },
            required: [],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "wait_tasks",
          description: "等待一批生成任务跑完（图片/视频），返回每条的最终状态与结果地址。提交生成后想知道出没出图、能不能接下一步，就用它，别反复查询。",
          parameters: {
            type: "object",
            properties: {
              task_ids: { type: "array", items: { type: "string" }, description: "要等的任务 id（submit_generation 会返回）" },
              timeout_sec: { type: "integer", description: "最多等多少秒，默认 300，最多 900" },
            },
            required: ["task_ids"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "compose_video",
          description: "把多段视频作品按顺序拼成一条成片（本地 ffmpeg），生成一条新的视频作品。做完整片子最后一步用。on_canvas 默认 true：成片会作为一个视频节点摆到画布上，便于继续加工（取尾帧、放大）。",
          parameters: {
            type: "object",
            properties: {
              task_ids: { type: "array", items: { type: "string" }, description: "按镜头顺序排列的视频任务 id" },
              name: { type: "string", description: "成片标题，例如「第1集」" },
              on_canvas: { type: "boolean", description: "是否把成片摆成画布节点（默认 true）" },
            },
            required: ["task_ids"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "ask_user",
          description: "向用户提问并让用户点选（推荐：开工前确认风格/画幅/时长这类选择题）。会在对话里渲染成可点的选项卡片，用户点完你才拿到答案。最后一个选项自动带「其他（自己说）」，用户要自由输入时选它。一次最多 6 个选项，问一个问题就行，别把多个问题塞进一个调用。",
          parameters: {
            type: "object",
            properties: {
              question: { type: "string", description: "一句问题，例如「这部短剧想要什么风格？」" },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", description: "选项名，短（6–14 字）" },
                    hint: { type: "string", description: "可选的补充说明，一句话" },
                    value: { type: "string", description: "选中后回传的值，不给就用 label" },
                  },
                  required: ["label"],
                },
                description: "3–6 个贴合当前情境的选项，按推荐程度排，第一个是最好的默认",
              },
              multi: { type: "boolean", description: "是否允许多选（默认单选）" },
            },
            required: ["question", "options"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_skills",
          description: "列出已装好的技能。技能是别人写好的流程手册（拆角色、改编大纲、写剧本、出分镜、场景道具设定等），遇到这类活儿先看有没有对应技能。",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "read_skill",
          description: "读某个技能的完整说明（SKILL.md）＋文件清单。要按这套流程做事之前先读它，再照步骤执行。",
          parameters: {
            type: "object",
            properties: {
              skill_id: { type: "string", description: "技能 id，先 list_skills 查" },
            },
            required: ["skill_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_skill_file",
          description: "读技能目录里的细则文件（references/ 下的说明、模板、脚本）。可以一次读多个（最多 6 个），别一个文件一次调用。",
          parameters: {
            type: "object",
            properties: {
              skill_id: { type: "string" },
              path: { type: "string", description: "单个文件路径，例如 references/schema.md" },
              paths: {
                type: "array",
                items: { type: "string" },
                description: "要一起读的多个文件路径（比逐个读省轮次）",
              },
            },
            required: ["skill_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "install_skill",
          description: "安装技能（从 GitHub 仓库或 zip 直链）。装完可以 read_skill 验一下能不能读。用户说「帮我装个 XX 技能」时用，来源不清楚就先 ask_user 问。",
          parameters: {
            type: "object",
            properties: {
              source: { type: "string", description: "GitHub 仓库地址（https://github.com/作者/仓库）、owner/repo 简写，或 .zip 直链" },
              note: { type: "string", description: "为什么装它（一句话，会回给用户）" },
            },
            required: ["source"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "uninstall_skill",
          description: "卸载（删除）一个技能。不可逆，删前必须先 ask_user 跟用户确认；默认会整包备份到 data/skills_backup/。只想让它别自动生效就用 enable_skill(false)，不要删。",
          parameters: {
            type: "object",
            properties: {
              skill_id: { type: "string", description: "技能 id，先 list_skills 查" },
              backup: { type: "boolean", description: "是否先备份，默认 true；用户明确说不要备份才传 false" },
            },
            required: ["skill_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "enable_skill",
          description: "启用 / 停用技能（不删文件）。Agent 的系统提示里只列启用的技能。",
          parameters: {
            type: "object",
            properties: {
              skill_id: { type: "string" },
              enabled: { type: "boolean", description: "true=启用，false=停用" },
            },
            required: ["skill_id", "enabled"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "write_skill",
          description: "按用户需求现写一个技能包（不依赖任何仓库）：给 SKILL.md 正文（markdown），可附带 references/ 细则。技能 id 用英文小写短横线。写完已经能 read_skill。改已有技能也用它（整份覆盖 SKILL.md）。",
          parameters: {
            type: "object",
            properties: {
              skill_id: { type: "string", description: "英文 id，例如 meeting-notes（字母数字 . _ -，2–48 位）" },
              name: { type: "string", description: "显示名，例如「会议纪要整理」" },
              description: { type: "string", description: "一句话说明：什么场景用、做什么（会显示在技能库和系统提示里）" },
              content: { type: "string", description: "SKILL.md 正文（markdown）。写清：什么时候用、步骤、检查点、输出格式" },
              files: {
                type: "object",
                description: "可选附加文件：{ \"references/xxx.md\": \"内容\" }，只收文本类（.md/.json/.txt/.py/.js…）",
              },
              enable: { type: "boolean", description: "写完是否启用，默认 true" },
            },
            required: ["skill_id", "content"],
          },
        },
      },
    ];
  },

  /* 执行一个工具，返回给模型的可读结果（失败也要给出原因，别抛到模型外面） */
  async run(name, args) {
    try {
      if (this.stopped) return { ok: false, aborted: true, error: "用户已停止，工具调用中止" };
      const fn = this[name];
      if (typeof fn !== "function") return { ok: false, error: `没有这个工具：${name}` };
      return await fn.call(this, args || {});
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  },

  /* 用户点停止：等待任务这类长循环要立刻退出，不然还会白等几分钟 */
  abort() {
    this.stopped = true;
    this._pendingAsk?.cancel?.();
  },
  resume() { this.stopped = false; },

  /* ---------------- 交互：让用户点选 ---------------- */
  /* 在对话里渲染选项卡片，等用户点完再返回；点「其他」可以自己写。
     拿不准的偏好（风格/画幅/张数）不该让模型瞎猜，也不该让用户手打长句。 */
  ask_user({ question, options, multi }) {
    const list = (Array.isArray(options) ? options : []).slice(0, 6)
      .map((item) => (typeof item === "string" ? { label: item } : (item || {})))
      .filter((item) => String(item.label || "").trim());
    if (!list.length) return { ok: false, error: "options 至少要有一个选项" };
    const body = window.Agent?.body;
    if (!body) return { ok: false, error: "对话面板没打开" };

    const wrap = document.createElement("div");
    wrap.className = "agent-msg assistant";
    wrap.innerHTML = `<div class="avatar">薇</div><div class="agent-bubble">
      <p class="agent-ask-q">${escapeHtml(String(question || "选一个"))}</p>
      <div class="agent-ask-opts"></div>
      <div class="agent-ask-other" hidden>
        <input type="text" placeholder="说说你的想法…" maxlength="200">
        <button class="soft-btn" data-send>确定</button>
      </div>
      ${multi ? '<button class="primary-btn agent-ask-ok" data-ok disabled>确定（可多选）</button>' : ""}
    </div>`;
    const opts = wrap.querySelector(".agent-ask-opts");
    const picked = new Set();
    const done = (answer) => {
      if (settled) return;
      settled = true;
      wrap.querySelectorAll("button").forEach((el) => { el.disabled = true; });
      wrap.classList.add("answered");
      // 已选结果写进问题行本身，不再插新块（避免和选项列抢宽度）
      const q = wrap.querySelector(".agent-ask-q");
      if (q) q.innerHTML = `${escapeHtml(String(question || "选一个"))} <span class="agent-ask-picked">已选：${escapeHtml(answer)}</span>`;
      resolve({ ok: true, question, answer });
    };
    let settled = false;
    list.forEach((item, index) => {
      const btn = document.createElement("button");
      btn.className = "agent-ask-opt";
      btn.innerHTML = `<b>${String.fromCharCode(65 + index)}. ${escapeHtml(String(item.label))}</b>`
        + (item.hint ? `<span>${escapeHtml(String(item.hint))}</span>` : "");
      btn.onclick = () => {
        if (settled) return;
        if (multi) {
          btn.classList.toggle("on");
          if (picked.has(index)) picked.delete(index); else picked.add(index);
          wrap.querySelector("[data-ok]").disabled = picked.size === 0;
          return;
        }
        done(String(item.value || item.label));
      };
      opts.appendChild(btn);
    });
    const otherBtn = document.createElement("button");
    otherBtn.className = "agent-ask-opt other";
    otherBtn.innerHTML = "<b>其他（自己说）</b>";
    otherBtn.onclick = () => {
      const box = wrap.querySelector(".agent-ask-other");
      box.hidden = false;
      box.querySelector("input").focus();
    };
    opts.appendChild(otherBtn);
    const submitOther = () => {
      const value = wrap.querySelector(".agent-ask-other input").value.trim();
      if (!value) return;
      done(value);
    };
    wrap.querySelector("[data-send]").onclick = submitOther;
    wrap.querySelector(".agent-ask-other input").addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") { event.preventDefault(); submitOther(); }
    });
    if (multi) {
      wrap.querySelector("[data-ok]").onclick = () => {
        const answer = [...picked].sort((a, b) => a - b)
          .map((i) => String(list[i].value || list[i].label)).join("、");
        if (answer) done(answer);
      };
    }
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    // 点别处不会取消（选择题必须回答）；只有「停止」才放弃
    body.appendChild(wrap);
    body.scrollTop = body.scrollHeight;
    if (window.Agent?.input) {
      this._askPlaceholder = window.Agent.input.placeholder;
      window.Agent.input.placeholder = "也可以直接在这里打字回答…";
    }
    this._pendingAsk = {
      wrap,
      resolveWith: (text) => done(text),
      cancel: () => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, cancelled: true, error: "用户取消了提问" });
        wrap.remove();
      },
    };
    return promise.finally(() => {
      this._pendingAsk = null;
      if (window.Agent?.input && this._askPlaceholder != null) {
        window.Agent.input.placeholder = this._askPlaceholder;
        this._askPlaceholder = null;
      }
    });
  },

  /* 用户不清选项、直接在输入框打字：把这句话当答案交回去 */
  answerPending(text) {
    const pending = this._pendingAsk;
    const value = String(text || "").trim();
    if (!pending?.resolveWith || !value) return false;
    pending.resolveWith(value);
    return true;
  },

  /* ---------------- 具体工具 ---------------- */
  /* 画布布局按项目分桶、提交按 State.activeId 记账，两者不一致时节点会建到另一个项目里，
     表现就是「刚建完的节点找不到了」。开工前先跟服务端对齐一次。 */
  /* 布局从服务端拉取（hydrate）时会把内存里的 layouts 整个换掉：这期间建的节点会被冲掉。
     所有建节点/挂图的动作都要等它落地。 */
  async waitHydrated(limit = 3000) {
    const started = Date.now();
    while (window.Canvas?._hydrating && Date.now() - started < limit) {
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  },

  async alignProject() {
    try {
      const data = await API.listProjects();
      const active = data?.active_id;
      if (!active || active === State.activeId) return;
      State.activeId = active;
      window.Canvas?.syncProject();
    } catch { /* 拉不到就沿用当前状态 */ }
  },

  /* 只读画布数据：不把用户拽到画布视图，但保证布局是真的（必要时先 hydrate 一次） */
  async ensureLayout() {
    await this.alignProject();
    const canvas = window.Canvas;
    if (!canvas?.layout) return null;
    const pid = State.activeId || "";
    canvas.layout();                     // 没有桶就先建
    canvas._agentHydrated ||= new Set();
    if (!canvas._agentHydrated.has(pid)) {
      await canvas.hydrate?.(pid);
      await this.waitHydrated();
      canvas._agentHydrated.add(pid);
    } else {
      await this.waitHydrated();
    }
    return canvas;
  },

  async ensureCanvas() {
    await this.alignProject();
    await this.waitHydrated();
    // 项目切过之后 layouts 里可能还没有当前项目的桶：先建空桶，别让建节点写进 undefined
    const canvas = window.Canvas;
    const pid = State.activeId || "";
    if (canvas && pid && !canvas.layouts[pid]) canvas.layouts[pid] = { nodes: {}, gens: {}, texts: {}, assets: {}, edges: [] };
    // 画布没打开时先切过去，否则节点建在看不见的地方
    if (State.viewMode !== "canvas") {
      Works.setViewMode("canvas");
      // 等画布渲染出节点再返回：切视图后立刻建节点，可能被这一帧的 render 覆盖掉
      await new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          const ready = State.viewMode === "canvas" && window.Canvas?.nodes;
          if (ready || Date.now() - started > 1200) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await this.waitHydrated();
    }
    const ready = window.Canvas;
    ready?._agentHydrated?.add(State.activeId || "");
    return ready;
  },

  /* 画布上找不到节点时，去所有项目的布局里搜一遍（长会话里调用方常拿着上一轮的 id） */
  findNodeEverywhere(nodeId) {
    if (!nodeId) return null;
    const canvas = window.Canvas;
    for (const [pid, layout] of Object.entries(canvas?.layouts || {})) {
      const gen = layout?.gens?.[nodeId];
      if (gen) return { pid, gen };
    }
    return null;
  },

  /* 只有图片地址、没有 node_id 时的兜底：按作品地址找它在哪个画布节点上 */
  nodeIdForUrl(url) {
    const target = String(url || "").trim();
    if (!target) return "";
    for (const [, layout] of Object.entries(window.Canvas?.layouts || {})) {
      for (const [id, gen] of Object.entries(layout?.gens || {})) {
        if ([gen.result, ...(gen.results || [])].filter(Boolean).some((u) => String(u) === target)) return id;
      }
      for (const [id, asset] of Object.entries(layout?.assets || {})) {
        if (String(asset?.ref?.name || "") === target) return id;
      }
    }
    return "";
  },

  /* 节点名（画布上真正显示的那个）：创作节点走 nodeLabel，素材/文本各有自己的名字 */
  nodeName(layout, id) {
    if (layout.gens?.[id]) return this.nodeLabel(layout.gens[id]) || "未命名节点";
    const asset = layout.assets?.[id];
    if (asset) return asset.alias || asset.name || asset.origin || "素材";
    const text = layout.texts?.[id];
    if (text) return text.title || "文本节点";
    return id;
  },

  /* 单个节点的一行概要：名字、类型、工作流、状态、上下游名字、结果。
     模型靠它判断「这个素材连到哪、还缺什么」，不要只给 id 计数。 */
  briefOf(layout, id, pos) {
    const at = { x: Math.round(pos?.x || 0), y: Math.round(pos?.y || 0) };
    const edges = layout.edges || [];
    const inputs = edges.filter((edge) => edge.to === id)
      .map((edge) => ({ id: edge.from, name: this.nodeName(layout, edge.from), type: this.nodeType(layout, edge.from) }));
    const outputs = edges.filter((edge) => edge.from === id)
      .map((edge) => ({ id: edge.to, name: this.nodeName(layout, edge.to), type: this.nodeType(layout, edge.to) }));
    if (layout.gens?.[id]) {
      const gen = layout.gens[id];
      const results = [gen.result, ...(gen.results || [])].filter(Boolean);
      return {
        id, type: "gen", kind: gen.kind,
        name: this.nodeLabel(gen) || "(未命名)",
        alias: String(gen.alias || ""),
        workflow: gen.workflow,
        status: gen.status || "idle",
        prompt: String(gen.prompt || "").replace(/\s+/g, " ").slice(0, 100),
        // 上下游都带名字：模型看到「定妆 沈砚 → 镜03 首帧」就知道关系对不对
        inputs, outputs,
        needs_image: !!((State.workflows || []).find((wf) => wf.id === gen.workflow) || {}).needs_image,
        has_result: results.length > 0,
        result: results[0] || "",
        results_count: results.length,
        params: this.visibleParams(gen.params),
        tasks: (gen.taskIds || []).length,
        error: (gen.error || "").slice(0, 120),
        ...at,
      };
    }
    const asset = layout.assets?.[id];
    if (asset) {
      return {
        id, type: "asset", kind: asset.kind || "image",
        name: asset.alias || asset.name || asset.origin || "素材",
        source: asset.ref?.source || "input",
        ref_name: String(asset.ref?.name || ""),
        url: asset.url || "",
        task_id: asset.taskId || "",
        outputs, ...at,
      };
    }
    const text = layout.texts?.[id];
    if (text) {
      return {
        id, type: "text", name: text.title || "文本节点",
        prompt: String(text.text || "").replace(/\s+/g, " ").slice(0, 100),
        inputs: [], outputs, ...at,
      };
    }
    return { id, type: "unknown", inputs, outputs, ...at };
  },

  nodeType(layout, id) {
    if (layout.gens?.[id]) return "gen";
    if (layout.assets?.[id]) return "asset";
    if (layout.texts?.[id]) return "text";
    return "unknown";
  },

  /* 只带对生成有意义的参数，别把整个 params 原样吐出来 */
  visibleParams(params) {
    const src = params || {};
    const keys = ["ratio", "resolution", "batch", "video_ratio", "duration", "quality", "scale",
      "megapixels", "preview_seconds", "turbo", "keep_audio", "images_per_task"];
    const out = {};
    keys.forEach((key) => { if (src[key] != null && src[key] !== "") out[key] = src[key]; });
    return out;
  },

  /* 节点的可读名字：优先用户改过的名字，其次结果里带的文件名，最后是提示词开头。
     模型靠它分清「这张是林凡三视图、那张是路口场景」，不用去猜 url。 */
  nodeLabel(gen) {
    if (!gen) return "";
    // alias 才是画布上显示的名字（用户双击改名 / Agent 起名都写这里），要排在 result 文件名前面
    const direct = String(gen.alias || gen.name || "").trim();
    if (direct) return direct;
    const url = String(gen.result || (gen.results || [])[0] || "");
    if (url) {
      const base = this.safeDecode(url.split("?")[0].split("/").pop() || "");
      if (base) return base.replace(/^\d{8}-\d{6}_/, "").replace(/\.(png|jpe?g|webp|mp4)$/i, "").slice(0, 40);
    }
    return String(gen.prompt || "").trim().slice(0, 40);
  },

  nodeBrief(node) {
    if (!node) return {};
    const canvas = window.Canvas;
    // 统一走 briefOf：带名字、上下游、结果，跟 get_workspace 看到的完全一致
    return canvas?.layout ? this.briefOf(canvas.layout(), node.id, { x: node.x, y: node.y }) : { id: node.id };
  },

  PARAM_KEYS: ["ratio", "resolution", "batch", "custom", "custom_width", "custom_height",
    "video_ratio", "quality", "duration", "scale",
    "megapixels", "preview_seconds", "turbo", "keep_audio"],

  /* 改完画布的统一收尾：存本地 + 立刻推服务端（不等 500ms 防抖）。
     Agent 改完就刷新 / 关页面时，服务端副本不会落后一步。 */
  persist(canvas) {
    if (!canvas?.save) return Promise.resolve();
    canvas.save();
    return canvas.flushSave ? canvas.flushSave() : Promise.resolve();
  },

  /* 文件名里带中文/%、空格时 decodeURIComponent 会抛 URI malformed：解不出来就原样用 */
  safeDecode(text) {
    try {
      return decodeURIComponent(String(text || ""));
    } catch {
      return String(text || "");
    }
  },

  /* 把「图片地址」统一成画布认的引用：{source, name, kind, url}
     · /api/output/...   项目作品 → source=project，name 必须是完整 URL（后端按它读本地文件）
     · /api/comfy/file?source=input&name=xxx  素材 → source=input，name=xxx
     · /static/outputs/...  旧作品 → source=project
     · 裸文件名          当 ComfyUI input 里的文件
     kind 按扩展名判断：视频/音频不能当图片参考（首帧生视频会直接失败） */
  /* ---------------- 节点落位：按角色分竖列，列内向下排，不堆在视口中心 ---------------- */
  ROLE_COL: { asset: 0, text: 1, prompt: 2, image: 3, video: 4, final: 5 },
  COL_W: 372,          // 节点宽 304 + 68 间隙
  COL_X0: 40,
  ROW_GAP: 40,

  columnX(role) {
    const col = this.ROLE_COL[role] ?? this.ROLE_COL.image;
    return this.COL_X0 + col * this.COL_W;
  },

  roleOfGen(kind, workflowId) {
    if (kind === "video") return "video";
    if (kind === "prompt") return "prompt";     // H3 提示词这类 LLM 节点
    if (kind === "audio") return "video";
    return "image";
  },

  /* 该列最下方再往下 ROW_GAP 的位置；没有节点就从 40 开始 */
  nextSlot(canvas, role) {
    const x = this.columnX(role);
    const nodes = (canvas?.nodes || []).filter((node) => Math.abs(node.x - x) < 170);
    const bottom = nodes.length
      ? Math.max(...nodes.map((node) => node.y + (node.h || 300)))
      : 0;
    return { x, y: nodes.length ? Math.round(bottom + this.ROW_GAP) : 40 };
  },

  refOf(url) {
    const text = String(url || "").trim();
    if (!text) return null;
    const suffix = (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(text)?.[1] || "").toLowerCase();
    const kind = ["mp4", "webm", "mov", "mkv", "gif"].includes(suffix) ? "video"
      : ["mp3", "wav", "flac", "m4a", "ogg"].includes(suffix) ? "audio" : "image";
    if (text.startsWith("/api/output/") || text.startsWith("/static/outputs/")) {
      return { source: "project", name: text, kind, origin: "", url: text };
    }
    if (text.includes("/api/comfy/file")) {
      const source = /[?&]source=([^&]+)/.exec(text)?.[1];
      const name = /[?&]name=([^&]+)/.exec(text)?.[1];
      if (name) {
        return {
          source: source ? this.safeDecode(source) : "input",
          name: this.safeDecode(name), kind, origin: "", url: text,
        };
      }
    }
    if (/^https?:\/\//.test(text)) {
      return { source: "input", name: text, kind, origin: "", url: text };
    }
    return { source: "input", name: text, kind, origin: "", url: "" };
  },

  cleanParams(raw) {
    const out = {};
    Object.entries(raw || {}).forEach(([key, value]) => {
      if (!this.PARAM_KEYS.includes(key)) return;
      if (key === "batch") out[key] = Math.max(1, Math.min(4, Number(value) || 1));
      else if (["custom_width", "custom_height", "duration", "preview_seconds"].includes(key)) out[key] = Number(value) || 0;
      else if (["quality", "scale"].includes(key)) out[key] = Number(value) || 1;
      else if (key === "megapixels") out[key] = Math.max(0.2, Math.min(2, Number(value) || 1));
      else if (["custom", "turbo", "keep_audio"].includes(key)) out[key] = value === "false" || value === "0" ? false : !!value;
      else out[key] = String(value);
    });
    return out;
  },

  async get_workspace({ keyword, node_ids, limit } = {}) {
    // 必须先确保画布已切过来并 hydrate：否则读到的是空布局，
    // 模型就会以为「画布什么都没有」然后重复建节点
    const canvas = await this.ensureLayout();
    if (!canvas) return { ok: false, error: "画布模块没起来" };
    const layout = canvas.layout();
    const allIds = Object.keys(layout.nodes || {});
    const want = new Set((Array.isArray(node_ids) ? node_ids : []).filter(Boolean));
    const needle = String(keyword || "").trim().toLowerCase();
    let ids = allIds;
    if (want.size) {
      ids = allIds.filter((id) => want.has(id));
    } else if (needle) {
      ids = allIds.filter((id) => {
        const b = this.briefOf(layout, id, layout.nodes[id]);
        return `${b.name || ""} ${b.alias || ""} ${b.prompt || ""} ${b.workflow || ""} ${b.ref_name || ""}`
          .toLowerCase().includes(needle);
      });
    }
    const cap = Math.min(200, Math.max(1, Number(limit) || 60));
    const shown = ids.slice(0, cap);
    const nodes = shown.map((id) => this.briefOf(layout, id, layout.nodes[id]));
    const showSet = new Set(shown);
    const edges = (layout.edges || [])
      .filter((edge) => showSet.has(edge.from) && showSet.has(edge.to))
      .map((edge) => ({
        from: edge.from, from_name: this.nodeName(layout, edge.from),
        to: edge.to, to_name: this.nodeName(layout, edge.to),
      }));
    const counts = { gen: 0, asset: 0, text: 0 };
    Object.keys(layout.gens || {}).forEach(() => { counts.gen += 1; });
    Object.keys(layout.assets || {}).forEach(() => { counts.asset += 1; });
    Object.keys(layout.texts || {}).forEach(() => { counts.text += 1; });
    // 孤立节点：没有任何连线的创作节点，多半是还没接素材 / 忘了连提示词
    const linked = new Set();
    (layout.edges || []).forEach((edge) => { linked.add(edge.from); linked.add(edge.to); });
    const lonely = shown.filter((id) => layout.gens?.[id] && !linked.has(id)).map((id) => this.nodeLabel(layout.gens[id]));
    const project = (State.projects || []).find((item) => item.id === State.activeId) || {};
    const result = {
      ok: true,
      project: { id: State.activeId, name: project.name || "" },
      view: State.viewMode,
      canvas: {
        total: allIds.length, counts,
        node_count: nodes.length,
        missing_ids: want.size ? [...want].filter((id) => !allIds.includes(id)) : [],
        nodes, edges,
        lonely_gens: lonely.slice(0, 12),
        note: ids.length > shown.length ? `命中 ${ids.length} 个，只返回前 ${shown.length} 个；用 keyword / node_ids 收窄` : "",
      },
      generation_options: {
        ratios: window.Composer?.ratios || ["1:1", "16:9", "9:16", "3:4", "4:3", "3:2", "2:3"],
        resolutions: ["1k", "1.5k", "2k"],
        batches: window.Composer?.batches || [1, 2, 4],
        video_ratios: window.Composer?.videoRatios || ["16:9", "9:16", "1:1"],
        note: "图片节点用 ratio/resolution/batch，视频节点用 video_ratio/quality/duration；工作流带 run_fields 时用其中的 key（如 megapixels / preview_seconds / turbo / keep_audio），其它参数对它无效",
      },
      hint: allIds.length ? "" : "画布是空的，可以先 create_prompt_node 或 create_gen_node",
    };
    // 只列工作流会挤掉节点信息：按 node_ids 查明细时不带工作流清单
    if (!want.size) {
      result.workflows = (State.workflows || []).map((wf) => ({
        id: wf.id, name: wf.name, kind: wf.kind,
        available: wf.available !== false,
        needs_image: !!wf.needs_image,
        needs_video: !!wf.needs_video,
        image_optional: !!wf.image_optional,
        images: wf.limits?.images ?? null,
        videos: wf.limits?.videos ?? null,
        run_fields: (wf.run_fields || []).map((f) => ({
          key: f.key, label: f.label, type: f.type, default: f.default,
          ...(f.min != null ? { min: f.min } : {}), ...(f.max != null ? { max: f.max } : {}),
          ...(f.step != null ? { step: f.step } : {}),
        })),
        per_task: wf.images_per_task || 1,
        scale: wf.scale ? { min: wf.scale.min, max: wf.scale.max } : null,
        why_disabled: wf.available === false ? (wf.unavailable_reason || "缺少节点或模型") : "",
        ...(wf.category ? { category: wf.category } : {}),
      }));
    }
    return result;
  },

  /* 单节点完全明细：完整提示词、素材、上下游、结果、任务 id */
  async get_node({ node_id }) {
    if (!node_id) return { ok: false, error: "缺少 node_id" };
    const canvas = await this.ensureLayout();
    if (!canvas) return { ok: false, error: "画布模块没起来" };
    const layout = canvas.layout();
    const brief = this.briefOf(layout, node_id, layout.nodes?.[node_id]);
    if (brief.type === "unknown") {
      return { ok: false, error: `画布上没有节点 ${node_id}`, fix: "用 get_workspace 拿准 id" };
    }
    const gen = layout.gens?.[node_id];
    if (gen) {
      const media = canvas.mediaRefsFor(node_id).map((ref) => ({
        source: ref.source || "input", name: String(ref.name || ""), kind: ref.kind || "image", auto: !!ref.auto,
      }));
      // 连着上游但拿不到图（上游还没出图 / 是纯文本）：说清楚，别让模型以为已经挂好了
      const upstream = (layout.edges || []).filter((edge) => edge.to === node_id);
      const pending = media.length ? [] : upstream
        .map((edge) => ({ id: edge.from, name: this.nodeName(layout, edge.from), type: this.nodeType(layout, edge.from) }))
        .filter((row) => row.type === "gen");
      return {
        ok: true, ...brief,
        full_prompt: String(gen.prompt || ""),
        params: { ...(gen.params || {}) },
        media,
        results: [gen.result, ...(gen.results || [])].filter(Boolean),
        task_ids: gen.taskIds || [],
        width: gen.width || 0, height: gen.height || 0,
        media_note: media.length ? "" : (pending.length
          ? `上游 ${pending.map((row) => row.name).join("、")} 还没出图，现在挂不上图；先让上游生成再来`
          : "还没挂任何素材；需要参考图的工作流提交会失败"),
      };
    }
    return { ok: true, ...brief, raw: layout.assets?.[node_id] || layout.texts?.[node_id] || {} };
  },

  async get_workflow_params({ workflow_id }) {
    if (!workflow_id) return { ok: false, error: "缺少 workflow_id" };
    const info = await API.workflowParams(workflow_id);
    const options = info.options || {};
    return {
      ok: true,
      workflow: { id: workflow_id, name: info.workflow?.name || workflow_id, kind: info.kind },
      params: { ...(info.defaults || {}), ...(info.saved || {}) },
      lora_slots: info.lora_slots || 0,
      lora_files: (options.lora || []).slice(0, 60),
      models: {
        unet: (options.unet || []).slice(0, 30),
        clip: (options.clip || []).slice(0, 30),
        vae: (options.vae || []).slice(0, 20),
      },
      samplers: (options.sampler_name || []).slice(0, 20),
      schedulers: (options.scheduler || []).slice(0, 20),
    };
  },

  async set_workflow_params({ workflow_id, params }) {
    if (!workflow_id) return { ok: false, error: "缺少 workflow_id" };
    if (!params || typeof params !== "object") return { ok: false, error: "params 必须是对象" };
    const result = await API.saveWorkflowParams(workflow_id, params);
    window.WorkflowParams?.load?.(true).catch?.(() => {});
    return { ok: true, workflow_id, changed: params, saved: result.params || {} };
  },

  async set_lora({ workflow_id, slot, name, strength }) {
    if (!workflow_id) return { ok: false, error: "缺少 workflow_id" };
    const index = Number(slot);
    if (!Number.isInteger(index) || index < 1 || index > 5) {
      return { ok: false, error: "slot 必须是 1-5 的整数" };
    }
    const info = await API.workflowParams(workflow_id);
    const loraName = String(name || "").trim();
    if (loraName) {
      const files = (info.options?.lora || []);
      if (files.length && !files.includes(loraName)) {
        return {
          ok: false,
          error: `没有这个 LoRA：${loraName}`,
          similar: files.filter((item) => item.toLowerCase().includes(loraName.toLowerCase().slice(0, 6))).slice(0, 6),
        };
      }
    }
    const params = { [`lora_${index}`]: loraName };
    if (loraName) {
      params[`lora_${index}_strength`] = String(Number.isFinite(Number(strength)) ? Number(strength) : 1);
    }
    await API.saveWorkflowParams(workflow_id, params);
    window.WorkflowParams?.load?.(true).catch?.(() => {});
    return {
      ok: true, workflow_id, slot: index,
      lora: loraName || "（已清空）",
      strength: params[`lora_${index}_strength`] ?? null,
      tip: loraName ? "该 LoRA 若有触发词（如人名），记得把触发词写进节点提示词，否则效果不准" : "",
    };
  },

  async create_prompt_node({ text, title, name, x, y }) {
    const canvas = await this.ensureCanvas();
    const options = { text: String(text || "") };
    if (Number.isFinite(Number(x)) && Number.isFinite(Number(y))) {
      options.x = Number(x); options.y = Number(y);
    } else {
      const slot = this.nextSlot(canvas, "text");
      options.x = slot.x + 125;    // createTextNode 也把坐标当中心
      options.y = slot.y + 70;
    }
    const id = canvas.createTextNode(options);
    const label = this.cleanName(title || name);
    if (id && label) {
      const layout = canvas.layout();
      if (layout.texts?.[id]) {
        layout.texts[id].title = label;
        this.persist(canvas);
        canvas.render();
      }
    }
    return {
      ok: true, node_id: id, type: "text",
      name: label || "", text: options.text.slice(0, 120),
    };
  },

  async create_gen_node({ kind, workflow_id, prompt, params, from_node_id, from_node_ids, image_url, image_urls, name, x, y }) {
    const canvas = await this.ensureCanvas();
    let nodeKind = ["image", "video", "prompt", "audio"].includes(kind) ? kind : "image";
    const data = {};
    if (workflow_id) {
      const found = (State.workflows || []).find((wf) => wf.id === workflow_id);
      if (!found) return { ok: false, error: `没有这个工作流：${workflow_id}` };
      if (found.available === false) {
        return { ok: false, error: `当前 ComfyUI 实例跑不了「${found.name || workflow_id}」：${found.unavailable_reason || "缺少节点或模型"}` };
      }
      data.workflow = workflow_id;
      // 节点类型跟着工作流走：LLM 工作流必须建成「提示词」节点，
      // 否则会按普通生成提交（图片参数对不上、图里留 example.png 占位）而必然失败
      const wfKind = found.kind === "llm" ? "prompt" : found.kind;
      if (["video", "audio"].includes(wfKind)) nodeKind = wfKind;
      else if (wfKind === "prompt") nodeKind = "prompt";
      else nodeKind = "image";
    }
    if (prompt) data.prompt = String(prompt);
    const clean = this.cleanParams(params);
    if (Object.keys(clean).length) data.params = clean;
    // 参考图直接挂在节点上（相当于界面上点「+」加素材），不依赖画布上有没有素材节点
    const nodeRefs = (Array.isArray(from_node_ids) ? from_node_ids : [from_node_ids])
      .filter(Boolean)
      .flatMap((id) => {
        if (!canvas.byId(id)) {
          const found = this.findNodeEverywhere(id);
          if (found) {
            State.activeId = found.pid;
            canvas.syncProject();
          }
        }
        return canvas.refsOf(id).map((ref) => ({ ...ref, kind: ref.kind || "image" }));
      });
    const urls = [
      ...(Array.isArray(image_urls) ? image_urls : []),
      ...(image_url ? [image_url] : []),
    ].map((item) => String(item || "").trim()).filter(Boolean);
    const refs = [...nodeRefs, ...urls.map((item) => this.refOf(item)).filter(Boolean)];
    if (nodeKind === "video") {
      const found = (State.workflows || []).find((wf) => wf.id === (data.workflow || ""));
      const videoAllowed = found?.limits?.videos != null;
      const bad = refs.filter((ref) => {
        const kind = ref.kind || "image";
        return kind !== "image" && !(kind === "video" && videoAllowed);
      });
      if (bad.length) {
        return {
          ok: false,
          error: `${found?.name || "这个视频工作流"} 接不了 ${bad.map((ref) => ref.kind).join("/")}：${String(bad[0].name).slice(-40)}`,
          fix: videoAllowed ? "先取尾帧（video-last-frame）再挂图片" : "参考素材用图片；想拼成片用 compose_video",
        };
      }
    }
    const options = { data };
    if (refs.length) options.hasMedia = true;
    if (from_node_id) options.fromIds = [from_node_id];
    if (Array.isArray(from_node_ids) && from_node_ids.filter(Boolean).length) {
      options.fromIds = from_node_ids.filter(Boolean);
    }
    if (Number.isFinite(Number(x)) && Number.isFinite(Number(y))) {
      options.x = Number(x); options.y = Number(y);
    } else {
      // 不落视口中心（多个节点会叠在一起）：按角色进列、列内排在下方
      const slot = this.nextSlot(canvas, this.roleOfGen(nodeKind, data.workflow));
      options.x = slot.x + 152;    // createGenNode 把坐标当节点中心
      options.y = slot.y + 120;
    }
    // 参考图不硬塞进节点：先建节点，再把每张图摆成素材节点并连线上去
    const id = canvas.createGenNode(nodeKind, options);
    // 刚建完等一下再确认：切视图 / 异步 render 偶尔会把这一帧覆盖掉，丢了就重建一次
    await new Promise((resolve) => requestAnimationFrame(resolve));
    let finalId = id;
    if (!canvas.layout().gens?.[finalId]) {
      finalId = canvas.createGenNode(nodeKind, options);
    }
    const made = refs.length ? this.materializeRefs(canvas, finalId, refs) : { created: [], reused: [], ids: [] };
    const gen = canvas.layout().gens[finalId];
    // 名字落在节点上：提交时带给后端，卡片的标题与落盘文件名都用它
    const label = this.cleanName(name);
    if (gen && label) {
      gen.alias = label;
      this.persist(canvas);
      canvas.render();
    }
    const media = canvas.mediaRefsFor(finalId);
    return {
      ok: true, node_id: finalId, kind: nodeKind,
      workflow: gen?.workflow || "", name: gen?.alias || "",
      prompt: (gen?.prompt || "").slice(0, 120),
      params: gen?.params ? { ratio: gen.params.ratio, resolution: gen.params.resolution, batch: gen.params.batch } : null,
      connected_from: from_node_id || (options.fromIds || []).join(",") || null,
      asset_nodes: made.ids,
      media_count: media.length,
      media: media.map((ref) => ({ source: ref.source, name: String(ref.name || "").slice(-60) })),
    };
  },

  /* 素材名：合并多余空格、截 40 字；空串表示「没起名」 */
  cleanName(value) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, 40);
  },

  /* 参考图从哪来：作品地址 → 画布上的「素材节点」→ 连线进创作节点。
     不做「硬塞进节点参数」：图必须能在画布上看见、关系能顺着线读出来。 */
  assetLabel(ref) {
    const url = String(ref?.name || "");
    const task = (State.tasks || []).find((item) =>
      (item.images || []).includes(url) || (item.images || []).some((one) => String(one).endsWith(url.split("/").pop())));
    const named = task?.image_names?.[url];
    if (named) return named;
    const base = this.safeDecode(url.split("?")[0].split("/").pop() || "");
    const clean = base.replace(/^\d{8}-\d{6}_/, "").replace(/\.(png|jpe?g|webp|mp4|webm)$/i, "");
    return (clean || "参考素材").slice(0, 40);
  },

  /* 把一批 ref 摆成目标节点左侧的素材节点，并各自连一条线过去。
     返回 { created, reused, linked, ids } */
  /* 把一批 ref 摆成目标节点左侧的素材节点，并各自连一条线过去。
     规则：同一张图已经在画布上有节点（作品节点 / 素材节点）→ 只连线，不再复制。
     返回 { created, reused, linked, ids } */
  materializeRefs(canvas, nodeId, refs, options = {}) {
    const start = this.nextSlot(canvas, "asset");
    let cursorY = start.y;
    const created = [];
    const reused = [];
    const ids = [];
    refs.forEach((ref) => {
      const existing = this.findExistingNode(canvas, ref, nodeId);
      if (existing) {
        reused.push(existing);
        ids.push(existing);
        canvas.linkNodes(existing, nodeId);
        return;
      }
      const id = canvas.addMediaAsset({
        ref,
        kind: ref.kind || "image",
        name: this.assetLabel(ref),
        origin: ref.origin || ref.name,
        url: ref.url || "",
        x: start.x,
        y: cursorY,
      });
      cursorY += 300;   // 素材卡片高约 260 + 40 间距
      if (!id) return;
      created.push(id);
      ids.push(id);
      canvas.linkNodes(id, nodeId);
    });
    if (options.save !== false) {
      this.persist(canvas);
      canvas.render();
    }
    return { created, reused, ids };
  },

  /* 画布上能代表这张图的节点：已出图的创作节点 > 素材节点。
     只认「就是这张图」，不认占位；exclude 是目标节点自己（别连成环）。 */
  findExistingNode(canvas, ref, exclude = "") {
    const name = String(ref?.name || "").trim();
    if (!name) return "";
    const layout = canvas.layout();
    // 1) 创作节点已出图：直接连那个节点，用户看到的就是「A → B」
    //    （按文件名的最后一段认，避免旧数据里前缀不同、同一张图认不出来）
    const tail = name.split("/").pop();
    const looksSame = (url) => {
      const other = String(url || "").trim();
      if (!other) return false;
      if (other === name) return true;
      const otherTail = other.split("/").pop();
      return !!tail && otherTail === tail;
    };
    // 0) 提示词节点的产出是一段文字，不是文件：先把「video-key」这种软引用映射到那个节点，
    //    这样模型可以把「用这个提示词节点生成的提示词」直接当参考来源，不用复制正文
    const slotHit = Object.keys(layout.gens || {}).find((id) => `video-${id}` === name || id === name) || "";
    if (slotHit && layout.gens[slotHit].kind === "prompt") return slotHit;
    const genId = Object.keys(layout.gens || {}).find((id) => {
      if (id === exclude) return false;
      const gen = layout.gens[id];
      if (gen.kind === "prompt") return false;
      return [gen.result, ...(gen.results || [])].filter(Boolean).some(looksSame);
    });
    if (genId) return genId;
    // 2) 素材节点：文件名一致即可复用（旧数据前缀可能不同），优先没被连出去过的
    const assets = Object.keys(layout.assets || {}).filter((id) => {
      const asset = layout.assets[id];
      const refName = String(asset?.ref?.name || "").trim();
      if (!refName || id === exclude) return false;
      return refName === name || (!!tail && refName.split("/").pop() === tail);
    });
    if (!assets.length) return "";
    const degree = (id) => (layout.edges || []).filter((edge) => edge.from === id).length;
    assets.sort((a, b) => degree(a) - degree(b));
    return assets[0];
  },

  /* 给已有节点补参考图：视频节点先建后挂图，或换参考图时用 */
  async attach_media({ node_id, urls, from_node_ids, replace }) {
    const canvas = await this.ensureCanvas();
    // 节点可能在别的项目 / 上一轮的布局里：先在本项目找，找不到就跨项目搜回来并切过去
    let gen = canvas.layout().gens?.[node_id];
    if (!gen) {
      const found = this.findNodeEverywhere(node_id);
      if (found) {
        State.activeId = found.pid;
        canvas.syncProject();
        await this.waitHydrated();
        canvas.render();
        gen = canvas.layout().gens?.[node_id];
      }
    }
    if (!gen) return { ok: false, error: `没有创作节点 ${node_id}（只能给图片/视频/提示词节点挂素材）` };
    // 已经画在画布上的节点：直接连线，不复制
    // 给了地址但没给 node_id 时，按地址反查出画布节点（模型手上常有 url 却忘了 id）
    const refList = (Array.isArray(urls) ? urls : urls ? [urls] : []);
    let nodeIds = (Array.isArray(from_node_ids) ? from_node_ids : [from_node_ids]).filter(Boolean);
    if (!nodeIds.length && refList.length) {
      nodeIds = refList.map((u) => this.nodeIdForUrl(this.refOf(u)?.name || u)).filter(Boolean);
    }
    const missing = nodeIds.filter((id) => !canvas.byId(id));
    if (missing.length) {
      return { ok: false, error: `画布上没有这些节点：${missing.join("、")}`, fix: "先用 get_workspace / get_recent_works 拿准 node_id，或直接传作品 url" };
    }
    const refs = (Array.isArray(urls) ? urls : urls ? [urls] : [])
      .map((item) => this.refOf(item)).filter(Boolean);
    if (!nodeIds.length && !refs.length) {
      return {
        ok: false,
        error: "没有可用的图：urls 传作品地址（/api/output/...），from_node_ids 传画布上已出图的节点 id",
        fix: "先用 get_recent_works 看有哪些图、分别在哪，再挂",
      };
    }
    if (gen.kind === "video") {
      // 视频节点能吃图片，也能吃视频——前提是工作流自己声明了视频槽位（多参考生视频）
      const wf = (State.workflows || []).find((item) => item.id === gen.workflow);
      const videoAllowed = wf?.limits?.videos != null;
      const bad = refs.filter((ref) => {
        const kind = ref.kind || "image";
        if (kind === "image") return false;
        return !(kind === "video" && videoAllowed);
      });
      if (bad.length) {
        const kinds = [...new Set(bad.map((ref) => ref.kind))].join("/");
        return {
          ok: false,
          error: `${wf?.name || gen.workflow} 接不了 ${kinds}：${String(bad[0].name).slice(-40)}`,
          fix: videoAllowed
            ? "这个工作流只吃图片，视频要先取尾帧（video-last-frame）再挂"
            : "要当参考的素材请用图片作品（/api/output/... 的 png/jpg）；想拼视频用 compose_video",
        };
      }
    }
    canvas.record();
    // 覆盖：先断掉原来的素材连线（画布上那些素材节点留着，用户可以自己再连）
    let removed = 0;
    if (replace) {
      removed = canvas.unlinkAssets(node_id);
      gen.refs = [];      // 老节点把图硬存在 refs 里，覆盖时一起清掉，否则旧图还会被算进去
    }
    const made = this.materializeRefs(canvas, node_id, refs);
    const links = nodeIds.filter((id) => canvas.linkNodes(id, node_id)).length;
    if (links || made.ids.length) this.persist(canvas);
    canvas.render();
    const media = canvas.mediaRefsFor(node_id);
    const wf = (State.workflows || []).find((item) => item.id === gen.workflow);
    const cap = wf?.limits?.images ?? null;
    return {
      ok: media.length > 0,
      node_id,
      added: made.created.length,
      reused: made.reused.length,
      linked: links + made.ids.length - made.reused.length,
      removed,
      asset_nodes: made.ids.concat(nodeIds),
      media_count: media.length,
      media: media.map((ref) => ({ source: ref.source, name: String(ref.name || "").slice(-70) })),
      warning: cap != null && media.length > cap
        ? `「${wf.name || wf.id}」一个任务最多 ${cap} 张，现在挂了 ${media.length} 张，多的会被忽略`
        : undefined,
      tip: gen.kind === "video" ? "素材节点已连到视频节点，可以 submit_generation 提交了" : "",
    };
  },

  async connect_nodes({ from_node_id, to_node_id }) {
    const canvas = await this.ensureCanvas();
    await this.waitHydrated();
    if (!from_node_id || !to_node_id) return { ok: false, error: "需要 from_node_id 和 to_node_id" };
    const from = canvas.byId(from_node_id);
    if (!from) {
      return { ok: false, error: `没有上游节点 ${from_node_id}`, fix: "用 get_workspace 拿准 id（节点可能被删了）" };
    }
    const target = canvas.byId(to_node_id);
    if (!target) {
      return { ok: false, error: `没有下游节点 ${to_node_id}`, fix: "用 get_workspace 拿准 id" };
    }
    if (from_node_id === to_node_id) return { ok: false, error: "不能自己连自己" };
    if (target.type !== "gen") return { ok: false, error: "只能连到创作节点（图片 / 视频 / 提示词节点）" };
    const layout = canvas.layout();
    const edges = layout.edges || [];
    if (edges.some((edge) => edge.from === from_node_id && edge.to === to_node_id)) {
      return { ok: true, created: false, note: "这两个节点本来就连着，没有重复加线" };
    }
    // 成环检查：从下游往上游走，要是能走回上游，连上就成环了
    const walk = (start, goal) => {
      const seen = new Set();
      const stack = [start];
      while (stack.length) {
        const id = stack.pop();
        if (id === goal) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        edges.filter((edge) => edge.from === id).forEach((edge) => stack.push(edge.to));
      }
      return false;
    };
    if (walk(to_node_id, from_node_id)) {
      return {
        ok: false,
        error: `连不上：${this.nodeName(layout, to_node_id)} 已经是 ${this.nodeName(layout, from_node_id)} 的下游，再接就成环了`,
      };
    }
    canvas.record();
    const created = canvas.linkNodes(from_node_id, to_node_id);
    // 提示词节点 / 文本节点连到空提示词的创作节点：把文本灌进去（跟画布上手连的行为一致）
    let injected = false;
    if (target.type === "gen" && !(target.gen.prompt || "").trim()) {
      const text = canvas.upstreamPromptText(to_node_id);
      if (text) {
        target.gen.prompt = text;
        injected = true;
      }
    }
    this.persist(canvas);
    canvas.render();
    const inputs = (canvas.layout().edges || []).filter((edge) => edge.to === to_node_id).length;
    return {
      ok: true, created, from: from_node_id, from_name: this.nodeName(layout, from_node_id),
      to: to_node_id, to_name: this.nodeName(layout, to_node_id),
      inputs_now: inputs, injected_prompt: injected,
    };
  },

  /* 删节点（连线一起删）。只删画布节点，作品文件 / 任务记录不动 */
  async delete_nodes({ node_ids }) {
    const canvas = await this.ensureCanvas();
    await this.waitHydrated();
    const ids = [...new Set((Array.isArray(node_ids) ? node_ids : []).filter(Boolean))];
    if (!ids.length) return { ok: false, error: "缺少 node_ids" };
    const existed = ids.filter((id) => canvas.byId(id));
    const missing = ids.filter((id) => !canvas.byId(id));
    if (!existed.length) {
      return { ok: false, error: `这些节点都不在画布上：${ids.join("、")}`, fix: "用 get_workspace 查当前节点" };
    }
    const before = (canvas.layout().edges || []).length;
    const briefs = existed.map((id) => ({ id, name: this.nodeName(canvas.layout(), id) }));
    canvas.deleteNodes(existed);
    const after = (canvas.layout().edges || []).length;
    return {
      ok: true, removed: briefs, missing,
      edges_removed: Math.max(0, before - after),
      node_count: Object.keys(canvas.layout().nodes || {}).length,
      note: "只删了画布节点；作品卡片和文件还在（要删作品用作品卡片右键删除）",
    };
  },

  /* 断线：from+to 只断这一条；只给 node_id 断它的全部连线 */
  async disconnect_nodes({ from_node_id, to_node_id, node_id }) {
    const canvas = await this.ensureCanvas();
    await this.waitHydrated();
    const layout = canvas.layout();
    const edges = layout.edges || [];
    if (!from_node_id && !to_node_id && !node_id) {
      return { ok: false, error: "给 from/to 断一条，或给 node_id 断它的全部连线" };
    }
    const doomed = edges.filter((edge) => {
      if (node_id) return edge.from === node_id || edge.to === node_id;
      if (from_node_id && to_node_id) return edge.from === from_node_id && edge.to === to_node_id;
      if (from_node_id) return edge.from === from_node_id;
      return edge.to === to_node_id;
    });
    if (!doomed.length) {
      return { ok: true, removed: 0, note: "本来就没有这条连线" };
    }
    canvas.record();
    layout.edges = edges.filter((edge) => !doomed.includes(edge));
    this.persist(canvas);
    canvas.render();
    return {
      ok: true, removed: doomed.length,
      edges: doomed.map((edge) => ({
        from_name: this.nodeName(layout, edge.from), to_name: this.nodeName(layout, edge.to),
      })),
    };
  },

  /* 主动往画布上摆素材节点（作品 / ComfyUI 素材都行），可选直接连给某个创作节点 */
  async create_asset_node({ url, source, name, kind, x, y, connect_to }) {
    const canvas = await this.ensureCanvas();
    await this.waitHydrated();
    const raw = String(url || "").trim();
    if (!raw) return { ok: false, error: "缺少 url（作品地址 /api/output/...）" };
    const ref = this.refOf(raw);
    if (!ref) return { ok: false, error: `认不出这个素材：${raw}` };
    if (source && ["project", "input", "output"].includes(source)) ref.source = source;
    if (kind && ["image", "video", "audio"].includes(kind)) ref.kind = kind;
    const label = this.cleanName(name) || this.assetLabel(ref);
    const existing = this.findExistingNode(canvas, ref, "");
    if (existing) {
      let connected = false;
      if (connect_to && canvas.byId(connect_to)) {
        connected = canvas.linkNodes ? canvas.linkNodes(existing, connect_to) : false;
        if (connected) { this.persist(canvas); canvas.render(); }
      }
      return {
        ok: true, reused: true, node_id: existing,
        name: this.nodeName(canvas.layout(), existing), connected_to: connected ? connect_to : "",
        note: "画布上已经有这个素材的节点，复用它（没有重复建）",
      };
    }
    const slot = this.nextSlot(canvas, "asset");
    const id = canvas.addMediaAsset({
      ref, kind: ref.kind || "image", name: label,
      origin: ref.name, url: raw,
      x: Number.isFinite(Number(x)) ? Number(x) : slot.x,
      y: Number.isFinite(Number(y)) ? Number(y) : slot.y,
      taskId: ((State.tasks || []).find((task) => (task.images || []).includes(raw)) || {}).id || "",
    });
    if (!id) return { ok: false, error: "建素材节点失败（名字为空？）" };
    let connected = false;
    if (connect_to) {
      if (!canvas.byId(connect_to)) {
        this.persist(canvas);
        canvas.render();
        return { ok: true, node_id: id, reused: false, name: label, warn: `素材节点已建，但没有节点 ${connect_to} 可连` };
      }
      connected = canvas.linkNodes(id, connect_to);
    }
    this.persist(canvas);
    canvas.render();
    canvas.select?.(id);
    return {
      ok: true, node_id: id, reused: false, name: label, kind: ref.kind || "image",
      source: ref.source, connected_to: connected ? connect_to : "",
    };
  },

  async update_node({ node_id, prompt, workflow_id, name, x, y }) {
    const canvas = await this.ensureCanvas();
    const node = canvas.byId(node_id);
    if (!node) return { ok: false, error: `没有节点 ${node_id}` };
    const layout = canvas.layout();
    canvas.record();
    if (node.type === "text") {
      if (typeof prompt === "string") layout.texts[node_id].text = prompt;
      if (typeof name === "string") layout.texts[node_id].title = name.trim().slice(0, 40);
    }
    if (node.type === "asset" && typeof name === "string") {
      layout.assets[node_id].alias = name.trim().slice(0, 40);
    }
    if (node.type === "gen") {
      if (typeof name === "string") layout.gens[node_id].alias = name.trim().slice(0, 40);
      if (typeof prompt === "string") layout.gens[node_id].prompt = prompt;
      if (workflow_id) {
        if (!(State.workflows || []).some((wf) => wf.id === workflow_id)) {
          return { ok: false, error: `没有这个工作流：${workflow_id}` };
        }
        layout.gens[node_id].workflow = workflow_id;
      }
    }
    if (Number.isFinite(Number(x)) || Number.isFinite(Number(y))) {
      const pos = layout.nodes[node_id] || {};
      layout.nodes[node_id] = {
        x: Number.isFinite(Number(x)) ? Number(x) : pos.x,
        y: Number.isFinite(Number(y)) ? Number(y) : pos.y,
      };
    }
    this.persist(canvas);
    canvas.render();
    return { ok: true, node_id, updated: this.nodeBrief(canvas.byId(node_id)) };
  },

  /* 给已生成的作品改名：卡片 / 画布 / 图库共用；已落盘的文件名不变 */
  async rename_asset({ node_id, task_id, name }) {
    const clean = this.cleanName(name);
    if (!clean) return { ok: false, error: "缺少 name" };
    const canvas = await this.ensureCanvas();
    const layout = canvas.layout();
    const gen = node_id ? layout.gens?.[node_id] : null;
    const asset = node_id ? layout.assets?.[node_id] : null;
    if (node_id && !gen && !asset) {
      return { ok: false, error: `画布上没有节点 ${node_id}`, fix: "用 get_workspace 拿准节点 id，或直接传 task_id" };
    }
    let task = task_id ? (State.tasks || []).find((item) => item.id === task_id) : null;
    if (!task && gen) {
      task = (State.tasks || []).find((item) => (gen.taskIds || []).includes(item.id))
        || (State.tasks || []).find((item) => (item.images || []).includes(gen.result || ""));
    }
    if (!task) {
      // 没有作品记录（外部素材）：只改画布上的显示名
      if (gen) gen.alias = clean;
      else if (asset) asset.alias = clean;
      else return { ok: false, error: "找不到对应的作品，用 get_recent_works 查真实 task_id" };
      this.persist(canvas);
      canvas.render();
      return { ok: true, node_id, name: clean, target: "canvas", note: "只改了画布显示名（这张图没有作品记录）" };
    }
    const result = await API.renameMedia(task.id, "", clean);
    task.name = result?.task_name ?? clean;
    if (gen) gen.alias = clean;
    if (asset) asset.alias = clean;
    this.persist(canvas);
    canvas.render();
    return {
      ok: true, task_id: task.id, node_id: node_id || "", name: clean,
      note: "卡片标题 / 画布 / 图库都换了；已经落盘的文件名不会改",
    };
  },

  async set_node_params({ node_id, params }) {
    const canvas = await this.ensureCanvas();
    const gen = canvas.layout().gens?.[node_id];
    if (!gen) return { ok: false, error: `没有创作节点 ${node_id}` };
    const clean = this.cleanParams(params);
    if (!Object.keys(clean).length) return { ok: false, error: "没有可用的参数键" };
    canvas.record();
    gen.params = { ...(gen.params || {}), ...clean };
    this.persist(canvas);
    canvas.render();
    return { ok: true, node_id, params: clean };
  },

  /* ---------------- 提示词润色：走内置的「提示词润色 / minimax-h3提示词润色」 ---------------- */
  PROMPT_FUNCTIONS: { minimax: "minimax-h3提示词润色", polish: "提示词润色", edit: "图片编辑润色" },

  async optimize_prompt({ function: fn, prompt, node_id, template_id, apply, workflow } = {}) {
    const which = ["minimax", "polish", "edit"].includes(String(fn)) ? String(fn) : "minimax";
    const canvas = await this.ensureCanvas();
    const gen = node_id ? (canvas.layout().gens?.[node_id] || null) : null;
    if (node_id && !gen) return { ok: false, error: `没有创作节点 ${node_id}` };
    const before = String(prompt || "").trim() || String(gen?.prompt || "").trim();
    if (!before) {
      return { ok: false, error: "没有提示词可润色：传 prompt，或用 node_id 指向已经写好提示词的节点" };
    }

    // 节点挂着的素材：H3 的首帧 / 多参考润色要靠它们
    let assets = gen
      ? canvas.mediaRefsFor(node_id)
        .filter((ref) => ref.name)
        .map((ref) => ({ name: ref.name, source: ref.source || "input", kind: ref.kind || "image" }))
      : [];

    // LoadImage / LoadVideo 只认 input 里的文件：作品与 output 先导进去
    const outside = assets.filter((item) => item.source !== "input");
    if (outside.length) {
      try {
        const res = await API.importReferences(outside.map((item) => ({ source: item.source, name: item.name })));
        const items = res?.items || [];
        const renamed = new Map();
        outside.forEach((item, index) => {
          const hit = items[index];
          if (hit?.name) renamed.set(`${item.source}:${item.name}`, hit.name);
        });
        assets = assets.map((item) => {
          const hit = renamed.get(`${item.source}:${item.name}`);
          return hit ? { ...item, name: hit, source: "input" } : item;
        });
      } catch (error) {
        // 导不进去就剔掉这些素材，至少让文字润色照跑
        assets = assets.filter((item) => item.source === "input");
      }
    }
    assets = assets.filter((item) => item.source === "input");

    let result;
    try {
      result = await API.runPrompt({
        prompt: before,
        function: which,
        template_id: template_id || "",
        workflow: String(workflow || ""),
        assets: assets.map((item) => ({ name: item.name, kind: item.kind })),
      });
    } catch (error) {
      return {
        ok: false,
        function: which,
        error: String(error?.message || error),
        fix: "检查 设置 → 提示词参数（DeepSeek Key / 模版绑定 / 提示词工作流）是否可用",
      };
    }
    const polished = String(result?.prompt || "").trim();
    if (!polished) return { ok: false, function: which, error: "润色服务没有返回内容" };

    let applied = false;
    if (apply !== false && gen) {
      const layout = canvas.layout();
      layout.gens[node_id].prompt = polished;
      // 记一笔指纹：submit_generation 靠它判断「已经润过」，不重复润、也不覆盖用户手改
      layout.gens[node_id].prompt_polished = { at: Date.now(), text: polished, function: which };
      this.persist(canvas);
      canvas.render();
      applied = true;
    }
    return {
      ok: true,
      function: which,
      label: this.PROMPT_FUNCTIONS[which],
      before: before.slice(0, 160),
      prompt: polished,
      chars: polished.length,
      template: result?.template?.name || "",
      workflow: result?.workflow || "",
      assets: result?.assets || null,
      applied,
      node_id: node_id || undefined,
      note: applied ? "已写回节点提示词，可以 submit_generation 了" : "没写回节点（没给 node_id 或 apply=false）",
    };
  },

  /* H3 系视频工作流：提交前必须先润色 */
  isH3VideoWorkflow(wf, gen) {
    const kind = wf?.kind || gen?.kind || "";
    if (kind !== "video") return false;
    if (wf?.auto_polish === false) return false;   // 动作迁移这类 prompt 是一句话，不是视频描述
    const id = String(gen?.workflow || wf?.id || "").toLowerCase();
    return id.includes("h3") || id.includes("minimax");
  },

  async submit_generation({ node_id, name, skip_polish }) {
    const canvas = await this.ensureCanvas();
    let gen = canvas.layout().gens?.[node_id];
    if (!gen) {
      // 节点可能在别的项目的布局里（中途切过项目 / 布局异步加载覆盖过）：找回来就切过去
      const owner = Object.entries(canvas.layouts || {})
        .find(([, layout]) => layout?.gens?.[node_id]);
      if (owner) {
        State.activeId = owner[0];
        canvas.render();
        gen = owner[1].gens[node_id];
      }
    }
    if (!gen) {
      return {
        ok: false,
        node_id,
        error: `找不到节点 ${node_id}（画布上已经没有它了）`,
        fix: "重新 create_gen_node 建一次，再用 image_url 或 attach_media 挂图后提交",
      };
    }
    if (["queued", "submitting", "running"].includes(gen.status)) {
      return { ok: false, error: `节点 ${node_id} 正在生成中（${gen.status}）` };
    }
    // 需要参考图的工作流别等界面弹窗：这里先拦一次，把「缺图」说清楚
    const wf = (State.workflows || []).find((item) => item.id === gen.workflow);
    // 老节点 / 模型选错：LLM 工作流挂在图片节点上，提交会走普通生成路径，图里全是 example.png 占位
    if (wf?.kind === "llm" && gen.kind !== "prompt") {
      gen.kind = "prompt";
      this.persist(canvas);
      canvas.render();
    }
    const allMedia = canvas.mediaRefsFor(node_id);
    const media = allMedia.filter((ref) => (ref.kind || "image") === "image");
    if (wf?.needs_video && !allMedia.some((ref) => (ref.kind || "image") === "video") && !gen.params?.video) {
      return {
        ok: false,
        node_id,
        error: `「${wf.name || wf.id}」需要一段输入视频${wf.needs_image ? "（动作 / 镜头 / 背景）" : ""}，这个节点还没有视频素材`,
        fix: "把视频作品用 attach_media 挂到节点上（urls 传 /api/output/...mp4），出图的视频节点也可以直接连线过来",
      };
    }
    if (wf?.needs_image && !media.length && !gen.params?.image) {
      const need = Math.max(1, Number(wf.images_per_task) || 1);
      // 连着上游但上游还没出图：这才是「看着挂了、其实没图」，得说清楚
      const layoutNow = canvas.layout();
      const idle = (layoutNow.edges || [])
        .filter((edge) => edge.to === node_id && layoutNow.gens?.[edge.from])
        .map((edge) => layoutNow.gens[edge.from])
        .filter((up) => !(up.result || "").trim());
      return {
        ok: false,
        node_id,
        error: idle.length
          ? `「${wf.name || wf.id}」需要 ${need} 张参考图，但上游 ${idle.map((up) => this.nodeLabel(up)).join("、")} 还没出图，现在没有图可用`
          : `「${wf.name || wf.id}」需要 ${need} 张参考图，这个节点还没挂图`,
        fix: idle.length
          ? "先 submit_generation 上游节点并 wait_tasks，出图后再提交这个；或换成不需要参考图的工作流"
          : "用 attach_media 挂图，或 create_asset_node + connect_nodes 摆一个素材节点过来",
      };
    }
    let prompt = (gen.prompt || "").trim() || canvas.upstreamPromptText(node_id);
    // H3 系视频：先用内置「minimax-h3提示词润色」跑一遍再提交（用户/Agent 已经润过的不重复）
    let polished = false;
    let polishNote = "";
    if (!skip_polish && this.isH3VideoWorkflow(wf, gen) && gen.kind !== "prompt" && prompt.trim()
        && gen.prompt_polished?.text !== prompt) {
      try {
        const res = await this.optimize_prompt({ function: "minimax", node_id, prompt, apply: true });
        if (res?.ok) {
          prompt = res.prompt;
          polished = true;
          polishNote = `已用「${res.label || this.PROMPT_FUNCTIONS.minimax}」润色（${res.chars} 字）`;
        } else {
          polishNote = `润色跳过：${res?.error || "未知原因"}，用原提示词提交`;
        }
      } catch (error) {
        polishNote = `润色跳过：${String(error?.message || error)}，用原提示词提交`;
      }
    }
    // 工作流吃不了这么多图时要提前说清楚，别让模型以为全都传进去了
    const cap = wf?.limits?.images ?? null;
    const capNote = cap != null && media.length > cap
      ? `「${wf.name || wf.id}」一个任务最多 ${cap} 张参考图，已挂 ${media.length} 张，多出的会被忽略`
      : "";
    const label = this.cleanName(name);
    if (label) {
      gen.alias = label;
      this.persist(canvas);
      canvas.render();
    }
    canvas.select(node_id);
    const isPrompt = gen.kind === "prompt";
    // silent：Agent 提交不弹对话框、不弹 toast；失败抛给我们转成工具结果
    const run = () => window.CanvasComposer.generate(node_id, { silent: true });
    // 提交是异步的（要先把参考图传进 ComfyUI）：等它自己收尾，别在 loading 中途判断成失败
    const idle = async (limit = 4000) => {
      const started = Date.now();
      while (window.CanvasComposer?._loading && Date.now() - started < limit) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    let retried = false;
    try {
      await run();
      await idle();
    } catch (error) {
      const reason = String(error?.message || error);
      return {
        ok: false,
        node_id,
        status: (canvas.layout().gens[node_id] || {}).status || "error",
        error: reason,
        polished,
        polish_note: polishNote || undefined,
        fix: /正在生成中|已有任务正在提交/.test(reason)
          ? "先 wait_tasks 等这个节点出结果，再提交别的"
          : "按报错补前置条件（挂图 / 补提示词 / 换可用工作流），不要重复提交",
      };
    }
    let after = canvas.layout().gens[node_id] || {};
    // 极少数情况（刚切到画布、面板还没就绪）第一次会静默不提交：再试一次
    // 提示词节点不走任务队列（同步拿文本），没有 taskIds 是正常的，别重试
    if (!isPrompt && !(after.taskIds || []).length && after.status !== "error") {
      retried = true;
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        await run();
        await idle();
      } catch (error) {
        return {
          ok: false, node_id, retried,
          status: (canvas.layout().gens[node_id] || {}).status || "error",
          error: String(error?.message || error),
          polished,
          polish_note: polishNote || undefined,
          fix: "按报错补前置条件后重试，不要连续空提交",
        };
      }
      after = canvas.layout().gens[node_id] || {};
    }
    // 提示词节点的产出是文本，不是任务
    const done = isPrompt
      ? after.status === "done" && !after.error && !!String(after.result || "").trim()
      : (after.taskIds || []).length > 0;
    return {
      ok: done,
      node_id,
      status: after.status,
      prompt_used: prompt.slice(0, 100),
      polished,
      polish_note: polishNote || undefined,
      tasks: (after.taskIds || []).length,
      task_ids: after.taskIds || [],
      // 提示词原文整段返回：模型要原样复制到视频节点，截断就等于交废片
      text: isPrompt ? String(after.result || "") : undefined,
      node_id_of_text: isPrompt ? node_id : undefined,
      media_used: media.length,
      retried,
      warning: capNote || undefined,
      error: after.error || (done ? undefined
        : isPrompt ? "提示词节点没有返回文本，检查提示词工作流是否可用"
          : "提交后没有生成任务，检查工作流是否可用、节点是否已挂图"),
    };
  },

  async duplicate_node({ node_id, prompts, count }) {
    const canvas = await this.ensureCanvas();
    const layout = canvas.layout();
    const source = layout.gens?.[node_id];
    if (!source) return { ok: false, error: `没有创作节点 ${node_id}` };
    const list = Array.isArray(prompts) && prompts.length
      ? prompts.slice(0, 4).map((text) => String(text))
      : Array.from({ length: Math.min(4, Math.max(1, Number(count) || 2)) }, () => source.prompt || "");
    const pos = layout.nodes[node_id] || { x: 0, y: 0 };
    const made = [];
    for (let i = 0; i < list.length; i += 1) {
      // createGenNode 的 x/y 是节点中心，节点宽 304、高 262
      const centerX = pos.x + (i + 1) * 344 + 152;
      const centerY = pos.y + 110;
      const id = canvas.createGenNode(source.kind || "image", {
        x: centerX,
        y: centerY,
        data: {
          prompt: list[i],
          workflow: source.workflow,
          params: { ...(source.params || {}) },
          refs: source.refs ? [...source.refs] : [],
        },
      });
      made.push({ node_id: id, prompt: list[i].slice(0, 60) });
    }
    return { ok: true, source: node_id, copies: made, count: made.length };
  },

  async get_recent_works({ limit, keyword, workflow }) {
    const size = Math.min(50, Math.max(1, Number(limit) || 5));
    // 刚打开页面时 State.tasks 可能还没拉回来：别因此告诉模型「一条作品都没有」
    let tasks = State.tasks || [];
    if (!tasks.length) {
      try {
        const rows = await API.tasks(State.activeId);
        tasks = Array.isArray(rows) ? rows : (rows?.tasks || []);
        State.tasks = tasks;
      } catch { /* 拉不到就用现有的 */ }
    }
    // 画布节点 → 作品地址：让模型知道某张图在哪个节点上，可以按 node_id 直接挂到新节点
    const nodeOf = new Map();
    Object.entries(window.Canvas?.layout()?.gens || {}).forEach(([nodeId, gen]) => {
      [gen.result, ...(gen.results || [])].filter(Boolean).forEach((url) => {
        if (!nodeOf.has(url)) nodeOf.set(url, nodeId);
      });
    });
    // 按关键词 / 工作流筛：长片项目有几十张图，模型要能只取自己关心的那几张
    const needle = String(keyword || "").trim().toLowerCase();
    const wfFilter = String(workflow || "").trim().toLowerCase();
    const pool = tasks.filter((task) => {
      if (wfFilter && String(task.workflow || "").toLowerCase() !== wfFilter) return false;
      if (!needle) return true;
      const names = Object.values(task.image_names || {}).join(" ");
      const hay = `${task.workflow || ""} ${task.prompt || ""} ${names}`.toLowerCase();
      return hay.includes(needle);
    });
    const works = pool.slice(0, size).map((task, index) => {
      const names = task.image_names || {};
      const images = (task.images || []).map((url, i) => ({
        index: i + 1,
        label: names[url] || `第 ${i + 1} 张`,
        url,
        node_id: nodeOf.get(url) || "",
      }));
      return {
        no: index + 1,
        id: task.id,
        kind: task.kind || "image",
        workflow: task.workflow,
        // label：这张作品是干什么的（用户改过名就用名字），模型据此挑对图
        label: images[0]?.label || (task.prompt || "").slice(0, 40),
        prompt: (task.prompt || "").slice(0, 90),
        size: task.width && task.height ? `${task.width}×${task.height}` : "",
        loras: (task.loras || []).map((lora) => String(lora.name || "").split("\\").pop()),
        status: task.status,
        // 作品地址：可以直接丢给 attach_media / image_url 当参考图 / 首帧
        url: images[0]?.url || "",
        node_id: images[0]?.node_id || "",
        images,
        time: new Date((task.created_at || 0) * 1000).toLocaleString("zh-CN", { hour12: false }),
      };
    });
    return {
      ok: true, count: works.length, total: tasks.length,
      note: works.length < pool.length ? `命中 ${pool.length} 条，只返回前 ${works.length} 条；用 keyword 收窄` : "",
      works,
      tip: "挑图看 label / prompt；要当参考图就传 url 或 node_id 给 attach_media（顺序即参考图 1..N）。"
        + "画面里没有的旧图用 keyword 搜（如 keyword=\"定妆\" / \"主场景\"）",
    };
  },

  async arrange_canvas({ by } = {}) {
    const canvas = await this.ensureCanvas();
    if (String(by || "role") === "depth") {
      canvas.tidy();
      return { ok: true, mode: "depth", nodes: (canvas.nodes || []).length };
    }
    if (typeof canvas.tidyByRole === "function") {
      const result = canvas.tidyByRole({ quiet: true }) || {};
      return { ok: true, mode: "role", ...result };
    }
    const result = this.arrangeByRole(canvas);
    return { ok: true, mode: "role", ...result };
  },

  /* 按节点类型分竖列：素材 → 文本 → 提示词 → 图片 → 视频，列内按原 y 顺序往下排 */
  arrangeByRole(canvas) {
    const layout = canvas.layout();
    const nodes = [...(canvas.nodes || [])];
    const roleOf = (node) => {
      if (node.type === "text") return "text";
      if (node.type === "asset") return "asset";
      const gen = layout.gens?.[node.id];
      return gen ? this.roleOfGen(gen.kind, gen.workflow) : "image";
    };
    const groups = new Map();
    nodes.forEach((node) => {
      const role = roleOf(node);
      if (!groups.has(role)) groups.set(role, []);
      groups.get(role).push(node);
    });
    const order = ["asset", "text", "prompt", "image", "video"];
    const columns = {};
    let moved = 0;
    order.forEach((role) => {
      const list = groups.get(role);
      if (!list?.length) return;
      const x = this.columnX(role);
      list.sort((a, b) => (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0));
      let y = 40;
      list.forEach((node) => {
        layout.nodes[node.id] = { x, y };
        moved += 1;
        y += (node.h || 300) + this.ROW_GAP;
      });
      columns[role] = { x, count: list.length };
    });
    this.persist(canvas);
    canvas.render();
    return { moved, columns, nodes: nodes.length };
  },

  /* 等一批任务跑完：模型不知道什么时候能接下一步，这个工具替它盯着 */
  async wait_tasks({ task_ids, timeout_sec }) {
    const ids = (Array.isArray(task_ids) ? task_ids : [])
      .map((id) => String(id || "").trim()).filter(Boolean).slice(0, 12);
    if (!ids.length) return { ok: false, error: "缺少 task_ids" };
    const timeout = Math.min(900, Math.max(20, Number(timeout_sec) || 300)) * 1000;
    const start = Date.now();
    const pending = new Set(ids);
    const final = {};
    const poke = async (id) => {
      try {
        const task = await API.task(id);
        const status = task.status || "";
        if (["done", "error", "failed", "cancelled"].includes(status)) {
          final[id] = {
            status,
            workflow: task.workflow,
            url: (task.images || [])[0] || "",
            images: (task.images || []).length,
            error: task.error || "",
            prompt: String(task.prompt || "").slice(0, 60),
          };
          pending.delete(id);
        }
      } catch (error) {
        final[id] = { status: "unknown", error: String(error?.message || error) };
        pending.delete(id);
      }
    };
    await Promise.all([...pending].map(poke));
    while (pending.size && Date.now() - start < timeout) {
      if (this.stopped) {
        return { ok: false, aborted: true, error: "用户已停止等待", pending: [...pending], tasks: final };
      }
      await new Promise((resolve) => setTimeout(resolve, 4000));
      await Promise.all([...pending].map(poke));
    }
    const rows = Object.values(final);
    const failed = rows.filter((row) => ["error", "failed", "cancelled", "unknown"].includes(row.status));
    // 失败必须把原始报错带出来：以前只回 ok:false，界面只剩「失败」两个字，用户只能干等
    const errorText = failed
      .map((row) => `${row.prompt || row.workflow || "任务"}：${row.error || row.status}`)
      .join("；")
      .slice(0, 600);
    return {
      ok: rows.length === ids.length && rows.every((row) => row.status === "done"),
      error: failed.length ? `生成失败——${errorText}` : "",
      fix: failed.length ? "按报错处理：显存不足就降分辨率/时长或减少同批任务；缺模型/节点就先补装；不要原样重跑" : "",
      waited_sec: Math.round((Date.now() - start) / 1000),
      done: rows.filter((row) => row.status === "done").length,
      failed: failed.length,
      total: ids.length,
      pending: [...pending],
      tasks: final,
      note: pending.size ? "还有任务没跑完，可以再 wait_tasks 一次" : "",
    };
  },

  async compose_video({ task_ids, name, on_canvas }) {
    const ids = (Array.isArray(task_ids) ? task_ids : []).map((id) => String(id || "").trim()).filter(Boolean);
    if (ids.length < 2) return { ok: false, error: "至少要两段视频" };
    const data = await API.concatVideo({
      task_ids: ids.slice(0, 40), project_id: State.activeId, name: name || "",
    });
    const task = data.task || {};
    const url = (task.images || [])[0] || "";
    let nodeId = "";
    // 成片摆到画布上：用户要的就是「看得见、能接着用」，默认就做
    if (url && on_canvas !== false) {
      const canvas = await this.ensureCanvas();
      try {
        canvas.record();
        nodeId = canvas.createGenNode("video", {
          openComposer: false,
          data: { workflow: "video-拼接", prompt: "", params: { ...(task.params || {}) } },
        });
        const gen = canvas.layout().gens?.[nodeId];
        if (gen) {
          gen.taskIds = task.id ? [task.id] : [];
          gen.status = task.status || "done";
          gen.progress = 100;
          gen.result = url;
          gen.results = [url];
          gen.alias = name || "成片";
        }
        this.persist(canvas);
        canvas.render();
        canvas.select(nodeId);
        // 布局可能被异步 hydrate 整个换掉：落盘前再确认一次，丢了就重挂一次
        await new Promise((resolve) => setTimeout(resolve, 120));
        if (!canvas.layout().gens?.[nodeId]) {
          const again = canvas.layout().gens || {};
          const id = canvas.createGenNode("video", { openComposer: false, data: { workflow: "video-拼接", params: {} } });
          Object.assign(again[id], {
            taskIds: task.id ? [task.id] : [], status: "done", progress: 100,
            result: url, results: [url], alias: name || "成片",
          });
          nodeId = id;
          this.persist(canvas);
          canvas.render();
        }
      } catch { /* 摆画布失败不影响成片本身 */ }
    }
    window.Main?.refreshAll?.();
    return {
      ok: true,
      task_id: task.id,
      url,
      node_id: nodeId,
      width: task.width,
      height: task.height,
      duration: (task.params || {}).duration,
      parts: ids.length,
      tip: nodeId ? "成片已放到画布上，可以取尾帧或继续放大" : "",
    };
  },

  /* ---------------- 技能库 ---------------- */
  async list_skills() {
    const data = await API.listSkills();
    const skills = (data.skills || []).map((item) => ({
      id: item.id,
      name: item.name || item.id,
      summary: item.summary || "",
      enabled: item.enabled !== false,
      files: (item.files || []).length,
      references: (item.references || []).length,
    }));
    return {
      ok: true,
      count: skills.length,
      skills,
      note: skills.length ? "要用某个技能就先 read_skill 取全文" : "还没有装技能，可以让用户到设置 → 技能里导入",
    };
  },

  async read_skill({ skill_id }) {
    if (!skill_id) return { ok: false, error: "缺少 skill_id" };
    const detail = await API.skillDetail(skill_id);
    return {
      ok: true,
      skill: {
        id: detail.id,
        name: detail.name,
        description: detail.description,
        version: detail.version,
        enabled: detail.enabled,
      },
      files: (detail.files || []).map((file) => file.path).slice(0, 80),
      content: detail.content || "",
      truncated: !!detail.truncated,
      note: detail.truncated ? "说明太长已截断，细节请用 read_skill_file 读 references/" : "",
    };
  },

  async read_skill_file({ skill_id, path, paths }) {
    if (!skill_id) return { ok: false, error: "缺少 skill_id 或 path" };
    const list = Array.isArray(paths) ? paths.filter(Boolean) : [];
    if (path && !list.includes(path)) list.unshift(path);
    if (!list.length) return { ok: false, error: "缺少 path 或 paths" };
    const capped = list.slice(0, 6);
    const files = [];
    for (const item of capped) {
      try {
        const file = await API.skillFile(skill_id, item);
        files.push({ path: file.path, content: file.content || "", truncated: !!file.truncated });
      } catch (error) {
        files.push({ path: item, error: String(error?.message || error) });
      }
    }
    return {
      ok: true,
      skill_id,
      files,
      note: capped.length < list.length
        ? `一次最多读 6 个，后面 ${list.length - capped.length} 个这次没读`
        : "",
    };
  },

  /* ---------------- 技能安装 / 卸载 / 启停 / 现场编写 ---------------- */
  async install_skill({ source, note }) {
    const url = String(source || "").trim();
    if (!url) return { ok: false, error: "缺少 source（GitHub 仓库地址或 zip 直链）" };
    try {
      const result = await API.importSkills(url);
      this.refreshSkills();
      const rows = (result.installed || []).map((row) => ({
        id: row.id, name: row.name, files: row.files, summary: row.summary,
      }));
      return {
        ok: true,
        source: url,
        repo: result.repo || url,
        installed: rows,
        note: rows.length
          ? `装好了 ${rows.length} 个技能；建议 read_skill 验一个能不能读`
          : "服务器说装完了，但没列出技能，用 list_skills 复查",
        asked: note || "",
      };
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message || error),
        fix: "确认地址是包含 skills/<技能名>/SKILL.md 的仓库；仓库需要能直连（代理没开时用 zip 直链）",
      };
    }
  },

  async uninstall_skill({ skill_id, backup }) {
    const id = String(skill_id || "").trim();
    if (!id) return { ok: false, error: "缺少 skill_id" };
    try {
      const result = await API.deleteSkill(id, backup !== false);
      this.refreshSkills();
      return {
        ok: true,
        removed: result.removed || id,
        name: result.name || id,
        files: result.files || 0,
        backup: result.backup || "",
        note: result.backup ? "已备份，删错了可以从这个目录拷回来" : "没有备份，已经彻底删除",
      };
    } catch (error) {
      return { ok: false, error: String(error?.message || error), fix: "先 list_skills 确认 id 对不对" };
    }
  },

  async enable_skill({ skill_id, enabled = true }) {
    const id = String(skill_id || "").trim();
    if (!id) return { ok: false, error: "缺少 skill_id" };
    try {
      const result = await API.toggleSkill(id, enabled !== false);
      this.refreshSkills();
      return { ok: true, skill_id: id, enabled: !!result.enabled };
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  },

  async write_skill({ skill_id, name, description, content, files, enable }) {
    const id = String(skill_id || "").trim();
    if (!id) return { ok: false, error: "缺少 skill_id（英文 id，例如 meeting-notes）" };
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,48}$/.test(id)) {
      return { ok: false, error: "skill_id 只能用字母数字和 . _ -（2–48 位）", fix: "例如 meeting-notes、xhs-copy" };
    }
    if (!String(content || "").trim()) return { ok: false, error: "content 不能为空：写一段 SKILL.md 正文" };
    try {
      const result = await API.saveSkill({
        skill_id: id, name, description, content, files: files || {},
      });
      if (enable === false) await API.toggleSkill(id, false);
      this.refreshSkills();
      return {
        ok: true,
        skill_id: result.id || id,
        created: !!result.created,
        name: result.name || name || id,
        summary: result.summary || "",
        files: result.files || ["SKILL.md"],
        chars: result.chars || 0,
        enabled: enable !== false,
        note: "已经能用 read_skill 读到了；系统提示里的技能清单会在下一轮刷新",
      };
    } catch (error) {
      return { ok: false, error: String(error?.message || error), fix: "换一个合法的 skill_id，或精简正文再试" };
    }
  },

  /* 设置面板开着的话顺手刷一下，别让用户看到旧清单 */
  refreshSkills() {
    try {
      if (typeof Skills === "undefined" || !Skills) return;   // 顶格 const，不在 window 上
      if (Skills.loaded) Skills.load(true);
      else Skills.loaded = false;
    } catch { /* 面板没开就算了 */ }
  },
};

window.AgentTools = AgentTools;
