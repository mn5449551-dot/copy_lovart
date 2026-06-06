# Lovart 复刻 · 技术设计文档

> 本文档基于《产品需求文档（PRD）》（见 `docs/specs/prd.md`）进行技术落地设计。
> 范围：技术选型、整体架构、数据模型、接口设计、关键技术难点、非功能性与部署。
> 定位：教学为主，但需可部署、有数据库；采用 Next.js + Supabase。

---

## 0. 设计目标与约束

- **对照 PRD 实现**：首页、画布页、项目页三大页面及其交互、边界。
- **可部署**：能真实部署到云端（Vercel + Supabase）。
- **有数据库**：项目 / 对话 / 生成产物等持久化到 Postgres。
- **教学 / 自用优先**：本项目以教学演示和少量自用生成为主，不按高并发、多用户、海量图片生产环境设计。
- **无登录**（PRD 本期范围）：不做登录 UI，但需要为数据隔离提供用户标识方案（见 §1 技术选型「用户标识」与 §3.3 RLS）。
- **仅桌面 Web**：不做移动端 / 响应式（PRD 已定）。
- **模型 Key 安全**：模型聚合平台的密钥仅在服务端使用，绝不下发到浏览器。

---

## 1. 技术选型

| 层 | 选型 | 说明 |
|---|---|---|
| 语言 | **TypeScript** | 全栈统一类型 |
| 包管理 | **pnpm** | 统一包管理器 |
| 框架 | **Next.js（App Router）** | 同时承担前端与后端（BFF）：React 组件渲染页面，Route Handlers / Server Actions 提供接口 |
| UI | **React + Tailwind CSS**（可选 shadcn/ui） | 组件与样式 |
| 无限画布 | **react-konva** | React 友好、完全可控；平移/缩放/选中/调整大小自行实现，逻辑清晰适合教学 |
| 客户端状态 | **Zustand** | 画布、输入框草稿、面板开合等 UI 状态 |
| 服务端数据 | **TanStack Query（React Query）** | 拉取/缓存项目、对话、任务状态等服务端数据 |
| 后端 | **Next.js Route Handlers + Server Actions** | 项目 CRUD、对话、生成任务、文件签名 URL；模型调用仅在服务端 |
| 数据库 | **Supabase Postgres** | 业务数据持久化 |
| 数据访问 | **Supabase JS Client**（可选 Drizzle 做类型化查询） | 教学优先用官方 client |
| 文件存储 | **Supabase Storage** | 生成图片、用户附件（私有桶 + 签名 URL） |
| 用户标识 | **Supabase 匿名登录** | 每浏览器一个匿名身份，配合 RLS 隔离数据，可平滑升级真实账号 |
| 任务状态同步 | **前端轮询 + 服务端后台执行** | 图像接口为同步调用：服务端后台执行（创建任务即返回），完成后落库；前端 TanStack Query 轮询任务状态（无平台 Webhook） |
| 绘画模型 | **第三方聚合平台（老张 API）** | 服务端调用，Key 仅服务端；默认图像模型 gpt-image-2-vip，清单详见 `models-api.md`。单次生成 1 张 |
| 文本 LLM | **gemini-3.5-flash（硬编码）** | 同平台（老张 API）；承担意图识别 / 文字回复 / 标题总结 / 结果说明 / 思考；**不在前端模型选择器暴露** |
| AI 调用层 | **Vercel AI SDK（仅文本 LLM）** | 文本 Agent 用 `generateObject` + Zod 做结构化输出与校验（OpenAI 兼容 provider 指向老张 baseURL）；**图像生成走自有 Provider（见 `models-api.md` §5.5），不经 AI SDK** |
| 工程底座 | **Vercel Supabase Starter** | 可基于 `https://vercel.com/templates/next.js/supabase` 初始化，保留 Next.js App Router / Supabase SSR / Tailwind / shadcn 基础，移除默认密码登录 UI |
| 部署 | **Vercel（Next.js）+ Supabase Cloud** | 与选型天然契合；教学阶段 Supabase Free 可满足少量自用 |

---

## 2. 整体架构

### 2.1 分层
- **Next.js（App Router）**
  - **前端**：React 组件渲染首页 / 画布页 / 项目页；客户端状态用 Zustand，服务端数据用 TanStack Query。
  - **后端（BFF）**：Route Handlers（`/api/*`）+ Server Actions 处理业务逻辑；模型聚合平台 Key 仅在此使用。
- **Supabase**
  - **Postgres**：项目、对话、消息、生成任务、画布元素等。
  - **Storage**：生成图片、用户附件（私有桶，前端通过签名 URL 读写）。
  - **Auth**：提供用户标识（无登录场景方案见 §1 技术选型「用户标识」），配合 RLS 做数据隔离。
  - **Realtime**（可选，MVP 不启用）：本期用前端轮询；如需即时性可后续启用订阅生成任务状态。
