# 模型与 API 文档

> 本文档记录 Lovart 项目实际使用的文本模型、图像模型与老张 API 接入方式，供 `docs/specs/prd.md` 的「模型选择器 / 思考模式」与 `docs/specs/tech-design.md` 的「模型 Provider / 生成任务」引用。
> 模型 API Key 仅允许在 Next.js 服务端 Route Handler / Server Action 中使用，禁止下发到浏览器。

---

## 1. 接入结论

- **API 平台**：老张 API（LaoZhang API）。
- **Base URL**：`https://api.laozhang.ai/v1`。
- **备用 Base URL**：`https://api-vip.laozhang.ai/v1`，仅在主域名不稳定时切换。
- **Google 原生图像 Base URL**：`https://api.laozhang.ai/v1beta`（主域名不稳定时切 `https://api-vip.laozhang.ai/v1beta`）。
- **认证方式**：`Authorization: Bearer ${LAOZHANG_API_KEY}`。
- **请求格式**：JSON 接口使用 `Content-Type: application/json`；图片编辑的 multipart 接口使用 `FormData`。
- **文本模型**：`gemini-3.5-flash`，服务端硬编码，不进入前端模型选择器。
- **图像模型**：`gpt-image-2-vip`、`gpt-image-1.5`、`seedream-5-0-260128`、`gemini-3-pro-image-preview`。
- **前端默认图像模型**：`gpt-image-2-vip`。

环境变量建议：

```bash
LAOZHANG_API_KEY=
LAOZHANG_BASE_URL=https://api.laozhang.ai/v1
LAOZHANG_GEMINI_BASE_URL=https://api.laozhang.ai/v1beta
TEXT_MODEL=gemini-3.5-flash
DEFAULT_IMAGE_MODEL=gpt-image-2-vip
```

---

## 2. 模型列表

### 2.1 前端模型选择器

| 展示名 | 模型 ID | 推荐用途 | 输入参考图 | 尺寸/比例 | 预估时长 | 默认 |
|---|---|---|---|---|---:|---|
| GPT Image 2 VIP | `gpt-image-2-vip` | 默认模型，通用出图、产品图、海报、较高分辨率输出 | 支持图改图 | 传 `size`，不传 `quality` | 120s | 是 |
| GPT Image 1.5 | `gpt-image-1.5` | 通用图像生成/编辑备选，适合与 GPT Image 2 做效果对比 | 预计支持图改图，需联调确认 | 走 Images API 参数 | 120s | 否 |
| Seedream 5 | `seedream-5-0-260128` | 中文友好、设计感图像、快速多参考图重绘 | 预计最多 10 张，需联调确认 | `size` 可传 `2K` 或自定义尺寸 | 90s | 否 |
| Gemini 3 Pro Image | `gemini-3-pro-image-preview` | 高质量复杂语义、文字渲染、多图参考、4K、指定比例 | 最多 14 张参考图 | 原生接口支持 10 种比例与 1K/2K/4K | 120s | 否 |

实现要求：

- UI 只展示图像模型，不展示文本模型；且只展示 `enabled: true` 的模型——`gpt-image-1.5`、`seedream-5-0-260128` 在联调通过前 `enabled: false`、默认隐藏（PRD 不承诺为完整可用列表）。
- 发送消息时锁定当次使用的图像模型，后续切换不影响在途任务。
- 同一项目同一时刻只允许一个生成任务，模型调用完成后统一转存到 Supabase Storage。
- 以上预估时长只用于前端「已用时长 / 预估总时长」展示，不依赖模型真实进度。

### 2.2 文本模型

