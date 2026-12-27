"""Send the "Good morning" email to every user who opted in.

Logs only counts and HTTP status codes, never email addresses.
"""

import datetime
import html
import os
import sys
import time
import urllib.parse

import requests

RESEND_URL = "https://api.resend.com/emails"

# Same names as apps/web/lib/content.ts SOURCE_LABELS.
SOURCE_LABELS = {"leetcode_daily": "LeetCode daily", "hackernews": "Hacker News"}


def today_utc():
    # "Today" is the UTC date, because that's when LeetCode's daily rolls over.
    return datetime.datetime.now(datetime.UTC).date().isoformat()


def build_email(items, site_url, token):
    """Subject, bodies and headers for one recipient (token = their unsubscribe token)."""
    quoted = urllib.parse.quote(token, safe="")
    unsubscribe_page = f"{site_url}/unsubscribe?token={quoted}"
    one_click = f"{site_url}/api/unsubscribe?token={quoted}"

    items = sorted(items, key=lambda i: i["source"] != "leetcode_daily")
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

    text_lines += [
        f"Open good-morning: {site_url}",
        "",
        "Know someone prepping for interviews? Forward this to a friend.",
        f"Unsubscribe: {unsubscribe_page}",
    ]
    body_html = (
        "<p>Good morning! Here's today's set.</p>"
        f"<ul>{''.join(html_items)}</ul>"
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


def run(items, recipients, send, site_url, today):
    """Send one email per recipient. Returns the process exit code."""
    if not any(item["source"] == "leetcode_daily" for item in items):
        print(
            f"No content for {today} (UTC) from leetcode_daily in content_items; "
            "not sending the morning email."
        )
        return 1

    sent = failed = 0
    for recipient in recipients:
        email = build_email(items, site_url, recipient["unsubscribe_token"])
        if send(recipient["email"], email):
            sent += 1
        else:
            failed += 1

    print(f"Digest for {today}: sent {sent}, failed {failed}")
    return 1 if failed else 0


def resend_sender(api_key, from_addr):
    """A send(to, email) -> bool that posts to Resend's REST API."""

    def send(to, email):
        try:
            response = requests.post(
                RESEND_URL,
                headers={"Authorization": f"Bearer {api_key}"},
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
    from dotenv import load_dotenv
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

    today = today_utc()
    items = (
        client.table("content_items")
        .select("source,url,title,difficulty,discussion_url")
        .eq("date", today)
        .order("source")
        .order("rank")
        .execute()
        .data
    )
    recipients = client.rpc("email_digest_recipients").execute().data if items else []

    sys.exit(run(items, recipients, resend_sender(api_key, from_addr), site_url, today))


if __name__ == "__main__":
    main()