- **模型平台（老张 API）**：服务端统一调用**图像模型**（结果图转存到 Supabase Storage）与**文本 LLM**（`gemini-3.5-flash`：意图识别 / 文字回复 / 标题总结 / 结果说明 / 思考）；Key 仅服务端，以 Provider 抽象封装、便于替换。

### 2.2 生成任务主流程（概览）
> 老张图像接口为**同步调用**（阻塞约 120s 直接返回图片），因此采用「**服务端后台执行 + 前端轮询**」，不使用平台 Webhook。
1. 前端发送消息 → 调用服务端接口。
2. 服务端先落 `user message` 与同回合 `assistant` 占位消息；流式/渐进式响应可先把 `turn-created` 返回给前端，让用户气泡与 assistant 占位立即可见。
3. 服务端继续按「需求识别规则」调用 Intent Agent；思考模式下更新同一条 assistant 占位的 `thinking_content` / `thinking_seconds`，并可发送 `thinking-started` / `thinking-done` 状态。
4. 若是绘画需求，服务端创建 `generation_task`（status=pending）并返回 `task-created`；随后在**后台任务**（Vercel `after()` / 长时函数，maxDuration ≥ ~180s）中执行生成。图像 Provider 输出不做 token/chunk 流式转发，仍由任务状态轮询承载。
5. 后台任务：将 task 置 running → 调用图像接口（同步等待出图）→ 下载结果图转存 Storage → 创建 `generated_asset` 与 `canvas_element` → 先回填同一条 assistant 说明消息 → CAS 更新 task=succeeded → 更新项目封面与更新时间。
6. 前端：展示「生成中」（对话 + 画布占位），用 TanStack Query 轮询 `GET /api/tasks/:id` 获取状态。
7. 前端：轮询到 succeeded → 画布与对话同步展示结果；failed → 失败占位（含重试）；canceled → 「已取消」。

> 该流程保证「离开 / 返回仍见结果」：后台任务与产物均持久化在服务端，不依赖前端在线。

**生成任务时序图：**

```mermaid
sequenceDiagram
    participant FE as 前端
    participant API as Next.js API
    participant Agent as 文本 Agent
    participant Provider as 图像 Provider
    participant DB as Supabase DB
    participant Storage as Supabase Storage

    FE->>API: POST /api/projects/from-message 或 /api/conversations/:id/messages
    API->>DB: 写 user message / attachments + assistant 占位
    API-->>FE: turn-created（流式/渐进式，可先返回）
    API->>Agent: Intent Agent
    API-->>FE: thinking-started（思考模式时）
    API->>Agent: Thinking Agent（思考模式时）
    API->>DB: 回填 thinking_content / thinking_seconds
    API-->>FE: thinking-done（思考模式时）
    alt drawing
        API->>Agent: Image Prompt Agent
        API->>DB: 创建 generation_task(pending)，绑定 assistant 占位
        API-->>FE: task-created，前端开始轮询
        API->>DB: CAS pending -> running
        API->>Provider: 同步调用图像模型
        Provider-->>API: 返回图片 URL 或 base64
        API->>Storage: 下载/解码并转存私有桶
        API->>DB: 创建 generated_asset + canvas_element
        API->>Agent: Result Agent
        API->>DB: 回填 assistant message
        API->>DB: CAS task=succeeded
    else text / clarify
        API->>Agent: Chat Agent
        API->>DB: 回填 assistant message
        API-->>FE: text-done / clarify-done
    end
    FE->>API: GET /api/tasks/:id 轮询
    API-->>FE: pending / running / succeeded / failed / canceled
```

---

## 3. 数据模型

> 数据库：Supabase Postgres。主键统一 uuid，时间统一 timestamptz。
> 所有业务表通过 `owner_id`（匿名用户）或关联到 `projects.owner_id` 做 RLS 隔离。

### 3.1 实体与关系
- **project（项目）** 1 — N **conversation（对话）**
- **conversation** 1 — N **message（消息）**
- **message** 1 — N **attachment（上传附件，仅作参考）**
- **message**（绘画类）1 — 1 **generation_task（生成任务）**
- **generation_task** 成功后 1 — 1 **generated_asset（生成产物记录）**
- **generated_asset** 1 — N **canvas_element（画布元素实例）**（"复制"会让一个产物对应多个元素）
- **project** 直接聚合其下的 generated_asset 与 canvas_element

**ER 图：**

