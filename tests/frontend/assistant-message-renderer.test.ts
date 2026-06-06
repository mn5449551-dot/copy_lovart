import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AssistantMessageRenderer,
  parseAssistantMessageMarkdown
} from "@/components/assistant-message-renderer";

describe("AssistantMessageRenderer", () => {
  it("renders paragraphs, bold text, and unordered lists for result messages", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMessageRenderer, {
        content:
          "已为您使用 **GPT Image 2** 成功生成图片。\n\n你可以继续：\n- 尝试更换场景\n- 改变艺术风格"
      })
    );

    expect(html).toContain("<strong>GPT Image 2</strong>");
    expect(html).toContain("你可以继续：");
    expect(html).toContain("<ul");
    expect(html).toContain("<li>尝试更换场景</li>");
    expect(html).toContain("<li>改变艺术风格</li>");
  });

  it("renders supported list styles, ordered lists, and inline code", () => {
    const blocks = parseAssistantMessageMarkdown(
      "可以这样调整：\n· 更换背景\n· 保留主体\n\n1. 打开 `style` 方向\n2. 再生成一版"
    );

    expect(blocks).toEqual([
      {
        type: "paragraph",
        inline: [{ type: "text", text: "可以这样调整：" }]
      },
      {
        type: "unordered-list",
        items: [
          [{ type: "text", text: "更换背景" }],
          [{ type: "text", text: "保留主体" }]
        ]
      },
      {
        type: "ordered-list",
        items: [
          [
            { type: "text", text: "打开 " },
            { type: "code", text: "style" },
            { type: "text", text: " 方向" }
          ],
          [{ type: "text", text: "再生成一版" }]
        ]
      }
    ]);
  });

  it("escapes html-like input instead of injecting it", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMessageRenderer, {
        content: "<script>alert(1)</script>\n\n不要渲染 <b>HTML</b>"
      })
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>HTML</b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("不要渲染 &lt;b&gt;HTML&lt;/b&gt;");
  });
});