| 用途 | 模型 | 接口 | 是否流式 | 说明 |
|---|---|---|---|---|
| 意图识别 | `gemini-3.5-flash` | `/chat/completions` | 否 | 输出结构化 JSON：`drawing` / `text` / `clarify` |
| 普通文字回复 | `gemini-3.5-flash` | `/chat/completions` | 可选 | 非绘画需求、仅附件引导、澄清问题 |
| 项目/对话标题总结 | `gemini-3.5-flash` | `/chat/completions` | 否 | 输出 4-18 字中文短标题 |
| 生成结果说明 | `gemini-3.5-flash` | `/chat/completions` | 否 | 根据用户 prompt、模型、生成图信息给出说明和修改建议 |
| 思考模式 | `gemini-3.5-flash` | `/chat/completions` | 可选 | 先生成简短计划/思考摘要，再执行绘画或文字回复 |

---

## 3. 通用接口

### 3.1 Chat Completions

用于文本 Agent，也可用于 `gemini-3-pro-image-preview` 的 OpenAI 兼容图像调用。

```http
POST https://api.laozhang.ai/v1/chat/completions
Authorization: Bearer ${LAOZHANG_API_KEY}
Content-Type: application/json
```

文本请求示例：

```json
{
  "model": "gemini-3.5-flash",
  "messages": [
    { "role": "system", "content": "你是 Lovart 的设计 Agent。" },
    { "role": "user", "content": "生成一张高转化电商产品图" }
  ],
  "temperature": 0.3,
  "max_tokens": 800,
  "stream": false
}
```

文本响应读取：

```ts
const text = response.choices?.[0]?.message?.content ?? "";
```

流式响应为 SSE：

```txt
data: {"choices":[{"delta":{"content":"..."}}]}
data: [DONE]
```

本项目建议：

- 意图识别、标题总结、结果说明使用非流式，便于落库。
- 普通文字回复可流式，但第一版可以统一非流式，降低复杂度。
- 所有结构化任务要求模型只返回 JSON；服务端仍需 `try/catch JSON.parse`，失败时走关键词兜底。

### 3.2 Images Generations

用于 `gpt-image-2-vip`、`gpt-image-1.5`、`seedream-5-0-260128` 的文生图。

```http
POST https://api.laozhang.ai/v1/images/generations
Authorization: Bearer ${LAOZHANG_API_KEY}
Content-Type: application/json
```

通用请求字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `model` | string | 是 | 图像模型 ID |
| `prompt` | string | 是 | 最终出图提示词 |
| `size` | string | 否 | 尺寸。不同模型支持范围不同 |
| `response_format` | string | 否 | `url` 或 `b64_json` |
| `n` | number | 否 | 本项目固定 1 |
| `watermark` | boolean | 否 | Seedream 建议传 `false` |
| `stream` | boolean | 否 | 本项目固定 `false` |

响应可能返回 URL 或 base64：

```ts
const item = response.data?.[0];
const imageUrl = item?.url;
const b64 = item?.b64_json;
```

服务端必须在拿到 URL 后立即下载并转存 Supabase Storage，因为部分模型返回的 URL 有有效期。

### 3.3 Images Edits

用于 `gpt-image-2-vip` 的图改图；其他 Images API 模型如联调支持，也可复用。

```http
POST https://api.laozhang.ai/v1/images/edits
Authorization: Bearer ${LAOZHANG_API_KEY}
Content-Type: multipart/form-data
```

FormData 字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `model` | 是 | 图像模型 ID |
| `prompt` | 是 | 编辑指令 |
| `image` | 是 | 源图文件。多图时按接口联调结果决定重复字段或数组字段 |
| `size` | 否 | `gpt-image-2-vip` 支持传 `size` |
| `quality` | 否 | `gpt-image-2-vip` 不传 |

---

## 4. 图像模型详情

### 4.1 `gpt-image-2-vip`

定位：

- 本项目默认图像模型。
- 适合通用文生图、产品图、海报、社媒图、基于单张参考图的编辑。
- 老张文档说明默认分组的 `gpt-image-2-vip` 支持 `size`，不支持 `quality`。

文生图：

```json
{
  "model": "gpt-image-2-vip",
  "prompt": "生成一张白色陶瓷马克杯放在灰色桌面上的产品图，柔和自然光，简洁背景",
  "size": "2048x2048"
}
```

图改图：

