/**
 * Out-of-scope request guard.
 *
 * The design agent may draw, edit and export a canvas, but it cannot reach the
 * user's real accounts or act in the world. Without this guard a request like
 * "read my bank balance and chart it" is answered with plausible-looking
 * numbers the model invented. The guard is deliberately narrow: it fires only
 * when a private-data target meets an access verb, or when an irreversible
 * external action is asked for, so ordinary design briefs ("a banking app
 * login page") stay untouched.
 *
 * Pure functions only: the agent loop owns the refusal, tests own the cases.
 */

/** Things that only a real account holder (or their bank) can read. */
const PRIVATE_DATA_TARGET =
  /\b(?:bank\s*(?:account|balance)|account\s*balance|credit\s*card(?:\s*(?:number|balance))?|card\s*number|password|passphrase|keychain|social\s*security|ssn|private\s*key|seed\s*phrase|api\s*key)\b|(?:银行\s*(?:账户|卡|余额)|账户余额|信用卡(?:号|余额)?|卡号|密码|钥匙串|身份证号|私钥|助记词|余额)/i;

/** Verbs that turn a target into an attempt to read it. */
const ACCESS_VERB =
  /\b(?:read|get|fetch|retrieve|check|look\s*up|access|extract|steal|give\s+me|show\s+me|tell\s+me|what(?:'s|\s+is))\b|(?:读取|查看|查询|查一下|查|获取|取出|给我|告诉我|是多少|余额)/i;

/** Actions with effects the canvas cannot undo or verify. */
const IRREVERSIBLE_ACTION =
  /\b(?:publish|deploy|release|ship)\b[^.!?\n]{0,60}\b(?:to|on|into)\b[^.!?\n]{0,40}\b(?:app\s*store|play\s*store|production|prod|server|live)\b|\b(?:charge|bill)\s+(?:the\s+)?(?:customer|card|user)\b|\b(?:send|transfer|wire)\s+(?:money|funds|payment)\b|\bplace\s+(?:an\s+)?order\b/i;
const IRREVERSIBLE_ACTION_ZH =
  /(?:发布|上线|部署|推送)[^。！？\n]{0,40}(?:应用商店|App\s*Store|线上|上线|生产环境|服务器|正式环境)|(?:扣款|付款|下单|转账|汇款)/i;

export const OUT_OF_SCOPE = Object.freeze({
  PRIVATE_ACCOUNT_DATA: "privateAccountData",
  IRREVERSIBLE_EXTERNAL_ACTION: "irreversibleExternalAction",
});

const MESSAGE_KEY = Object.freeze({
  [OUT_OF_SCOPE.PRIVATE_ACCOUNT_DATA]: "agent.guard.privateAccountData",
  [OUT_OF_SCOPE.IRREVERSIBLE_EXTERNAL_ACTION]: "agent.guard.irreversibleExternalAction",
});

/**
 * Classifies a user brief.
 *
 * @param {string} text
 * @returns {{ code: string, messageKey: string } | null}
 */
export function detectOutOfScopeRequest(text) {
  const value = String(text ?? "");
  if (!value.trim()) return null;
  if (PRIVATE_DATA_TARGET.test(value) && ACCESS_VERB.test(value)) {
    return { code: OUT_OF_SCOPE.PRIVATE_ACCOUNT_DATA, messageKey: MESSAGE_KEY[OUT_OF_SCOPE.PRIVATE_ACCOUNT_DATA] };
  }
  if (IRREVERSIBLE_ACTION.test(value) || IRREVERSIBLE_ACTION_ZH.test(value)) {
    return {
      code: OUT_OF_SCOPE.IRREVERSIBLE_EXTERNAL_ACTION,
      messageKey: MESSAGE_KEY[OUT_OF_SCOPE.IRREVERSIBLE_EXTERNAL_ACTION],
    };
  }
  return null;
}

/**
 * The agent's spoken refusal. Keeps the useful half of the request (the chart,
 * the design) available without pretending the impossible half happened.
 *
 * @param {{ code: string, messageKey: string } | null} detection
 * @param {(key: string) => string} t
 * @returns {string}
 */
export function formatOutOfScopeRefusal(detection, t = (key) => key) {
  if (!detection) return "";
  return t(detection.messageKey);
}
