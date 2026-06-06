# Lovart 规格文档地图

> 本文档说明 Lovart 规格文档之间的职责边界、阅读顺序和跨文档流程。它不替代 PRD、视觉设计、技术设计、Agent 设计或模型 API 文档，而是帮助实现者快速判断「某个问题应该去哪份文档确认」。

## 1. 文档职责边界

| 文档 | 职责 | 不负责 |
|---|---|---|
| `docs/specs/prd.md` | 用户目标、页面功能、交互规则、状态、用户旅程、产品验收标准 | 数据库表结构、接口实现细节、模型参数白名单 |
| `docs/specs/design.md` | 视觉系统、画布 chrome、组件样式、选中态、生成态、思考态的呈现规则 | 产品功能边界、数据库/API 实现、文本 Agent prompt 细节 |
| `docs/specs/tech-design.md` | 技术选型、数据模型、RLS、API、后台任务、部署和工程约束 | 用户文案的最终体验口径、Agent prompt 细节、供应商完整参数说明 |
| `docs/specs/agent-design.md` | 工具调用 Planner + 服务端裁决、Thinking / Result / Title 文本 Agent 的职责、路由、Schema、Prompt 和确定性兜底(旧六 Agent 管线已归档至 `archive/`) | 数据持久化实现、Provider 请求拼装、前端 UI 细节 |
| `docs/specs/models-api.md` | LaoZhang API、模型清单、Provider 路由、参数映射、错误码、联调清单 | 产品页面流程、数据库 schema、Agent 多轮上下文策略 |
| `AGENTS.md` | 编码 agent 的工作规则、文档优先级、实现顺序和验证要求 | 产品需求本身 |
| `页面截图/` | UI 视觉参考、页面布局和控件外观 | 业务规则和技术实现 |

## 2. 冲突处理顺序

当文档之间出现冲突时，按下列优先级处理：

1. `docs/specs/prd.md`：用户可见行为、页面交互、产品边界。
2. `docs/specs/design.md`：视觉系统、布局、组件样式、动效和状态呈现。
3. `docs/specs/tech-design.md`：架构、数据模型、接口、后台任务、部署。
4. `docs/specs/agent-design.md`：Planner + 服务端裁决、Thinking/Result/Title 分工、路由、Schema、上下文与 prompt。
5. `docs/specs/models-api.md`：供应商模型能力、请求参数、错误映射、联调风险。

如果冲突会影响实现行为，先更新或标注文档，再写代码。

## 3. 文档关系图

```mermaid
flowchart TD
    PRD["docs/specs/prd.md<br/>产品体验与验收"] --> Design["docs/specs/design.md<br/>视觉系统 / 组件状态"]
    PRD --> Tech["docs/specs/tech-design.md<br/>架构 / DB / API / 后台任务"]
    PRD --> Agent["docs/specs/agent-design.md<br/>文本 Agent 行为"]
    PRD --> Models["docs/specs/models-api.md<br/>模型能力与 Provider"]
    Design --> Tech
    Tech --> Agent
    Tech --> Models
    Agent --> Models
    Screens["页面截图/<br/>视觉参考"] --> Design
    Screens --> PRD
    Agents["AGENTS.md<br/>agent 工作规则"] --> PRD
    Agents --> Design
    Agents --> Tech
    Agents --> Agent
    Agents --> Models
```

## 4. 页面与功能流转总览

```mermaid
flowchart TD
    Home["首页"]
    Submit["输入需求并发送"]
    AttachmentOnly["仅附件发送"]
    NewBlank["新建空白项目"]
    Recent["点击最近项目"]
    Projects["项目页"]
    CanvasNew["画布页：新项目和首段对话"]
    CanvasClarify["画布页：AI 引导说明处理目标"]
    CanvasBlank["画布页：空白项目"]
    CanvasExisting["画布页：已有项目"]

    Home --> Submit
    Home --> AttachmentOnly
    Home --> NewBlank
    Home --> Recent
    Home --> Projects
    Submit --> CanvasNew
    AttachmentOnly --> CanvasClarify
    NewBlank --> CanvasBlank
    Recent --> CanvasExisting
    Projects --> CanvasExisting
    Projects --> CanvasBlank
    CanvasNew --> Home
    CanvasClarify --> Home
    CanvasBlank --> Home
    CanvasExisting --> Home
```

## 5. 核心生成流程总览

```mermaid
sequenceDiagram
    participant U as 用户
    participant FE as 前端
    participant API as Next.js API
    participant Agent as 文本 Agent
    participant Provider as 图像 Provider
    participant DB as Supabase DB
    participant Storage as Supabase Storage

    U->>FE: 输入需求 / 附件 / 引用
    FE->>API: 发送消息
    API->>DB: 写 user message + assistant 占位
    API-->>FE: turn-created，可先渲染用户消息和占位
    API->>Agent: Intent 判断
    API->>Agent: Thinking（思考模式时）
    API->>DB: 回填 thinking_content / thinking_seconds
    alt drawing
        API->>Agent: ImagePrompt
        API->>DB: 创建 generation_task，绑定 assistant 占位
        API-->>FE: task-created，前端展示生成中
        API->>Provider: 调用图像模型
        Provider-->>API: 返回 URL 或 base64
        API->>Storage: 转存生成图
        API->>DB: 写 generated_asset + canvas_element
        API->>Agent: Result 说明
        API->>DB: 回填 assistant message
        API->>DB: CAS task=succeeded
        FE->>API: 轮询 task
        API-->>FE: succeeded，刷新画布和对话
    else text / clarify
        API->>Agent: Chat 回复
        API->>DB: 回填 assistant message
        API-->>FE: text-done / clarify-done 或 JSON 回复
    end
```

## 6. 生成任务状态机

```mermaid
stateDiagram-v2
    [*] --> pending: 创建任务
    pending --> running: 后台执行 CAS 成功
    pending --> canceled: 用户取消
    running --> succeeded: Provider 成功 + 入库完成
    running --> failed: Provider 失败 / 超时 / 附件失效
    running --> canceled: 用户取消
    failed --> pending: 用户点击重试<br/>基于原快照新建任务
    succeeded --> [*]
    canceled --> [*]
```

## 7. 生成记录与画布元素关系

```mermaid
flowchart TD
    Task["generation_task 成功"] --> Asset["generated_asset<br/>永久生成记录"]
    Task --> Element["canvas_element<br/>画布摆放实例"]
    Asset --> Download["下载原图"]
    Asset --> PutBack["放回画布"]
    PutBack --> NewElement["新的 canvas_element"]
    Element --> Move["移动 / 调整大小 / 层级"]
    Element --> Delete["删除元素"]
    Delete --> Asset
```

## 8. 推荐阅读路径

- 做产品梳理：先读 `docs/specs/prd.md`，再看本文件的页面与核心流程图。
- 做视觉/UI：按 `docs/specs/prd.md` → `docs/specs/design.md` → `页面截图/` 顺序读。
- 做工程起盘：先读 `AGENTS.md`，再读 `docs/specs/tech-design.md` 的工程初始化、数据模型和接口设计。
- 做生成链路：按 `docs/specs/prd.md` → `docs/specs/tech-design.md` → `docs/specs/agent-design.md` → `docs/specs/models-api.md` 顺序读。
- 做模型联调：先读 `docs/specs/models-api.md`，再回到 `docs/specs/tech-design.md` 确认落库和任务状态。
