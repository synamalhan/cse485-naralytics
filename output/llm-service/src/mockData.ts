export interface Persona {
  id: string;
  name: string;
  age: number;
  gender: string;
  imageUrl: string;
  traitResponses: Record<string, string>;
}

export interface Narrative {
  id: string;
  userId: string;
  characterAId: string;
  characterBId: string;
  relationship: string;
  perspective: string;
  emotions: string[];
  flowType: string;
}

export const personas: Persona[] = [
  {
    id: "p1",
    name: "Alice Chen",
    age: 28,
    gender: "Female",
    imageUrl: "https://example.com/images/alice.png",
    traitResponses: {
      "Do you prefer logic over emotion?": "I tend to rely on logic, but emotions matter too.",
      "Are you adventurous?": "Very much so — I love exploring new places.",
      "How do you handle conflict?": "I try to mediate and find middle ground.",
    },
  },
  {
    id: "p2",
    name: "Marcus Rivera",
    age: 34,
    gender: "Male",
    imageUrl: "https://example.com/images/marcus.png",
    traitResponses: {
      "Do you prefer logic over emotion?": "Emotion drives most of my decisions.",
      "Are you adventurous?": "Not really — I prefer routine and stability.",
      "How do you handle conflict?": "I tend to avoid it if I can.",
    },
  },
  {
    id: "p3",
    name: "Elena Voss",
    age: 42,
    gender: "Female",
    imageUrl: "https://example.com/images/elena.png",
    traitResponses: {
      "Do you prefer logic over emotion?": "Life is a balance of both.",
      "Are you adventurous?": "I've travelled the world twice.",
      "How do you handle conflict?": "Direct and honest communication.",
    },
  },
];