```mermaid
erDiagram
    auth_users {
        uuid id PK
    }
    projects {
        uuid id PK
        uuid owner_id FK
        text title
        uuid cover_asset_id FK
        text canvas_background
        timestamptz updated_at
        timestamptz deleted_at
    }
    conversations {
        uuid id PK
        uuid project_id FK
        text title
        bool thinking_mode
    }
    messages {
        uuid id PK
        uuid conversation_id FK
        text role
        text content
        text model
        text thinking_content
    }
    attachments {
        uuid id PK
        uuid message_id FK
        text storage_path
    }
    generation_tasks {
        uuid id PK
        uuid project_id FK
        uuid conversation_id FK
        uuid message_id FK
        text status
        text model
        jsonb input_refs
        uuid result_asset_id FK
    }
    generated_assets {
        uuid id PK
        uuid project_id FK
        uuid task_id FK
        text name
        text storage_path
    }
    canvas_elements {
        uuid id PK
        uuid project_id FK
        uuid asset_id FK
        numeric x
        numeric y
        int z_index
    }

    auth_users ||--o{ projects : 拥有
    projects ||--o{ conversations : 包含
    projects ||--o{ generated_assets : 聚合
    projects ||--o{ canvas_elements : 聚合
    conversations ||--o{ messages : 包含
    messages ||--o{ attachments : 附带
    messages ||--o| generation_tasks : 触发
    generation_tasks ||--o| generated_assets : 产出
    generated_assets ||--o{ canvas_elements : 展示为
```

> `auth_users` 为 Supabase 托管的匿名用户表（`auth.users`）；其余为业务表。

**关键区分（对应 PRD 核心概念）：**
- **generated_asset** ＝ 原始生成文件记录，**永久保留**（即使画布元素被删）。
- **canvas_element** ＝ 画布上的一次摆放实例，记录位置/尺寸/层级；删除元素不影响 asset；"放回画布"基于 asset 新建一个 element。
- **attachment** ＝ 用户上传的参考图，仅挂在消息上，**不进画布、不可被引用为元素**。

### 3.2 表结构

**projects（项目）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| owner_id | uuid | 匿名用户 id（`auth.uid()`），RLS 依据 |
| title | text | 默认 'Untitled'，最长 50 |
| cover_asset_id | uuid FK→generated_assets, NULL | 封面＝最新成功生成产物；无则空（展示占位封面） |
| canvas_background | text | 画布背景色，默认 '#F5F5F5' |
| selected_model | text | 项目级当前图像模型偏好，默认 'gpt-image-2-vip'。**MVP 实现**：仅在「发送消息」时随生成任务落库；纯切换模型（未发送）只存浏览器 `localStorage`，不写库，以满足 PRD「切换模型但未发送不更新项目时间」（见 `docs/development/decisions.md`「Persist model preference in localStorage…」）。 |
| created_at / updated_at | timestamptz | updated_at 按 PRD「项目更新时间与排序规则」维护 |
| deleted_at | timestamptz, NULL | 软删除（支撑 5 秒撤销），过期清理 |

**conversations（对话）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| project_id | uuid FK→projects | |
| title | text, NULL | 首段对话为 NULL（展示回退为项目标题）；后续对话由首条消息生成 |
| thinking_mode | bool | 对话级思考模式，默认 false |
| created_at / updated_at | timestamptz | 历史对话按 created_at 倒序 |

**messages（消息）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| conversation_id | uuid FK→conversations | |
| role | text | 'user' / 'assistant' |
| content | text | 文本内容（用户输入或 AI 回复） |
| model | text, NULL | 仅**绘画结果**消息记录所用**图像模型**（模型标识徽标）；纯文字 / 澄清回复为 NULL，不显示标识 |
| thinking_content | text, NULL | 思考模式下的思考摘要 |
| thinking_seconds | int, NULL | 思考时长 |
| created_at | timestamptz | |

**attachments（上传附件）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| message_id | uuid FK→messages | |
| storage_path | text | Supabase Storage 路径（私有桶） |
| mime_type / file_size / width / height | | 校验：jpg/png/webp，≤10MB。**MVP 限制**：发送请求只携带已直传的 `attachmentPaths`，不带尺寸/大小元数据，故当前 `mime_type` 由扩展名推断，`file_size` 写入最小有效哨兵值 `1`、`width/height` 写 `NULL`（见 `docs/development/decisions.md`「Persist attachment rows from validated Storage paths」）。如需真实元数据，需扩展上传/发送协议或写库前查询 Storage 对象元数据。 |
| created_at | timestamptz | |

