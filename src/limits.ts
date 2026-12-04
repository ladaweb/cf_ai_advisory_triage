// Llama 3.3 on Workers AI has a 24K token context window.
export const MAX_CONTEXT_MESSAGES = 10;
export const MAX_MESSAGE_CHARS = 12_000;
// Ten maximum-size messages would still overflow, so cap the total too.
export const MAX_CONTEXT_CHARS = 40_000;

export const MESSAGE_TOO_LONG = `That message is too long. Please keep it under ${MAX_MESSAGE_CHARS.toLocaleString("en-US")} characters, for example by pasting only the relevant part of the advisory.`;
