import {
  AI_302_DEFAULT_BASE_URL,
  APIMART_DEFAULT_BASE_URL,
  DASHSCOPE_COMPATIBLE_BASE_URL,
  DEEPSEEK_DEFAULT_BASE_URL,
  MINIMAX_DEFAULT_BASE_URL,
  MODELSCOPE_DEFAULT_BASE_URL,
  MOONSHOT_DEFAULT_BASE_URL,
  OPENROUTER_DEFAULT_BASE_URL,
  PROVIDER_ID,
  VOLCENGINE_DEFAULT_BASE_URL,
  ZHIPU_DEFAULT_BASE_URL,
} from "../../../shared/providers.js";

/** VOO Cloud is the built-in credits provider: selecting it signs in, not API key. */
export const VOO_CLOUD_PROVIDER = Object.freeze({
  id: "vooCloud",
  labelKey: "provider.vooCloud",
  logoId: "voo_credits",
  configured: false,
});

/**
 * The DSH model bridge: a Host plugin in the DeepSeek Harness profile serves the
 * profile's own models on loopback as an OpenAI-compatible endpoint, so the
 * editor can use them through the existing custom-provider pipeline.
 */
export const DSH_MODEL_PROVIDER_ID = "deepseek-harness-models";

export const DSH_MODEL_PROVIDER_PRESET = Object.freeze({
  id: DSH_MODEL_PROVIDER_ID,
  customProviderId: "custom:onboarding-deepseek-harness",
  labelKey: "firstRun.provider.deepseekHarnessModels",
  baseUrl: "http://127.0.0.1:4399/v1",
  presetApiKey: "voo-local",
  hintKey: "firstRun.provider.deepseekHarnessHint",
});

/** Branded shortcuts use the existing custom-provider credential/model pipeline. */
export const CLOUD_PROVIDER_PRESETS = Object.freeze([
  // Primary providers shown directly in the main list
  {
    id: PROVIDER_ID.DASHSCOPE,
    customProviderId: "custom:onboarding-dashscope",
    labelKey: "firstRun.provider.dashscope",
    baseUrl: DASHSCOPE_COMPATIBLE_BASE_URL,
  },
  {
    id: PROVIDER_ID.VOLCENGINE,
    customProviderId: "custom:onboarding-volcengine",
    labelKey: "firstRun.provider.volcengine",
    baseUrl: VOLCENGINE_DEFAULT_BASE_URL,
  },
  {
    id: PROVIDER_ID.DEEPSEEK,
    customProviderId: "custom:onboarding-deepseek",
    labelKey: "provider.deepseek.label",
    baseUrl: DEEPSEEK_DEFAULT_BASE_URL,
  },
  {
    id: PROVIDER_ID.OPENAI,
    customProviderId: "custom:onboarding-openai",
    labelKey: "provider.openai.label",
    baseUrl: "https://api.openai.com/v1",
  },
  {
    id: PROVIDER_ID.ANTHROPIC,
    customProviderId: "custom:onboarding-anthropic",
    labelKey: "provider.anthropic.label",
    baseUrl: "https://api.anthropic.com/v1",
  },
  {
    id: PROVIDER_ID.GEMINI,
    customProviderId: "custom:onboarding-gemini",
    labelKey: "provider.gemini.label",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  {
    id: PROVIDER_ID.OPENROUTER,
    customProviderId: "custom:onboarding-openrouter",
    labelKey: "provider.openrouter.label",
    baseUrl: OPENROUTER_DEFAULT_BASE_URL,
  },
  DSH_MODEL_PROVIDER_PRESET,
  // Additional providers tucked inside the expandable "More AI providers" drawer
  {
    id: PROVIDER_ID.ZHIPU,
    customProviderId: "custom:onboarding-zhipu",
    labelKey: "provider.zhipu.label",
    baseUrl: ZHIPU_DEFAULT_BASE_URL,
    secondary: true,
  },
  {
    id: PROVIDER_ID.MOONSHOT,
    customProviderId: "custom:onboarding-moonshot",
    labelKey: "provider.moonshot.label",
    baseUrl: MOONSHOT_DEFAULT_BASE_URL,
    secondary: true,
  },
  {
    id: PROVIDER_ID.MINIMAX,
    customProviderId: "custom:onboarding-minimax",
    labelKey: "provider.minimax.label",
    baseUrl: MINIMAX_DEFAULT_BASE_URL,
    secondary: true,
  },
  {
    id: PROVIDER_ID.XAI,
    customProviderId: "custom:onboarding-xai",
    labelKey: "provider.xai.label",
    baseUrl: "https://api.x.ai/v1",
    secondary: true,
  },
  {
    id: PROVIDER_ID.AI_302,
    customProviderId: "custom:onboarding-302ai",
    labelKey: "provider.302.label",
    baseUrl: `${AI_302_DEFAULT_BASE_URL}/v1`,
    secondary: true,
  },
  {
    id: PROVIDER_ID.APIMART,
    customProviderId: "custom:onboarding-apimart",
    labelKey: "provider.apimart.label",
    baseUrl: APIMART_DEFAULT_BASE_URL,
    secondary: true,
  },
  {
    id: PROVIDER_ID.MODELSCOPE,
    customProviderId: "custom:onboarding-modelscope",
    labelKey: "provider.modelscope.label",
    baseUrl: MODELSCOPE_DEFAULT_BASE_URL,
    secondary: true,
  },
  {
    id: PROVIDER_ID.STEPFUN,
    customProviderId: "custom:onboarding-stepfun",
    labelKey: "provider.stepfun.label",
    baseUrl: "https://api.stepfun.com/v1",
    secondary: true,
  },
  {
    id: PROVIDER_ID.BAIDU,
    customProviderId: "custom:onboarding-baidu",
    labelKey: "provider.baidu.label",
    baseUrl: "https://qianfan.baidubce.com/v2",
    secondary: true,
  },
  {
    id: PROVIDER_ID.QINIU,
    customProviderId: "custom:onboarding-qiniu",
    labelKey: "provider.qiniu.label",
    baseUrl: "https://openai.qiniu.com/v1",
    secondary: true,
  },
  {
    id: PROVIDER_ID.NOVITA,
    customProviderId: "custom:onboarding-novita",
    labelKey: "provider.novita.label",
    baseUrl: "https://api.novita.ai/v3/openai",
    secondary: true,
  },
  {
    id: PROVIDER_ID.YI,
    customProviderId: "custom:onboarding-yi",
    labelKey: "provider.yi.label",
    baseUrl: "https://api.lingyiwanwu.com/v1",
    secondary: true,
  },
]);
