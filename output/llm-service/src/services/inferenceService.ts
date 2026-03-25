import crypto from 'crypto';
import { Persona, personas } from '../mockData';

export class InferenceService {
  /**
   * Mock fetching a persona by ID.
   */
  static getPersona(id: string): Persona | undefined {
    return personas.find(p => p.id === id);
  }

  /**
   * Generates a 31-bit trait array from trait responses (deterministic).
   * Mimics the logic in firebase/app/services/mock_llm.py
   */
  static generateTraits(traitResponses: Record<string, string>): number[] {
    const keys = Object.keys(traitResponses).sort();
    const canonical = keys
      .map(k => `${k.trim().toLowerCase()}=${traitResponses[k].trim().toLowerCase()}`)
      .join('|');

    const hash = crypto.createHash('sha256').update(canonical).digest('hex');
    const first8 = hash.substring(0, 8);
    const bits = parseInt(first8, 16).toString(2).padStart(32, '0');
    
    return bits.substring(0, 31).split('').map(b => parseInt(b, 10));
  }

  /**
   * Generates a 5-score prediction array from two personas (deterministic).
   */
  static generatePrediction(pA: Persona, pB: Persona): number[] {
    const combined = `${pA.name}:${pB.name}`.toLowerCase();
    const hash = crypto.createHash('sha256').update(combined).digest('hex');

    const prediction: number[] = [];
    for (let i = 0; i < 5; i++) {
      const segment = hash.substring(i * 2, i * 2 + 2);
      const value = parseInt(segment, 16) / 255.0;
      prediction.push(parseFloat(value.toFixed(4)));
    }
    return prediction;
  }
}
