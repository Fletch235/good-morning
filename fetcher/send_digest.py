import datetime
import html
import json
import os
import pathlib
import sys
import time
import urllib.parse
import zoneinfo
from typing import NamedTuple

import requests

RESEND_URL = "https://api.resend.com/emails"

# Same names as apps/web/lib/content.ts SOURCE_LABELS.
SOURCE_LABELS = {
    "leetcode_daily": "LeetCode daily",
    "papers_we_love": "Papers We Love",
    "system_design": "System design",
    "behavioral": "Behavioral question",
    "flashcard": "CS fundamentals flashcard",
    "hackernews": "Hacker News",
    "lobsters": "Lobsters",
}

SEND_LOCAL_HOUR = 7
# Content is due at 00:00 UTC, when LeetCode's daily rolls over.
CONTENT_GRACE = datetime.timedelta(hours=6)
KNOWN_ZONES = zoneinfo.available_timezones()

NEETCODE_150_PATH = pathlib.Path(__file__).parents[1] / "apps/web/data/neetcode150.json"
NEETCODE_150 = json.loads(NEETCODE_150_PATH.read_text(encoding="utf-8"))
MAX_REVIEWS_SHOWN = 3


class Practice(NamedTuple):
    problem: dict | None
    done_today: bool
    done_count: int
    reviews: list[dict]


def zone_or_utc(name):
    return zoneinfo.ZoneInfo(name) if name in KNOWN_ZONES else datetime.UTC


def due_local_date(recipient, now):
    tz = zone_or_utc(recipient["timezone"])
    local_now = now.astimezone(tz)
    if local_now.hour < SEND_LOCAL_HOUR:
        return None
    last_sent_at = recipient["last_sent_at"]
    if last_sent_at is not None:
        last_sent = datetime.datetime.fromisoformat(last_sent_at).astimezone(tz)
        if last_sent.date() >= local_now.date():
            return None
    return local_now.date()


def is_due(due, last_review, tz, today):
    return due.astimezone(tz).date() <= today and last_review.astimezone(tz).date() < today


def select_due(rows, tz, today):
    problems = {problem["leetcode_slug"]: problem for problem in NEETCODE_150}
    due_problems = []
    for row in rows:
        problem = problems.get(row["leetcode_slug"])
        if row["review_due"] is None or problem is None:
            continue
        try:
            due = datetime.datetime.fromisoformat(row["review_due"])
            last_review = datetime.datetime.fromisoformat(row["last_review"])
            if is_due(due, last_review, tz, today):
                due_problems.append((due.astimezone(datetime.UTC), problem))
        except (TypeError, ValueError, OverflowError, OSError) as e:
            print(f"skipped a review card: {type(e).__name__}")
    due_problems.sort(key=lambda due_problem: due_problem[0])
    return [problem for _, problem in due_problems[:MAX_REVIEWS_SHOWN]]


def select_practice(rows, timezone, now):
    tz = zone_or_utc(timezone)
    today = now.astimezone(tz).date()
    done_dates = {
        row["leetcode_slug"]: datetime.datetime.fromisoformat(row["done_at"]).astimezone(tz).date()
        for row in rows
    }
    unfinished = [p for p in NEETCODE_150 if p["leetcode_slug"] not in done_dates]
    finished_today = [p for p in NEETCODE_150 if done_dates.get(p["leetcode_slug"]) == today]
    if finished_today:
        problem = finished_today[-1]
    else:
        problem = unfinished[0] if unfinished else None
    return Practice(
        problem=problem,
        done_today=bool(finished_today),
        done_count=len(NEETCODE_150) - len(unfinished),
        reviews=select_due(rows, tz, today),
    )


def problem_text_and_html(problem):
    url = f"https://neetcode.io/problems/{problem['neetcode_slug']}/question"
    title, difficulty = problem["title"], problem["difficulty"]
    return (
        [f"{title} ({difficulty})", url],
        f'<a href="{html.escape(url)}">{html.escape(title)}</a> ({html.escape(difficulty)})',
    )


def practice_text_and_html(practice):
    text_lines = []
    body_html = ""
    if practice.reviews:
        links = [problem_text_and_html(problem) for problem in practice.reviews]
        text_lines += ["Review today", *(line for lines, _ in links for line in lines), ""]
        html_items = "".join(f"<li>{link}</li>" for _, link in links)
        body_html += f"<p><strong>Review today</strong></p><ul>{html_items}</ul>"

    count = f"{practice.done_count} of {len(NEETCODE_150)} done"
    text_lines += ["NeetCode 150", count]
    body_html += f"<p><strong>NeetCode 150</strong><br>{count}"
    if practice.problem:
        problem_lines, link = problem_text_and_html(practice.problem)
        text_lines += problem_lines
        body_html += f"<br>{link}"
    if practice.done_today:
        text_lines.append("Done for today.")
        body_html += "<br>Done for today."
    return [*text_lines, ""], f"{body_html}</p>"


def problem_reading_behavioral_flashcard_stories_order(item):
    positions = {"leetcode_daily": 0, "behavioral": 2, "flashcard": 3, "hackernews": 4, "lobsters": 5}
    return positions.get(item["source"], 1)


