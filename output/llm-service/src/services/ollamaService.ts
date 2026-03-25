import axios from 'axios';
import { config } from '../config';

export interface NarrativeContext {
  mainChar: string;
  otherChar: string;
  traits: number[];
  feelings: string[];
  flow: string;
  additionalContext?: string;
}

export class OllamaService {
  private static async callOllama(prompt: string): Promise<string> {
    const url = `${config.ollamaBaseUrl}/api/generate`;
    try {
      const response = await axios.post(url, {
        model: config.ollamaModel,
        prompt: prompt,
        stream: false,
      }, { timeout: 30000 }); // Longer timeout for real LLM inference
      return response.data.response;
    } catch (error) {
      console.error('Ollama API error:', error);
      throw new Error('Failed to communicate with Ollama');
    }
  }

  /**
   * Analyzes character feelings based on traits, atmosphere, and additional context.
   */
  static async analyzeFeelings(context: NarrativeContext): Promise<string> {
    const { mainChar, otherChar, traits, feelings, additionalContext } = context;
    const traitStr = traits.join(', ');
    const emotionStr = feelings.join(', ');

    const prompt = `
      You are a psychological narrative analyzer for the Naralytics app.
      Based on the following input (which may be a situation or a dialogue), analyze and summarize what each person is feeling internally.
      
      Characters: ${mainChar} and ${otherChar}.
      Input Situation/Dialogue: 
      """
      ${additionalContext || 'Meeting for the first time.'}
      """
      
      ${mainChar}'s personality traits (binary vector): [${traitStr}].
      Current emotional atmosphere: ${emotionStr}.
      
      Requirements:
      1. Provide a concise psychological summary for BOTH ${mainChar} and ${otherChar}.
      2. Focus on their internal emotional states, motivations, and reactions to the input provided.
      3. Use approx. 2-3 sentences per person.
      4. DO NOT generate dialogue or a conversation.
      5. Output ONLY the analysis text.
    `;
    return this.callOllama(prompt);
  }

  /**
   * Refinement is now also a feeling-based summary.
   */
  static async refineNarrative(text: string): Promise<string> {
    const prompt = `
      Based on the following situation or dialogue fragment, summarize the underlying feelings of the characters involved.
      
      Input:
      "${text}"
      
      Output a concise summary of their emotional states.
    `;
    return this.callOllama(prompt);
  }
}
