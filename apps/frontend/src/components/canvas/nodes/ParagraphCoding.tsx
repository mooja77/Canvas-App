import { useEffect, useMemo, useRef, useState } from 'react';

interface Props {
  content: string;
  onChoose: (start: number, end: number, trigger: HTMLButtonElement) => void;
}

export default function ParagraphCoding({ content, onChoose }: Props) {
  const paragraphs = useMemo(
    () =>
      Array.from(content.matchAll(/[^\r\n]+/g), (match) => ({
        start: match.index + match[0].length - match[0].trimStart().length,
        text: match[0].trim(),
      })).filter(({ text }) => text.length > 0),
    [content],
  );
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const paragraphButton = useRef<HTMLButtonElement>(null);
  const lastPicked = useRef(0);
  const excerpt = useRef<HTMLTextAreaElement>(null);
  const paragraph = paragraphs.find(({ start }) => start === picked);
  const sentences = useMemo(() => {
    if (!paragraph || typeof Intl.Segmenter !== 'function') return [];
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(paragraph.text));
  }, [paragraph]);

  useEffect(() => {
    if (paragraph && excerpt.current) {
      excerpt.current.focus();
      excerpt.current.select();
    } else {
      paragraphButton.current?.focus();
    }
  }, [paragraph]);

  if (paragraph) {
    return (
      <div className="space-y-2">
        <label className="block text-sm font-medium text-gray-800 dark:text-gray-100">
          Passage to code
          <textarea
            ref={excerpt}
            readOnly
            value={paragraph.text}
            rows={4}
            className="mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
          />
        </label>
        {sentences.length > 1 && (
          <label className="block text-sm font-medium text-gray-800 dark:text-gray-100">
            Pick a sentence
            <select
              defaultValue=""
              className="mt-1 block min-h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
              onChange={(event) => {
                const field = excerpt.current;
                if (!field) return;
                const sentence = sentences.find(({ index }) => String(index) === event.target.value);
                const start = sentence?.index ?? 0;
                const end = sentence ? start + sentence.segment.length : paragraph.text.length;
                field.focus();
                field.setSelectionRange(start, end);
                setError(false);
              }}
            >
              <option value="">Whole paragraph</option>
              {sentences.map(({ index, segment }) => (
                <option key={index} value={index}>
                  {segment.trim()}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            Select the words you want to code.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary min-h-11 px-3 text-sm"
            onClick={(event) => {
              const field = excerpt.current;
              if (!field) return;
              const text = paragraph.text.slice(field.selectionStart, field.selectionEnd);
              if (!text.trim()) {
                setError(true);
                field.focus();
                return;
              }
              setError(false);
              const start = paragraph.start + field.selectionStart + text.length - text.trimStart().length;
              onChoose(start, start + text.trim().length, event.currentTarget);
            }}
          >
            Choose a code
          </button>
          <button
            type="button"
            className="min-h-11 px-2 text-sm text-brand-700 dark:text-brand-200"
            onClick={() => {
              setPicked(null);
              setError(false);
            }}
          >
            Back to paragraphs
          </button>
        </div>
      </div>
    );
  }

  return (
    <ol className="space-y-2">
      {paragraphs.map(({ start, text }, index) => (
        <li key={start} className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
          <p className="break-words text-sm text-gray-800 dark:text-gray-100">{text}</p>
          <button
            ref={index === lastPicked.current ? paragraphButton : undefined}
            type="button"
            aria-label={`Code this paragraph (${index + 1})`}
            className="mt-1 min-h-11 rounded-md px-2 text-left text-sm font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-200 dark:hover:bg-brand-900/30"
            onClick={() => {
              lastPicked.current = index;
              setPicked(start);
            }}
          >
            Code this paragraph
          </button>
        </li>
      ))}
    </ol>
  );
}
