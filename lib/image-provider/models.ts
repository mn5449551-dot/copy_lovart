export const IMAGE_MODELS = {
  "gpt-image-2-vip": {
    id: "gpt-image-2-vip",
    label: "GPT Image 2 VIP",
    provider: "laozhang",
    endpoint: "images.generations",
    editEndpoint: "images.edits",
    defaultSize: "2048x2048",
    sizes: ["1024x1024", "1536x1024", "1024x1536", "2048x2048"],
    estimatedSeconds: 120,
    referenceImageLimit: 1,
    enabled: true
  },
  "gpt-image-1.5": {
    id: "gpt-image-1.5",
    label: "GPT Image 1.5",
    provider: "laozhang",
    endpoint: "images.generations",
    editEndpoint: "images.edits",
    defaultSize: "1024x1024",
    estimatedSeconds: 120,
    referenceImageLimit: 1,
    enabled: false
  },
  "seedream-5-0-260128": {
    id: "seedream-5-0-260128",
    label: "Seedream 5",
    provider: "laozhang",
    endpoint: "images.generations",
    defaultSize: "2K",
    estimatedSeconds: 90,
    referenceImageLimit: 10,
    enabled: false
  },
  "gemini-3-pro-image-preview": {
    id: "gemini-3-pro-image-preview",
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

export type ImageModelId = keyof typeof IMAGE_MODELS;
export type ImageModelConfig = (typeof IMAGE_MODELS)[ImageModelId];

export function getEnabledImageModels() {
  return Object.values(IMAGE_MODELS).filter((model) => model.enabled);
}

export function getDefaultImageModel() {
  return IMAGE_MODELS["gpt-image-2-vip"];
}

export function isEnabledImageModel(modelId: string) {
  const model = IMAGE_MODELS[modelId as ImageModelId];
  return Boolean(model && model.enabled);
}

export function assertEnabledImageModel(modelId: string) {
  const model = IMAGE_MODELS[modelId as ImageModelId];

  if (!model || !model.enabled) {
    throw new Error("image_model_disabled");
  }

  return model;
}