**generation_tasks（生成任务）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| project_id / conversation_id / message_id | uuid FK | message_id＝该回合的 assistant 占位消息（生成中 / 结果都绑定它，见 agent-design §3.4） |
| status | text | pending / running / succeeded / failed / canceled |
| model | text | 提交时锁定 |
| thinking_mode | bool | 提交时锁定 |
| prompt | text | 提交时锁定文本 |
| input_refs | jsonb | 锁定的附件 id 与引用的 element/asset id |
| provider | text | `laozhang` / `laozhang-gemini-native` |
| provider_request_id | text, NULL | 平台请求 / 追踪 id（可选，留痕用） |
| estimated_seconds | int, NULL | 预估总时长（用于「已用/预估」展示） |
| error_code / error_message | text, NULL | 失败原因（审核/限流/附件失效等） |
| result_asset_id | uuid FK→generated_assets, NULL | 成功产物 |
| started_at / finished_at / created_at / updated_at | timestamptz | |

**generated_assets（生成产物记录）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| project_id | uuid FK→projects | |
| task_id | uuid FK→generation_tasks | |
| name | text | AI 自动命名（如「小狗」），用于画布标签 / 文件名 / 列表 |
| storage_path | text | 生成图在 Storage 的路径 |
| mime_type / width / height / file_size | | 原图信息（下载用原格式） |
| created_at | timestamptz | 封面取该项目下 MAX(created_at) |

**canvas_elements（画布元素实例）**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| project_id | uuid FK→projects | |
| asset_id | uuid FK→generated_assets | 展示的产物（复制＝多个 element 共享一个 asset） |
| x / y | numeric | 无限画布坐标 |
| width / height | numeric | 显示尺寸（不改原图） |
| z_index | int | 层级 |
| created_at / updated_at | timestamptz | |

> 画布元素删除采用硬删除（asset 永久保留）；"放回画布"基于 asset 新建 element。

### 3.3 RLS、软删除与派生规则
- **RLS（子表冗余 owner_id）**：projects 以 `owner_id = auth.uid()` 限制。**所有业务子表（conversations / messages / attachments / generation_tasks / generated_assets / canvas_elements）都冗余一列 `owner_id`（非空，由服务端在写入时填）**，RLS 直接用 `owner_id = auth.uid()`，避免多层关联子查询的性能与递归风险。Storage 私有桶同样按路径前缀（owner_id）授权。
- **并发唯一约束（DB 级）**：用部分唯一索引保证「同项目至多一个在途任务」——`CREATE UNIQUE INDEX uniq_active_task ON generation_tasks(project_id) WHERE status IN ('pending','running')`。新建生成走 `INSERT`，命中唯一冲突即视为"已有在途任务"拒绝；避免应用层 check-then-insert 在 `after()` / 并发下的 TOCTOU 竞态。
- **外键与硬删除顺序**：`projects.cover_asset_id ↔ generated_assets`、`generation_tasks.result_asset_id ↔ generated_assets`、`generated_assets.task_id ↔ generation_tasks` 均可空、可成环，外键统一 `ON DELETE SET NULL`（不级联）。硬删除项目按固定顺序：先清 Storage 文件 → canvas_elements → generated_assets → generation_tasks → messages / attachments → conversations → project；**先删文件后删行**，单步失败可按 deleted_at 重扫重入。
- **软删除与撤销**：projects.deleted_at 支撑「删除 → 5 秒撤销」；撤销＝清空 deleted_at；窗口过期由清理任务按上面的顺序硬删除。撤销只恢复项目数据，不恢复已终止的在途任务。
- **匿名身份生命周期**：匿名身份丢失（清 cookie / 换设备）后其名下数据不可再访问——这是无登录的固有限制，找回 / 跨设备需后续接真实账号（PRD 已声明跨设备同步本期不做）。
- **更新时间**：按 PRD「项目更新时间与排序规则」在对应写操作时更新 projects.updated_at；纯查看 / 缩放 / 选中等不更新。
- **封面派生**：每次生成成功后将 projects.cover_asset_id 更新为最新 asset；asset 永久保留，不受画布元素删除影响。
- **对话标题派生**：首段对话 title 为 NULL，展示时回退到项目标题；后续对话由首条有效用户消息生成。

## 4. 接口设计

> 形式：Next.js Route Handlers（`/api/*`，REST 风格）为主；页面内简单写操作也可用 Server Actions。鉴权统一依赖 Supabase 会话（匿名用户），服务端校验 + RLS 双保险。

### 4.1 鉴权
- 首次进入：前端调用 `supabase.auth.signInAnonymously()` 获得匿名会话；后续请求携带会话。
- 服务端所有接口校验会话用户，数据访问受 RLS 约束。

