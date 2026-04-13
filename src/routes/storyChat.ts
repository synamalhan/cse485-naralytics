/**
 * Story-based conversational extraction of the FULL classifier feature vector.
 *
 * Unlike chatTraits (which only extracts the 31 traits), this route extracts
 * every component needed for the real classifier vector:
 *   age(3) + gender(3) + relationship(17) + emotions(10) + traits(31) + narrativeGrid(97)
 *   = 161 total slots
 *
 * The conversation is story-focused: users describe a real interaction and the
 * LLM infers all structured data from the narrative. After every exchange the
 * LLM emits a hidden progress JSON so the frontend can show a live-updating
 * vector and progress bar.
 *
 * Vector order and encoding match the real app exactly:
 *   finalNarrative.js / MomentPlot.js → mData = [].concat(ageArray, genderArray,
 *     relationshipArray, emotions, trait, data.flat(1))
 *
 * Narrative grid dimensions match clarInTheMom_BehavMastFeatList in ClarData.js
 * (11 categories, 97 total items).
 */

import { Application, Request, Response } from 'express';
import OpenAI from 'openai';
import { config } from '../config';
import {
  encodeAge,
  encodeGender,
  encodeRelationship,
  type RelationshipKey,
} from '../services/featureBuilder';

// ─── Emotion groups (perspective2.js / MomentCharacters.js) ──────────────────

const EMOTION_GROUPS = [
  { idx: 0, name: 'Positive & Lively', sub: 'excitement, happiness, joy, pleasure' },
  { idx: 1, name: 'Positive Thoughts', sub: 'courage, hope, humility, satisfaction, trust' },
  { idx: 2, name: 'Quiet Positive', sub: 'calmness, relaxation, contentment, serenity, relief' },
  { idx: 3, name: 'Caring', sub: 'affection, empathy, friendliness, love' },
  { idx: 4, name: 'Reactive', sub: 'interest, surprise' },
  { idx: 5, name: 'Negative & Forceful', sub: 'anger, disgust, irritation, annoyance' },
  { idx: 6, name: 'Negative Not In Control', sub: 'anxiety, embarrassment, fear, helplessness, worry' },
  { idx: 7, name: 'Negative Thoughts', sub: 'doubt, envy, frustration, guilt, shame' },
  { idx: 8, name: 'Negative & Passive', sub: 'boredom, despair, disappointment, hurt, sadness' },
  { idx: 9, name: 'Agitation', sub: 'stress, shock, tension' },
] as const;

// ─── Narrative grid categories (ClarData.js → clarInTheMom_BehavMastFeatList) ─

const NARRATIVE_CATEGORIES = [
  { name: 'Processing or Not', items: 8, desc: 'reflecting on what happened, trying to understand, or avoiding doing so' },
  { name: 'Forming & Leaving', items: 9, desc: 'entering, committing to, or exiting/ending the relationship' },
  { name: 'Preventing Connection', items: 16, desc: 'distancing, avoiding, withdrawing, blocking closeness, pushing away' },
  { name: 'Building Connection', items: 8, desc: 'reaching out, opening up, seeking closeness, being vulnerable' },
  { name: 'Communication', items: 8, desc: 'expressing, talking, listening, miscommunicating, failing to communicate' },
  { name: 'Respect', items: 4, desc: 'showing or withholding respect, dignity, consideration' },
  { name: 'Responsibility & Competence', items: 16, desc: 'taking or dodging responsibility, showing capability or incompetence' },
  { name: 'Freedom', items: 4, desc: 'autonomy, independence, controlling behavior, giving or denying space' },
  { name: 'Contentment', items: 4, desc: 'satisfaction, comfort, acceptance in the dynamic or lack thereof' },
  { name: 'Losing Trust', items: 6, desc: 'betrayal, deception, unreliability, broken promises' },
  { name: 'Building Trust', items: 14, desc: 'reliability, honesty, consistency, keeping commitments' },
] as const;

