/**
 * Two-character narrative analysis — two-stage pipeline.
 *
 * Stage 1: POST /api/narrative-chat
 *   Pure conversation. The LLM just talks to understand the interaction.
 *   Emits a simple confidence marker (NARR_CONF:<float>) for progress bar.
 *
 * Stage 2: POST /api/narrative-extract
 *   Takes the full conversation transcript and fans out parallel extraction
 *   calls — one per narrative category (11) + one for emotions (1) = 12 calls.
 *   Each call evaluates individual items, so no more contradictions.
 *   Returns the full 161-slot feature vector.
 *
 * The full vector layout:
 *   narrator.age(3) + narrator.gender(3) + relationship(17) +
 *   emotions(10) + narrator.traits(31) + narrativeGrid(97) = 161
 */

import { Application, Request, Response } from 'express';
import OpenAI from 'openai';
import { config } from '../config';
import {
  encodeAge,
  encodeGender,
  encodeRelationship,
} from '../services/featureBuilder';
import { getPersonaById, TRAIT_NAMES, type Persona } from './personas';
import { db } from '../services/firebase';

// ─── Emotion groups (perspective2.js) ────────────────────────────────────────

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

// ─── Narrative grid: 97 individual items (ClarData.js) ──────────────────────
// {N} = narrator, {O} = other character — substituted at extraction time

const NARRATIVE_CATEGORIES = [
  { name: 'Processing or Not', items: [
    '{N} is reflecting', '{O} is reflecting',
    '{N} is figuring out what to do', '{O} is figuring out what to do',
    '{N} is rationalizing', '{O} is rationalizing',
    "{N} doesn't know what to do", "{O} doesn't know what to do",
  ]},
  { name: 'Forming & Leaving', items: [
    'A relationship is forming',
    '{N} is forming another relationship', '{O} is starting a relationship with someone else',
    '{N} is choosing to stay', '{O} is choosing to stay',
    '{N} is leaving', '{O} is leaving',
    '{N} is leaving another relationship', '{O} is leaving another relationship',
  ]},
  { name: 'Preventing Connection', items: [
    '{N} is pushing away', '{O} is pushing away',
    '{N} is crossing the line', '{O} is crossing the line',
    '{N} is being judgmental', '{O} is being judgmental',
    '{N} is assigning blame', '{O} is assigning blame',
    '{N} is being hurtful', '{O} is being hurtful',
    '{N} is being manipulative', '{O} is being manipulative',
    '{N} is being demanding', '{O} is being demanding',
    '{N} is breaking the rules', '{O} is breaking the rules',
  ]},
  { name: 'Building Connection', items: [
    '{N} is trying to connect', '{O} is trying to connect',
    '{N} is being honest', '{O} is being honest',
    '{N} is being helpful', '{O} is being helpful',
    '{N} is being protective', '{O} is being protective',
  ]},
  { name: 'Communication', items: [
    '{N} is engaging', '{O} is engaging',
    '{N} is communicating well', '{O} is communicating well',
    "{N} isn't communicating well", "{O} isn't communicating well",
    "{N} isn't engaging", "{O} isn't engaging",
  ]},
  { name: 'Respect', items: [
    '{N} is gaining respect', '{O} is gaining respect',
    '{N} is losing respect', '{O} is losing respect',
  ]},
  { name: 'Responsibility & Competence', items: [
    '{N} is being responsible', '{O} is being responsible',
    '{N} is being irresponsible', '{O} is being irresponsible',
    '{N} is negotiating', '{O} is negotiating',
    '{N} is punishing', '{O} is punishing',
    '{N} is persuading and encouraging', '{O} is persuading and encouraging',
    '{N} is focusing on self improvement', '{O} is focusing on self improvement',
    '{N} is being persistent', '{O} is being persistent',
    '{N} is the same', '{O} is the same',
  ]},
  { name: 'Freedom', items: [
    '{N} is free', '{O} is free',
    '{N} is restricted', '{O} is restricted',
  ]},
  { name: 'Contentment', items: [
    '{N} is getting more', '{O} is getting more',
    '{N} is losing something', '{O} is losing something',
  ]},
  { name: 'Losing Trust', items: [
    '{N} is losing a sense of security', '{O} is losing a sense of security',
    '{N} is trying to escape the pain', '{O} is trying to escape the pain',
    '{N} is being made to feel helpless', '{O} is being made to feel helpless',
  ]},
  { name: 'Building Trust', items: [
    '{N} is gaining a sense of security', '{O} is gaining a sense of security',
    '{N} is healing', '{O} is healing',
    '{N} is defending against an attack', '{O} is defending against an attack',
    '{N} is seeking experienced help', '{O} is seeking experienced help',
    '{N} is getting advice', '{O} is getting advice',
    '{N} is talking to someone affected by the situation', '{O} is talking to someone affected by the situation',
    '{N} is bringing someone in', '{O} is bringing someone in',
  ]},
] as const;

