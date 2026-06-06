import type { ReactNode } from "react";

export type AssistantInlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; children: AssistantInlineToken[] }
  | { type: "code"; text: string };

export type AssistantMessageBlock =
  | { type: "paragraph"; inline: AssistantInlineToken[] }
  | { type: "unordered-list"; items: AssistantInlineToken[][] }
  | { type: "ordered-list"; items: AssistantInlineToken[][] };

type ListBlockType = "unordered-list" | "ordered-list";

export function AssistantMessageRenderer({
  content,
  className
}: {
  content: string;
  className?: string;
}) {
  const blocks = parseAssistantMessageMarkdown(content);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div
      className={[
        "min-w-0 space-y-2 break-words text-[13px] leading-6 text-[var(--ink)] [overflow-wrap:anywhere]",
        className
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

export function parseAssistantMessageMarkdown(content: string): AssistantMessageBlock[] {
  const normalized = content.replace(/\r\n?/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const blocks: AssistantMessageBlock[] = [];
  const paragraphLines: string[] = [];
  let listType: ListBlockType | null = null;
  let listItems: AssistantInlineToken[][] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) {
      return;
    }

    blocks.push({
      type: "paragraph",
      inline: parseInlineMarkdown(paragraphLines.join("\n"))
    });
    paragraphLines.length = 0;
  };

  const flushList = () => {
    if (!listType || listItems.length === 0) {
      return;
    }

    blocks.push({
      type: listType,
      items: listItems
    });
    listType = null;
    listItems = [];
  };

  for (const line of normalized.split("\n")) {
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const unorderedMatch = /^(?:-|\u00b7)\s+(.+)$/.exec(trimmed);
    const orderedMatch = /^\d+[\.)]\s+(.+)$/.exec(trimmed);

    if (unorderedMatch) {
      flushParagraph();

      if (listType !== "unordered-list") {
        flushList();
        listType = "unordered-list";
      }

      listItems.push(parseInlineMarkdown(unorderedMatch[1]));
      continue;
    }

    if (orderedMatch) {
      flushParagraph();

      if (listType !== "ordered-list") {
        flushList();
        listType = "ordered-list";
      }

      listItems.push(parseInlineMarkdown(orderedMatch[1]));
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();

  return blocks;
}

function parseInlineMarkdown(text: string): AssistantInlineToken[] {
  const tokens: AssistantInlineToken[] = [];
  let buffer = "";
  let index = 0;

  const flushText = () => {
    if (buffer) {
      tokens.push({ type: "text", text: buffer });
      buffer = "";
    }
  };

  while (index < text.length) {
    if (text[index] === "`") {
      const closingIndex = text.indexOf("`", index + 1);

      if (closingIndex > index + 1) {
        flushText();
        tokens.push({
          type: "code",
          text: text.slice(index + 1, closingIndex)
        });
        index = closingIndex + 1;
        continue;
      }
    }

    if (text.startsWith("**", index)) {
      const closingIndex = text.indexOf("**", index + 2);

      if (closingIndex > index + 2) {
        flushText();
        tokens.push({
          type: "bold",
          children: parseInlineMarkdown(text.slice(index + 2, closingIndex))
        });
        index = closingIndex + 2;
        continue;
      }
    }

    buffer += text[index];
    index += 1;
  }

  flushText();

  return tokens;
}

function renderBlock(block: AssistantMessageBlock, index: number) {
  if (block.type === "paragraph") {
    return (
      <p key={index} className="m-0 whitespace-pre-wrap">
        {renderInlineTokens(block.inline)}
      </p>
    );
  }

  if (block.type === "ordered-list") {
    return (
      <ol key={index} className="m-0 list-decimal space-y-1 pl-5">
        {block.items.map((item, itemIndex) => (
          <li key={itemIndex}>{renderInlineTokens(item)}</li>
        ))}
      </ol>
    );
  }

  return (
    <ul key={index} className="m-0 list-disc space-y-1 pl-5">
      {block.items.map((item, itemIndex) => (
        <li key={itemIndex}>{renderInlineTokens(item)}</li>
      ))}
    </ul>
  );
}

function renderInlineTokens(tokens: AssistantInlineToken[]): ReactNode[] {
  return tokens.map((token, index) => {
    if (token.type === "bold") {
      return <strong key={index}>{renderInlineTokens(token.children)}</strong>;
    }

    if (token.type === "code") {
      return (
        <code
          key={index}
          className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[0.92em] text-[var(--ink)]"
        >
          {token.text}
        </code>
      );
    }

    return token.text;
  });
}
