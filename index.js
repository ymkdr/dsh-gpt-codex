// Host plugin: Codex-style execution contract + runtime GPT-6.3 compatibility.
// The prompt section follows the current step's modelSelection. The runtime
// compatibility patch enriches the existing s-api/gpt-6.3-astra pi-ai model
// object only in memory; it never edits profile configuration.
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LOG = join(tmpdir(), 'dsh-gpt-codex-runtime.log');
function log(message) {
  try { appendFileSync(LOG, new Date().toISOString() + ' ' + String(message).replace(/\s+/g, ' ').slice(0, 1000) + '\n'); } catch {}
}

const GPT_MODELS = /^gpt-/i;
const GPT_PROVIDERS = new Set(['s-api-codex', 'openai', 'openai-codex']);
const COUPLED_PROVIDER = 's-api';
const COUPLED_MODEL = 'gpt-6.3-astra';
// pi-ai accepts these fields on its Model object, but dsh-llm-pi-ai 0.3.0-rc.5
// does not expose them through its config schema. They are added in memory to
// the already constructed model for the selected s-api/gpt-6.3-astra only.
const EXTRA_COMPAT = Object.freeze({
  supportsMidConvoSystemMessages: true,
  supportsAdditionalTools: true,
  supportsToolSearch: true,
  supportsMidConvoEffort: true,
});

const CODEX_CONTRACT = [
  'You are a Codex-style coding agent.',
  '',
  "Treat the user's request as a software change unless it is explicitly a question.",
  'Work directly in the workspace. Inspect the relevant files and the repository guidance before editing; do not guess APIs, file contents, or test results.',
  'Make the smallest coherent change and avoid touching unrelated files. Prefer apply_patch for edits.',
  'For multi-step work, keep a short, current task list with one item in progress.',
  'After editing, run the most relevant focused checks and report exactly what you ran; if a check could not be run, say so.',
  'Keep progress updates brief. In the final answer, state what changed, where, and how it was verified.',
  'Ask the user only when a decision truly belongs to them; resolve discoverable facts by inspection.',
].join('\n');

function isGptSelection(selection) {
  if (!selection || typeof selection.provider !== 'string' || typeof selection.model !== 'string') return false;
  if (GPT_PROVIDERS.has(selection.provider)) return true;
  return selection.provider === 's-api' && GPT_MODELS.test(selection.model);
}

function patchRuntime(llm, reason) {
  const adapters = llm && llm.adapters;
  if (!adapters || typeof adapters.values !== 'function') return 0;
  const seen = new Set();
  let patched = 0;
  for (const registry of adapters.values()) {
    const adapter = registry && registry.adapter;
    if (!adapter || seen.has(adapter)) continue;
    seen.add(adapter);
    const config = adapter.config;
    if (!config || typeof config.profiles !== 'function') continue;
    let profiles;
    try { profiles = config.profiles(); } catch { continue; }
    if (!profiles) continue;
    let profile;
    if (typeof profiles.get === 'function') profile = profiles.get(COUPLED_PROVIDER);
    if (!profile && typeof profiles.forEach === 'function') {
      profiles.forEach((value, key) => { if (key === COUPLED_PROVIDER) profile = value; });
    }
    const provider = profile && profile.piProvider;
    if (!provider || typeof provider.getModels !== 'function') continue;
    let models;
    try { models = provider.getModels(); } catch { continue; }
    for (const model of models || []) {
      if (!model || model.id !== COUPLED_MODEL) continue;
      const compat = model.compat && typeof model.compat === 'object' ? model.compat : {};
      if (Object.keys(EXTRA_COMPAT).every((key) => compat[key] === EXTRA_COMPAT[key])) continue;
      model.compat = Object.assign({}, compat, EXTRA_COMPAT);
      if ('snapshot' in adapter) adapter.snapshot = undefined;
      patched++;
      log('patched ' + COUPLED_PROVIDER + '/' + COUPLED_MODEL + ' via ' + (reason || 'unknown') + ' ' + JSON.stringify(EXTRA_COMPAT));
    }
  }
  return patched;
}

export function apply(ctx) {
  const systemPrompt = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined;
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    systemPrompt.section({
      name: 'gpt-codex-contract',
      order: 9470,
      interpolate: false,
      text: (context) => isGptSelection(context && context.modelSelection) ? CODEX_CONTRACT : '',
    });
  }

  // Ensure the selected GPT-6.3 model carries the Codex-style Responses features
  // even if the adapter was registered before this plugin mounted.
  let attempts = 0;
  let timer;
  const attempt = (reason) => {
    let changed = 0;
    try { changed = patchRuntime(ctx.get('llm'), reason); } catch (error) { log('patch error: ' + (error && error.message)); }
    return changed;
  };
  if (!attempt('apply')) {
    timer = setInterval(() => {
      attempts++;
      if (attempt('retry-' + attempts) || attempts >= 20) clearInterval(timer);
    }, 500);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  // Re-apply before each matching stream: a config reload can replace the
  // provider object, and this keeps the in-memory patch effective.
  ctx.on('llm/stream', (options, next) => {
    try {
      if (options && options.provider === COUPLED_PROVIDER && options.model === COUPLED_MODEL) attempt('llm/stream');
    } catch (error) { log('stream hook error: ' + (error && error.message)); }
    return next();
  });
}