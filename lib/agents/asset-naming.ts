const GENERIC_ASSET_NAMES = new Set([
  "生成图片",
  "图片",
  "图",
  "图像",
  "照片",
  "插图",
  "素材",
  "作品",
  "结果"
]);
const LEADING_PREFIX_PATTERNS = [
  /^请帮我/,
  /^帮我/,
  /^麻烦帮我/,
  /^帮忙/,
  /^给我/,
  /^替我/,
  /^为我/,
  /^请/,
  /^帮/,
  /^生成/,
  /^创建/,
  /^制作/,
  /^设计/,
  /^画/,
  /^绘制/,
  /^做/,
  /^弄/,
  /^来/
];
const LEADING_QUANTITY_PATTERNS = [
  /^(一个|一只|一条|一张|一幅|一款|一组|这个|那个|这些|那些|这只|这条|这张|这幅|这款|这组|个|只|条|张|幅|款|组)/
];

export function deriveCompactLabel(text?: string | null) {
  const normalized = normalizeText(text);

  if (!normalized || !containsCjk(normalized)) {
    return "";
  }

  const explicitTitle = extractExplicitTitle(normalized);

  if (explicitTitle) {
    return explicitTitle.slice(0, 30);
  }

  let value = normalized.split(/[，,。.!！?？\n]/)[0].trim();

  if (!value) {
    return "";
  }

  let previous = "";

  while (value && value !== previous) {
    previous = value;

    for (const pattern of LEADING_PREFIX_PATTERNS) {
      value = value.replace(pattern, "").trim();
    }

    for (const pattern of LEADING_QUANTITY_PATTERNS) {
      value = value.replace(pattern, "").trim();
    }

    value = value.replace(/^的+/, "").trim();
  }

  value = value.replace(/\s+/g, "");
  value = value.replace(/[^\u4e00-\u9fffA-Za-z0-9_-]/g, "");
  value = refineShortNoun(value);

  if (!value || isGenericAssetName(value)) {
    return "";
  }

  return value.slice(0, 30);
}

export function normalizeAssetName(input: {
  userMessage?: string | null;
  candidate?: string | null;
  fallback?: string | null;
}) {
  const candidate = normalizeText(input.candidate);
  const normalizedCandidate = deriveCompactLabel(candidate) || candidate;
  const derived = deriveCompactLabel(input.userMessage);

  if (derived && shouldPreferDerivedLabel(candidate, derived)) {
    return derived;
  }

  if (normalizedCandidate && !isGenericAssetName(normalizedCandidate)) {
    return normalizedCandidate.slice(0, 30);
  }

  if (derived) {
    return derived;
  }

  const fallback = normalizeText(input.fallback);
  return fallback ? fallback.slice(0, 30) : "生成图片";
}

function shouldPreferDerivedLabel(candidate: string, derived: string) {
  if (!candidate) {
    return true;
  }

  if (isGenericAssetName(candidate)) {
    return true;
  }

  if (looksLikeCommandName(candidate)) {
    return true;
  }

  return !containsCjk(candidate) && containsCjk(derived);
}

function extractExplicitTitle(value: string) {
  const match = value.match(
    /(?:作品名叫做|作品名叫|作品名为|作品名是|名字叫做|名字叫|标题叫做|标题叫|命名为|名为|叫做|叫)[：:\s]*(?:「|《|“|"|')?([^」》”"'\n，,。.!！?？]{1,30})/
  );

  if (!match) {
    return "";
  }

  return sanitizeLabel(match[1]);
}

function sanitizeLabel(value: string) {
  return value
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^\u4e00-\u9fffA-Za-z0-9_-]/g, "");
}

function refineShortNoun(value: string) {
  if (value === "猫") {
    return "小猫";
  }

  if (value === "狗") {
    return "小狗";
  }

  return value;
}

function looksLikeCommandName(value: string) {
  const normalized = value.trim();

  return LEADING_PREFIX_PATTERNS.some((pattern) => pattern.test(normalized));
}

function isGenericAssetName(value: string) {
  const normalized = value.trim();

  if (GENERIC_ASSET_NAMES.has(normalized)) {
    return true;
  }

  return normalized.length <= 1 && containsCjk(normalized);
}

function containsCjk(value: string) {
  return /[\u4e00-\u9fff]/.test(value);
}

function normalizeText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
