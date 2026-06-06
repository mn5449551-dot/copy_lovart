import { assertEnabledImageModel, type ImageModelConfig, type ImageModelId } from "./models";

const GEMINI_ASPECT_RATIOS = [
  "21:9",
  "16:9",
  "4:3",
  "3:2",
  "1:1",
  "9:16",
  "3:4",
  "2:3",
  "5:4",
  "4:5"
];
const GEMINI_IMAGE_SIZES = ["1K", "2K", "4K"];

export type ReferenceImageInput = {
  signedUrl: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
};

export type SuggestedImageParams = {
  size?: unknown;
  aspectRatio?: unknown;
  imageSize?: unknown;
  quality?: unknown;
};

export type BuildImageProviderRequestInput = {
  model: ImageModelId;
  prompt: string;
  referenceImages: ReferenceImageInput[];
  suggestedParams?: SuggestedImageParams;
};

export function buildImageProviderRequest(input: BuildImageProviderRequestInput) {
  const model = assertEnabledImageModel(input.model);
  const references = input.referenceImages.slice(0, model.referenceImageLimit);

  if (model.id === "gemini-3-pro-image-preview") {
    return buildGeminiNativeRequest(input, references);
  }

  return buildImagesApiRequest(input, references, model);
}

function buildImagesApiRequest(
  input: BuildImageProviderRequestInput,
  references: ReferenceImageInput[],
  model: ImageModelConfig
) {
  const endpoint = references.length > 0 ? "images.edits" : "images.generations";
  // Validate/default the size against THIS model's config instead of a single
  // hardcoded gpt-image-2 list, so other laozhang models (e.g. seedream "2K")
  // don't have a valid size silently rewritten to 2048x2048.
  const defaultSize = "defaultSize" in model ? model.defaultSize : "2048x2048";
  const allowedSizes = "sizes" in model ? model.sizes : [defaultSize];

  return {
    provider: "laozhang" as const,
    endpoint,
    urlPath: endpoint === "images.edits" ? "/images/edits" : "/images/generations",
    references,
    body: {
      model: input.model,
      prompt: input.prompt,
      size: allowedString(input.suggestedParams?.size, allowedSizes, defaultSize),
      n: 1,
      stream: false
    }
  };
}

function buildGeminiNativeRequest(
  input: BuildImageProviderRequestInput,
  references: ReferenceImageInput[]
) {
  return {
    provider: "laozhang-gemini-native" as const,
    endpoint: "generateContent" as const,
    urlPath: "/models/gemini-3-pro-image-preview:generateContent",
    references,
    body: {
      contents: [
        {
          parts: [
            { text: input.prompt },
            ...references.map((reference) => ({
              fileData: {
                fileUri: reference.signedUrl,
                mimeType: reference.mimeType
              }
            }))
          ]
        }
      ],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: {
          aspectRatio: allowedString(
            input.suggestedParams?.aspectRatio,
            GEMINI_ASPECT_RATIOS,
            "1:1"
          ),
          imageSize: allowedString(
            input.suggestedParams?.imageSize,
            GEMINI_IMAGE_SIZES,
            "2K"
          )
        }
      }
    }
  };
}

function allowedString(value: unknown, allowed: readonly string[], fallback: string) {
  return typeof value === "string" && allowed.includes(value) ? value : fallback;
}
