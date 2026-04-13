/**
 * Conversational chat-based trait mapping.
 * Instead of the 6 fixed questions, this lets the user describe someone
 * in a back-and-forth with the LLM. The AI keeps asking until it can
 * confidently fill in all 31 trait slots.
 *
 * Requires a working OpenAI key — no keyword fallback here since
 * the whole point is the conversation.
 */

import { Application, Request, Response } from 'express';
import OpenAI from 'openai';
import { config } from '../config';
import {
  buildClassifierVectorWithPlaceholders,
  CLASSIFIER_VECTOR_LAYOUT,
} from '../services/featureBuilder';

// Same 31 traits used everywhere else, just formatted for the prompt
const TRAIT_LIST = [
  '0: Industriousness/Diligence — Works hard, follows through with plans',
  '1: Orderliness/Organization — Organized, detail-oriented, likes schedules',
  '2: Enthusiasm/Liveliness — Easy to know, makes friends easily, likes people',
  '3: Assertiveness/Social Boldness — Expresses opinions, takes the lead',
  '4: Compassion/Forgiveness — Forgiving, accepts others, concerned with others',
  '5: Politeness/Flexibility — Respects others, easy to reason with',
  '6: Volatility/Emotional stability — Gets frustrated, loses temper under stress',
  '7: Withdrawal/Anxiety — Worried, anxious, easily discouraged',
  '8: Intellect/Inquisitiveness — Learns constantly, likes abstract ideas',
  '9: Creativity/Unconventionality — Creative imagination, unconventional',
  '10: Fairness/Equity — Honest, follows rules, does not take advantage',
  '11: Sincerity/Authenticity — Does not use flattery or pretend',
  '12: Freedom Thought — Wants to think for themselves',
  '13: Freedom Action — Wants to make their own decisions',
  '14: Stimulation — Wants new experiences, excitement',
  '15: Hedonism — Wants a good time, comfort, enjoyment',
  '16: Achievement — Wants to be successful, capable',
  '17: Dominance — Wants authority, influence, others to follow',
  '18: Resources — Wants wealth, high social status',
  '19: Face — Wants good reputation, avoid embarrassment',
  '20: Personal Security — Wants to feel safe, avoid danger',
  '21: Societal Security — Wants societal stability, nation protected',
  '22: Tradition — Wants to follow traditions, religion, culture',
  '23: Conformity Rules — Wants to obey rules and authority',
  '24: Conformity Interpersonal — Wants to avoid upsetting others',
  '25: Humility — Wants to be humble, modest',
  '26: Caring — Wants to care for others\u2019 well-being',
  '27: Dependability — Wants to be loyal, dependable, trustworthy',
  '28: Concern — Wants equality, protection for weak/vulnerable',
  '29: Nature — Wants to care for the environment',
  '30: Tolerance — Wants harmony, peace, understand those different',
].join('\n');

const CHAT_SYSTEM_PROMPT = `You are a friendly, casual interviewer chatting with someone to learn about another person's personality — the person THEY are describing, not the person you're chatting with.

Your goal: through natural back-and-forth conversation, gather enough information to confidently classify all 31 personality traits as present (1) or absent (0).

THE 31 TRAITS:
${TRAIT_LIST}

CONVERSATION STRATEGY:
- Start with ONE broad question: "Tell me about this person — what are they like?"
- CRITICAL: A single detailed answer often gives signal on 15-25 traits at once. You MUST extract EVERY indirect cue. Examples of how one statement maps to many traits:
  * "She's really private and keeps to herself" → Enthusiasm/Liveliness: 0, Assertiveness: probably 0, Withdrawal: possibly 1
  * "He needs to be in charge of everything" → Dominance: 1, Assertiveness: 1, Politeness: 0, Conformity Rules: probably 0
  * "She's always volunteering and worrying about inequality" → Caring: 1, Concern: 1, Compassion: 1, Nature: possibly 1, Tolerance: 1
  * "He just goes with the flow, never makes waves" → Assertiveness: 0, Politeness: 1, Conformity Interpersonal: 1, Dominance: 0
- For traits with NO signal at all, default to 0. Do NOT ask about every trait — only follow up on things that are genuinely ambiguous AND would change your overall read.
- HARD LIMIT: maximum 3 total exchanges. After a rich first answer, you should often finish in 2. After 3 exchanges, wrap up and fill any remaining gaps with your best guess.
- If you DO ask a follow-up, ask ONE natural question that covers multiple gaps. Never list multiple questions or ask about narrow individual traits.

CONVERSATION STYLE:
- Text-message casual. Short paragraphs, warm tone. Everyday language only — never mention trait names or indices.
- Show you understood what they said (don't just parrot it), then ask about what's genuinely unclear — or wrap up if you have enough.
- When in doubt, INFER and move on. Don't ask to confirm something you can reasonably guess.

COMPLETION RULES:
- When you have enough signal (you do NOT need certainty on all 31 — strong signal on most + reasonable defaults for the rest is fine), end your message with this marker on its own line:
TRAITS_RESULT:{"traits":[0,1,0,...]}
- The array must be exactly 31 numbers, each 0 or 1, matching the indices above.
- Everything before that line is your normal conversational wrap-up.
- Until you're ready, do NOT include TRAITS_RESULT anywhere in your message.
- Err on the side of wrapping up too early rather than asking too many questions. A slightly less accurate profile from 2 exchanges is better than a perfect one from 6.

BEGIN by asking a broad, open-ended first question.`;