def build_email(items, site_url, token, practice):
    """Subject, bodies and headers for one recipient (token = their unsubscribe token)."""
    quoted = urllib.parse.quote(token, safe="")
    unsubscribe_page = f"{site_url}/unsubscribe?token={quoted}"
    one_click = f"{site_url}/api/unsubscribe?token={quoted}"

    items = sorted(items, key=problem_reading_behavioral_flashcard_stories_order)
    lead = items[0]
    subject = f"Good morning: {lead['title']}"
    if lead.get("difficulty"):
        subject += f" ({lead['difficulty']})"

    text_lines = ["Good morning! Here's today's set.", ""]
    html_items = []
    for item in items:
        label = SOURCE_LABELS.get(item["source"], item["source"])
        difficulty = item.get("difficulty")
        suffix = f" ({difficulty})" if difficulty else ""
        text_lines += [f"{label}: {item['title']}{suffix}", item["url"]]
        discussion = ""
        if item.get("discussion_url"):
            text_lines.append(f"Discussion: {item['discussion_url']}")
            discussion = f' (<a href="{html.escape(item["discussion_url"])}">Discussion</a>)'
        text_lines.append("")
        html_items.append(
            f'<li><strong>{html.escape(label)}</strong>: '
            f'<a href="{html.escape(item["url"])}">{html.escape(item["title"])}</a>'
            f"{html.escape(suffix)}{discussion}</li>"
        )

    practice_lines, practice_html = practice_text_and_html(practice)
    text_lines += [
        *practice_lines,
        f"Open good-morning: {site_url}",
        "",
        "Know someone prepping for interviews? Forward this to a friend.",
        f"Unsubscribe: {unsubscribe_page}",
    ]
    body_html = (
        "<p>Good morning! Here's today's set.</p>"
        f"<ul>{''.join(html_items)}</ul>"
        f"{practice_html}"
        f'<p><a href="{html.escape(site_url)}">Open good-morning</a></p>'
        "<p>Know someone prepping for interviews? Forward this to a friend.</p>"
        f'<p style="font-size:12px;color:#666">'
        f'<a href="{html.escape(unsubscribe_page)}">Unsubscribe</a></p>'
    )

    return {
        "subject": subject,
        "html": body_html,
        "text": "\n".join(text_lines),
        # RFC 8058: mail clients show their own one-click unsubscribe, which
        # POSTs "List-Unsubscribe=One-Click" to this URL.
        "headers": {
            "List-Unsubscribe": f"<{one_click}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
    }


def run(items, recipients, load_progress, send, record_send_or_abort, site_url, now):
    today = now.date()
    if not any(item["source"] == "leetcode_daily" for item in items):
        midnight = datetime.datetime.combine(today, datetime.time(), datetime.UTC)
        overdue = now - midnight > CONTENT_GRACE
        status = "more than 6 hours overdue" if overdue else "a later run will retry"
        print(
            f"No content for {today} (UTC) from leetcode_daily in content_items; "
            f"not sending the morning email ({status})."
        )
        return 1 if overdue else 0

    sent = failed = 0
    for recipient in recipients:
        local_date = due_local_date(recipient, now)
        if local_date is None:
            continue
        user_id = recipient["user_id"]
        progress = load_progress(user_id)
        if progress is None:
            failed += 1
            continue
        practice = select_practice(progress, recipient["timezone"], now)
        email = build_email(items, site_url, recipient["unsubscribe_token"], practice)
        if send(recipient["email"], email, f"{user_id}/{local_date}"):
            record_send_or_abort(user_id)
            sent += 1
        else:
            failed += 1

    print(f"Digest for {today}: sent {sent}, failed {failed}")
    return 1 if failed else 0


def resend_sender(api_key, from_addr):
    """Resend remembers a key for 24 hours and doesn't send the same email again.
    This covers a request that timed out after Resend had accepted it.
    """

    def send(to, email, idempotency_key):
        try:
            response = requests.post(
                RESEND_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Idempotency-Key": idempotency_key,
                },
                json={"from": from_addr, "to": [to], **email},
                timeout=15,
            )
        except requests.RequestException as e:
            # The exception text can include the request body (the address).
            print(f"send failed: {type(e).__name__}")
            return False
        finally:
            time.sleep(0.6)  # stay under Resend's default 2 requests/second

        if not response.ok:
            # Error bodies can echo the recipient, so only the status is logged.
            print(f"send failed: HTTP {response.status_code}")
            return False
        return True

    return send


def main():
    import httpx
    from dotenv import load_dotenv
    from postgrest import APIError
    from supabase import create_client

    load_dotenv()
    # GitHub Actions passes an unset secret/variable as "", so check for empty
    # values too; an email with a blank SITE_URL would have broken links.
    names = ["SUPABASE_URL", "SUPABASE_SERVICE_KEY", "RESEND_API_KEY", "SITE_URL", "DIGEST_FROM"]
    missing = [name for name in names if not os.environ.get(name)]
    if missing:
        sys.exit(f"Missing {', '.join(missing)}; not sending the morning email.")

    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    api_key = os.environ["RESEND_API_KEY"]
    site_url = os.environ["SITE_URL"].rstrip("/")
    from_addr = os.environ["DIGEST_FROM"]

    now = datetime.datetime.now(datetime.UTC)
    items = (
        client.table("content_items")
        .select("source,url,title,difficulty,discussion_url")
        .eq("date", now.date().isoformat())
        .order("source")
        .order("rank")
        .execute()
        .data
    )
    recipients = client.rpc("email_digest_recipients_with_last_sent").execute().data if items else []

    def load_progress(user_id):
        try:
            rows = client.rpc("email_digest_neetcode_progress", {"user_id": user_id}).execute().data
            if isinstance(rows, list):
                return rows
            reason = "response is not a list"
        except APIError as e:
            reason = e.code
        except (httpx.HTTPError, ValueError) as e:
            reason = type(e).__name__
        print(f"progress load failed: {reason}")
        return None

    def record_send_or_abort(user_id):
        client.rpc(
            "mark_email_digest_sent",
            {"user_id": user_id, "run_started_at": now.isoformat()},
        ).execute()

    send = resend_sender(api_key, from_addr)
    sys.exit(run(items, recipients, load_progress, send, record_send_or_abort, site_url, now))


if __name__ == "__main__":
    main()
