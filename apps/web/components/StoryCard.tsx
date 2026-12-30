import { SOURCE_LABELS, type ContentCard } from "@/lib/content";

export default function StoryCard({
  source,
  stories,
}: {
  source: string;
  stories: ContentCard[];
}) {
  if (stories.length === 0) return null;
  return (
    <li className="card">
      <div className="muted small">{SOURCE_LABELS[source]}</div>
      <ul className="stack stories">
        {stories.map((story) => (
          <li key={story.id}>
            <div className="card-title">
              <a href={story.url} target="_blank" rel="noopener noreferrer">
                {story.title}
              </a>
            </div>
            {story.discussion_url ? (
              <div className="muted small">
                <a href={story.discussion_url} target="_blank" rel="noopener noreferrer">
                  Discussion
                </a>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </li>
  );
}