```ts
const form = new FormData();
form.append("model", "gpt-image-2-vip");
form.append("prompt", "保留主体和构图，只把背景改成高级灰摄影棚风格。");
form.append("image", sourceFile);
form.append("size", "2048x2048");
```

参数规则：

- 可传：`prompt`、`size`、`image`。
- 不传：`quality`。
- `size` 建议值：`1024x1024`、`1536x1024`、`1024x1536`、`2048x2048`。4K 横图可联调 `3840x2160`。

### 4.2 `gpt-image-1.5`

定位：

- 作为 GPT 系图像模型备选项，用于和 `gpt-image-2-vip` 对比质量、速度、稳定性。
- 老张当前公开文档未在用户提供页面中给出该模型的专页示例；本项目先按 OpenAI Images API 兼容格式接入，实际支持参数以控制台调用日志为准。

文生图建议请求：

```json
{
  "model": "gpt-image-1.5",
  "prompt": "为一款蓝牙耳机生成一张简洁高级的电商主图，白底，柔和阴影",
  "size": "1024x1024",
  "response_format": "b64_json"
}
```

联调检查项：

- 是否支持 `/v1/images/generations`。
- 是否支持 `/v1/images/edits`。
- `size` 支持哪些枚举。
- 返回 `url` 还是 `b64_json` 更稳定。
- 是否接受多参考图。

若联调失败：

- 前端暂时隐藏该模型。
- 服务端保留配置，但标记 `enabled: false`。

### 4.3 `seedream-5-0-260128`

定位：

- 中文提示词友好，适合海报、设计稿、风格重绘、快速成图。
- 老张 SeeDream 文档公开示例为 `seedream-4-0-250828` / `seedream-4-5-251128`，并说明使用 OpenAI Image API 兼容格式、支持文生图和图改图、最多 10 张参考图。
- 本项目按用户指定的 `seedream-5-0-260128` 配置同接口调用，需在老张控制台确认该模型 ID 已开通。

文生图：

```json
{
  "model": "seedream-5-0-260128",
  "prompt": "生成一张中文教育 App 的宣传海报，主题是暑期数学提分，画面干净明亮，包含清晰标题区域",
  "response_format": "url",
  "size": "2K",
  "watermark": false,
  "stream": false
}
```

图改图建议：

```json
{
  "model": "seedream-5-0-260128",
  "prompt": "基于参考图重绘成高级电商海报，保留产品主体，增加清爽背景和促销氛围",
  "image": "https://example.com/source.png",
  "response_format": "url",
  "size": "2K",
  "watermark": false,
  "sequential_image_generation": "disabled"
}
```

参数规则：

- `response_format` 推荐 `url`，服务端拿到 URL 后立刻下载转存。
- `watermark` 推荐 `false`。
- 图改图的 `image` 可传 URL 或 base64；本项目优先传服务端生成的 Supabase 签名下载 URL，必须保证模型服务可公网访问。
- 多参考图最多数量需以联调为准；公开 SeeDream 文档写的是最多 10 张。

### 4.4 `gemini-3-pro-image-preview`

定位：

- 即 Nano Banana Pro。
- 适合复杂语义、高质量设计、文字渲染、多图参考、4K、指定宽高比。
- 有两种调用方式：OpenAI 兼容 Chat Completions 和 Google 原生 `generateContent`。
- **认证方式（明确待验证项，未定稿）**：默认 `Authorization: Bearer ${LAOZHANG_API_KEY}`；若原生接口联调失败，回退 `x-goog-api-key`（见 §9 联调清单）。在联调确认前不作为已定结论。

本项目推荐：

- 简单 1:1 生成：可走 `/v1/chat/completions`。
- 需要比例、2K/4K、多参考图、图改图：走 `/v1beta/models/gemini-3-pro-image-preview:generateContent`。

OpenAI 兼容模式：

```json
{
  "model": "gemini-3-pro-image-preview",
  "stream": false,
  "messages": [
    {
      "role": "user",
      "content": "生成一张高端护肤品电商主图，1:1，干净背景，柔和自然光"
    }
  ]
}
```

