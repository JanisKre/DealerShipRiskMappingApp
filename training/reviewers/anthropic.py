"""Anthropic Messages API with one image: POST {base_url}/v1/messages."""

from __future__ import annotations

from reviewers.base import Reviewer, ReviewerError, SheetResult, Usage, check_url, instruction, parse_answers, png_base64, post_json

API_VERSION = "2023-06-01"


def review_sheet(r: Reviewer, png: bytes, count: int) -> SheetResult:
    url = f"{check_url(r.base_url)}/v1/messages"
    key = r.key()
    body = {
        "model": r.model,
        "max_tokens": 16 * count + 64,
        "temperature": 0,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": png_base64(png)}},
                    {"type": "text", "text": instruction(count)},
                ],
            }
        ],
    }
    headers = {"anthropic-version": API_VERSION}
    if key:
        headers["x-api-key"] = key
    data = post_json(url, body, headers, r.timeout)
    try:
        text = "".join(part.get("text", "") for part in data["content"] if part.get("type") == "text")
    except (KeyError, TypeError):
        raise ReviewerError(f"unexpected response from {r.host}") from None
    usage = data.get("usage") or {}
    return SheetResult(parse_answers(text), Usage(int(usage.get("input_tokens") or 0), int(usage.get("output_tokens") or 0)), text)