### 4.2 项目
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /api/projects?limit=&cursor= | 项目列表（更新时间倒序、游标分页 / 无限滚动），排除软删除 |
| GET | /api/projects/recent | 首页最近项目（最多 4 条） |
| POST | /api/projects | 新建**空白**项目（「+ 新建项目」入口，不带消息、不触发生成） |
| POST | /api/projects/from-message | 首页输入框提交：**原子**创建项目 + 首段对话 + 首条消息，并按意图触发生成；完整响应结构见 §4.6 |
| GET | /api/projects/:id | 项目详情（含画布元素、对话列表、背景色等） |
| PATCH | /api/projects/:id | 重命名 / 背景色 |
| DELETE | /api/projects/:id | 软删除（返回可撤销句柄） |
| POST | /api/projects/:id/restore | 撤销删除（5 秒窗口内） |
| POST | /api/projects/batch-delete | 批量软删除 |
| POST | /api/projects/batch-restore | 批量撤销 |

### 4.3 对话与消息
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /api/projects/:id/conversations?q= | 历史对话（支持关键词搜索） |
| POST | /api/projects/:id/conversations | 新建对话 |
| GET | /api/conversations/:id/messages | 某对话消息列表 |
| POST | /api/conversations/:id/messages | 在**已存在对话**中发送后续消息（核心流程见 §4.6）；首页首条消息走 `POST /api/projects/from-message` |

### 4.4 生成任务
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /api/tasks/:id | 轮询任务状态（前端 TanStack Query 定时拉取） |
| POST | /api/tasks/:id/cancel | 取消生成 |
| POST | /api/tasks/:id/retry | 重试（基于失败任务的锁定快照，新建任务） |

> 生成由服务端**后台执行**（创建任务的接口内用 Vercel `after()` / 长时函数触发），**无对外 Webhook**；前端通过轮询 `GET /api/tasks/:id` 感知结果。

**生成任务状态机：**

```mermaid
stateDiagram-v2
    [*] --> pending: 创建任务
    pending --> running: 后台 CAS 成功
    pending --> canceled: 用户取消
    running --> succeeded: 图片生成 + 入库成功
    running --> failed: 模型失败 / 网络错误 / 超时 / 附件失效
    running --> canceled: 用户取消
    failed --> pending: 用户重试<br/>新建任务并复用原快照
    succeeded --> [*]
    canceled --> [*]
```

### 4.5 文件、画布元素、产物
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /api/uploads/sign | 申请附件上传签名 URL（前端直传 Storage 后回传 path） |
| GET | /api/assets/:id/download | 获取生成图下载签名 URL（原格式） |
| GET | /api/projects/:id/assets | 已生成文件列表 / 历史记录 |
| POST | /api/projects/:id/elements | 新建画布元素（放回画布 / 复制） |
| PATCH | /api/elements/:id | 移动 / 调整大小 / 层级（拖拽防抖批量提交） |
| DELETE | /api/elements/:id | 从画布删除（asset 保留） |

### 4.6 发送消息与生成（核心流程）
> 首页**首条**消息走 `POST /api/projects/from-message`（先原子创建项目 + 对话 + 首条消息），再执行下方同一套处理；对话内**后续**消息走 `POST /api/conversations/:id/messages`。两者共享同一套回合落库、Intent、Thinking、任务创建 / 文本回填处理逻辑。

**请求**（`POST /api/conversations/:id/messages`，或 from-message 的 message 部分）
```json
{
  "text": "生成一只小狗",
  "attachmentPaths": ["..."],        // 已直传 Storage 的附件路径
  "referenceElementIds": ["..."],    // @ 或选中引用的画布元素
  "model": "gpt-image-2-vip",        // 仅图像模型（服务端再次校验）；文本 LLM 由服务端硬编码，不接受前端传入
  "thinkingMode": false
}
```
**服务端处理**
1. 校验发送可用条件（有效文字 / 附件 / 引用三者之一）；引用元素须属当前项目与当前 owner（服务端校验，否则 `400 invalid_reference`）。
2. 在同一事务语义内先落 `user message` + attachments，并创建同回合 **assistant 占位消息**。占位初始 `content=''`，`model=NULL`；本回合后续 thinking、文字回复或生成结果都回填这条消息。
3. 如果请求使用流式/渐进式传输，服务端在第 2 步成功后即可返回 `turn-created`；如果使用 JSON 回退，服务端也必须保证这两条消息已先落库，随后再返回完整 JSON。
4. 调用文本 LLM 做**意图识别**（drawing / text / clarify），结合关键词兜底。
5. 思考模式开启时：发送/记录 `thinking-started`，调用 Thinking Agent，把高层摘要写入同一条 assistant 占位消息（`thinking_content` / `thinking_seconds`），再发送/记录 `thinking-done`。思考内容是可展示 brief，不是隐藏推理。
6. **绘画需求**：校验"同项目无进行中任务"；调用 Image Prompt Agent 后创建 `generation_task`（锁定 prompt / refs / model / thinking_mode + estimated_seconds，`task.message_id` 指向第 2 步的 assistant 占位消息），返回 `task-created` / JSON task，并触发后台任务执行生成（同步调用图像接口）。若该项目已有在途任务：不新建 task，回填同一条 assistant 文字消息「当前有生成任务进行中，请稍后再试」（回合不悬挂），并以 `409 task_in_progress` 告知前端。
7. **非绘画 / 澄清**：调用 Chat Agent 生成回复，回填同一条 assistant message，并返回 `text-done` / `clarify-done` 或 JSON 响应。
8. **标题**：首条消息所在回合**异步**调用 Title Agent（`target=project`）生成项目标题，用 CAS 写回——仅当 `projects.title='Untitled'` 且用户未手动改名时才覆盖（手动重命名优先）；首段对话不单独命名（见 agent-design §3.4 / §9）。

