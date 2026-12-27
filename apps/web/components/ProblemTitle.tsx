import { isHttpsUrl } from "@/lib/content";
import type { ContentItem } from "@/types/database";

export default function ProblemTitle({
  url,
  title,
  difficulty,
}: Pick<ContentItem, "url" | "title" | "difficulty">) {
  return (
    <>
      {isHttpsUrl(url) ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {title}
        </a>
      ) : (
        title
      )}{" "}
      {difficulty ? (
        <span className={`badge badge-${difficulty.toLowerCase()}`}>{difficulty}</span>
      ) : null}
    </>
  );
}
