import { getStoredCustomProviders } from '../../shared/custom_providers.js';
import {
  AI_302_DEFAULT_BASE_URL,
  APIMART_DEFAULT_BASE_URL,
  DASHSCOPE_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_BASE_URL,
  MINIMAX_DEFAULT_BASE_URL,
  MODELSCOPE_DEFAULT_BASE_URL,
  MOONSHOT_DEFAULT_BASE_URL,
  OPENROUTER_DEFAULT_BASE_URL,
  PROVIDER_ID,
  VOLCENGINE_DEFAULT_BASE_URL,
  ZHIPU_DEFAULT_BASE_URL,
} from '../../shared/providers.js';
import { credentialArea } from '../../shared/providers/credential_store.js';
import { getRegisteredProviderConfig } from '../../shared/providers/provider_registry.js';
import { getSetting } from '../../shared/settings.js';
import { resolveLocalEngineChatConfig } from '../../shared/voo_engine_client.js';
import {
  creditsApiBase,
  readBrowserAuthToken,
} from '../../shared/providers/provider_credentials.js';
import { isGoogleModel } from '../../shared/providers/provider_google_adapter.js';
import { isArkModel } from '../../shared/providers/provider_ark_adapter.js';
import { DASHSCOPE_LATEST_CLOUD_TEXT_MODELS, isDashScopeModel } from '../../shared/providers/provider_dashscope_adapter.js';
import { CORECODE_CLOUD_MODELS, OPENAI_RESPONSES_CLOUD_MODELS, SUBQ_CLOUD_MODEL_ID } from '../../shared/cloud_models_catalog.js';
import { VOO_TRIAL_MODEL_ID } from '../components/onboarding/account_defaults.js';
import { AGENT_SETTING } from './agent-settings.js';
import { isCliAgentModel, streamCliStep } from './cli_agent_step.js';
import { streamChatTurn } from './chat_stream.js';
import { streamGoogleVertexChatTurn } from './google_vertex_chat_stream.js';

export { customModelGroups } from './custom-model-groups.js';

const BUILTIN_DEFAULT_BASE_URLS = {
  [PROVIDER_ID.DEEPSEEK]: DEEPSEEK_DEFAULT_BASE_URL,
  [PROVIDER_ID.DASHSCOPE]: DASHSCOPE_DEFAULT_BASE_URL,
  [PROVIDER_ID.AI_302]: AI_302_DEFAULT_BASE_URL,
  [PROVIDER_ID.OPENROUTER]: OPENROUTER_DEFAULT_BASE_URL,
  [PROVIDER_ID.VOLCENGINE]: VOLCENGINE_DEFAULT_BASE_URL,
  [PROVIDER_ID.ZHIPU]: ZHIPU_DEFAULT_BASE_URL,
  [PROVIDER_ID.MINIMAX]: MINIMAX_DEFAULT_BASE_URL,
  [PROVIDER_ID.MOONSHOT]: MOONSHOT_DEFAULT_BASE_URL,
  [PROVIDER_ID.MODELSCOPE]: MODELSCOPE_DEFAULT_BASE_URL,
  [PROVIDER_ID.APIMART]: APIMART_DEFAULT_BASE_URL,
  [PROVIDER_ID.OPENAI]: 'https://api.openai.com/v1',
  [PROVIDER_ID.ANTHROPIC]: 'https://api.anthropic.com/v1',
  [PROVIDER_ID.GEMINI]: 'https://generativelanguage.googleapis.com/v1beta/openai',
  [PROVIDER_ID.XAI]: 'https://api.x.ai/v1',
  [PROVIDER_ID.NOVITA]: 'https://api.novita.ai/v3/openai',
  [PROVIDER_ID.BAIDU]: 'https://qianfan.baidubce.com/v2',
  [PROVIDER_ID.QINIU]: 'https://openai.qiniu.com/v1',
  [PROVIDER_ID.STEPFUN]: 'https://api.stepfun.com/v1',
  [PROVIDER_ID.YI]: 'https://api.lingyiwanwu.com/v1',
};

function isCustomProviderId(providerId) {
  return (
    typeof providerId === 'string' &&
    (providerId.startsWith('custom:') || providerId.startsWith('custom_'))
  );
}

/**
 * Parse API-backed model selections from either:
 * - `api:<encodedProviderId>:<encodedModelId>` (customModelGroups / Agent panel)
 * - `<providerId>::<modelId>` (Settings AgentPrimaryModelPicker, e.g. `deepseek::deepseek-flash`)
 */
export function parseProviderModelSelection(selected) {
  if (!selected || typeof selected !== 'string') return null;
  if (selected.startsWith('api:')) {
    const [, encodedProvider, ...rest] = selected.split(':');
    const encodedModel = rest.join(':');
    if (!encodedProvider || !encodedModel) return null;
    return {
      providerId: decodeURIComponent(encodedProvider),
      modelId: decodeURIComponent(encodedModel),
    };
  }
  const sep = selected.indexOf('::');
  if (sep > 0) {
    const providerId = selected.slice(0, sep);
    const modelId = selected.slice(sep + 2);
    if (providerId && modelId) return { providerId, modelId };
  }
  return null;
}