const TOTAL_NARRATIVE_ITEMS = NARRATIVE_CATEGORIES.reduce((s, c) => s + c.items.length, 0); // 97

// ─── Relationship keys (same order as finalNarrative.js) ─────────────────────

const RELATIONSHIP_KEYS = [
  'Parent', 'Child', 'Sibling', 'In Law', 'Extended',
  'Employee', 'Boss', 'Colleague', 'Customer',
  'Partner', 'Romantic Interest', 'Ex',
  'Friend', 'Acquaintance', 'Ally', 'Rival', 'Society',
];

// ═══════════════════════════════════════════════════════════════════════════════
// STAGE 1 — Conversation (no extraction, just understanding)
// ═══════════════════════════════════════════════════════════════════════════════

function traitSummary(p: Persona): string {
  const active = p.traits.reduce<string[]>((acc, v, i) => { if (v === 1) acc.push(TRAIT_NAMES[i]); return acc; }, []);
  return active.length > 0 ? active.join(', ') : '(none identified)';
}

function buildConversationPrompt(narrator: Persona, other: Persona, relationship: string): string {
  return `You're chatting with someone about a specific interaction between two people whose personalities you already know.

NARRATOR (whose perspective we are analyzing):
  Name: ${narrator.name}, Age: ${narrator.age}, Gender: ${narrator.gender}
  Key traits: ${traitSummary(narrator)}

OTHER CHARACTER:
  Name: ${other.name}, Age: ${other.age}, Gender: ${other.gender}
  Key traits: ${traitSummary(other)}

RELATIONSHIP: ${other.name} is ${narrator.name}'s ${relationship}.

YOUR GOAL: Understand what happened during a specific interaction between these two people. You need a clear picture of:
- What events took place
- What ${narrator.name} did and how they felt
- What ${other.name} did specifically
- The emotional tone and dynamics between them

CONVERSATION APPROACH:
- Open with: "Tell me what happened between ${narrator.name} and ${other.name}."
- Ask 2-4 follow-up questions to fill in gaps. Focus on specifics — actions, reactions, feelings.
- Don't rush. Be genuinely curious.

WHEN YOU FEEL YOU UNDERSTAND WELL (after 2+ exchanges):
Give a warm, natural summary of what you understood. Describe the situation, how ${narrator.name} felt, and the dynamics at play. Use everyday language. Examples:
  * "So it sounds like ${other.name} was being pretty hurtful, and ${narrator.name} was caught off guard and didn't really know how to respond..."
  * "From what you've described, ${narrator.name} felt embarrassed and stressed, and the interaction really strained things between them..."
Then ask: "Does that sound right, or is there anything you'd want to add or correct?"

If the user confirms your summary, respond warmly and let them know you've captured it.
If the user corrects something, update your understanding and re-summarize.

RULES:
- Be purely conversational. Talk like a person, not a system.
- NEVER mention analysis, vectors, extraction, categories, or scores.
- NEVER give numbered lists or structured breakdowns.
- After EVERY message, end with a hidden marker on its own line (stripped before display):
  NARR_CONF:<number from 0 to 1 indicating how well you understand the interaction>
  Use 0.0 when you've just started, ~0.3 after the first exchange, ~0.6 with decent detail, ~0.85+ when you feel confident, 1.0 when the user confirms your summary.
- The marker MUST be the very last line.

Begin by asking what happened between ${narrator.name} and ${other.name}.`;
}

// ─── Parsing for Stage 1 ────────────────────────────────────────────────────

const NARR_CONF_RE = /NARR_CONF:([\d.]+)\s*$/;

function parseConversationResponse(raw: string): { reply: string; confidence: number } {
  const m = raw.match(NARR_CONF_RE);
  if (m) {
    const reply = raw.slice(0, m.index).trim();
    const confidence = Math.max(0, Math.min(1, parseFloat(m[1]) || 0));
    return { reply, confidence };
  }
  return { reply: raw.trim(), confidence: 0 };
}

// ═══════════════════════════════════════════════════════════════════════════════
// STAGE 2 — Parallel extraction (individual item-level)
// ═══════════════════════════════════════════════════════════════════════════════

function buildTranscriptBlock(messages: ChatMessage[]): string {
  return messages.map(m => `${m.role === 'user' ? 'USER' : 'AI'}: ${m.content}`).join('\n\n');
}

