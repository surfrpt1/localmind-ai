export type MarkdownBlock =
  | { type: 'code'; language: string; body: string }
  | { type: 'heading'; level: 1 | 2 | 3; body: string }
  | { type: 'list_item'; marker: string; body: string }
  | { type: 'blockquote'; body: string }
  | { type: 'paragraph'; body: string };

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string; children?: InlineSegment[] }
  | { type: 'italic'; text: string; children?: InlineSegment[] }
  | { type: 'code'; text: string };

/**
 * Parses Markdown into structured blocks (fenced code, headings, lists, blockquotes, paragraphs).
 * Handles unclosed fenced code blocks gracefully during live token streaming.
 */
export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const normalized = (raw ?? '').replace(/\r\n/g, '\n');
  if (normalized.length === 0) {
    return [];
  }
  const lines = normalized.split('\n');

  let i = 0;
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const joined = paragraphLines.join('\n').trim();
      if (joined) {
        blocks.push({ type: 'paragraph', body: joined });
      }
      paragraphLines = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = line.match(/^```([a-zA-Z0-9_+#.-]*)\s*$/);
    if (fenceMatch) {
      flushParagraph();
      const language = fenceMatch[1] || 'code';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].match(/^```\s*$/)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].match(/^```\s*$/)) {
        i += 1;
      }
      blocks.push({ type: 'code', language, body: codeLines.join('\n') });
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, body: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      blocks.push({ type: 'list_item', marker: '•', body: bulletMatch[1] });
      i += 1;
      continue;
    }

    const orderedMatch = line.match(/^\s*(\d+\.)\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      blocks.push({ type: 'list_item', marker: orderedMatch[1], body: orderedMatch[2] });
      i += 1;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      blocks.push({ type: 'blockquote', body: quoteMatch[1] });
      i += 1;
      continue;
    }

    if (line.trim() === '') {
      flushParagraph();
      i += 1;
      continue;
    }

    paragraphLines.push(line);
    i += 1;
  }

  flushParagraph();
  return blocks;
}

/**
 * Parses inline **bold**, *italic*, and `inline code` segments — including nested
 * combinations such as `**bold with `code` and *italic***` — without external deps.
 * Gracefully leaves unclosed streaming delimiters as plain text.
 */
export function parseInlineSegments(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const src = text ?? '';
  let i = 0;
  let plain = '';

  const flushPlain = () => {
    if (plain.length > 0) {
      segments.push({ type: 'text', text: plain });
      plain = '';
    }
  };

  while (i < src.length) {
    // 1. Inline code (highest precedence; no nesting inside backticks)
    if (src[i] === '`') {
      const closeIdx = src.indexOf('`', i + 1);
      if (closeIdx > i + 1) {
        flushPlain();
        segments.push({ type: 'code', text: src.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // 2. Bold (**...**), allowing nested italic or inline code inside
    if (src[i] === '*' && src[i + 1] === '*') {
      let closeIdx = src.indexOf('**', i + 2);
      if (closeIdx !== -1 && src[closeIdx + 2] === '*' && src[closeIdx + 3] !== '*') {
        // Handle `**bold *italic***` where the single italic closer precedes `**`
        closeIdx += 1;
      }
      if (closeIdx > i + 2) {
        const inner = src.slice(i + 2, closeIdx);
        if (!inner.includes('\n')) {
          flushPlain();
          const hasNested = inner.includes('`') || inner.includes('*');
          segments.push(
            hasNested
              ? { type: 'bold', text: inner, children: parseInlineSegments(inner) }
              : { type: 'bold', text: inner },
          );
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 3. Italic (*...*), allowing nested inline code inside
    if (src[i] === '*' && src[i + 1] !== '*') {
      let closeIdx = i + 1;
      let found = -1;
      while (closeIdx < src.length) {
        if (src[closeIdx] === '\n') break;
        if (src[closeIdx] === '*' && src[closeIdx + 1] !== '*') {
          found = closeIdx;
          break;
        }
        // Skip over **...** inside italic if present
        if (src[closeIdx] === '*' && src[closeIdx + 1] === '*') {
          const boldEnd = src.indexOf('**', closeIdx + 2);
          if (boldEnd !== -1) {
            closeIdx = boldEnd + 2;
            continue;
          }
        }
        closeIdx += 1;
      }
      if (found > i + 1) {
        const inner = src.slice(i + 1, found);
        flushPlain();
        const hasNested = inner.includes('`') || inner.includes('**');
        segments.push(
          hasNested
            ? { type: 'italic', text: inner, children: parseInlineSegments(inner) }
            : { type: 'italic', text: inner },
        );
        i = found + 1;
        continue;
      }
    }

    plain += src[i];
    i += 1;
  }

  flushPlain();
  return segments.length > 0 ? segments : [{ type: 'text', text: src }];
}
