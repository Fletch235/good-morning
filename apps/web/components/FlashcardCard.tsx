import { SOURCE_LABELS, type ContentCard } from "@/lib/content";

export default function FlashcardCard({ card }: { card: ContentCard }) {
  return (
    <li className="card">
      <div className="muted small">{[SOURCE_LABELS.flashcard, ...(card.tags ?? [])].join(" · ")}</div>
      <div className="card-title">{card.title}</div>
      <details className="card-action">
        <summary>Show answer</summary>
        <p>{card.answer}</p>
      </details>
    </li>
  );
}