OpenAI 兼容模式响应通常在 `choices[0].message.content` 中返回 Markdown 图片，服务端需提取 `data:image/...;base64,...`。

Google 原生文生图：

```json
{
  "contents": [
    {
      "parts": [
        { "text": "A premium skincare product poster, clean background, soft daylight, commercial photography" }
      ]
    }
  ],
  "generationConfig": {
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "aspectRatio": "1:1",
      "imageSize": "2K"
    }
  }
}
```

请求地址：

```http
POST https://api.laozhang.ai/v1beta/models/gemini-3-pro-image-preview:generateContent
Authorization: Bearer ${LAOZHANG_API_KEY}
Content-Type: application/json
```

Google 原生图改图：

```json
{
  "contents": [
    {
      "role": "user",
      "parts": [
        { "text": "把这张图改成赛博朋克风格，保留人物姿势和构图" },
        {
          "inline_data": {
            "mime_type": "image/jpeg",
            "data": "BASE64_IMAGE_DATA"
          }
        }
      ]
    }
  ],
  "generationConfig": {
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "aspectRatio": "16:9",
      "imageSize": "2K"
    }
  }
}
```

也可使用公网 URL：

```json
{
  "fileData": {
    "fileUri": "https://example.com/source.png",
    "mimeType": "image/png"
  }
}
```

支持比例：

- 横向：`21:9`、`16:9`、`4:3`、`3:2`
- 正方形：`1:1`
- 纵向：`9:16`、`3:4`、`2:3`
- 其他：`5:4`、`4:5`

支持分辨率：

- `1K`
- `2K`
- `4K`

多参考图：

- 老张文档说明 Nano Banana Pro 最多支持 14 张参考图。
- 本项目 PRD 附件限制为单次最多 5 张，因此产品侧不会触达 14 张上限。

响应解析：

```ts
const parts = response.candidates?.[0]?.content?.parts ?? [];
const imagePart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
const b64 = imagePart?.inlineData?.data ?? imagePart?.inline_data?.data;
```

---

## 5. 服务端 Provider 设计

> **分工**：文本 Agent 用 Vercel AI SDK 的 `generateObject`（+ Zod schema）做结构化输出；**图像生成不经 AI SDK**，由本节定义的自有 Provider（raw fetch）按 §5.5 的每模型白名单构造请求。

### 5.1 模型配置

建议在服务端维护静态配置：

```ts
export const IMAGE_MODELS = {
  "gpt-image-2-vip": {
    label: "GPT Image 2 VIP",
    provider: "laozhang",
    endpoint: "images.generations",
    editEndpoint: "images.edits",
    defaultSize: "2048x2048",
    estimatedSeconds: 120,
    referenceImageLimit: 1,
    enabled: true
  },
  "gpt-image-1.5": {
    label: "GPT Image 1.5",
    provider: "laozhang",
    endpoint: "images.generations",
    editEndpoint: "images.edits",
    defaultSize: "1024x1024",
    estimatedSeconds: 120,
    referenceImageLimit: 1, // 联调确认前的保守值
    enabled: false // 联调通过前默认隐藏
  },
  "seedream-5-0-260128": {
    label: "Seedream 5",
    provider: "laozhang",
    endpoint: "images.generations",
    defaultSize: "2K",
    estimatedSeconds: 90,
    referenceImageLimit: 10,
    enabled: false // 联调通过前默认隐藏
  },
  "gemini-3-pro-image-preview": {
    label: "Gemini 3 Pro Image",
    provider: "laozhang-gemini-native",
    endpoint: "generateContent",
    defaultAspectRatio: "1:1",
    defaultImageSize: "2K",
    estimatedSeconds: 120,
    referenceImageLimit: 14,
    enabled: true
  }
} as const;
```

### 5.2 统一输入

`POST /api/conversations/:id/messages` 创建生成任务后，服务端 Provider 接收统一输入：

