// Llama 3.3 on Workers AI sends each streamed token twice in one event, as
// `response` and as `choices[0].delta.content`. workers-ai-provider emits both,
// so drop `response` when the other is present.
function dedupeLine(line: string) {
  if (!line.startsWith("data: {")) return line;
  const chunk = JSON.parse(line.slice(6));
  if (!chunk.choices?.[0]?.delta?.content) return line;
  delete chunk.response;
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
    const result = await Reflect.apply(ai.run, ai, args);
    return result instanceof ReadableStream ? dedupeStream(result) : result;
  };
  return { run } as unknown as Ai;
}