function buildEmotionExtractionPrompt(
  narrator: Persona,
  other: Persona,
  relationship: string,
  transcript: string,
): string {
  const list = EMOTION_GROUPS.map(g =>
    `${g.idx}. ${g.name} (${g.sub})`
  ).join('\n');

  return `You are analyzing a conversation about an interaction between ${narrator.name} (narrator, ${narrator.age}, ${narrator.gender}) and ${other.name} (${relationship}).

Based ONLY on what was discussed in the conversation, determine which emotions ${narrator.name} experienced during the interaction.

For each emotion group, output 1 if the conversation DIRECTLY supports it, or 0 if not.

Emotion groups:
${list}

CONVERSATION:
${transcript}

Respond with ONLY a JSON array of exactly 10 integers (0 or 1), in order. Example: [0,0,0,0,1,1,0,0,1,0]`;
}

function buildCategoryExtractionPrompt(
  narrator: Persona,
  other: Persona,
  relationship: string,
  transcript: string,
  category: typeof NARRATIVE_CATEGORIES[number],
): string {
  const items = category.items.map((tpl, i) => {
    const label = tpl.replace(/\{N\}/g, narrator.name).replace(/\{O\}/g, other.name);
    return `${i}. ${label}`;
  }).join('\n');

  return `You are analyzing a conversation about an interaction between ${narrator.name} (narrator, ${narrator.age}, ${narrator.gender}) and ${other.name} (${relationship}).

Category: "${category.name}"

For each statement below, output 1 if the conversation DIRECTLY supports it, or 0 if not.
Be precise: only mark 1 when the conversation clearly describes that specific behavior or dynamic. Avoid guessing.

Statements:
${items}

CONVERSATION:
${transcript}

Respond with ONLY a JSON array of exactly ${category.items.length} integers (0 or 1), in order. Example: [${category.items.map(() => '0').join(',')}]`;
}

function parseJsonArray(raw: string, expectedLen: number): number[] {
  try {
    const m = raw.match(/\[[\s\S]*?\]/);
    if (!m) return Array(expectedLen).fill(0);
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr)) return Array(expectedLen).fill(0);
    return Array.from({ length: expectedLen }, (_, i) =>
      (arr[i] === 1 || arr[i] === '1') ? 1 : 0
    );
  } catch {
    return Array(expectedLen).fill(0);
  }
}

// ─── Vector building ─────────────────────────────────────────────────────────

function buildFullVector(
  narrator: Persona,
  relationship: string,
  emotions: number[],
  narrativeGrid: number[],
): number[] {
  return [
    ...encodeAge(narrator.age),
    ...encodeGender(narrator.gender),
    ...encodeRelationship(relationship),
    ...emotions,
    ...narrator.traits.map(v => v ? 1 : 0),
    ...narrativeGrid,
  ];
}

const PREFIX_LEN = 3 + 3 + 17 + 10 + 31; // 64

function buildSegmentsMeta() {
  const segments = [
    { name: 'age', length: 3, indexStart: 0 },
    { name: 'gender', length: 3, indexStart: 3 },
    { name: 'relationship', length: 17, indexStart: 6 },
    { name: 'emotions', length: 10, indexStart: 23 },
    { name: 'traits', length: 31, indexStart: 33 },
    { name: 'narrativeGrid', length: TOTAL_NARRATIVE_ITEMS, indexStart: PREFIX_LEN },
  ];

  let offset = PREFIX_LEN;
  const narrativeCategories = NARRATIVE_CATEGORIES.map(c => {
    const seg = { name: c.name, length: c.items.length, indexStart: offset };
    offset += c.items.length;
    return seg;
  });

  return { segments, narrativeCategories, totalLength: PREFIX_LEN + TOTAL_NARRATIVE_ITEMS };
}

interface ChatMessage { role: 'user' | 'assistant'; content: string }