**响应**
```json
// 对话内后续消息：POST /api/conversations/:id/messages
{ "userMessage": {…}, "assistantMessage": {…}|null, "task": {…}|null }

// 首页首条：POST /api/projects/from-message —— 在上面基础上额外含 project / conversation
{ "project": {…}, "conversation": {…}, "userMessage": {…}, "assistantMessage": {…}|null, "task": {…}|null }
```
**结果回填（后台执行）**：服务端后台任务调用图像接口（同步等待）→ 下载结果图转存 Storage、创建 `generated_asset` + `canvas_element`（按布局规则定位）→ **先回填该回合的 assistant 占位消息**（Result Agent 说明 + `model`=图像模型；见 agent-design §3.4）→ CAS 更新 task=succeeded → 更新项目封面与更新时间。前端轮询 `GET /api/tasks/:id` 拿到 succeeded 后刷新画布与对话；因此 `succeeded` 必须表示结果说明已经可读，避免对话区只出现图片而没有 agent 追加说明。

### 4.7 渐进式 / 流式回合契约

消息提交接口必须支持渐进式用户体验：前端能在慢 Agent 或慢生成时先渲染用户消息、assistant 占位、思考状态和任务状态。实现可以采用同一路由的 `stream` 模式，或保留 JSON 路由并新增 sibling streaming route；两种方式共享 §4.6 的落库顺序。

**事件 / data part 顺序（允许跳过不适用事件，但不得倒序）：**

| 事件 | 触发时机 | 可包含字段 | 不得包含 |
|---|---|---|---|
| `turn-created` | user message + assistant 占位落库后 | project / conversation / userMessage / assistantMessage 的公开字段 | Storage 签名 URL、API key、provider 原始响应 |
| `thinking-started` | 思考模式开始 | assistantMessageId、startedAt | 隐藏推理、prompt、内部任务路径 |
| `thinking-done` | Thinking Agent 完成并落库 | `thinkingContent`（summary / steps）、thinkingSeconds | 原始 JSON 解析失败栈、内部 prompt |
| `task-created` | generation_task 创建后 | task id、status、model、estimatedSeconds、messageId | provider request payload、签名 URL、base64 图像 |
| `text-done` | text 回复回填后 | assistantMessage 公开字段 | provider / LLM raw payload |
| `clarify-done` | clarify 回复回填后 | assistantMessage 公开字段 | provider / LLM raw payload |
| `error` | 可恢复或终止错误 | normalized `code` + PRD 文案 | secret、私有路径、上游原始错误体 |

**约束：**

- `turn-created` 前必须完成服务端 owner 校验；越权引用不创建悬挂回合。
- 图像生成仍是 `generation_task` + `GET /api/tasks/:id` 轮询；不得把图像 Provider 的 URL/base64/chunk 原样流给浏览器。
- stream 事件只传公开 UI 状态；下载/预览图片仍通过专门接口签发短期 URL。
- JSON 回退响应保持现有结构；它可以等到 `task-created` 或 `text-done` 后一次性返回，但数据库顺序仍必须是 user + assistant 占位先创建。
- 前端刷新或离开页面后，可仅靠持久化 message/task 状态恢复同一回合，不依赖未完成的浏览器 stream。

## 5. 关键技术难点

