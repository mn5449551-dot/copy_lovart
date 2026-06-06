import {
  generateImageWithProvider,
  ImageProviderError,
  type ImageProviderConfig
} from "./provider";
import type { BuildImageProviderRequestInput } from "./request-mapping";

export function createEnvImageGenerator(fetcher?: ImageProviderConfig["fetcher"]) {
  return async (input: BuildImageProviderRequestInput) => {
    const apiKey = process.env.LAOZHANG_API_KEY;
    const baseUrl = process.env.LAOZHANG_BASE_URL;
    const geminiBaseUrl = process.env.LAOZHANG_GEMINI_BASE_URL;

    if (!apiKey || !baseUrl || !geminiBaseUrl) {
      throw new ImageProviderError(
        "provider_unconfigured",
        "Image provider is not configured",
        false
      );
    }

    return generateImageWithProvider(
      {
        apiKey,
        baseUrl,
        geminiBaseUrl,
        fetcher
      },
      input
    );
  };
}
