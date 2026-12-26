/**
 * 1:1 synced with tg-agy-bridge/src/models.mjs
 * v2.1: Pinned top-3 shortcuts + 2-level menu (Family -> Effort/Tier) for progressive disclosure.
 */
export const PINNED_ALIASES = ['orchestrator', 'fast', 'pro high'];

export const MODEL_FAMILIES = [
  { id: 'gemini', label: 'Gemini', subtitle: '8 款・輕量到最強', pool: 'gemini' },
  { id: 'claude', label: 'Claude', subtitle: '4 款・Sonnet / Opus', pool: 'claude' },
  { id: 'orchestrator', label: 'Orchestrator', subtitle: '2 款・雙模分工', pool: 'gemini' },
];

export const MODEL_CATALOG = [
  { alias: 'lite', id: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)', pool: 'gemini', family: 'gemini', subGroup: '快速系列（Hydrogen / Helium）', effort: '極速低思考', zhRole: '極速省額度', shortLabel: '極速省', note: '最快最省', pinned: false },
  { alias: 'fast', id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)', pool: 'gemini', family: 'gemini', subGroup: '快速系列（Hydrogen / Helium）', effort: '中思考・主力', zhRole: '快速主力', shortLabel: '快速主力', note: '日常回應快', pinned: true },
  { alias: 'fast high', id: 'gemini-helium-high', label: 'Gemini Helium (High)', pool: 'gemini', family: 'gemini', subGroup: '快速系列（Hydrogen / Helium）', effort: '高思考', zhRole: '快速高思考', shortLabel: '快速高推', note: '速度與深度兼顧', pinned: false },
  { alias: 'fast max', id: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)', pool: 'gemini', family: 'gemini', subGroup: '快速系列（Hydrogen / Helium）', effort: '特高思考', zhRole: '快速特高思考', shortLabel: '快速特高', note: '高速深推', pinned: false },
  { alias: 'pro low', id: 'gemini-4-neon-low', label: 'Gemini Neon (Low)', pool: 'gemini', family: 'gemini', subGroup: '旗艦系列（Neon）', effort: '低思考', zhRole: '旗艦輕思考', shortLabel: '旗艦輕推', note: '旗艦低延遲', pinned: false },
  { alias: 'pro med', id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)', pool: 'gemini', family: 'gemini', subGroup: '旗艦系列（Neon）', effort: '中思考・平衡', zhRole: '旗艦平衡', shortLabel: '旗艦平衡', note: '旗艦日常主力', pinned: false },
  { alias: 'pro high', id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', pool: 'gemini', family: 'gemini', subGroup: '旗艦系列（Neon）', effort: '高思考・高推理', zhRole: '旗艦高推理', shortLabel: '旗艦高推', note: '複雜架構首選', pinned: true },
  { alias: 'pro max', id: 'gemini-4-neon-xhigh', label: 'Gemini Neon (XHigh)', pool: 'gemini', family: 'gemini', subGroup: '旗艦系列（Neon）', effort: '特高思考・最強', zhRole: '旗艦最強推理', shortLabel: '旗艦最強', note: '極難題專用', pinned: false },
  { alias: 'orchestrator', id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', pool: 'gemini', family: 'orchestrator', subGroup: '雙模型分工', effort: 'Neon 規劃＋執行', zhRole: '雙模型分工', shortLabel: '雙模分工', note: 'Neon 雙模分工', pinned: true },
  { alias: 'orchestrator carbon', id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)', pool: 'gemini', family: 'orchestrator', subGroup: '雙模型分工', effort: 'Carbon 規劃＋執行', zhRole: '雙模型 Carbon', shortLabel: 'Carbon 分工', note: 'Carbon 雙模分工', pinned: false },
  { alias: 'sonnet', id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Med)', pool: 'claude', family: 'claude', subGroup: 'Claude Sonnet 5.5', effort: '中思考・快速主力', zhRole: 'Claude 主力', shortLabel: 'Sonnet', note: '快速寫碼分析', pinned: false },
  { alias: 'sonnet high', id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)', pool: 'claude', family: 'claude', subGroup: 'Claude Sonnet 5.5', effort: '高思考', zhRole: 'Claude 高思考', shortLabel: 'Sonnet 高', note: 'Sonnet 深度分析', pinned: false },
  { alias: 'opus', id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Med)', pool: 'claude', family: 'claude', subGroup: 'Claude Opus 5.5', effort: '中思考・旗艦', zhRole: 'Claude 旗艦', shortLabel: 'Opus', note: '長文與設計', pinned: false },
  { alias: 'opus high', id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)', pool: 'claude', family: 'claude', subGroup: 'Claude Opus 5.5', effort: '高思考・頂級旗艦', zhRole: 'Claude 頂級旗艦', shortLabel: 'Opus 高', note: 'Claude 最強推理', pinned: false },
];

export const QUICK_COMMANDS = [
  { cmd: '/ping', label: '實測在線', desc: '零額度確認電腦存活與目前模型', tone: 'neutral' },
  { cmd: '/usage', label: '查最新額度', desc: '零額度查詢雙池即時剩餘比例', tone: 'neutral' },
  { cmd: '/status', label: '看忙碌狀態', desc: '確認目前閒置或正在執行哪一單', tone: 'neutral' },
  { cmd: '/sessions', label: '查續聊清單', desc: '列出最近可接續對話的任務編號', tone: 'neutral' },
  { cmd: '/reset', label: '中止並解鎖', desc: '任務卡住時強制停止行程並解鎖', tone: 'danger' },
];

export function sanitizeBotUsername(raw) {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
}

export function formatBotCommand(command, botUsername = '', argument = '') {
  const cleanCmd = String(command || '').trim();
  const bot = sanitizeBotUsername(botUsername);
  const arg = String(argument || '').trim();
  const base = bot ? `${cleanCmd}@${bot}` : cleanCmd;
  return arg ? `${base} ${arg}` : base;
}

export function findCatalogModel(aliasOrId) {
  const q = String(aliasOrId || '').trim().toLowerCase();
  if (!q) return null;
  return (
    MODEL_CATALOG.find((m) => m.alias === q || m.id.toLowerCase() === q) || null
  );
}