### 5.1 无限画布（react-konva）
- 坐标系：Stage 的 `scale` + `position` 实现缩放 / 平移；元素存世界坐标（canvas_elements.x/y）。
- 选中与变换：用 Transformer 实现选框 + 四角控制点（调整大小）；本期单选，不做多选。
- 小地图：另一个缩略 Stage 渲染所有元素 + 视口框。
- 性能：元素多时按视口裁剪渲染、图片缓存位图；拖拽/缩放期间本地更新、停止后防抖 PATCH 落库。
- **本地态 vs 服务端态（防竞态）**：画布元素的位置/尺寸在拖拽 / 调整大小期间以**前端 Zustand 为权威**；此期间**暂停该项目元素列表的轮询 refetch**，且本地 dirty 元素豁免被 refetch 覆盖（PATCH 落库成功后再解除 dirty）。避免"拖到一半被轮询回的旧坐标覆盖、元素跳回"。
- 新图布局：按「画布生成与布局规则」计算落位（首图居中、后续避让），完成后定位并选中。落位坐标由**服务端**在创建 canvas_element 时确定；生成中前端可用同一布局规则预算一个**非持久化**灰色 Generating 占位，用来表达结果落点。该占位不写入 `canvas_elements`、不进入图层/文件列表、不可选中/移动/复制/@ 引用；生成完成后以服务端返回的真实 element 为准。
- **画布数学（实现注释）**：缩放锚点——滚轮缩放以光标为锚（光标屏幕坐标↔世界坐标换算后回正）、档位/快捷键缩放以视口中心为锚；「适应内容」由所有元素世界坐标包围盒反推 scale + position（带 padding、钳制 min/max 缩放）；Ctrl/Cmd+0 复位到「适应内容」。这些为实现细节，落位以本节规则为准。

### 5.2 生成任务与"离开 / 返回仍见结果"
- **执行方式**：图像接口为同步调用（无平台 Webhook）。服务端创建任务后立即返回 task，并用 Vercel `after()` / `waitUntil()` 在响应后继续执行同步图像调用、完成后落库。
- **函数时长**：单次生成预估 90–120s，需把生成相关函数 `maxDuration` 配到 ≥ ~180s 余量（Fluid Compute 上限：Hobby 300s、Pro 800s）。本地开发可直接在请求内执行。
- **幂等锁**：后台执行前用条件更新（CAS）将 task 由 `pending` 置 `running`，仅更新成功者才真正调用模型，防止重复触发 / 重复扣费。
- **running 超时恢复**：兜底任务定期扫描 `running` 超过阈值（如 5 分钟）的 task，置为 `failed`（标注 timeout），允许用户重试。
- **取消的迟到结果**：task 已 `canceled` 时，即使上游稍后返回结果也不创建 asset / element（与 `models-api.md` §7.3 一致）。
- **终态写入用 CAS 守卫**：写 `succeeded` / `failed` 一律带 `WHERE status='running'`（影响 0 行则丢弃产物、不创建 asset / element），防止已 `canceled` 或被超时置 `failed` 的任务被迟到结果覆盖成 `succeeded`。
- **持久化**：任务与产物全部存服务端，前端不在线不影响。
- **前端**：TanStack Query 轮询 `GET /api/tasks/:id`，到达 succeeded / failed / canceled 终态后停止。
- **可扩展**：教学 / 自用用 `after()` 即可；若未来需要更强可靠性（重启续跑、限流、批量），可替换为独立任务队列 / Worker。

### 5.3 进度与预估时长
- estimated_seconds 在**提交时**从模型经验值（`models-api.md`）快照进 task（之后改配置不影响在途任务）；前端用 started_at + 当前时间算已用时长。
- 超时：继续累计、保持「生成中」动画，不显示负倒计时（PRD 规则）。

### 5.4 并发控制（同项目单任务）
- 约束：项目存在 pending / running 任务时，拒绝新建生成（服务端校验 + 可加部分唯一索引）。
- 前端：生成中所有对话发送按钮置灰（含非绘画消息）。
- **明确决策**：服务端在生成中**仅强制拒绝新建生成任务**；非绘画文字消息不在后端额外硬拦截（前端已禁用、正常不会到达）。本期采用此策略；若未来需要更严格，可在后端对生成中的所有新消息一并拒绝。

### 5.5 意图识别与参数锁定
- 意图识别：文本 LLM 结构化输出（drawing / text / clarify），关键词兜底；冲突 / 不确定按 PRD「需求识别与响应规则」处理。
- 参数锁定：task 快照 prompt / refs / model / thinking_mode；重试用快照、取消即终止；后续切模型 / 移动 / 删除元素不影响在途任务。

### 5.6 附件与签名 URL
- 私有桶；上传走签名 URL 直传，下载走签名 URL；附件过期 / 失效 → 生成失败给对应原因。

### 5.7 删除撤销
- 项目软删除 + 5 秒撤销（前端 toast + 服务端 restore）；窗口过期由清理任务硬删除并级联清理 Storage 文件。

**删除与撤销流程图：**

```mermaid
flowchart TD
    Delete["用户删除项目"] --> Soft["写 projects.deleted_at"]
    Soft --> Stop["终止该项目在途任务"]
    Soft --> Toast["前端显示 5 秒撤销 toast"]
    Toast -->|点击撤销| Restore["清空 deleted_at，恢复项目"]
    Toast -->|窗口过期| Cleanup["清理任务硬删除"]
    Cleanup --> Files["删除 Storage 文件"]
    Files --> Rows["按顺序删除业务表行"]
    Stop --> Note["撤销不恢复已终止任务"]
```