function normalizeChatBaseUrl(providerId, baseUrl) {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (
    providerId === PROVIDER_ID.DASHSCOPE &&
    !/\/compatible-mode\/v1$/i.test(trimmed) &&
    !/\/v1$/i.test(trimmed)
  ) {
    return `${trimmed}/compatible-mode/v1`;
  }
  if (providerId === PROVIDER_ID.AI_302 && !/\/v1$/i.test(trimmed)) {
    return `${trimmed}/v1`;
  }
  return trimmed;
}

export async function resolveAgentProvider(selected, providers = getStoredCustomProviders()) {
  if (isCliAgentModel(selected)) return { streamStep: streamCliStep, config: { model: selected } };
  const parsed = parseProviderModelSelection(selected);
  if (!parsed) {
    return {
      streamStep: streamChatTurn,
      config: {
        model: selected,
        apiKey: getSetting(AGENT_SETTING.API_KEY),
        baseUrl: getSetting(AGENT_SETTING.BASE_URL),
      },
    };
  }
  const { providerId, modelId } = parsed;
  if (providerId === PROVIDER_ID.LOCAL || providerId === 'local') {
    const localConfig = await resolveLocalEngineChatConfig(modelId);
    return {
      streamStep: streamChatTurn,
      config: localConfig,
    };
  }
  if (providerId === PROVIDER_ID.CREDITS || providerId === 'voo-cloud') {
    const token = readBrowserAuthToken();
    if (modelId === VOO_TRIAL_MODEL_ID) {
      return {
        streamStep: streamChatTurn,
        config: {
          apiKey: token || 'voo-trial',
          baseUrl: creditsApiBase('opencode'),
          model: VOO_TRIAL_MODEL_ID,
        },
      };
    }
    if (!token) {
      throw Object.assign(new Error('notSignedIn'), { code: 'notSignedIn' });
    }
    if (isGoogleModel(modelId)) {
      return {
        streamStep: streamGoogleVertexChatTurn,
        config: {
          apiKey: token,
          baseUrl: creditsApiBase('google'),
          model: modelId,
        },
      };
    }
    const lower = String(modelId || '').toLowerCase();
    let baseUrl = `${creditsApiBase('302')}/v1`;
    let protocol;
    if (modelId === SUBQ_CLOUD_MODEL_ID) {
      baseUrl = `${creditsApiBase('subq')}/v1`;
    } else if (CORECODE_CLOUD_MODELS.has(modelId)) {
      baseUrl = `${creditsApiBase('corecode')}/v1`;
    } else if (OPENAI_RESPONSES_CLOUD_MODELS.has(modelId)) {
      baseUrl = `${creditsApiBase('openai')}/v1`;
      protocol = 'openai-responses';
    } else if (DASHSCOPE_LATEST_CLOUD_TEXT_MODELS.includes(lower)) {
      baseUrl = `${creditsApiBase('dashscope')}/compatible-mode/v1`;
    } else if (lower.startsWith('deepseek-')) {
      baseUrl = creditsApiBase('deepseek');
    } else if (
      lower.startsWith('gpt-') ||
      lower.startsWith('o1') ||
      lower.startsWith('o3') ||
      lower.startsWith('o4')
    ) {
      baseUrl = `${creditsApiBase('openai')}/v1`;
    } else if (isDashScopeModel(modelId)) {
      baseUrl = `${creditsApiBase('dashscope')}/compatible-mode/v1`;
    } else if (isArkModel(modelId)) {
      baseUrl = `${creditsApiBase('ark')}/api/v3`;
    }
    return {
      streamStep: streamChatTurn,
      config: {
        apiKey: token,
        baseUrl,
        model: modelId,
        ...(protocol ? { protocol } : {}),
      },
    };
  }
  const customProvider = providers.find((p) => p.id === providerId) ?? null;
  if (isCustomProviderId(providerId) && !customProvider) {
    throw Object.assign(new Error('agentNotConfigured'), { code: 'agentNotConfigured' });
  }
  for (const area of ['session', 'local']) {
    const key = `ciw.provider.${providerId}.${area}`;
    const saved = await credentialArea(area)?.get(key);
    if (saved?.[key]?.apiKey) {
      let baseUrl = saved[key].baseUrl || customProvider?.defaultBaseUrl || '';
      if (!baseUrl) {
        const registered = await getRegisteredProviderConfig({ providerId });
        baseUrl = registered?.baseUrl || BUILTIN_DEFAULT_BASE_URLS[providerId] || '';
      }
      baseUrl = normalizeChatBaseUrl(providerId, baseUrl);
      if (baseUrl) {
        return {
          streamStep: streamChatTurn,
          config: { ...saved[key], baseUrl, model: modelId },
        };
      }
    }
  }
  throw Object.assign(new Error('agentNotConfigured'), { code: 'agentNotConfigured' });
}
