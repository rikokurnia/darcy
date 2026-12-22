// Dynamic real-time model brand & SVG logo resolver using official icons in /models/*.svg.
// Maps any live model ID, display name, or owner returned by BlockRun, Venice AI, LibertAI, or OpenRouter.

export interface ModelBrandMeta {
  family: string;
  logo: string;
}

const RULES: Array<{ test: RegExp; family: string; logo: string }> = [
  { test: /\b(gpt|o1|o3|o4|openai|chatgpt)\b/i, family: "OpenAI", logo: "/models/openai.svg" },
  { test: /\b(claude|anthropic)\b/i, family: "Anthropic", logo: "/models/claude-color.svg" },
  { test: /\b(gemini)\b/i, family: "Google Gemini", logo: "/models/gemini-color.svg" },
  { test: /\b(gemma|google|deepmind|lyria|veo|imagen)\b/i, family: "Google", logo: "/models/google-color.svg" },
  { test: /\b(llama|meta-llama|meta)\b/i, family: "Meta", logo: "/models/meta-color.svg" },
  { test: /\b(deepseek)\b/i, family: "DeepSeek", logo: "/models/deepseek-color.svg" },
  { test: /\b(qwen|qwq|alibaba|tongyi|wan)\b/i, family: "Qwen", logo: "/models/qwen-color.svg" },
  { test: /\b(mistral|mixtral|codestral|pixtral|devstral|ministral)\b/i, family: "Mistral", logo: "/models/mistral-color.svg" },
  { test: /\b(grok|x-ai|xai)\b/i, family: "xAI", logo: "/models/grok.svg" },
  { test: /\b(kimi|moonshot)\b/i, family: "Moonshot", logo: "/models/kimi-color.svg" },
  { test: /\b(glm|z-ai|zai|zhipu|chatglm)\b/i, family: "Z.ai", logo: "/models/zhipu-color.svg" },
  { test: /\b(nemotron|nvidia)\b/i, family: "NVIDIA", logo: "/models/nvidia-color.svg" },
  { test: /\b(minimax|abab)\b/i, family: "MiniMax", logo: "/models/minimax-color.svg" },
  { test: /\b(stepfun|step-)\b/i, family: "StepFun", logo: "/models/stepfun-color.svg" },
  { test: /\b(hunyuan|tencent)\b/i, family: "Tencent", logo: "/models/hunyuan-color.svg" },
  { test: /\b(doubao|seed|bytedance)\b/i, family: "ByteDance", logo: "/models/bytedance-color.svg" },
  { test: /\b(command|cohere|aya)\b/i, family: "Cohere", logo: "/models/cohere-color.svg" },
  { test: /\b(sonar|perplexity)\b/i, family: "Perplexity", logo: "/models/perplexity-color.svg" },
  { test: /\b(phi-|microsoft|wizardlm)\b/i, family: "Microsoft", logo: "/models/microsoft-color.svg" },
  { test: /\b(granite|ibm)\b/i, family: "IBM", logo: "/models/ibm.svg" },
  { test: /\b(nova|amazon)\b/i, family: "Amazon", logo: "/models/nova-color.svg" },
  { test: /\b(cloudflare)\b/i, family: "Cloudflare", logo: "/models/cloudflare-color.svg" },
  { test: /\b(elevenlabs|eleven)\b/i, family: "ElevenLabs", logo: "/models/elevenlabs.svg" },
  { test: /\b(lfm|liquid)\b/i, family: "Liquid", logo: "/models/liquid.svg" },
  { test: /\b(hermes|nous)\b/i, family: "Nous Research", logo: "/models/nousresearch.svg" },
  { test: /\b(olmo|allenai|ai2|molmo)\b/i, family: "AI2", logo: "/models/ai2-color.svg" },
  { test: /\b(arcee|trinity)\b/i, family: "Arcee", logo: "/models/arcee-color.svg" },
  { test: /\b(mercury|inception)\b/i, family: "Inception", logo: "/models/inception.svg" },
  { test: /\b(poolside|laguna)\b/i, family: "Poolside", logo: "/models/poolside-color.svg" },
  { test: /\b(venice)\b/i, family: "Venice", logo: "/marks/venice.png" },
];

export function resolveModelBrand(
  modelId: string,
  modelName?: string,
  ownedBy?: string,
): ModelBrandMeta {
  const haystack = `${modelId || ""} ${modelName || ""} ${ownedBy || ""}`;
  for (const rule of RULES) {
    if (rule.test.test(haystack)) {
      return { family: rule.family, logo: rule.logo };
    }
  }
  return { family: ownedBy || "Open Weight", logo: "/models/huggingface-color.svg" };
}

export const PROVIDER_LOGOS: Record<string, string> = {
  BlockRun: "/marks/blockrun.png",
  "Venice AI": "/marks/venice.png",
  LibertAI: "/marks/libertai.ico",
  OpenRouter: "/models/openrouter.svg",
};

export const CHAIN_LOGOS: Record<string, string> = {
  Stellar: "/marks/XLM.svg",
  Solana: "/marks/SOL.svg",
  Arbitrum: "/marks/arbitrum-one.svg",
  Polygon: "/marks/polygon.svg",
};
