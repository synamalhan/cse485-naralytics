/**
 * Maps natural-language answers to the 31-length trait vector via LLM.
 * When OPENAI_API_KEY is not set, the caller should use keyword fallback.
 */

import OpenAI from 'openai';
import { config } from '../config';

const TRAIT_DEFINITIONS = [
  { i: 0, name: 'Industriousness/Diligence', desc: 'Works hard, follows through with plans' },
  { i: 1, name: 'Orderliness/Organization', desc: 'Organized, detail-oriented, likes schedules' },
  { i: 2, name: 'Enthusiasm/Liveliness', desc: 'Easy to know, makes friends easily, likes people' },
  { i: 3, name: 'Assertiveness/Social Boldness', desc: 'Expresses opinions, takes the lead' },
  { i: 4, name: 'Compassion/Forgiveness', desc: 'Forgiving, accepts others, concerned with others' },
  { i: 5, name: 'Politeness/Flexibility', desc: 'Respects others, easy to reason with' },
  { i: 6, name: 'Volatility/Emotional stability', desc: 'Gets frustrated, loses temper under stress' },
  { i: 7, name: 'Withdrawal/Anxiety', desc: 'Worried, anxious, easily discouraged' },
  { i: 8, name: 'Intellect/Inquisitiveness', desc: 'Learns constantly, likes abstract ideas' },
  { i: 9, name: 'Creativity/Unconventionality', desc: 'Creative imagination, unconventional' },
  { i: 10, name: 'Fairness/Equity', desc: 'Honest, follows rules, does not take advantage' },
  { i: 11, name: 'Sincerity/Authenticity', desc: 'Does not use flattery or pretend' },
  { i: 12, name: 'Freedom Thought', desc: 'Wants to think for themselves' },
  { i: 13, name: 'Freedom Action', desc: 'Wants to make their own decisions' },
  { i: 14, name: 'Stimulation', desc: 'Wants new experiences, excitement' },
  { i: 15, name: 'Hedonism', desc: 'Wants a good time, comfort, enjoyment' },
  { i: 16, name: 'Achievement', desc: 'Wants to be successful, capable' },
  { i: 17, name: 'Dominance', desc: 'Wants authority, influence, others to follow' },
  { i: 18, name: 'Resources', desc: 'Wants wealth, high social status' },
  { i: 19, name: 'Face', desc: 'Wants good reputation, avoid embarrassment' },
  { i: 20, name: 'Personal Security', desc: 'Wants to feel safe, avoid danger' },
  { i: 21, name: 'Societal Security', desc: 'Wants societal stability, nation protected' },
  { i: 22, name: 'Tradition', desc: 'Wants to follow traditions, religion, culture' },
  { i: 23, name: 'Conformity Rules', desc: 'Wants to obey rules and authority' },
  { i: 24, name: 'Conformity Interpersonal', desc: 'Wants to avoid upsetting others' },
  { i: 25, name: 'Humility', desc: 'Wants to be humble, modest' },
  { i: 26, name: 'Caring', desc: 'Wants to care for others’ well-being' },
  { i: 27, name: 'Dependability', desc: 'Wants to be loyal, dependable, trustworthy' },
  { i: 28, name: 'Concern', desc: 'Wants equality, protection for weak/vulnerable' },
  { i: 29, name: 'Nature', desc: 'Wants to care for the environment' },
  { i: 30, name: 'Tolerance', desc: 'Wants harmony, peace, understand those different' },
];

const SYSTEM_PROMPT = `You are a trait classifier. The user will provide 6 answers, each corresponding to a specific set of traits. Use each answer to set only the traits listed for that question; for traits not mentioned, use 0. Output a single JSON object with exactly one key: "traits".

Question-to-trait mapping: work_discipline_ambition -> indices 0,1,16. social_emotional_style -> 2,3,5,6,7. curiosity_creativity_openness -> 8,9,14,15. honesty_fairness_independence -> 10,11,12,13. power_status_security_tradition -> 17,18,19,20,21,22,23,24. care_for_others_and_world -> 4,25,26,27,28,29,30.

"traits" must be an array of exactly 31 numbers. Each number must be 0 or 1. Index i (0–30) corresponds to whether the character has the following trait (1) or not (0):

${TRAIT_DEFINITIONS.map(t => `- ${t.i}: ${t.name}: ${t.desc}`).join('\n')}

Output only valid JSON, no other text. Example: {"traits": [0,1,0,1,0,0,0,0,1,1,1,1,0,0,1,1,0,0,0,0,0,0,0,0,0,0,1,1,1,0,1]}`;

function parseTraitsFromResponse(content: string): number[] | null {
  const trimmed = content.trim();
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const obj = JSON.parse(jsonMatch[0]) as { traits?: unknown };
    if (!Array.isArray(obj.traits) || obj.traits.length !== 31) return null;
    const out: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      const v = obj.traits[i];
      out.push(v === 1 || v === '1' ? 1 : 0);
    }
    return out;
  } catch {
    return null;
  }
}

export interface LLMMapResult {
  traits: number[] | null;
  /** Full input sent to OpenAI (when LLM was used). */
  openaiRequest?: { system: string; user: string };
  /** Raw content returned by OpenAI (when LLM was used). */
  openaiResponse?: string;
}

export async function mapAnswersToTraitsWithLLM(answers: { questionId: string; answer: string }[]): Promise<LLMMapResult> {
  if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
    return { traits: null };
  }

  const userContent = answers
    .map(a => `[${a.questionId}]: ${a.answer}`)
    .join('\n\n');
  const userMessage = `Map this character description to the 31 traits (output JSON only):\n\n${userContent}`;

  const openai = new OpenAI({ apiKey: config.openaiApiKey });

  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-5.2',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
      max_completion_tokens: 500,
      temperature: 0.2,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) return { traits: null };

    const traits = parseTraitsFromResponse(content);
    return {
      traits: traits ?? null,
      openaiRequest: { system: SYSTEM_PROMPT, user: userMessage },
      openaiResponse: content,
    };
  } catch {
    return { traits: null };
  }
}

export type OpenAIStatus = 'connected' | 'blocked';

export interface OpenAIStatusResult {
  status: OpenAIStatus;
  /** When status is 'blocked', the raw response from OpenAI (e.g. 401 invalid key). */
  rawOpenAIResponse?: string;
}

/**
 * Always calls OpenAI so we can show the raw response. If no key or invalid key,
 * we still send a request (with placeholder or configured key) and return OpenAI's
 * error so the frontend can show "connecting to OpenAI; only thing blocking is API key".
 */
export async function getOpenAIStatus(): Promise<OpenAIStatusResult> {
  const key =
    config.openaiApiKey && config.openaiApiKey !== 'YOUR_OPENAI_KEY_HERE' && config.openaiApiKey.trim() !== ''
      ? config.openaiApiKey
      : 'no-key-specified';

  const openai = new OpenAI({ apiKey: key });

  try {
    await openai.chat.completions.create({
      model: 'gpt-5.2',
      messages: [{ role: 'user', content: 'Reply with exactly: ok' }],
      max_completion_tokens: 10,
    });
    return { status: 'connected' };
  } catch (err: unknown) {
    const apiErr = err as { status?: number; error?: unknown; message?: string };
    const raw = {
      status: apiErr.status,
      error: apiErr.error,
      message: apiErr.message,
    };
    const rawOpenAIResponse = JSON.stringify(raw, null, 2);
    return { status: 'blocked', rawOpenAIResponse };
  }
}