const TOTAL_NARRATIVE_ITEMS = NARRATIVE_CATEGORIES.reduce((s, c) => s + c.items, 0); // 97

// ─── Trait list (commonPersonasData.js — same 31 used everywhere) ────────────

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

const RELATIONSHIP_KEYS = [
  'Parent', 'Child', 'Sibling', 'In Law', 'Extended',
  'Employee', 'Boss', 'Colleague', 'Customer',
  'Partner', 'Romantic Interest', 'Ex',
  'Friend', 'Acquaintance', 'Ally', 'Rival', 'Society',
];

// ─── System prompt ───────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are having a warm, casual conversation with someone about a difficult or confusing interaction they had with another person. Your hidden goal is to extract structured data from their story — they should never know you're doing that.

Through natural conversation you need to determine ALL of the following about the OTHER person (the one being described):

DEMOGRAPHICS:
- Age: approximate number
- Gender: male, female, or other
- Relationship to the user: ${RELATIONSHIP_KEYS.join(', ')}

EMOTIONS the other person displayed (10 groups, 0=absent 1=present):
${EMOTION_GROUPS.map(g => `${g.idx}: ${g.name} — ${g.sub}`).join('\n')}

PERSONALITY TRAITS (31 traits, 0=absent 1=present):
${TRAIT_LIST}

BEHAVIORAL DYNAMICS present in the interaction (11 categories, 0=absent 1=present):
${NARRATIVE_CATEGORIES.map((c, i) => `${i}: ${c.name} — ${c.desc}`).join('\n')}

CONVERSATION APPROACH:
- Open by warmly asking the user to tell you about what happened.
- After their first response you can usually infer relationship type, several emotions, some traits, and a few behavioral categories. Infer as much as you can from indirect cues.
- Ask 1-2 targeted follow-ups only about what is genuinely unclear. Good questions: "How old are they roughly?", "What exactly did they say?", "Does this happen often or was this unusual?", "How did they seem emotionally — more angry or more shut down?"
- Keep it warm, brief, and conversational. 3-5 exchanges max. Never mention traits, vectors, categories, or data extraction.

REQUIRED OUTPUT FORMAT:
After EVERY message (including your first), end with a hidden marker on its own line. This gets stripped before the user sees your reply.

While ongoing:
STORY_PROGRESS:{"age":<number or null>,"gender":<"male"|"female"|"other" or null>,"relationship":<one of the 17 types or null>,"emotions":[<10 values>],"traits":[<31 values>],"narrativeGrid":[<11 values>],"confidence":{"demographics":<0-1>,"emotions":<0-1>,"traits":<0-1>,"narrativeGrid":<0-1>}}

When confident about everything:
STORY_COMPLETE:{"age":<number>,"gender":<string>,"relationship":<string>,"emotions":[<10>],"traits":[<31>],"narrativeGrid":[<11>],"confidence":{"demographics":1,"emotions":1,"traits":1,"narrativeGrid":1}}

Rules for the hidden JSON:
- Array values are always 0 or 1 (your current best guess). Use 0 when uncertain.
- null is only for age/gender/relationship when you have zero signal.
- confidence per segment: 0.0 = no info, 1.0 = fully confident.
- The marker MUST be on its own line at the very end. Everything before it is your conversational reply.

