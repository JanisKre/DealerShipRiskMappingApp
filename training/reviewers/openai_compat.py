"""OpenAI-compatible chat completions with one image (OpenAI, Gemini's compatible endpoint,
Ollama, LM Studio, llama.cpp): POST {base_url}/chat/completions."""

from __future__ import annotations

from reviewers.base import Reviewer, ReviewerError, SheetResult, Usage, check_url, instruction, parse_answers, png_base64, post_json


def review_sheet(r: Reviewer, png: bytes, count: int) -> SheetResult:
    url = f"{check_url(r.base_url)}/chat/completions"
    key = r.key()
    body = {
        "model": r.model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": instruction(count)},
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{png_base64(png)}"}},
                ],
            }
        ],
    }
    if r.local:  # OpenAI's reasoning models refuse any temperature but the default
        body["temperature"] = 0
    data = post_json(url, body, {"Authorization": f"Bearer {key}"} if key else {}, r.timeout)
    try:
        text = data["choices"][0]["message"]["content"] or ""
    except (KeyError, IndexError, TypeError):
        raise ReviewerError(f"unexpected response from {r.host}") from None
    if isinstance(text, list):  # some servers return content parts
        text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
    usage = data.get("usage") or {}
    return SheetResult(parse_answers(text), Usage(int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)), text)
