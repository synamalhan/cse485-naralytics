# Mock Backend (LLM → 31 traits)

Local server: you answer 6 short questions in natural language, it returns a 31-length trait vector (and full classifier-style vector). Demo UI at the root URL.

## Setup

```bash
npm install
```

Make sure you have an .env file with a valid OpenAI API key at the project root.
Example contents:

```
OPENAI_API_KEY=sk-your-key-here
```

## Run at project root

```bash
npm run dev
```

Open **http://localhost:4000** in a browser. Fill the 6 answers, submit, and you’ll see the trait vector and full output.

- `npm run build` then `npm start` — run compiled server
- Without a valid key, the app falls back to keyword-based mapping (no LLM)