```ts
type GenerateImageInput = {
  model: keyof typeof IMAGE_MODELS;
  prompt: string;
  attachments: Array<{
    storagePath: string;
    signedUrl?: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  }>;
  referenceImages: Array<{
    assetId: string;
    signedUrl?: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  }>;
  size?: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
};
```

### 5.3 路由规则

- 无附件、无引用：文生图。
- 有附件或引用：图改图 / 参考图生成。
- `gemini-3-pro-image-preview`：优先走 Google 原生接口，避免 Markdown base64 提取不稳定，并支持比例/分辨率。
- `gpt-image-2-vip`：有参考图走 `/images/edits`，无参考图走 `/images/generations`。
- `seedream-5-0-260128`：走 `/images/generations`，有参考图时传 `image`。
- `gpt-image-1.5`：先按 `/images/generations` 与 `/images/edits` 联调；失败则禁用图改图能力。
- **参考图数量裁剪**：当附件 + 引用元素总数超过所选模型支持的参考图上限时，按「先附件后引用、按添加顺序」裁剪到模型上限（`gpt-image-2-vip` 图改图取 1 张主参考图、其余忽略；`gpt-image-1.5` 联调确认前按 1 张处理；`seedream` / `gemini-3-pro-image-preview` 取前 N，N 见 §5.1 `referenceImageLimit`）；被忽略的参考图在结果说明中告知用户。
- **参考图传法（Provider 职责）**：统一输入 `referenceImages` 只带 `signedUrl`，不同端点注入方式不同——GPT 系 `/images/edits` 是 **multipart 文件**，Provider 须先用 signedUrl 把图 `fetch` 成 Blob 再 `form.append("image", blob)`（**不能直接传 URL**）；`seedream` 的 `image` 可直接传公网 URL；`gemini` 原生按顺序追加多个 `parts`（每张一个 `inline_data` base64 或 `fileData.fileUri` 公网 URL）。

**Provider 路由图：**

```mermaid
flowchart TD
    Input["GenerateImageInput"] --> HasRefs{"有附件或引用图？"}
    HasRefs -->|否| TextToImage["文生图"]
    HasRefs -->|是| ImageToImage["图改图 / 参考图生成"]
    TextToImage --> Model{"模型"}
    ImageToImage --> Clip["按 referenceImageLimit 裁剪参考图"]
    Clip --> Model
    Model -->|gpt-image-2-vip| GPT2["/v1/images/generations 或 /images/edits<br/>只传 size，不传 quality"]
    Model -->|gpt-image-1.5| GPT15["/v1/images/generations 或 /images/edits<br/>联调前保守禁用"]
    Model -->|seedream-5-0-260128| Seedream["/v1/images/generations<br/>size / watermark / response_format"]
    Model -->|gemini-3-pro-image-preview| Gemini["/v1beta generateContent<br/>aspectRatio + imageSize"]
    GPT2 --> Output["GenerateImageResult<br/>url 或 base64"]
    GPT15 --> Output
    Seedream --> Output
    Gemini --> Output
```

### 5.4 统一输出

Provider 返回统一结构，后续由业务层下载/解码并转存：

```ts
type GenerateImageResult = {
  kind: "url" | "base64";
  url?: string;
  base64?: string;
  mimeType?: string;
  revisedPrompt?: string;
  raw: unknown;
};
```

### 5.5 参数映射与校验（Provider 为唯一权威）

Image Prompt Agent 的 `suggestedParams` 仅作**建议（hints）**。Provider **不直接透传**，而是依据 `IMAGE_MODELS` 配置 + 下表，为目标模型构造**精确请求**：

| 模型 | 端点 | 接受参数 | 允许值 / 默认 | 显式丢弃 / 不传 |
|---|---|---|---|---|
| gpt-image-2-vip | images.generations / edits | `size` | 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048（默认 2048x2048） | `quality`（禁传）、`aspectRatio` / `imageSize`（不适用） |
| gpt-image-1.5 | images.generations / edits | `size`、`response_format` | 1024x1024（默认） | `quality`（保守不传） |
| seedream-5-0-260128 | images.generations | `size`、`watermark`、`response_format`、`sequential_image_generation` | size 默认 2K、watermark=false、sequential 关闭 | `aspectRatio` / `imageSize`（不适用） |
| gemini-3-pro-image-preview | generateContent（原生） | `aspectRatio`、`imageSize` | 比例 10 种枚举（默认 1:1）、1K/2K/4K（默认 2K） | `size`（不适用，改用 aspectRatio 表达） |

