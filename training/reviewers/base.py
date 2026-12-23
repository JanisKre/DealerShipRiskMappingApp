"""The reviewer interface: one contact sheet of numbered crops in, one answer per crop out.

A reviewer judges crops it is shown; it never draws or moves boxes. Adapters:

* `openai`    — any OpenAI-compatible /chat/completions endpoint: OpenAI, Google
                Gemini's OpenAI-compatible endpoint, Ollama, LM Studio, llama.cpp
* `anthropic` — Anthropic's Messages API
* `manual`    — today's flow: sheets on disk, answered in Claude Code (claude_review.py)

Keys are read from the environment variable the config names, only for the
request, and never written to disk or logs. A reviewer whose host is not the
local machine sends the crops off the machine; vlm_review.py refuses that unless
--allow-remote is given, and logs every request (host, crops, tokens).
"""

from __future__ import annotations

import base64
import ipaddress
import json
import os
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from urllib.parse import urlparse

ANSWERS = ("car", "large_vehicle", "no", "unsure")
WORDS = {"car": "car", "vehicle": "car", "large": "large_vehicle", "large_vehicle": "large_vehicle", "no": "no", "unsure": "unsure"}
LINE = re.compile(r"^\s*(\d+)\s*[:.)-]?\s*(car|vehicle|large_vehicle|large|no|unsure)\b", re.IGNORECASE)

PROMPT = """You see a contact sheet of numbered crops from aerial orthophotos (nadir, about 0.10 m per pixel, Germany).
Each crop is 11 m wide; the magenta outline marks one candidate box in its centre.
For every number, decide what is inside the magenta outline:
- car: a passenger car or small van
- large: a large vehicle (truck, bus, large van, trailer)
- no: not a vehicle (roof fixture, solar panel, container, shadow, road marking, text)
- unsure: you cannot tell
Answer with exactly one line per number, in order, formatted as `<number> <answer>`, and nothing else."""


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    seconds: float = 0.0


@dataclass
class SheetResult:
    answers: dict[int, str]
    usage: Usage = field(default_factory=Usage)
    raw: str = ""


class ReviewerError(RuntimeError):
    pass


def parse_answers(text: str) -> dict[int, str]:
    out = {}
    for line in text.splitlines():
        m = LINE.match(line)
        if m:
            out[int(m.group(1))] = WORDS[m.group(2).lower()]
    return out


OLLAMA_CLOUD = re.compile(r":\s*(?:cloud|[^/:]*-cloud)$", re.IGNORECASE)


def is_local(url: str) -> bool:
    host = urlparse(url).hostname or ""
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def check_url(url: str) -> str:
    """Only https, or plain http to this machine (a local runtime)."""
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.hostname:
        return url.rstrip("/")
    if parsed.scheme == "http" and is_local(url):
        return url.rstrip("/")
    raise ReviewerError(f"refused base URL {url!r}: https, or http to localhost only")


@dataclass
class Reviewer:
    """One configured reviewer (reviewers.toml)."""

    id: str
    adapter: str
    model: str
    base_url: str
    key_env: str | None = None
    price_in: float = 0.0  # USD per million input tokens, for the usage log
    price_out: float = 0.0
    timeout: float = 120.0

    @property
    def local(self) -> bool:
        """Ollama forwards models named `...:cloud` or `...-cloud` to ollama.com."""
        if self.adapter == "manual":
            return True
        return is_local(self.base_url) and not OLLAMA_CLOUD.search(self.model)

    @property
    def host(self) -> str:
        host = urlparse(self.base_url).hostname or "local"
        return "ollama.com" if is_local(self.base_url) and not self.local else host

    def key(self) -> str | None:
        if not self.key_env:
            return None
        value = os.environ.get(self.key_env)
        if not value:
            raise ReviewerError(f"set {self.key_env} in the environment for reviewer {self.id}")
        return value

    def cost(self, usage: Usage) -> float:
        return (usage.input_tokens * self.price_in + usage.output_tokens * self.price_out) / 1_000_000

    def review_sheet(self, png: bytes, count: int) -> SheetResult:
        if not self.model:
            raise ReviewerError(f"reviewer {self.id} has no model in reviewers.toml — pick one from the provider's current model list")
        from reviewers import anthropic, openai_compat

        adapters = {"openai": openai_compat.review_sheet, "anthropic": anthropic.review_sheet}
        if self.adapter not in adapters:
            raise ReviewerError(f"adapter {self.adapter!r} cannot be called automatically")
        started = time.monotonic()
        result = adapters[self.adapter](self, png, count)
        result.usage.seconds = round(time.monotonic() - started, 2)
        return result


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Python would repeat the request at the new address with all its headers, the key included."""

    def redirect_request(self, *args, **kwargs):
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def post_json(url: str, body: dict, headers: dict[str, str], timeout: float) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        with _OPENER.open(req, timeout=timeout) as res:
            return json.loads(res.read())
    except urllib.error.HTTPError as err:
        if 300 <= err.code < 400:
            raise ReviewerError(f"{urlparse(url).hostname} answered with a redirect (HTTP {err.code}), which is not followed: enter the final address in reviewers.toml") from None
        detail = err.read()[:300].decode("utf-8", "replace")
        raise ReviewerError(f"HTTP {err.code} from {urlparse(url).hostname}: {detail}") from None
    except urllib.error.URLError as err:
        raise ReviewerError(f"{urlparse(url).hostname} unreachable: {err.reason}") from None


def png_base64(png: bytes) -> str:
    return base64.b64encode(png).decode()


def instruction(count: int) -> str:
    return f"{PROMPT}\nThere are {count} crops, numbered 1 to {count}."
