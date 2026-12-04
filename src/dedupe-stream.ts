// Llama 3.3 on Workers AI sends each streamed token and tool call fragment twice
// in one event: at the top level (`response`, `tool_calls`) and in
// `choices[0].delta`. workers-ai-provider emits both, so drop the top-level copy
// when the delta one is present.
function dedupeLine(line: string) {
  if (!line.startsWith("data: {")) return line;
  const chunk = JSON.parse(line.slice(6));
  const delta = chunk.choices?.[0]?.delta;
  if (delta?.content) delete chunk.response;
  if (delta?.tool_calls?.length) delete chunk.tool_calls;
  return `data: ${JSON.stringify(chunk)}`;
}

function dedupeStream(stream: ReadableStream<BufferSource>) {
  let buffer = "";
  return stream
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(
      new TransformStream<string, string>({
        transform(text, controller) {
          const lines = (buffer + text).split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            controller.enqueue(`${dedupeLine(line)}\n`);
          }
        },
        flush(controller) {
          if (buffer) controller.enqueue(dedupeLine(buffer));
        }
      })
    )
    .pipeThrough(new TextEncoderStream());
}

export function withDedupedStream(ai: Ai): Ai {
  const run = async (...args: unknown[]) => {
    // With no active tools the provider sends `tools: []`, which Workers AI
    // rejects for this model.
    const inputs = args[1] as { tools?: unknown[]; tool_choice?: unknown };
    if (inputs.tools?.length === 0) {
      delete inputs.tools;
      delete inputs.tool_choice;
    }
    const result = await Reflect.apply(ai.run, ai, args);
    return result instanceof ReadableStream ? dedupeStream(result) : result;
  };
  return { run } as unknown as Ai;
}