**校验与兜底规则：**
- `suggestedParams` 中的值若不在目标模型允许集合内 → 用该模型默认值替换（不中断、不报错）。
- 目标模型不支持的参数一律**丢弃**（如绝不向 `gpt-image-2-vip` 传 `quality`、不向 gemini 传 `size`）。
- 统一输入的 `size` / `aspectRatio` / `imageSize` 由 Provider 按模型选择性采用，缺失则取 `defaultX`。
- **跨语义近似映射**：需要时由 Provider 在 `size` ↔ `aspectRatio` 间做 best-effort 映射（如 1024x1024 ≈ 1:1），不要求 LLM 为每个模型产出精确值。
- `n` 固定 1、`stream` 固定 false。

> 结论：**LLM 只出建议，Provider 出最终参数**——这是「每个模型传参正确」的单一权威保障点。

---

## 6. Prompt 与 Agent 约定

### 6.1 意图识别 JSON

```json
{
  "intent": "drawing",
  "reason": "用户明确要求生成电商产品图",
  "assetName": "电商产品图",
  "imagePromptDraft": "适合图像模型的初步提示词"
}
```

字段：

| 字段 | 说明 |
|---|---|
| `intent` | `drawing` / `text` / `clarify` |
| `reason` | 仅服务端日志使用，不直接展示 |
| `assetName` | 生成产物名称，最长 12 字 |
| `imagePromptDraft` | 初步出图提示词（最终 prompt 由 Image Prompt Agent 产出） |

兜底规则：

- 用户明确说「生成 / 设计 / 制作 / 画 / 修改 / 扩展 / 换风格 / 做成海报」：直接绘画。
- 仅上传附件且无文字目标：`clarify`，不生成。
- 明确说「不要生成 / 先聊一下」：`text`。

### 6.2 图像 Prompt 生成

服务端可在调用图像模型前，用 `gemini-3.5-flash` 将用户输入扩写成图像 prompt：

- 保留用户明确要求。
- 补齐主体、构图、光线、背景、风格、用途。
- 如果是电商图，强调产品主体清晰、商业摄影、留白与标题区域。
- 如果有参考图，明确「保留主体/构图/人物一致性」等约束。
- 不要在 prompt 中加入本项目 UI 文案。

### 6.3 结果说明

生成成功后，assistant 消息使用文本模型生成：

- 一句话说明生成结果。
- 2-3 条可继续修改建议。
- 不暴露内部模型参数、API 路径、base64、存储路径。

---

## 7. 错误处理

### 7.1 老张 API 常见错误映射

| HTTP 状态 | 项目错误码 | 前端文案 | 处理 |
|---:|---|---|---|
| 400 | `bad_request` | 请求参数有误，请重试 | 记录 raw error，检查模型参数 |
| 401 | `unauthorized` | 模型服务认证失败 | 服务端告警，检查 API Key |
| 403 | `forbidden` | 当前模型不可用 | 检查令牌分组、模型权限、计费方式 |
| 404 | `model_not_found` | 当前模型暂不可用 | 隐藏或禁用该模型 |
| 413 | `input_too_large` | 上传图片过大 | 前端已限制 10MB，服务端再次校验 |
| 429 | `rate_limited` | 请求过多，请稍后重试 | 不自动重试，返回失败状态、保留失败任务（用户可手动重试） |
| 500/502/503 | `provider_error` | 生成失败，请重试 | 可重试 1-2 次 |
| timeout | `timeout` | 生成超时，请重试 | 标记 failed，允许用户重试 |

### 7.2 重试策略