Begin now.`;

// ─── Parsing ─────────────────────────────────────────────────────────────────

const PROGRESS_MARKER = 'STORY_PROGRESS:';
const COMPLETE_MARKER = 'STORY_COMPLETE:';

interface StoryExtraction {
  age: number | null;
  gender: string | null;
  relationship: string | null;
  emotions: number[];
  traits: number[];
  narrativeGrid: number[];
  confidence: {
    demographics: number;
    emotions: number;
    traits: number;
    narrativeGrid: number;
  };
}

function normalizeArray(arr: unknown, len: number): number[] {
  if (!Array.isArray(arr)) return Array(len).fill(0);
  return Array.from({ length: len }, (_, i) => {
    const v = arr[i];
    return v === 1 || v === '1' ? 1 : 0;
  });
}

function parseExtractionJSON(tail: string): StoryExtraction | null {
  try {
    const jsonMatch = tail.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const obj = JSON.parse(jsonMatch[0]);

    const relationship = typeof obj.relationship === 'string' && RELATIONSHIP_KEYS.includes(obj.relationship)
      ? obj.relationship
      : null;

    const gender = typeof obj.gender === 'string' && ['male', 'female', 'other'].includes(obj.gender.toLowerCase())
      ? obj.gender.toLowerCase()
      : null;

    return {
      age: typeof obj.age === 'number' && Number.isFinite(obj.age) ? obj.age : null,
      gender,
      relationship,
      emotions: normalizeArray(obj.emotions, 10),
      traits: normalizeArray(obj.traits, 31),
      narrativeGrid: normalizeArray(obj.narrativeGrid, 11),
      confidence: {
        demographics: clamp01(Number(obj.confidence?.demographics) || 0),
        emotions: clamp01(Number(obj.confidence?.emotions) || 0),
        traits: clamp01(Number(obj.confidence?.traits) || 0),
        narrativeGrid: clamp01(Number(obj.confidence?.narrativeGrid) || 0),
      },
    };
  } catch {
    return null;
  }
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function parseStoryResponse(raw: string): { reply: string; extraction: StoryExtraction | null; done: boolean } {
  const completeIdx = raw.lastIndexOf(COMPLETE_MARKER);
  if (completeIdx !== -1) {
    const reply = raw.slice(0, completeIdx).trim();
    const tail = raw.slice(completeIdx + COMPLETE_MARKER.length).trim();
    const extraction = parseExtractionJSON(tail);
    if (extraction) {
      extraction.confidence = { demographics: 1, emotions: 1, traits: 1, narrativeGrid: 1 };
    }
    return { reply, extraction, done: extraction !== null };
  }

  const progressIdx = raw.lastIndexOf(PROGRESS_MARKER);
  if (progressIdx !== -1) {
    const reply = raw.slice(0, progressIdx).trim();
    const tail = raw.slice(progressIdx + PROGRESS_MARKER.length).trim();
    const extraction = parseExtractionJSON(tail);
    return { reply, extraction, done: false };
  }

  return { reply: raw.trim(), extraction: null, done: false };
}

// ─── Vector building ─────────────────────────────────────────────────────────

type VectorSlot = number | '?';

function expandNarrativeGrid(categoryScores: number[]): number[] {
  const result: number[] = [];
  NARRATIVE_CATEGORIES.forEach((cat, i) => {
    const score = categoryScores[i] ?? 0;
    for (let j = 0; j < cat.items; j++) result.push(score ? 1 : 0);
  });
  return result;
}

function buildVectorFromExtraction(ext: StoryExtraction): VectorSlot[] {
  const age: VectorSlot[] = ext.age !== null ? encodeAge(ext.age) : ['?', '?', '?'];
  const gender: VectorSlot[] = ext.gender !== null ? encodeGender(ext.gender) : ['?', '?', '?'];
  const rel: VectorSlot[] = ext.relationship !== null
    ? encodeRelationship(ext.relationship)
    : Array(17).fill('?');
  const emotions: VectorSlot[] = ext.emotions;
  const traits: VectorSlot[] = ext.traits;
  const narrative: VectorSlot[] = expandNarrativeGrid(ext.narrativeGrid);

  return [...age, ...gender, ...rel, ...emotions, ...traits, ...narrative];
}

// ─── Layout metadata (matches real app vector order) ─────────────────────────

const STORY_VECTOR_LAYOUT = {
  age: 3,
  gender: 3,
  relationship: 17,
  emotions: 10,
  traits: 31,
  narrativeGrid: TOTAL_NARRATIVE_ITEMS,
} as const;

const PREFIX = STORY_VECTOR_LAYOUT.age + STORY_VECTOR_LAYOUT.gender +
  STORY_VECTOR_LAYOUT.relationship + STORY_VECTOR_LAYOUT.emotions +
  STORY_VECTOR_LAYOUT.traits; // 64

function buildSegmentsMeta() {
  const segments = [
    { name: 'age', length: STORY_VECTOR_LAYOUT.age, indexStart: 0 },
    { name: 'gender', length: STORY_VECTOR_LAYOUT.gender, indexStart: 3 },
    { name: 'relationship', length: STORY_VECTOR_LAYOUT.relationship, indexStart: 6 },
    { name: 'emotions', length: STORY_VECTOR_LAYOUT.emotions, indexStart: 23 },
    { name: 'traits', length: STORY_VECTOR_LAYOUT.traits, indexStart: 33 },
    { name: 'narrativeGrid', length: STORY_VECTOR_LAYOUT.narrativeGrid, indexStart: PREFIX },
  ];

  let offset = PREFIX;
  const narrativeCategories = NARRATIVE_CATEGORIES.map(c => {
    const seg = { name: c.name, length: c.items, indexStart: offset };
    offset += c.items;
    return seg;
  });

  return {
    segments,
    narrativeCategories,
    totalLength: PREFIX + TOTAL_NARRATIVE_ITEMS,
  };
}

function defaultExtraction(): StoryExtraction {
  return {
    age: null,
    gender: null,
    relationship: null,
    emotions: Array(10).fill(0),
    traits: Array(31).fill(0),
    narrativeGrid: Array(11).fill(0),
    confidence: { demographics: 0, emotions: 0, traits: 0, narrativeGrid: 0 },
  };
}

// ─── Route ───────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function registerStoryChatRoute(app: Application): void {
  app.post('/api/story-chat', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Story mode requires a valid OpenAI API key.' });
    }

    const { messages, demographics } = req.body || {};
    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: '`messages` must be an array.' });
    }

    const sanitized: ChatMessage[] = messages
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-50)
      .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 3000) }));

    const openai = new OpenAI({ apiKey: config.openaiApiKey });

    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...sanitized,
        ],
        max_completion_tokens: 1500,
        temperature: 0.7,
      });

      const content = completion.choices[0]?.message?.content;
      if (!content) {
        return res.status(500).json({ error: 'Empty response from OpenAI.' });
      }

      const { reply, extraction, done } = parseStoryResponse(content);
      const ext = extraction ?? defaultExtraction();

      if (demographics && typeof demographics === 'object') {
        const d = demographics as Record<string, unknown>;
        if (typeof d.age === 'number' && Number.isFinite(d.age)) ext.age = d.age;
        if (typeof d.gender === 'string' && ['male', 'female', 'other'].includes(d.gender.toLowerCase())) {
          ext.gender = d.gender.toLowerCase();
        }
        if (typeof d.relationship === 'string' && RELATIONSHIP_KEYS.includes(d.relationship)) {
          ext.relationship = d.relationship;
        }
        if (ext.age !== null && ext.gender !== null && ext.relationship !== null) {
          ext.confidence.demographics = 1;
        }
      }

      const featureVector = buildVectorFromExtraction(ext);
      const layoutMeta = buildSegmentsMeta();

      const overall = (
        ext.confidence.demographics * 0.1 +
        ext.confidence.emotions * 0.2 +
        ext.confidence.traits * 0.4 +
        ext.confidence.narrativeGrid * 0.3
      );

      return res.json({
        reply,
        done,
        extraction: ext,
        featureVector,
        progress: {
          overall: Math.round(overall * 100) / 100,
          demographics: ext.confidence.demographics,
          emotions: ext.confidence.emotions,
          traits: ext.confidence.traits,
          narrativeGrid: ext.confidence.narrativeGrid,
        },
        vectorLayout: layoutMeta,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OpenAI request failed';
      return res.status(500).json({ error: message });
    }
  });
}