export function registerNarrativeChatRoute(app: Application): void {

  app.post('/api/narrative-chat', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Narrative chat requires a valid OpenAI API key.' });
    }

    const { messages, narratorId, otherCharId, relationship } = req.body || {};

    if (!narratorId || !otherCharId) {
      return res.status(400).json({ error: 'narratorId and otherCharId are required.' });
    }
    const narrator = await getPersonaById(narratorId);
    const other = await getPersonaById(otherCharId);
    if (!narrator) return res.status(400).json({ error: `Narrator persona '${narratorId}' not found.` });
    if (!other) return res.status(400).json({ error: `Other persona '${otherCharId}' not found.` });

    if (!relationship || typeof relationship !== 'string' || !RELATIONSHIP_KEYS.includes(relationship)) {
      return res.status(400).json({ error: `relationship must be one of: ${RELATIONSHIP_KEYS.join(', ')}` });
    }

    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: '`messages` must be an array.' });
    }

    const sanitized: ChatMessage[] = messages
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-50)
      .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 3000) }));

    const systemPrompt = buildConversationPrompt(narrator, other, relationship);
    const openai = new OpenAI({ apiKey: config.openaiApiKey });

    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1',
        messages: [
          { role: 'system', content: systemPrompt },
          ...sanitized,
        ],
        max_completion_tokens: 800,
        temperature: 0.7,
      });

      const content = completion.choices[0]?.message?.content;
      if (!content) return res.status(500).json({ error: 'Empty response from OpenAI.' });

      const { reply, confidence } = parseConversationResponse(content);

      const overall = 0.15 + 0.35 + confidence * 0.5;

      return res.json({
        reply,
        confidence,
        progress: {
          overall: Math.round(Math.min(overall, 0.99) * 100) / 100,
          demographics: 1,
          traits: 1,
          conversation: confidence,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OpenAI request failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/narrative-extract', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Extraction requires a valid OpenAI API key.' });
    }

    const { messages, narratorId, otherCharId, relationship, narrativeName } = req.body || {};

    if (!narratorId || !otherCharId) {
      return res.status(400).json({ error: 'narratorId and otherCharId are required.' });
    }
    const narrator = await getPersonaById(narratorId);
    const other = await getPersonaById(otherCharId);
    if (!narrator) return res.status(400).json({ error: `Narrator persona '${narratorId}' not found.` });
    if (!other) return res.status(400).json({ error: `Other persona '${otherCharId}' not found.` });

    if (!relationship || typeof relationship !== 'string' || !RELATIONSHIP_KEYS.includes(relationship)) {
      return res.status(400).json({ error: `relationship must be one of: ${RELATIONSHIP_KEYS.join(', ')}` });
    }

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: '`messages` must be a non-empty array.' });
    }

    const sanitized: ChatMessage[] = messages
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-50)
      .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 3000) }));

    const transcript = buildTranscriptBlock(sanitized);
    const openai = new OpenAI({ apiKey: config.openaiApiKey });

    try {
      const extractionCalls: Promise<{ type: 'emotion' | 'category'; index: number; values: number[] }>[] = [];

      extractionCalls.push(
        openai.chat.completions.create({
          model: 'gpt-4.1',
          messages: [{ role: 'user', content: buildEmotionExtractionPrompt(narrator, other, relationship, transcript) }],
          max_completion_tokens: 100,
          temperature: 0.2,
        }).then(c => ({
          type: 'emotion' as const,
          index: -1,
          values: parseJsonArray(c.choices[0]?.message?.content || '', 10),
        }))
      );

      NARRATIVE_CATEGORIES.forEach((cat, catIdx) => {
        extractionCalls.push(
          openai.chat.completions.create({
            model: 'gpt-4.1',
            messages: [{ role: 'user', content: buildCategoryExtractionPrompt(narrator, other, relationship, transcript, cat) }],
            max_completion_tokens: 100,
            temperature: 0.2,
          }).then(c => ({
            type: 'category' as const,
            index: catIdx,
            values: parseJsonArray(c.choices[0]?.message?.content || '', cat.items.length),
          }))
        );
      });

      const results = await Promise.all(extractionCalls);

      let emotions = Array(10).fill(0) as number[];
      const narrativeGrid: number[] = [];
      const categoryResults: { name: string; values: number[] }[] = [];

      for (const r of results) {
        if (r.type === 'emotion') {
          emotions = r.values;
        }
      }

      for (let catIdx = 0; catIdx < NARRATIVE_CATEGORIES.length; catIdx++) {
        const r = results.find(x => x.type === 'category' && x.index === catIdx);
        const values = r ? r.values : Array(NARRATIVE_CATEGORIES[catIdx].items.length).fill(0);
        narrativeGrid.push(...values);
        categoryResults.push({ name: NARRATIVE_CATEGORIES[catIdx].name, values });
      }

      const featureVector = buildFullVector(narrator, relationship, emotions, narrativeGrid);
      const layoutMeta = buildSegmentsMeta();

      // --- Persist to Firestore ---
      let narrativeId: string | null = null;
      if (db) {
        try {
          const narrativeData = {
            name: narrativeName || 'Untitled Narrative',
            narratorId,
            otherCharId,
            relationship,
            messages: sanitized,
            emotions,
            narrativeGrid,
            categoryResults,
            featureVector,
            createdAt: new Date(),
            perspectiveChatHistory: [],
          };
          const narrRef = await db.collection('narratives').add(narrativeData);
          narrativeId = narrRef.id;
        } catch (err) {
          console.error('Failed to save narrative to Firestore:', err);
        }
      }

      return res.json({
        narrativeId,
        emotions,
        narrativeGrid,
        categoryResults,
        featureVector,
        progress: {
          overall: 1,
          demographics: 1,
          emotions: 1,
          traits: 1,
          narrativeGrid: 1,
        },
        vectorLayout: layoutMeta,
        narrator: { id: narrator.id, name: narrator.name },
        otherChar: { id: other.id, name: other.name },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Extraction failed';
      return res.status(500).json({ error: message });
    }
  });
}