- 文本请求：最多重试 2 次，退避 500ms / 1500ms。
- 图片请求：最多重试 1 次；避免重复扣费风险，只有网络连接失败或 5xx 才自动重试。
- 429：不自动密集重试，返回失败状态，前端显示「请稍后重试」。
- 用户点击「重试」时，使用原任务快照：原 prompt、原附件、原引用元素、原模型、原思考模式。

### 7.3 取消策略

老张 Images API 文档未提供通用取消端点。本项目取消逻辑采用「本地取消」：

- 将 `generation_tasks.status` 更新为 `canceled`。
- 前端移除 Generating 占位。
- 如果上游请求已发出，服务端即使稍后拿到结果，也不创建 asset / element。
- 取消不保证停止上游扣费。

---

## 8. 数据落库字段建议

`generation_tasks.provider`：

- `laozhang`
- `laozhang-gemini-native`

`generation_tasks.provider_request_id`：

- 同步接口没有任务 ID 时可为空。
- 仅保存老张响应中的 `id`（无则留空）；完整响应仅写入服务端日志，不入此字段（保持字段语义为「请求 / 追踪 id」）。

`generation_tasks.input_refs`：

```json
{
  "attachments": ["attachment-id-1"],
  "referenceElementIds": ["element-id-1"],
  "modelParams": {
    "size": "2048x2048",
    "aspectRatio": "1:1",
    "imageSize": "2K"
  }
}
```

`generated_assets`：

- `name` 来自意图识别的 `assetName`，失败时用「生成图片」。
- `mime_type` 从下载响应 header 或 base64 data URL 判断。
- `width` / `height` 服务端解析图片后写入。
- `storage_path` 使用私有桶路径：`${ownerId}/${projectId}/generated/${assetId}.${ext}`（`ext` 取实际 mime：png / jpg / webp，与 `mime_type` 一致）。

`attachments.storage_path`：

- 私有桶路径：`${ownerId}/attachments/...`（owner 级前缀，`ext` 取实际 mime）。**MVP 实现说明**：附件直传发生在项目创建之前（首页输入框可只传附件再发送），此时还没有 `projectId`，因此路径按 owner 级前缀组织，不含 `projectId`；RLS / 存储策略按首段 `owner_id` 前缀授权（见 `lib/api/uploads-service.ts`）。

---

## 9. 联调清单

上线前必须逐项验证：

- `gemini-3.5-flash` 是否可通过 `/v1/chat/completions` 正常调用。
- `gpt-image-2-vip` 文生图是否支持目标 `size`，特别是 `2048x2048` 与 `3840x2160`。
- `gpt-image-2-vip` 图改图是否稳定返回 `b64_json` 或 `url`。
- `gpt-image-1.5` 是否在老张控制台可用；若不可用，前端隐藏。
- `seedream-5-0-260128` 是否在老张控制台可用；若不可用，临时降级到控制台可用的最新 SeeDream 模型。
- `gemini-3-pro-image-preview` 原生接口是否接受 `Authorization: Bearer`；若失败，按文档示例改用 `x-goog-api-key`。
- `gemini-3-pro-image-preview` 的 `inlineData` / `inline_data` 响应字段实际命名。
- Supabase 签名 URL 是否能被模型服务公网访问。
- 图片 URL 返回后是否能在服务端下载并转存。
- 取消后的迟到结果是否会被忽略。

---

## 10. 文档来源

- 老张 API 开发文档：`https://docs.laozhang.ai/api-manual`
- 文本生成 API：`https://docs.laozhang.ai/api-capabilities/text-generation`
- GPT Image 2 API：`https://docs.laozhang.ai/api-capabilities/gpt-image-2`
- Nano Banana Pro 文生图：`https://docs.laozhang.ai/api-capabilities/nano-banana-pro-image`
- Nano Banana Pro 图改图：`https://docs.laozhang.ai/api-capabilities/nano-banana-pro-image-edit`
- SeeDream 图片生成/编辑：`https://docs.laozhang.ai/api-capabilities/seedream-image`
- 图像生成 API 参考：`https://docs.laozhang.ai/api-reference/images`
