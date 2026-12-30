import { SOURCE_LABELS, type ContentCard } from "@/lib/content";

export default function BehavioralCard({ item }: { item: ContentCard }) {
  return (
    <li className="card">
      <div className="muted small">{SOURCE_LABELS.behavioral}</div>
      <div className="card-title">{item.title}</div>
      <div className="small">
        <a href={item.url} target="_blank" rel="noopener noreferrer">
          How to answer with STAR
        </a>
      </div>
    </li>
  );
}
