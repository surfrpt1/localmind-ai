export interface SplitThinkingResult {
  /** Final user-facing answer content with <think> blocks and dangling partial tags stripped. */
  content: string;
  /** Separated model reasoning text (empty string when the model provides none). */
  reasoning: string;
  /** True when the model emitted non-empty reasoning or is currently inside a <think> block. */
  hasReasoning: boolean;
  /** True when a <think> block is currently open (unclosed) during streaming. */
  isThinking: boolean;
}

const OPEN_TAG = '<think>';
const CLOSE_TAG = '</think>';

/**
 * Returns the length of any trailing partial prefix of `<think>` or `</think>`
 * so incomplete tags split across streaming token boundaries never flicker in output.
 */
function trailingPartialTagLength(text: string): number {
  const lower = text.toLowerCase();
  const maxCheck = Math.min(lower.length, CLOSE_TAG.length - 1);
  for (let len = maxCheck; len >= 1; len -= 1) {
    const suffix = lower.slice(-len);
    if (
      (len < OPEN_TAG.length && OPEN_TAG.startsWith(suffix)) ||
      (len < CLOSE_TAG.length && CLOSE_TAG.startsWith(suffix))
    ) {
      return len;
    }
  }
  return 0;
}

/**
 * Parses literal `<think>...</think>` tags (including unclosed streaming blocks and
 * tags split across token boundaries) into separate `content` and `reasoning` channels.
 * Never invents reasoning for models that do not emit it.
 */
export function splitThinkingAndContent(
  rawText: string,
  explicitReasoning?: string,
  options?: { isStreaming?: boolean },
): SplitThinkingResult {
  const isStreaming = Boolean(options?.isStreaming);
  const input = rawText ?? '';
  const reasoningParts: string[] = [];

  if (explicitReasoning && explicitReasoning.trim().length > 0) {
    reasoningParts.push(explicitReasoning.trim());
  } else if (explicitReasoning && explicitReasoning.length > 0) {
    // Whitespace-only reasoning is ignored as empty
  }

  let contentOut = '';
  let insideThink = false;
  let cursor = 0;

  while (cursor < input.length) {
    const remainingLower = input.toLowerCase().slice(cursor);

    if (!insideThink) {
      const openIdx = remainingLower.indexOf(OPEN_TAG);
      if (openIdx === -1) {
        const chunk = input.slice(cursor);
        if (isStreaming) {
          const partialLen = trailingPartialTagLength(chunk);
          contentOut += partialLen > 0 ? chunk.slice(0, -partialLen) : chunk;
        } else {
          contentOut += chunk;
        }
        break;
      }
      contentOut += input.slice(cursor, cursor + openIdx);
      cursor += openIdx + OPEN_TAG.length;
      insideThink = true;
    } else {
      const closeIdx = remainingLower.indexOf(CLOSE_TAG);
      if (closeIdx === -1) {
        const chunk = input.slice(cursor);
        const safeChunk = isStreaming
          ? (() => {
              const partialLen = trailingPartialTagLength(chunk);
              return partialLen > 0 ? chunk.slice(0, -partialLen) : chunk;
            })()
          : chunk;
        if (safeChunk.trim().length > 0) {
          reasoningParts.push(safeChunk.trim());
        }
        break;
      }
      const thinkChunk = input.slice(cursor, cursor + closeIdx);
      if (thinkChunk.trim().length > 0) {
        reasoningParts.push(thinkChunk.trim());
      }
      cursor += closeIdx + CLOSE_TAG.length;
      insideThink = false;
    }
  }

  const reasoning = reasoningParts.join('\n\n').trim();
  const content = contentOut.replace(/^\n+/, '').replace(/\s+$/, '');
  const hasReasoning = reasoning.length > 0 || insideThink;

  return {
    content,
    reasoning,
    hasReasoning,
    isThinking: insideThink,
  };
}

export interface StreamChannelInput {
  /** Newly emitted raw token piece. */
  token: string;
  /** Structured final-answer content from llama.rn TokenData.content (if provided). */
  structuredContent?: string;
  /** Raw accumulated text from llama.rn TokenData.accumulated_text (if provided). */
  accumulatedText?: string;
  /** Structured reasoning text from llama.rn TokenData.reasoning_content (if provided). */
  structuredReasoning?: string;
  /** Fallback accumulator maintained by the engine when neither structured field is set. */
  previousRawAccumulated: string;
}

export interface StreamChannelOutput {
  rawAccumulated: string;
  content: string;
  reasoning: string;
  hasReasoning: boolean;
  isThinking: boolean;
}

/**
 * Resolves separated final-answer content and reasoning channels from a llama.rn
 * streaming TokenData callback. Prefers `structuredContent` + `structuredReasoning`
 * when available, and falls back to `<think>...</think>` parsing otherwise.
 */
export function extractStreamChannels(input: StreamChannelInput): StreamChannelOutput {
  const rawAccumulated =
    input.accumulatedText !== undefined
      ? input.accumulatedText
      : input.previousRawAccumulated + (input.token ?? '');

  if (input.structuredContent !== undefined) {
    // llama.rn@0.13.1 already parsed content & reasoning_content separately; still
    // run splitThinkingAndContent on structuredContent to strip any stray literal tags.
    const split = splitThinkingAndContent(
      input.structuredContent,
      input.structuredReasoning,
      { isStreaming: true },
    );
    return {
      rawAccumulated,
      content: split.content,
      reasoning: split.reasoning,
      hasReasoning: split.hasReasoning,
      isThinking: split.isThinking || (split.hasReasoning && split.content.length === 0),
    };
  }

  const split = splitThinkingAndContent(rawAccumulated, input.structuredReasoning, {
    isStreaming: true,
  });

  return {
    rawAccumulated,
    content: split.content,
    reasoning: split.reasoning,
    hasReasoning: split.hasReasoning,
    isThinking: split.isThinking || (split.hasReasoning && split.content.length === 0),
  };
}