## 6. 非功能性

### 6.1 安全
- 模型 / 平台 Key 仅服务端持有，绝不下发前端。
- Supabase RLS 按 owner 隔离；Storage 私有桶 + 路径前缀授权 + 签名 URL。
- 生成在服务端后台执行，无对外回调端点；`service_role` key 仅服务端使用。

### 6.2 性能
- 列表游标分页 / 无限滚动；画布元素按视口渲染；封面 / 列表用缩略图（Supabase Image Transformation 或 Next/Image 按需生成，不单独建表存储），画布 / 预览用原图。

### 6.3 错误处理
- 统一错误结构（code + message）；生成失败区分原因（审核 / 限流 / 附件失效 / 网络）；前端 toast + 重试。
- **业务错误码**：除老张 API 错误（见 `models-api.md` §7.1）外定义业务码——生成中再次发起绘画 → `409 task_in_progress`（前端据此提示"有任务进行中"）；引用元素非法 / 越权 → `400 invalid_reference`。

### 6.4 成本与配额
- 生成调用计费，教学环境建议加简单限流（每用户并发 1、频率限制），避免失控。
- Supabase Free 适合本项目的教学 / 自用阶段：数据库 500MB、文件存储 1GB、出站流量额度有限，足够少量项目和少量生成图验证。
- 最大风险是**图片文件存储与下载流量**，不是 Postgres 行数据；生成图只存 Supabase Storage 文件，数据库只存 metadata，禁止把 base64 图片写入数据库。
- 若按每张图 2-5MB 估算，1GB Storage 大约可容纳数百张生成图；后续可通过删除生成记录时同步删除 Storage 文件来清理。
- Supabase Free 项目长时间不活跃会暂停；教学演示前应提前打开 Supabase 控制台确认项目已恢复。
- 如出现 Storage 接近 1GB、数据库接近 500MB、演示需要长期稳定在线或多用户访问，再考虑升级 Supabase Pro。

## 7. 部署

### 7.0 工程初始化
- 推荐用 Vercel Supabase Starter 作为初始模板：`https://vercel.com/templates/next.js/supabase`。
- 模板提供 Next.js App Router、Supabase cookie-based auth、TypeScript、Tailwind CSS、shadcn/ui 与 Vercel/Supabase 环境变量集成。
- 本项目不做登录 UI，因此初始化后移除默认密码登录页面，改为首次访问时自动建立 Supabase anonymous session。
- 模板只作为工程底座；仍需按本文档补充业务表、RLS、Storage 私有桶、画布页面、生成任务和老张 API Provider。
- 起盘与依赖（pnpm）：`pnpm create next-app -e with-supabase` → 额外安装 `pnpm add react-konva konva zustand @tanstack/react-query ai @ai-sdk/openai zod`（`ai` + `@ai-sdk/openai` = Vercel AI SDK，仅用于文本 Agent；`shadcn/ui` 模板已带）。

### 7.1 环境变量
- Vercel 部署 Next.js；关键变量：`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`（仅服务端）、`LAOZHANG_API_KEY`、`LAOZHANG_BASE_URL`、`LAOZHANG_GEMINI_BASE_URL`、`TEXT_MODEL`、`DEFAULT_IMAGE_MODEL`。

### 7.2 Supabase
- 建表 + RLS 策略；开启**匿名登录**；创建私有桶（attachments、generated）；配置软删除过期清理任务。

### 7.3 后台执行（替代 Webhook）
- 图像接口为同步调用，无平台回调；生成在服务端后台执行。
- Vercel 需将生成相关函数的 `maxDuration` 配到 ≥ ~180s 余量（Fluid Compute 上限：Hobby 300s、Pro 800s）；本地开发可直接在请求内执行。

### 7.4 本地开发
- 本地连 Supabase（CLI 或云实例）；生成直接在请求内执行即可，无需隧道 / Webhook。

---

## 8. Agent 设计与对话处理

Agent 设计已拆分为独立文档，详见 `docs/specs/agent-design.md`。

本文档只保留技术设计层面的约束：

- 文本 Agent 统一使用 `gemini-3.5-flash`，服务端硬编码，不在前端模型选择器暴露。
- Agent 由服务端编排，不直接读写数据库；数据库读写由业务层完成。
- 核心 Agent 包括：Intent Agent、Thinking Agent、Chat Agent、Image Prompt Agent、Title Agent、Result Agent。
- 普通模式上下文使用最近 3 轮对话；思考模式使用最近 10 轮对话。
- 图片在文本上下文中用元数据表示；真实图片只在调用图像模型时作为参考图传入。
- 每个 Agent 的系统提示词、输入模板、输出 Schema 与兜底策略统一维护在 `docs/specs/agent-design.md`。
