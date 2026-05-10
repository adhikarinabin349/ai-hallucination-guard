# ai-hallucination-guard
How the agent prevents hallucinations — four stacked layers work together: a claim decomposer breaks complex text into atomic facts, a RAG retriever pulls evidence from Wikipedia/web/arXiv in parallel, a verifier LLM judges each claim using chain-of-thought reasoning, and a report generator returns verdicts with corrections and citations. 