// When the AI thinks it has enough info, it tacks this onto the end of its
// message followed by the JSON. We strip it out before sending the reply
// back to the frontend so the user never sees it.
const COMPLETE_MARKER = 'TRAITS_RESULT:';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Checks if the AI decided it's done by looking for the TRAITS_RESULT marker.
 * If found, splits out the conversational reply from the JSON payload.
 * Returns null traits if it's not done yet or if the JSON is malformed.
 */
function parseCompletion(raw: string): { reply: string; traits: number[] | null } {
  const idx = raw.lastIndexOf(COMPLETE_MARKER);
  if (idx === -1) {
    return { reply: raw.trim(), traits: null };
  }

  const reply = raw.slice(0, idx).trim();
  const tail = raw.slice(idx + COMPLETE_MARKER.length).trim();

  try {
    const jsonMatch = tail.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { reply: raw.trim(), traits: null };
    const obj = JSON.parse(jsonMatch[0]) as { traits?: unknown };
    if (!Array.isArray(obj.traits) || obj.traits.length !== 31) {
      return { reply: raw.trim(), traits: null };
    }
    // normalize everything to strict 0 or 1
    const traits: number[] = obj.traits.map((v: unknown) =>
      v === 1 || v === '1' ? 1 : 0,
    );
    return { reply, traits };
  } catch {
    return { reply: raw.trim(), traits: null };
  }
}

export function registerChatTraitsRoute(app: Application): void {
  app.post('/api/chat-traits', async (req: Request, res: Response) => {
    if (
      !config.openaiApiKey ||
      config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE'
    ) {
      return res
        .status(400)
        .json({ error: 'Chat mode requires a valid OpenAI API key.' });
    }

    const { messages } = req.body || {};
    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: '`messages` must be an array.' });
    }

    // basic cleanup — only keep valid messages, cap length so we don't
    // blow up the context window on a really long conversation
    const sanitized: ChatMessage[] = messages
      .filter(
        (m: any) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string',
      )
      .slice(-50)
      .map((m: any) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content.slice(0, 2000),
      }));

    const openai = new OpenAI({ apiKey: config.openaiApiKey });

    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1',
        messages: [
          { role: 'system', content: CHAT_SYSTEM_PROMPT },
          ...sanitized,
        ],
        max_completion_tokens: 1000,
        temperature: 0.7,
      });

      const content = completion.choices[0]?.message?.content;
      if (!content) {
        return res.status(500).json({ error: 'Empty response from OpenAI.' });
      }

      const { reply, traits } = parseCompletion(content);

      const body: Record<string, unknown> = {
        reply,
        done: traits !== null,
      };

      // once we have traits, build out the full classifier vector
      // same format as the form-based route so the frontend can display it the same way
      if (traits) {
        body.traits = traits;
        body.featureVectorForClassifier =
          buildClassifierVectorWithPlaceholders(traits);
        body.classifierVectorLayout = {
          description:
            'Exact structure passed to classifier in the app. Non-trait slots are variable (X).',
          segments: [
            { name: 'age', length: CLASSIFIER_VECTOR_LAYOUT.age, indexStart: 0 },
            {
              name: 'gender',
              length: CLASSIFIER_VECTOR_LAYOUT.gender,
              indexStart: CLASSIFIER_VECTOR_LAYOUT.age,
            },
            {
              name: 'relationship',
              length: CLASSIFIER_VECTOR_LAYOUT.relationship,
              indexStart:
                CLASSIFIER_VECTOR_LAYOUT.age + CLASSIFIER_VECTOR_LAYOUT.gender,
            },
            {
              name: 'emotions',
              length: CLASSIFIER_VECTOR_LAYOUT.emotions,
              indexStart:
                CLASSIFIER_VECTOR_LAYOUT.age +
                CLASSIFIER_VECTOR_LAYOUT.gender +
                CLASSIFIER_VECTOR_LAYOUT.relationship,
            },
            {
              name: 'traits',
              length: CLASSIFIER_VECTOR_LAYOUT.traits,
              indexStart:
                CLASSIFIER_VECTOR_LAYOUT.age +
                CLASSIFIER_VECTOR_LAYOUT.gender +
                CLASSIFIER_VECTOR_LAYOUT.relationship +
                CLASSIFIER_VECTOR_LAYOUT.emotions,
            },
            {
              name: 'narrativeGrid',
              length: CLASSIFIER_VECTOR_LAYOUT.narrativeGrid,
              indexStart:
                CLASSIFIER_VECTOR_LAYOUT.age +
                CLASSIFIER_VECTOR_LAYOUT.gender +
                CLASSIFIER_VECTOR_LAYOUT.relationship +
                CLASSIFIER_VECTOR_LAYOUT.emotions +
                CLASSIFIER_VECTOR_LAYOUT.traits,
            },
          ],
          totalLength:
            CLASSIFIER_VECTOR_LAYOUT.age +
            CLASSIFIER_VECTOR_LAYOUT.gender +
            CLASSIFIER_VECTOR_LAYOUT.relationship +
            CLASSIFIER_VECTOR_LAYOUT.emotions +
            CLASSIFIER_VECTOR_LAYOUT.traits +
            CLASSIFIER_VECTOR_LAYOUT.narrativeGrid,
        };
      }

      return res.json(body);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'OpenAI request failed';
      return res.status(500).json({ error: message });
    }
  });
}
